import { matchesSearchTitleAndLocation, type EmploymentType, type JobPosting, type JobStub, type RemoteType, type SalaryRange, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { preferEmployerApplyUrl } from './applyUrl.js';

interface RemoteOkJobRaw {
  id?: string | number;
  position?: string;
  company?: string;
  location?: string;
  tags?: string[];
  url?: string;
  apply_url?: string;
  date?: string;
  description?: string;
  salary_min?: number;
  salary_max?: number;
  /** Often empty; `logo` is the older name (checked against the live feed on 2026-12-02). */
  company_logo?: string;
  logo?: string;
}

export class RemoteOKAdapter implements SourceAdapter {
  public readonly id = 'remoteok';
  public readonly name = 'Remote OK';
  public readonly homepage = 'https://remoteok.com';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-11-29',
    notes:
      'Public JSON feed at /api (latest ~100 jobs). Terms in the feed: link back to the Remote OK URL and name ' +
      'Remote OK as the source. No filter parameters are documented, so the feed is read once and filtered ' +
      'locally by title; robots.txt allows "/" for generic agents.',
  };
  public readonly rateLimit = {
    requestsPerMinute: 20,
    concurrency: 1,
  };
  public readonly needsBrowser = false;

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 50;
    const url = 'https://remoteok.com/api';

    try {
      const res = await ctx.httpClient.fetch(url, {
        rateLimitPerMinute: this.rateLimit.requestsPerMinute,
        concurrency: this.rateLimit.concurrency,
        signal: ctx.abortSignal,
      });

      const data = await res.json<RemoteOkJobRaw[]>();
      // First item is legal / metadata notice
      const jobs = Array.isArray(data) ? data.filter(d => d.id && d.position) : [];

      let count = 0;
      for (const item of jobs) {
        if (count >= limit) break;

        const title = item.position || '';
        const company = item.company || 'Unknown';
        const locName = item.location || 'Worldwide Remote';

        if (!matchesSearchTitleAndLocation(query, title, locName, 'remote')) {
          continue;
        }

        // Checked against the live feed on 2026-11-30: `url` and `apply_url` are both the Remote OK
        // listing (`remoteOK.com/remote-jobs/<slug>`). Use `apply_url` only when it leaves Remote OK
        // (the employer's form); otherwise the review window follows the listing's Apply button.
        const listingUrl = item.url || item.apply_url || `https://remoteok.com/remote-jobs/${item.id}`;
        const applyUrl = preferEmployerApplyUrl('remoteok.com', [item.apply_url], listingUrl);

        const stub: JobStub = {
          id: `rok_${item.id}`,
          sourceId: this.id,
          url: applyUrl,
          title,
          company,
          location: locName,
          remoteType: 'remote',
          postedAt: item.date,
          atsType: 'remoteok',
          extra: {
            rawId: item.id,
            sourceUrl: listingUrl,
            cachedDescription: item.description,
            salaryMin: item.salary_min,
            salaryMax: item.salary_max,
            tags: item.tags,
            companyLogoUrl: item.company_logo || item.logo || undefined,
          },
        };

        count++;
        yield stub;
      }
    } catch (err) {
      ctx.logger?.error('RemoteOKAdapter search error:', err);
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    const cachedDesc = stub.extra?.cachedDescription as string | undefined;
    const descriptionMarkdown = cachedDesc ? htmlToMarkdown(cachedDesc) : stub.title;

    let salary: SalaryRange | undefined;
    const min = stub.extra?.salaryMin as number | undefined;
    const max = stub.extra?.salaryMax as number | undefined;
    if (min || max) {
      salary = {
        min,
        max,
        currency: 'USD',
        period: 'year',
      };
    }

    // canonicalUrl is the listing page ("View posting"); applyUrl is what the review window opens.
    const listingUrl = (stub.extra?.sourceUrl as string | undefined) || stub.url;
    const hashes = computeJobHashes({
      url: listingUrl,
      company: stub.company,
      title: stub.title,
      location: stub.location,
      descriptionMarkdown,
    });

    return {
      id: stub.id,
      sourceId: this.id,
      sourceName: this.name,
      canonicalUrl: hashes.canonicalUrl,
      applyUrl: stub.url,
      title: stub.title,
      company: stub.company,
      location: stub.location,
      remoteType: 'remote',
      salary,
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      atsType: 'remoteok',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
