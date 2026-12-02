import { describe, expect, it } from 'vitest';
import { RobotsDisallowedError } from '@kaarjoo/adapters';
import { atsJobRef, cleanJobUrl, importJobFromUrl } from '../importUrl.js';

const json = (body: unknown, status = 200) => ({ status, text: async () => JSON.stringify(body), json: async () => body, headers: new Headers(), fromCache: false });

describe('adding a job by its link', () => {
  it('drops tracking parameters and finds the board and posting in ATS links', () => {
    expect(cleanJobUrl('https://jobs.lever.co/acme/abc-123?lever-source=LinkedIn&utm_source=x#apply').toString()).toBe('https://jobs.lever.co/acme/abc-123');
    expect(atsJobRef(new URL('https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=8172510'))).toEqual({ ats: 'greenhouse', slug: 'stripe', jobId: '8172510' });
    expect(atsJobRef(new URL('https://boards.greenhouse.io/acme/jobs/42'))).toEqual({ ats: 'greenhouse', slug: 'acme', jobId: '42' });
    expect(atsJobRef(new URL('https://jobs.eu.lever.co/acme/abc'))).toEqual({ ats: 'lever', slug: 'acme', jobId: 'abc' });
    expect(atsJobRef(new URL('https://jobs.ashbyhq.com/acme/uuid-1'))).toEqual({ ats: 'ashby', slug: 'acme', jobId: 'uuid-1' });
    expect(atsJobRef(new URL('https://acme.example/careers/1'))).toBeNull();
    expect(() => cleanJobUrl('javascript:alert(1)')).toThrow(/IMPORT_BAD_URL/);
  });

  it("reads a Greenhouse posting from the board's public API", async () => {
    const http = {
      fetch: async (url: string) =>
        url.endsWith('/jobs/42')
          ? json({ title: 'Frontend Engineer', location: { name: 'Remote' }, content: '&lt;p&gt;React&lt;/p&gt;', absolute_url: 'https://boards.greenhouse.io/acme/jobs/42', first_published: '2026-11-30T00:00:00Z' })
          : json({ name: 'Acme Inc' }),
      fetchLimited: async () => {
        throw new Error('page should not be read');
      },
    } as never;
    const job = await importJobFromUrl('https://boards.greenhouse.io/acme/jobs/42?gh_src=abc', http);
    expect(job).toMatchObject({ id: 'gh_acme_42', title: 'Frontend Engineer', company: 'Acme Inc', atsType: 'greenhouse', remoteType: 'remote', postedAt: '2026-11-30T00:00:00Z' });
    expect(job.descriptionMarkdown).toContain('React');
  });

  it("reads any other job page from its JobPosting data, even with raw line breaks in it", async () => {
    const html = `<html><script type="application/ld+json">{"@type":"JobPosting","title":"Assistant Editor","description":"<p>Edit videos</p>
<p>Remote</p>","hiringOrganization":{"@type":"Organization","name":"Changing Lives"},"datePosted":"2026-11-11"}</script></html>`;
    const http = {
      fetch: async () => json({}, 404),
      fetchLimited: async (url: string) => ({ status: 200, url, contentType: 'text/html', body: Buffer.from(html), truncated: false }),
    } as never;
    const job = await importJobFromUrl('https://weworkremotely.com/remote-jobs/x', http);
    expect(job).toMatchObject({ title: 'Assistant Editor', company: 'Changing Lives', atsType: 'generic', sourceName: 'Added by link' });
    expect(job.id).toMatch(/^import_/);
  });

  it('says so when a site keeps apps out instead of reading it anyway', async () => {
    const http = {
      fetch: async () => json({}, 404),
      fetchLimited: async (url: string) => {
        throw new RobotsDisallowedError(url);
      },
    } as never;
    await expect(importJobFromUrl('https://www.linkedin.com/jobs/view/1', http)).rejects.toThrow(/IMPORT_BLOCKED/);
  });
});
