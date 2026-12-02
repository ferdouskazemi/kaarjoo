import { describe, expect, it, vi } from 'vitest';
import { GreenhouseAdapter } from '../src/adapters/greenhouse.js';
import { checkPostingStatus, normalizePostingDate } from '../src/network/postingStatus.js';
import type { PoliteHttpClient } from '../src/network/client.js';

const NOW = new Date('2026-12-01T12:00:00Z');

function client(routes: Record<string, { status: number; body?: unknown } | Error>): PoliteHttpClient & { fetch: ReturnType<typeof vi.fn> } {
  return {
    fetch: vi.fn(async (url: string) => {
      const route = Object.entries(routes).find(([prefix]) => url.startsWith(prefix))?.[1];
      if (!route) throw new Error(`unexpected request ${url}`);
      if (route instanceof Error) throw route;
      const text = JSON.stringify(route.body ?? {});
      return { status: route.status, text: async () => text, json: async () => JSON.parse(text), headers: new Headers(), fromCache: false };
    }),
  } as never;
}

describe('normalizePostingDate', () => {
  it('reads board dates as ISO UTC and never invents one', () => {
    expect(normalizePostingDate('2026-09-17T08:49:26-04:00')).toBe('2026-09-17T12:49:26.000Z');
    expect(normalizePostingDate(1_764_590_400_000)).toBe(new Date(1_764_590_400_000).toISOString());
    expect(normalizePostingDate('Posted Today', NOW)).toBe(NOW.toISOString());
    expect(normalizePostingDate('Posted Yesterday', NOW)).toBe('2026-11-30T12:00:00.000Z');
    expect(normalizePostingDate('Posted 30+ Days Ago', NOW)).toBe('2026-11-01T12:00:00.000Z');
    expect(normalizePostingDate('Recently')).toBeNull();
    expect(normalizePostingDate('')).toBeNull();
    expect(normalizePostingDate(undefined)).toBeNull();
  });
});

describe('Greenhouse posting date', () => {
  it('uses the first-published date, not the last edit (which made old postings look new)', async () => {
    const body = {
      jobs: [
        {
          id: 4870416101,
          title: 'Senior Frontend Engineer',
          absolute_url: 'https://boards.greenhouse.io/example/jobs/4870416101',
          location: { name: 'Remote' },
          first_published: '2026-05-19T05:16:30-04:00',
          updated_at: '2026-11-03T11:20:01-05:00',
          application_deadline: '2026-12-31T23:59:00-05:00',
        },
      ],
    };
    const stubs = [];
    for await (const stub of new GreenhouseAdapter().search({ limit: 5 }, { httpClient: client({ 'https://': { status: 200, body } }), companySlug: 'example' })) {
      stubs.push(stub);
    }
    expect(stubs[0].postedAt).toBe('2026-05-19T05:16:30-04:00');
    expect(stubs[0].extra?.expiresAt).toBe('2026-12-31T23:59:00-05:00');
  });
});

