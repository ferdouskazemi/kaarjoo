import { describe, expect, it } from 'vitest';
import type { JobStub, SearchQuery } from '@kaarjoo/shared';
import { HigherEdJobsAdapter, higherEdJobsFeedsFor, parseHigherEdJobsRss } from '../src/adapters/higherEdJobs.js';
import { targetDisciplineIds } from '../src/adapters/academicCommon.js';
import type { PoliteHttpClient } from '../src/network/client.js';
import type { AdapterContext } from '../src/types.js';

// Made-up items in the shape of a HigherEdJobs category feed (`/rss/categoryFeed.cfm?catID=101`).
const FEED = `<?xml version="1.0"?><rss version="2.0"><channel><title>HigherEdJobs - Chemistry</title>
<item><title>Assistant Professor of Chemistry</title><description>Example State University (Example City, NY)</description><link>https://www.higheredjobs.com/details.cfm?JobCode=100000001</link><pubDate>Thu, 03 Dec 2026 10:20:09 EST</pubDate></item>
<item><title>Adjunct Faculty - Chemistry</title><description>Example Community College (Grand Example, MI)</description><link>https://www.higheredjobs.com/details.cfm?JobCode=100000002</link><pubDate>Wed, 02 Dec 2026 19:55:02 EST</pubDate></item>
<item><title>Laboratory Scientist I</title><description>Example University (Ames, IA)</description><link>https://www.higheredjobs.com/details.cfm?JobCode=100000003</link><pubDate>Wed, 02 Dec 2026 18:55:06 EST</pubDate></item>
<item><title>Lecturer in Chemistry (Online)</title><description>Example Online College (Remote)</description><link>https://www.higheredjobs.com/details.cfm?JobCode=100000004</link><pubDate>Tue, 01 Dec 2026 09:00:00 EST</pubDate></item>
<item><title>Bad link</title><description>Elsewhere (X, ZZ)</description><link>https://example.com/job/1</link></item>
</channel></rss>`;

function client(body: string, seen: string[] = []): PoliteHttpClient {
  return {
    fetch: async (url: string) => {
      seen.push(url);
      return { status: 200, text: async () => body, json: async () => ({}), headers: new Headers(), fromCache: false };
    },
    clearCache: () => {},
  } as unknown as PoliteHttpClient;
}
async function all(it: AsyncIterable<JobStub>): Promise<JobStub[]> {
  const out: JobStub[] = [];
  for await (const s of it) out.push(s);
  return out;
}
const chemistry: SearchQuery = { titles: ['Chemistry Instructor', 'Chemistry Lecturer'], keywords: ['chemistry'], locations: ['United States'], limit: 40 };

describe('HigherEdJobs (category RSS feeds only)', () => {
  it('picks the category feeds for the disciplines asked for, the exact one first', () => {
    const feeds = higherEdJobsFeedsFor(targetDisciplineIds(chemistry));
    expect(feeds[0]).toBe(101); // "Chemistry"
    expect(higherEdJobsFeedsFor(targetDisciplineIds({ titles: ['Nursing Instructor'], limit: 10 }))).toContain(136);
    expect(higherEdJobsFeedsFor(new Set())).toEqual([]);
  });

  it('reads employer and place from "Employer (City, ST)" and keeps only HigherEdJobs links', () => {
    const items = parseHigherEdJobsRss(FEED);
    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({ title: 'Assistant Professor of Chemistry', employer: 'Example State University', location: 'Example City, NY' });
  });

  it('yields the chemistry faculty posts from the feed and never opens a job page', async () => {
    const urls: string[] = [];
    const adapter = new HigherEdJobsAdapter();
    const ctx = { httpClient: client(FEED, urls) } as AdapterContext;
    const jobs = await all(adapter.search(chemistry, ctx));
    expect(jobs.map((j) => j.title)).toEqual(['Assistant Professor of Chemistry', 'Adjunct Faculty - Chemistry', 'Lecturer in Chemistry (Online)']); // not the lab scientist
    expect(jobs[0]).toMatchObject({ id: 'hej_100000001', company: 'Example State University', location: 'Example City, NY', atsType: 'higheredjobs' });
    expect(jobs[2].remoteType).toBe('remote');
    expect(urls.every((u) => u.startsWith('https://www.higheredjobs.com/rss/categoryFeed.cfm?catID='))).toBe(true);
    const detail = await adapter.fetchDetail(jobs[0]);
    expect(detail.descriptionMarkdown).toContain('Example State University (Example City, NY)');
    expect(urls.every((u) => u.includes('/rss/'))).toBe(true); // still only feeds
  });

  it('stops at a bot check instead of a feed', async () => {
    const challenge = '<html><head><script src="/_Incapsula_Resource?x=1"></script></head><body></body></html>';
    await expect(all(new HigherEdJobsAdapter().search(chemistry, { httpClient: client(challenge) } as AdapterContext))).rejects.toThrow(/bot check/);
  });
});
