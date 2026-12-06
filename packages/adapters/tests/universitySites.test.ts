import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CollegeCareers, setCollegeCareersForTests, type JobStub, type SearchQuery } from '@kaarjoo/shared';
import { AcademicOracleAdapter, oracleSearchUrl } from '../src/adapters/academicOracle.js';
import { AcademicWorkdayAdapter, resetWorkdayPace } from '../src/adapters/academicPortals.js';
import { PoliteRateLimitError, type PoliteHttpClient } from '../src/network/client.js';
import type { AdapterContext } from '../src/types.js';

// Universities' own career sites (2026-12-05), with made-up sites and answers; no network.
const chemistry: SearchQuery = { titles: ['Chemistry Instructor'], keywords: ['chemistry'], locations: ['United States'], limit: 20 };

function client(answer: (url: string) => { status: number; body: unknown }, seen: string[] = []): PoliteHttpClient {
  return {
    fetch: async (url: string) => {
      seen.push(url);
      const a = answer(url);
      const text = typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
      return { status: a.status, text: async () => text, json: async () => JSON.parse(text), headers: new Headers(), fromCache: false };
    },
    clearCache: () => {},
  } as unknown as PoliteHttpClient;
}
async function all(it: AsyncIterable<JobStub>): Promise<JobStub[]> {
  const out: JobStub[] = [];
  for await (const s of it) out.push(s);
  return out;
}

beforeEach(() => {
  // A college id from the real list is not needed: the name falls back to the host.
  setCollegeCareersForTests(
    CollegeCareers.fromTsv(
      [
        'x1\toracle\thttps://exu-abc.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1\texu-abc.fa.ocs.oraclecloud.com|CX_1',
        'x2\tworkday\thttps://exu.wd1.myworkdayjobs.com/ExU\texu.wd1.myworkdayjobs.com|exu|ExU',
      ].join('\n')
    )
  );
  resetWorkdayPace();
});
afterEach(() => setCollegeCareersForTests(null));

describe('Oracle Recruiting career sites', () => {
  it('asks the public search with the subject, newest first', () => {
    const url = decodeURIComponent(oracleSearchUrl('exu-abc.fa.ocs.oraclecloud.com', 'CX_1', 'chemistry'));
    expect(url).toContain('/hcmRestApi/resources/latest/recruitingCEJobRequisitions');
    expect(url).toContain('siteNumber=CX_1');
    expect(url).toContain('keyword="chemistry"');
    expect(url).toContain('sortBy=POSTING_DATES_DESC');
  });

  it('keeps the teaching posts in the subject and links each to the university page', async () => {
    const answer = {
      items: [
        {
          TotalJobsCount: 3,
          requisitionList: [
            { Id: '101', Title: 'Assistant Professor of Chemistry', PostedDate: '2026-12-01', PrimaryLocation: 'Example City, OK, United States' },
            { Id: '102', Title: 'Adjunct - Chemistry', PostedDate: '2026-11-28', PrimaryLocation: 'Example City, OK, United States' },
            { Id: '103', Title: 'Chemical Hygiene Officer', PostedDate: '2026-11-20', PrimaryLocation: 'Example City, OK, United States' },
          ],
        },
      ],
    };
    const jobs = await all(new AcademicOracleAdapter().search({ ...chemistry, company: 'exu-abc.fa.ocs.oraclecloud.com/CX_1' }, { httpClient: client(() => ({ status: 200, body: answer })) } as AdapterContext));
    expect(jobs.map((j) => j.title)).toEqual(['Assistant Professor of Chemistry', 'Adjunct - Chemistry']);
    expect(jobs[0]).toMatchObject({ url: 'https://exu-abc.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/101', location: 'Example City, OK', atsType: 'academicoracle' });
  });

  it('asks nothing for a site the pass did not find', async () => {
    const seen: string[] = [];
    expect(await all(new AcademicOracleAdapter().search({ ...chemistry, company: 'other.fa.ocs.oraclecloud.com/CX_1' }, { httpClient: client(() => ({ status: 200, body: {} }), seen) } as AdapterContext))).toEqual([]);
    expect(seen).toEqual([]);
  });
});

describe('Workday career sites found by the pass', () => {
  it('reads a site the pass found, the same way as the listed ones', async () => {
    const jobs = await all(
      new AcademicWorkdayAdapter().search(
        { ...chemistry, company: 'exu/ExU' },
        {
          httpClient: client((url) =>
            url.endsWith('/robots.txt') ? { status: 200, body: 'User-agent: *\nDisallow: /other\n' } : { status: 200, body: { jobPostings: [{ title: 'Lecturer in Chemistry', externalPath: '/job/Example/Lecturer_R1' }] } }
          ),
        } as AdapterContext
      )
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ title: 'Lecturer in Chemistry', url: 'https://exu.wd1.myworkdayjobs.com/en-US/ExU/job/Example/Lecturer_R1' });
  });

  it('stops asking Workday after it answers "429 Too Many Requests"', async () => {
    const seen: string[] = [];
    const tooMany = client(() => ({ status: 429, body: '' }), seen);
    await expect(all(new AcademicWorkdayAdapter().search({ ...chemistry, company: 'exu/ExU' }, { httpClient: tooMany } as AdapterContext))).rejects.toThrow(/429/);
    const asked = seen.length;
    // The next site is not asked at all while Workday is left alone.
    await expect(all(new AcademicWorkdayAdapter().search({ ...chemistry, company: 'osu/OSUCareers' }, { httpClient: tooMany } as AdapterContext))).rejects.toThrow(/slow down/);
    expect(seen.length).toBe(asked);
  });

  it('also stops when the web client reports the 429 as its own error, and asks it not to retry', async () => {
    // The real client answers a 429 by throwing PoliteRateLimitError, not with the status
    // (2026-12-06: every Workday site was still asked after a 429 in the installed app).
    const seen: string[] = [];
    const retries: Array<number | undefined> = [];
    const throwing = {
      fetch: async (url: string, opts?: { maxRetries?: number }) => {
        seen.push(url);
        retries.push(opts?.maxRetries);
        throw new PoliteRateLimitError(new URL(url).hostname, 8);
      },
      clearCache: () => {},
    } as unknown as PoliteHttpClient;
    await expect(all(new AcademicWorkdayAdapter().search({ ...chemistry, company: 'exu/ExU' }, { httpClient: throwing } as AdapterContext))).rejects.toThrow(/slow down/);
    const asked = seen.length;
    expect(asked).toBe(1); // the robots.txt request: nothing after the 429
    expect(retries.every((r) => r === 0)).toBe(true);
    await expect(all(new AcademicWorkdayAdapter().search({ ...chemistry, company: 'osu/OSUCareers' }, { httpClient: throwing } as AdapterContext))).rejects.toThrow(/slow down/);
    expect(seen.length).toBe(asked);
  });
});