describe('checkPostingStatus', () => {
  const gh = { id: 'gh_example_4870416101', atsType: 'greenhouse', canonicalUrl: 'https://example.com/jobs/1' };

  it('asks the Greenhouse board: gone means closed, listed means open, a passed deadline means closed', async () => {
    expect((await checkPostingStatus(gh, client({ 'https://boards-api.greenhouse.io/v1/boards/example/jobs/4870416101': { status: 404 } }), NOW)).status).toBe('closed');
    expect((await checkPostingStatus(gh, client({ 'https://boards-api.greenhouse.io/': { status: 200, body: { id: 1 } } }), NOW)).status).toBe('open');
    const late = await checkPostingStatus(gh, client({ 'https://boards-api.greenhouse.io/': { status: 200, body: { application_deadline: '2026-11-20T00:00:00Z' } } }), NOW);
    expect(late).toEqual({ status: 'closed', reason: 'closing date passed' });
  });

  it('checks Lever and Ashby through their public posting APIs', async () => {
    const lever = { id: 'lever_example_0a1b2c3d-1111-2222-3333-444455556666', atsType: 'lever' };
    expect((await checkPostingStatus(lever, client({ 'https://api.lever.co/v0/postings/example/0a1b2c3d-1111-2222-3333-444455556666': { status: 404 } }), NOW)).status).toBe('closed');
    const ashby = { id: 'ashby_example_abc-123', atsType: 'ashby' };
    const board = (ids: string[]) => client({ 'https://api.ashbyhq.com/posting-api/job-board/example': { status: 200, body: { jobs: ids.map((id) => ({ id })) } } });
    expect((await checkPostingStatus(ashby, board(['abc-123', 'other']), NOW)).status).toBe('open');
    expect((await checkPostingStatus(ashby, board(['other']), NOW)).status).toBe('closed');
  });

  it('only calls another posting closed when its page is gone; a loading page proves nothing', async () => {
    const other = { id: 'x1', atsType: 'workable', canonicalUrl: 'https://apply.example.com/j/1' };
    expect((await checkPostingStatus(other, client({ 'https://apply.example.com/': { status: 410 } }), NOW)).status).toBe('closed');
    expect((await checkPostingStatus(other, client({ 'https://apply.example.com/': { status: 200 } }), NOW)).status).toBe('unknown');
  });

  it('never blocks an application on network trouble, and skips the request when the closing date has passed', async () => {
    expect((await checkPostingStatus(gh, client({ 'https://': new Error('ECONNRESET') }), NOW)).status).toBe('unknown');
    const offline = client({});
    const expired = await checkPostingStatus({ ...gh, expiresAt: '2026-11-30T00:00:00.000Z' }, offline, NOW);
    expect(expired.status).toBe('closed');
    expect(offline.fetch).not.toHaveBeenCalled();
  });
});

describe('large Greenhouse boards', () => {
  it('lists a board of thousands of jobs without descriptions, a small one with them', async () => {
    // Regression for 2026-12-02: with descriptions SpaceX's board was 37 MB (34 s) and timed out.
    const urls: string[] = [];
    const recording = { fetch: vi.fn(async (url: string) => { urls.push(url); return { status: 200, text: async () => '{"jobs":[]}', json: async () => ({ jobs: [] }), headers: new Headers(), fromCache: false }; }) } as never;
    for await (const _ of new GreenhouseAdapter().search({ limit: 5 }, { httpClient: recording, companySlug: 'bigco', expectedJobs: 2938 })) void _;
    for await (const _ of new GreenhouseAdapter().search({ limit: 5 }, { httpClient: recording, companySlug: 'smallco', expectedJobs: 40 })) void _;
    expect(urls).toEqual(['https://boards-api.greenhouse.io/v1/boards/bigco/jobs', 'https://boards-api.greenhouse.io/v1/boards/smallco/jobs?content=true']);
  });
});

describe('Lever boards hosted in the EU', () => {
  const posting = {
    id: '0a1b2c3d-aaaa-bbbb-cccc-444455556666',
    text: 'Frontend Engineer',
    hostedUrl: 'https://jobs.eu.lever.co/eucompany/0a1b2c3d-aaaa-bbbb-cccc-444455556666',
    applyUrl: 'https://jobs.eu.lever.co/eucompany/0a1b2c3d-aaaa-bbbb-cccc-444455556666/apply',
    categories: { location: 'Remote' },
    workplaceType: 'remote',
    createdAt: Date.parse('2026-11-25T00:00:00Z'),
  };

  it('reads the board from the EU servers when the US API does not know it', async () => {
    const { LeverAdapter } = await import('../src/adapters/lever.js');
    const http = client({
      'https://api.lever.co/v0/postings/eucompany': { status: 404, body: { ok: false, error: 'Document not found' } },
      'https://api.eu.lever.co/v0/postings/eucompany': { status: 200, body: [posting] },
    });
    const jobs = [];
    for await (const j of new LeverAdapter().search({ titles: ['Frontend Engineer'], limit: 10 } as never, { httpClient: http, companySlug: 'eucompany' })) jobs.push(j);
    expect(jobs.map((j) => j.url)).toEqual([posting.hostedUrl]);
  });

  it('checks an EU posting on the EU servers instead of calling it closed', async () => {
    const http = client({
      'https://api.eu.lever.co/v0/postings/eucompany/0a1b2c3d-aaaa-bbbb-cccc-444455556666': { status: 200, body: posting },
    });
    const job = { id: 'lever_eucompany_0a1b2c3d-aaaa-bbbb-cccc-444455556666', atsType: 'lever', canonicalUrl: posting.hostedUrl };
    expect((await checkPostingStatus(job, http, NOW)).status).toBe('open');
  });
});
