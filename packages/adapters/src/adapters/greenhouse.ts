import { matchesSearchTitleAndLocation, type JobPosting, type JobStub, type RemoteType, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';

interface GreenhouseJobRaw {
  id: number;
  title: string;
  updated_at?: string;
  /** When the posting first went live; `updated_at` changes whenever the employer edits it. */
  first_published?: string | null;
  application_deadline?: string | null;
  absolute_url: string;
  location?: {
    name?: string;
  };
  content?: string;
  departments?: Array<{ name: string }>;
  offices?: Array<{ name: string; location?: string }>;
}

/** Boards with more openings than this are listed without job descriptions. */
export const LARGE_BOARD_JOBS = 800;

export class GreenhouseAdapter implements SourceAdapter {
  public readonly id = 'greenhouse';
  public readonly name = 'Greenhouse Job Board';
  public readonly homepage = 'https://boards.greenhouse.io';
  public readonly mode = 'auto-apply';
  public readonly termsReviewed = {
    date: '2026-01-01',
    notes: 'Greenhouse public boards API v1 is explicitly provided for public syndication and job listings.',
  };
  public readonly rateLimit = {
    requestsPerMinute: 60,
    concurrency: 2,
  };
  public readonly needsBrowser = false;
  public readonly applyAdapter = 'greenhouse';

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const companySlug = query.company || ctx.companySlug;
    if (!companySlug) {
      ctx.logger?.warn('GreenhouseAdapter: companySlug is required for search');
      return;
    }

    // With descriptions, a board of ~3,000 jobs is ~37 MB (34 s; 15 s limit); the list alone is
    // ~3 MB (5 s). Very large boards are listed without them; the search then fetches the
    // descriptions of the matching jobs only.
    const withContent = !(ctx.expectedJobs && ctx.expectedJobs > LARGE_BOARD_JOBS);
    const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(companySlug)}/jobs${withContent ? '?content=true' : ''}`;
    
    try {
      const res = await ctx.httpClient.fetch(url, {
        rateLimitPerMinute: this.rateLimit.requestsPerMinute,
        concurrency: this.rateLimit.concurrency,
        signal: ctx.abortSignal,
      });

      const data = await res.json<{ jobs: GreenhouseJobRaw[] }>();
      if (!data?.jobs || !Array.isArray(data.jobs)) return;

      const remoteOnly = query.remoteOnly ?? false;

      let count = 0;
      const limit = query.limit ?? 50;

      for (const job of data.jobs) {
        if (count >= limit) break;

        const title = job.title || '';
        const locName = job.location?.name || '';
        const isRemote =
          locName.toLowerCase().includes('remote') ||
          locName.toLowerCase().includes('anywhere') ||
          title.toLowerCase().includes('(remote)') ||
          title.toLowerCase().includes('[remote]');

        if (remoteOnly && !isRemote) continue;

        const remoteType: RemoteType = isRemote
          ? 'remote'
          : locName.toLowerCase().includes('hybrid')
            ? 'hybrid'
            : 'on-site';

        if (!matchesSearchTitleAndLocation(query, title, locName, remoteType)) continue;

        const stub: JobStub = {
          id: `gh_${companySlug}_${job.id}`,
          sourceId: this.id,
          url: greenhouseApplyUrl(companySlug, job.id, job.absolute_url),
          title,
          company: companySlug,
          location: locName || undefined,
          remoteType,
          // `updated_at` is bumped by edits (one board showed the same date on every job), so it
          // would make old postings look new; it is only used when no publish date is given.
          postedAt: job.first_published || job.updated_at,
          atsType: 'greenhouse',
          extra: {
            rawId: job.id,
            companySlug,
            expiresAt: job.application_deadline || undefined,
            cachedContent: job.content,
            // The posting as the employer shows it ("View posting"); `url` is the form to fill.
            sourceUrl: job.absolute_url,
          },
        };

        count++;
        yield stub;
      }
    } catch (err) {
      ctx.logger?.error(`GreenhouseAdapter search error for ${companySlug}:`, err);
      throw err;
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    const companySlug = (stub.extra?.companySlug as string) || stub.company;
    const rawId = (stub.extra?.rawId as number) || stub.id.split('_').pop();
    let rawContent = stub.extra?.cachedContent as string | undefined;

    if (!rawContent) {
      const detailUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(companySlug)}/jobs/${rawId}`;
      const res = await ctx.httpClient.fetch(detailUrl, {
        rateLimitPerMinute: this.rateLimit.requestsPerMinute,
        signal: ctx.abortSignal,
      });
      const data = await res.json<GreenhouseJobRaw>();
      rawContent = data.content || '';
    }

    // Decode HTML entities if needed and convert to markdown
    const decodedHtml = (rawContent || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");

    const descriptionMarkdown = htmlToMarkdown(decodedHtml);

    const hashes = computeJobHashes({
      url: stub.url,
      company: stub.company,
      title: stub.title,
      location: stub.location,
      descriptionMarkdown,
    });

    return {
      id: stub.id,
      sourceId: this.id,
      sourceName: this.name,
      canonicalUrl: (stub.extra?.sourceUrl as string | undefined) || hashes.canonicalUrl,
      applyUrl: stub.url,
      title: stub.title,
      company: stub.company,
      location: stub.location,
      remoteType: stub.remoteType ?? 'on-site',
      employmentType: 'full-time',
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      expiresAt: (stub.extra?.expiresAt as string | undefined) || undefined,
      atsType: 'greenhouse',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}

/**
 * The application form to open for a Greenhouse posting. Many employers embed their Greenhouse
 * board on their own site, so `absolute_url` points at e.g. `example.com/jobs/?gh_jid=123`, where
 * the form lives in an iframe that the filler cannot reach (2 of 8 boards in the 2026-11-30
 * directory form check). Greenhouse serves the same form on its own page at `embed/job_app`.
 */
export function greenhouseApplyUrl(companySlug: string, jobId: number | string, absoluteUrl?: string): string {
  try {
    const host = absoluteUrl ? new URL(absoluteUrl).hostname.toLowerCase() : '';
    if (/(^|\.)greenhouse\.io$/.test(host)) return absoluteUrl as string;
  } catch {
    // not a URL: fall through to the hosted form
  }
  return `https://job-boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(companySlug)}&token=${encodeURIComponent(String(jobId))}`;
}
