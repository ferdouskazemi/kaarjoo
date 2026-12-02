import { beforeEach, describe, expect, it } from 'vitest';
import { classifyApplyMethod } from '@kaarjoo/shared';
import { JobicyAdapter, HackerNewsAdapter, clearJobicyCache, clearHackerNewsCache, parseHnJobPost, defaultAdapterRegistry } from '../src/adapters/index.js';
import type { PoliteHttpClient } from '../src/network/client.js';

function client(routes: Array<[string, unknown]>): PoliteHttpClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    fetch: async (url: string) => {
      calls.push(url);
      const body = routes.find(([k]) => url.includes(k))?.[1] ?? {};
      const text = JSON.stringify(body);
      return { status: 200, text: async () => text, json: async () => JSON.parse(text), headers: new Headers(), fromCache: false };
    },
  } as never;
}

const collect = async (it: AsyncIterable<unknown>) => {
  const out: any[] = [];
  for await (const x of it) out.push(x);
  return out;
};

describe('Jobicy', () => {
  beforeEach(() => clearJobicyCache());
  const feed = {
    jobs: [
      {
        id: 1,
        url: 'https://jobicy.com/jobs/1-senior-frontend-developer',
        jobTitle: 'Senior Frontend Developer',
        companyName: 'Acme',
        companyLogo: 'https://jobicy.com/data/acme.png',
        jobType: ['Full-Time'],
        jobGeo: 'Anywhere',
        jobDescription: '<p>React and TypeScript.</p>',
        pubDate: '2026-12-01T10:00:00+00:00',
        salaryMin: 90000,
        salaryMax: 120000,
        salaryCurrency: 'USD',
        salaryPeriod: 'yearly',
      },
      { id: 2, url: 'https://jobicy.com/jobs/2-office-manager', jobTitle: 'Office Manager', companyName: 'Beta', jobGeo: 'USA' },
    ],
  };

  it('searches by a keyword tag and keeps the matching remote jobs with their feed logo', async () => {
    const http = client([['jobicy.com/api/jobs', feed]]);
    const jobs = await collect(new JobicyAdapter().search({ titles: ['Frontend Developer'], remoteOnly: true, limit: 20 } as never, { httpClient: http }));
    expect(http.calls[0]).toBe('https://jobicy.com/api/jobs?count=50&tag=frontend');
    expect(jobs.map((j) => [j.title, j.location, j.atsType])).toEqual([['Senior Frontend Developer', 'Worldwide Remote', 'jobicy']]);
    expect(jobs[0].extra.companyLogoUrl).toBe('https://jobicy.com/data/acme.png');
    const detail = await new JobicyAdapter().fetchDetail(jobs[0]);
    expect(detail).toMatchObject({ employmentType: 'full-time', salary: { min: 90000, max: 120000, period: 'year' }, applyUrl: feed.jobs[0].url });
  });

  it('asks again only after its cache time (the feed updates hourly)', async () => {
    const http = client([['jobicy.com/api/jobs', feed]]);
    const q = { titles: ['Frontend Developer'], limit: 20 } as never;
    await collect(new JobicyAdapter().search(q, { httpClient: http }));
    await collect(new JobicyAdapter().search(q, { httpClient: http }));
    expect(http.calls).toHaveLength(1);
  });
});

