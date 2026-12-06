import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { defaultAdapterRegistry, type AdapterContext, type SourceAdapter } from '@kaarjoo/adapters';
import type { JobPosting, JobStub } from '@kaarjoo/shared';
import { BoardYieldStore } from '../boardSelection.js';
import { JobSourcesManager, timedOutStatus, type SearchPlanEvent, type SourceDoneEvent } from '../handler.js';

// 2026-12-05: a slow CSU board ran out of its time, its adapter caught the aborted request and
// stopped, and the search reported it "ok" with no jobs. Made-up sources, no network.

const stub = (source: string, i: number): JobStub => ({
  id: `${source}_${i}`,
  sourceId: source,
  url: `https://example.edu/${source}/${i}`,
  // Distinct titles and employers: the search merges the same job found on two sources.
  title: `Chemistry Instructor ${i} (${source})`,
  company: `Example College ${source}`,
  location: 'Example City, CA',
  remoteType: 'on-site',
  atsType: source,
  extra: { rawDescription: 'Teach general chemistry lecture and laboratory sections. '.repeat(20) },
});

const untilAborted = (signal?: AbortSignal) =>
  new Promise<never>((_, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    signal?.addEventListener('abort', () => reject(signal.reason ?? new Error('aborted')), { once: true });
  });

/** A made-up source: yields `count` jobs, then waits for the time limit when `slow`. */
function fake(id: string, opts: { count: number; slow?: 'swallow' | 'throw'; error?: string }): SourceAdapter {
  return {
    id,
    name: `Example ${id} board`,
    homepage: 'https://example.edu',
    mode: 'link-only',
    termsReviewed: { date: '2026-12-05', notes: 'test' },
    rateLimit: { requestsPerMinute: 60, concurrency: 1 },
    needsBrowser: false,
    searchTimeoutMs: 150,
    async *search(_q, ctx: AdapterContext) {
      if (opts.error) throw new Error(opts.error);
      for (let i = 0; i < opts.count; i++) yield stub(id, i);
      if (opts.slow === 'swallow') {
        // Like the real portals: the aborted request is caught and the loop just ends.
        try {
          await untilAborted(ctx.abortSignal);
        } catch {
          return;
        }
      }
      if (opts.slow === 'throw') await untilAborted(ctx.abortSignal);
    },
    async fetchDetail(s: JobStub) {
      return { ...s, canonicalUrl: s.url, applyUrl: s.url, descriptionMarkdown: String(s.extra?.rawDescription ?? ''), requirements: [], contentHash: s.id } as unknown as JobPosting;
    },
  };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-timeouts-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('a source that runs out of time', () => {
  it('is reported as partial or failed, never "ok", and keeps the jobs read before the limit', async () => {
    defaultAdapterRegistry.register(fake('csucareers', { count: 2, slow: 'swallow' })); // catches the abort: partial
    defaultAdapterRegistry.register(fake('ucrecruit', { count: 1, slow: 'throw' })); // throws on abort: partial
    defaultAdapterRegistry.register(fake('insidehighered', { count: 0, slow: 'swallow' })); // nothing before the limit: failed
    defaultAdapterRegistry.register(fake('higheredjobs', { count: 1 })); // fast: ok
    defaultAdapterRegistry.register(fake('mathjobs', { count: 1 })); // a mathematics board: not asked for chemistry
    defaultAdapterRegistry.register(fake('academicjobsonline', { count: 0, error: 'HTTP 500' })); // an error, not a timeout
    defaultAdapterRegistry.register(fake('econjobmarket', { count: 0 }));
    defaultAdapterRegistry.register(fake('academicworkday', { count: 0 }));
    defaultAdapterRegistry.register(fake('academicoracle', { count: 0 })); // universities' Oracle sites: no network in tests

    const manager = new JobSourcesManager(new BoardYieldStore(() => path.join(dir, 'yield.json')));
    manager.getCompanyBoards = () => [];
    const events: SourceDoneEvent[] = [];
    const plans: SearchPlanEvent[] = [];
    const res = await manager.searchJobsWithStatus({
      query: { titles: ['Chemistry Instructor'], careerTrack: 'academic', degrees: ['M.S | Chemistry'], limit: 50 },
      onSourceDone: (e) => events.push(e),
      onPlan: (p) => plans.push(p),
    });
    const by = Object.fromEntries(res.sources.map((s) => [s.id, s]));

    expect(by.csucareers).toMatchObject({ status: 'partial', timedOut: true, name: 'Example csucareers board' });
    expect(by.csucareers.error).toMatch(/did not finish within .* 2 jobs read before that/);
    expect(by.ucrecruit).toMatchObject({ status: 'partial', timedOut: true });
    expect(by.insidehighered).toMatchObject({ status: 'failed', timedOut: true });
    expect(by.higheredjobs).toMatchObject({ status: 'ok' });
    // Subject boards are asked only for their subject (2026-12-05).
    expect(by.mathjobs).toBeUndefined();
    expect(by.econjobmarket).toBeUndefined();
    expect(by.academicjobsonline).toMatchObject({ status: 'failed', error: 'HTTP 500' });
    expect(by.academicjobsonline.timedOut).toBeUndefined();

    // The jobs read before the limit are in the results.
    const ids = res.jobs.map((j) => j.id);
    expect(ids).toEqual(expect.arrayContaining(['csucareers_0', 'csucareers_1', 'ucrecruit_0', 'higheredjobs_0']));
    // The plan, sent once before any answer, lists exactly the sources asked.
    expect(plans).toHaveLength(1);
    expect(plans[0].sources.map((x) => x.id).sort()).toEqual(res.sources.map((x) => x.id).sort());
    expect(plans[0].sources.find((x) => x.id === 'csucareers')).toMatchObject({ kind: 'academic', name: 'Example csucareers board' });
    expect(plans[0].sources.filter((x) => x.kind === 'university').every((x) => x.institutions === 1 && !/Example academicworkday/.test(x.name))).toBe(true);
    // The live progress events carry the same status.
    expect(events.find((e) => e.source === 'csucareers')?.status).toBe('partial');
    expect(events.find((e) => e.source === 'insidehighered')?.status).toBe('failed');
    // The search reads the real college list and job pages (4,000 colleges): more than 5 s on a busy computer.
  }, 20_000);

  it('searches the academic sources when no track is chosen and the titles are academic', async () => {
    for (const id of ['insidehighered', 'higheredjobs', 'academicjobsonline', 'mathjobs', 'econjobmarket', 'ucrecruit', 'csucareers', 'academicworkday', 'academicoracle']) defaultAdapterRegistry.register(fake(id, { count: 0 }));
    const manager = new JobSourcesManager(new BoardYieldStore(() => path.join(dir, 'yield2.json')));
    manager.getCompanyBoards = () => [];
    const plans: SearchPlanEvent[] = [];
    await manager.searchJobsWithStatus({ query: { titles: ['Adjunct Instructor, Biology'], degrees: ['M.S | Biology'], limit: 50 }, onPlan: (p) => plans.push(p) });
    const ids = plans[0].sources.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(['insidehighered', 'higheredjobs', 'ucrecruit', 'csucareers']));
    expect(plans[0].sources.every((s) => s.kind !== 'company')).toBe(true); // no company job boards
    expect(ids).not.toContain('mathjobs');
  }, 20_000);

  it('describes the timeout in words a person can act on', () => {
    expect(timedOutStatus('csucareers', 'CSU Careers', 0, 45_000)).toEqual({
      id: 'csucareers',
      name: 'CSU Careers',
      timedOut: true,
      status: 'failed',
      error: 'CSU Careers did not finish within 45 s (the site was slow); 0 jobs read before that.',
    });
    expect(timedOutStatus('ucrecruit', 'UC Recruit', 1, 45_000).status).toBe('partial');
  });
});

