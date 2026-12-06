import { matchesSearchTitleAndLocation, type EmploymentType, type JobPosting, type JobStub, type RemoteType, type SalaryRange, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { remoteSearchTerms, remotiveCategoryFor } from './remoteQuery.js';

interface RemotiveJobRaw {
  id: number;
  url: string;
  title: string;
  company_name: string;
  company_logo?: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
}

const API_URL = 'https://remotive.com/api/remote-jobs';
/** Remotive asks for at most ~4 fetches a day; its data changes slowly, so reuse responses for 6 hours. */
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const responseCache = new Map<string, { at: number; jobs: RemotiveJobRaw[] }>();

function readCache(url: string): RemotiveJobRaw[] | undefined {
  const hit = responseCache.get(url);
  if (!hit) return undefined;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    responseCache.delete(url);
    return undefined;
  }
  return hit.jobs;
}

/** Test hook: forget cached Remotive responses. */
export function clearRemotiveCache(): void {
  responseCache.clear();
}

export class RemotiveAdapter implements SourceAdapter {
  public readonly id = 'remotive';
  public readonly name = 'Remotive Remote Jobs';
  public readonly homepage = 'https://remotive.com';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-11-29',
    notes:
      'Public API documented at https://github.com/remotive-com/remote-jobs-api: GET /api/remote-jobs with ' +
      'category, company_name, search (title + description, ilike) and limit. Terms: link back to the Remotive ' +
      'URL and name Remotive as the source; max ~4 fetches a day, more than 2 per minute is blocked. NOTE: ' +
      'remotive.com/robots.txt currently disallows /api/*, so the polite client refuses these requests and the ' +
      'adapter yields nothing until that changes.',
  };
  public readonly rateLimit = {
    requestsPerMinute: 2,
    concurrency: 1,
  };
  public readonly needsBrowser = false;

  /**
   * One request per run: the role's category when the family maps to one (the whole category is
   * small enough to filter locally), otherwise a search for the first title.
   */
  public buildSearchUrl(query: SearchQuery): string {
    const category = remotiveCategoryFor(query);
    if (category) return `${API_URL}?category=${encodeURIComponent(category)}`;
    const [term] = remoteSearchTerms(query, 1);
    if (term) return `${API_URL}?search=${encodeURIComponent(term)}&limit=100`;
    return `${API_URL}?limit=50`;
  }

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 50;
    const url = this.buildSearchUrl(query);

    try {
      let jobs = readCache(url);
      if (!jobs) {
        const res = await ctx.httpClient.fetch(url, {
          rateLimitPerMinute: this.rateLimit.requestsPerMinute,
          concurrency: this.rateLimit.concurrency,
          signal: ctx.abortSignal,
        });
        const data = await res.json<{ jobs?: RemotiveJobRaw[] }>();
        jobs = data.jobs || [];
        responseCache.set(url, { at: Date.now(), jobs });
      }

      let count = 0;
      for (const item of jobs) {
        if (count >= limit) break;

        const title = item.title || '';
        const company = item.company_name || 'Unknown';
        const locName = item.candidate_required_location || 'Worldwide Remote';

        if (!matchesSearchTitleAndLocation(query, title, locName, 'remote')) {
          continue;
        }

        const stub: JobStub = {
          id: `remotive_${item.id}`,
          sourceId: this.id,
          url: item.url,
          title,
          company,
          location: locName,
          remoteType: 'remote',
          postedAt: item.publication_date,
          atsType: 'remotive',
          extra: {
            rawId: item.id,
            jobType: item.job_type,
            salaryText: item.salary,
            cachedDescription: item.description,
            companyLogoUrl: item.company_logo || undefined,
          },
        };

        count++;
        yield stub;
      }
    } catch (err) {
      ctx.logger?.error('RemotiveAdapter search error:', err);
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    const cachedDesc = stub.extra?.cachedDescription as string | undefined;
    const descriptionMarkdown = cachedDesc ? htmlToMarkdown(cachedDesc) : stub.title;

    let employmentType: EmploymentType | undefined;
    const rawType = ((stub.extra?.jobType as string) || '').toLowerCase();
    if (rawType.includes('full')) employmentType = 'full-time';
    else if (rawType.includes('part')) employmentType = 'part-time';
    else if (rawType.includes('contract')) employmentType = 'contract';
    else if (rawType.includes('intern')) employmentType = 'internship';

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
      employmentType,
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      atsType: 'remotive',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