describe('Hacker News: Who is hiring', () => {
  beforeEach(() => clearHackerNewsCache());

  it("reads an employer's post line", () => {
    const post = parseHnJobPost(
      'Acme Robotics | Senior Frontend Engineer | Remote (US, EU) | Full-time | $150k-$190k<p>We build robots. Apply: <a href="https:&#x2F;&#x2F;boards.greenhouse.io&#x2F;acme&#x2F;jobs&#x2F;1" rel="nofollow">https://boards.greenhouse.io/acme/jobs/1</a>'
    );
    expect(post).toEqual({
      company: 'Acme Robotics',
      title: 'Senior Frontend Engineer',
      location: 'Remote (US, EU)',
      remoteType: 'remote',
      applyUrl: 'https://boards.greenhouse.io/acme/jobs/1',
    });
  });

  it('skips candidates looking for work and posts without the usual shape', () => {
    expect(parseHnJobPost('Location: Berlin | Remote: Yes | Willing to relocate: No<p>React dev')).toBeNull();
    expect(parseHnJobPost('We are hiring lots of people, email me<p>details')).toBeNull();
    expect(parseHnJobPost('Beacon AI | 3 days hybrid in San Carlos, CA<p>Apply on our site')).toBeNull(); // no role named
  });

  it('reads the latest hiring threads, top-level posts only, and links back to each post', async () => {
    const http = client([
      ['search_by_date', { hits: [{ objectID: '200', title: 'Ask HN: Who is hiring? (December 2026)' }, { objectID: '201', title: 'Ask HN: Who wants to be hired? (December 2026)' }, { objectID: '100', title: 'Ask HN: Who is hiring? (November 2026)' }] }],
      [
        'story_200',
        {
          hits: [
            { objectID: '9001', story_id: 200, parent_id: 200, created_at: '2026-12-01T17:00:00Z', comment_text: 'Acme | Frontend Developer | REMOTE | Full-time<p>React. <a href="mailto:jobs@acme.example">mail</a>' },
            { objectID: '9002', story_id: 200, parent_id: 9001, comment_text: 'Beta | Frontend Developer | Remote<p>a reply, not a post' },
            { objectID: '9003', story_id: 200, parent_id: 200, comment_text: 'Gamma | Frontend Engineer | Onsite in Austin, TX<p>No remote.' },
          ],
        },
      ],
      ['story_100', { hits: [] }],
    ]);
    const jobs = await collect(new HackerNewsAdapter().search({ titles: ['Frontend Developer'], remoteOnly: true, limit: 20 } as never, { httpClient: http }));
    expect(jobs.map((j) => [j.company, j.title, j.url])).toEqual([['Acme', 'Frontend Developer', 'https://news.ycombinator.com/item?id=9001']]);
    expect(http.calls.some((u) => u.includes('story_201'))).toBe(false);
    const detail = await new HackerNewsAdapter().fetchDetail(jobs[0]);
    expect(detail.applyUrl).toBe('https://news.ycombinator.com/item?id=9001'); // only an e-mail: apply from the post
  });

  it('is registered, and its posts open the employer form when they link to one', () => {
    expect(defaultAdapterRegistry.get('hackernews')).toBeDefined();
    expect(defaultAdapterRegistry.get('jobicy')).toBeDefined();
    expect(classifyApplyMethod({ atsType: 'hackernews', sourceId: 'hackernews', applyUrl: 'https://boards.greenhouse.io/acme/jobs/1' })).toBe('auto');
    expect(classifyApplyMethod({ atsType: 'hackernews', sourceId: 'hackernews', applyUrl: 'https://acme.example/careers' })).toBe('company_site');
    expect(classifyApplyMethod({ atsType: 'hackernews', sourceId: 'hackernews', applyUrl: 'https://news.ycombinator.com/item?id=9001' })).toBe('manual');
    expect(classifyApplyMethod({ atsType: 'jobicy', sourceId: 'jobicy', applyUrl: 'https://jobicy.com/jobs/1' })).toBe('manual');
  });
});

describe('EURES', () => {
  it('finds EU countries in places, capitals and Persian names, and nothing for remote', async () => {
    const { euCountryCodes } = await import('../src/adapters/eures.js');
    expect(euCountryCodes(['Berlin, Germany'])).toEqual(['DE']);
    expect(euCountryCodes(['Amsterdam', 'Madrid'])).toEqual(['NL', 'ES']);
    expect(euCountryCodes(['آلمان'])).toEqual(['DE']);
    expect(euCountryCodes(['Europe'])).toEqual(['ALL']);
    expect(euCountryCodes(['Remote', 'Kabul'])).toEqual([]);
  });

  it("keeps EURES's keyword matches even when the title is in the local language", async () => {
    const { EuresAdapter } = await import('../src/adapters/eures.js');
    const calls: Array<{ url: string; body: any }> = [];
    const http = {
      fetch: async (url: string, init: { body?: string }) => {
        calls.push({ url, body: JSON.parse(init.body ?? '{}') });
        const text = JSON.stringify({
          jvs: [
            {
              id: 'abc',
              title: 'Gesundheits- und Krankenpfleger (m/w/d)',
              description: 'Pflege im Krankenhaus',
              creationDate: String(Date.parse('2026-12-01T09:00:00Z')),
              locationMap: { DE: ['DE71E'] },
              employer: { name: 'Klinikum Mainz' },
            },
          ],
        });
        return { status: 200, text: async () => text, json: async () => JSON.parse(text), headers: new Headers(), fromCache: false };
      },
    } as never;
    const jobs = await collect(new EuresAdapter().search({ titles: ['Nurse'], locations: ['DE'], limit: 10 } as never, { httpClient: http }));
    expect(calls[0].body.locationCodes).toEqual(['de']);
    expect(calls[0].body.keywords).toEqual([{ keyword: 'Nurse', specificSearchCode: 'EVERYWHERE' }]);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      company: 'Klinikum Mainz',
      location: 'Germany',
      atsType: 'eures',
      url: 'https://europa.eu/eures/portal/jv-se/jv-details/abc?lang=en',
      postedAt: '2026-12-01T09:00:00.000Z',
    });
    expect(classifyApplyMethod({ atsType: 'eures', sourceId: 'eures', applyUrl: jobs[0].url })).toBe('company_site');
  });
});