/** A made-up source that catches its own error (robots.txt, 404, a changed page) like most adapters do. */
function quietFailure(id: string, found: number): SourceAdapter {
  return {
    ...fake(id, { count: 0 }),
    async *search(_q, ctx: AdapterContext) {
      for (let i = 0; i < found; i++) yield stub(id, i);
      ctx.logger?.error(`${id} search error:`, new Error('PoliteCrawler: robots.txt disallows crawling https://example.org/jobs'));
    },
  };
}

describe('a source that catches its own error (2026-12-06 review)', () => {
  it('is "failed" with the error when it found nothing, and "ok" when jobs still arrived', async () => {
    defaultAdapterRegistry.register(quietFailure('acbar', 0));
    defaultAdapterRegistry.register(quietFailure('eures', 1));
    const manager = new JobSourcesManager(new BoardYieldStore(() => path.join(dir, 'yield-quiet.json')));
    const none = await manager.searchJobsWithStatus({ adapterId: 'acbar', query: { titles: ['Programme Officer'] } });
    expect(none.sources[0]).toMatchObject({ id: 'acbar', status: 'failed' });
    expect(none.sources[0].error).toMatch(/robots\.txt disallows/);
    const some = await manager.searchJobsWithStatus({ adapterId: 'eures', query: { titles: ['Chemistry Instructor'] } });
    expect(some.sources[0]).toMatchObject({ id: 'eures', status: 'ok' });
  });

  it('never asks the retired sources (UN Jobs, Jobs.af, ReliefWeb, Remotive)', async () => {
    for (const id of ['acbar', 'unjobs', 'jobsaf', 'reliefweb', 'remotive', 'weworkremotely', 'himalayas', 'remoteok', 'workingnomads', 'jobicy', 'hackernews']) {
      defaultAdapterRegistry.register(fake(id, { count: 1 }));
    }
    const manager = new JobSourcesManager(new BoardYieldStore(() => path.join(dir, 'yield-retired.json')));
    manager.getCompanyBoards = () => [];
    const asked = async (query: Record<string, unknown>) => {
      const plans: SearchPlanEvent[] = [];
      await manager.searchJobsWithStatus({ query: query as never, onPlan: (p) => plans.push(p) });
      return plans[0].sources.map((s) => s.id);
    };
    const kabul = await asked({ titles: ['Programme Officer'], locations: ['Kabul, Afghanistan'], careerTrack: 'industry' });
    expect(kabul).toContain('acbar');
    const remote = await asked({ titles: ['Frontend Engineer'], remoteOnly: true, careerTrack: 'industry' });
    expect(remote).toContain('himalayas');
    for (const id of ['unjobs', 'jobsaf', 'reliefweb', 'remotive']) {
      expect(kabul).not.toContain(id);
      expect(remote).not.toContain(id);
    }
  });
});
