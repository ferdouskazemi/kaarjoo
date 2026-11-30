import { matchesSearchTitleAndLocation, type EmploymentType, type JobPosting, type JobStub, type RemoteType, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';

/** One item of the public feed at https://www.workingnomads.com/api/exposed_jobs/ (linked from the site footer). */
interface WorkingNomadsJobRaw {
  url?: string;
  title?: string;
  company_name?: string;
  category_name?: string;
  /** Comma-separated tag list. */
  tags?: string;
  location?: string;
  pub_date?: string;
  description?: string;
}

const FEED_URL = 'https://www.workingnomads.com/api/exposed_jobs/';

function jobIdFromUrl(url: string | undefined, fallback: string): string {
  const m = (url || '').match(/\/job\/go\/(\d+)/) || (url || '').match(/[?&]job=(\d+)/);
  return m ? m[1] : fallback.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80);
}

export class WorkingNomadsAdapter implements SourceAdapter {
  public readonly id = 'workingnomads';
  public readonly name = 'Working Nomads';
  public readonly homepage = 'https://www.workingnomads.com';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-11-29',
    notes:
      'Public JSON feed /api/exposed_jobs/ linked from the site footer; robots.txt allows all. The feed takes no ' +
      'filter parameters and lists the latest curated jobs, so results are filtered locally by title. The internal ' +
      'Elasticsearch endpoint (/jobsapi/) answers 403 to Kaarjoo and is not used.',
  };
  public readonly rateLimit = {
    requestsPerMinute: 10,
    concurrency: 1,
  };
  public readonly needsBrowser = false;

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 50;

    try {
      const res = await ctx.httpClient.fetch(FEED_URL, {
        rateLimitPerMinute: this.rateLimit.requestsPerMinute,
        concurrency: this.rateLimit.concurrency,
        signal: ctx.abortSignal,
      });

      const data = await res.json<WorkingNomadsJobRaw[]>();
      const jobs = Array.isArray(data) ? data : [];

      let count = 0;
      for (const item of jobs) {
        if (count >= limit) break;

        const title = (item.title || '').trim();
        if (!title || !item.url) continue;
        const company = item.company_name || 'Unknown';
        const locName = item.location ? `Remote (${item.location})` : 'Worldwide Remote';

        if (!matchesSearchTitleAndLocation(query, title, locName, 'remote')) {
          continue;
        }

        const rawId = jobIdFromUrl(item.url, `${company}-${title}`);
        const stub: JobStub = {
          id: `wn_${rawId}`,
          sourceId: this.id,
          // `/job/go/<id>/` redirects to the employer's own apply page (checked live 2026-11-30).
          url: item.url,
          title,
          company,
          location: locName,
          remoteType: 'remote',
          postedAt: item.pub_date,
          atsType: 'workingnomads',
          extra: {
            rawId,
            category: item.category_name,
            tags: (item.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
            cachedDescription: item.description,
          },
        };

        count++;
        yield stub;
      }
    } catch (err) {
      ctx.logger?.error('WorkingNomadsAdapter search error:', err);
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    const cachedDesc = stub.extra?.cachedDescription as string | undefined;
    const descriptionMarkdown = cachedDesc ? htmlToMarkdown(cachedDesc) : stub.title;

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
      canonicalUrl: hashes.canonicalUrl,
      applyUrl: stub.url,
      title: stub.title,
      company: stub.company,
      location: stub.location,
      remoteType: 'remote',
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      atsType: 'workingnomads',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
