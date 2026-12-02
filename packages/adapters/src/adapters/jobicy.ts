import { matchesSearchTitleAndLocation, type EmploymentType, type JobPosting, type JobStub, type SalaryRange, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { remoteSearchKeywords } from './remoteQuery.js';

/** One job of https://jobicy.com/api/jobs (fields checked against the live API on 2026-12-02). */
interface JobicyJobRaw {
  id?: number | string;
  url?: string;
  jobTitle?: string;
  companyName?: string;
  companyLogo?: string;
  jobIndustry?: string[];
  jobType?: string[];
  jobGeo?: string;
  jobLevel?: string;
  jobExcerpt?: string;
  jobDescription?: string;
  pubDate?: string;
  expiryDate?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: string;
}

const API = 'https://jobicy.com/api/jobs';
const MAX_SEARCHES = 2;
/** The feed updates hourly; one answer per search term is kept this long (the terms ask for light use). */
const CACHE_MS = 30 * 60 * 1000;
const cache = new Map<string, { at: number; jobs: JobicyJobRaw[] }>();

export function clearJobicyCache(): void {
  cache.clear();
}

const decode = (v?: string) =>
  (v || '')
    .replace(/&#0?38;|&amp;/g, '&')
    .replace(/&#0?39;|&#8217;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#8211;/g, '-')
    .trim();

export class JobicyAdapter implements SourceAdapter {
  public readonly id = 'jobicy';
  public readonly name = 'Jobicy';
  public readonly homepage = 'https://jobicy.com';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-12-02',
    notes:
      'Free keyless remote-jobs API (https://jobicy.com/api/jobs: count, tag, geo, industry). Its notice asks that ' +
      'Jobicy is credited with a link to the source and that every apply button goes to the job URL in the feed; ' +
      'Kaarjoo shows Jobicy as the source and applies through that URL only. robots.txt does not cover /api/jobs. ' +
      'Answers are cached for 30 minutes per term to keep use light.',
  };
  public readonly rateLimit = {
    requestsPerMinute: 10,
    concurrency: 1,
  };
  public readonly needsBrowser = false;

  public buildSearchUrls(query: SearchQuery): string[] {
    const tags = remoteSearchKeywords(query, MAX_SEARCHES);
    if (tags.length === 0) return [`${API}?count=50`];
    return tags.map((tag) => `${API}?count=50&tag=${encodeURIComponent(tag)}`);
  }

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 50;
    const seen = new Set<string>();
    let count = 0;
    for (const url of this.buildSearchUrls(query)) {
      if (count >= limit || ctx.abortSignal?.aborted) break;
      let jobs: JobicyJobRaw[];
      const hit = cache.get(url);
      if (hit && Date.now() - hit.at < CACHE_MS) {
        jobs = hit.jobs;
      } else {
        try {
          const res = await ctx.httpClient.fetch(url, {
            rateLimitPerMinute: this.rateLimit.requestsPerMinute,
            concurrency: this.rateLimit.concurrency,
            signal: ctx.abortSignal,
          });
          if (res.status !== 200) continue;
          const data = await res.json<{ jobs?: JobicyJobRaw[] }>();
          jobs = Array.isArray(data.jobs) ? data.jobs : [];
          cache.set(url, { at: Date.now(), jobs });
        } catch (err) {
          ctx.logger?.error('JobicyAdapter search error:', err);
          continue;
        }
      }

      for (const item of jobs) {
        if (count >= limit) break;
        const title = decode(item.jobTitle);
        if (!title || !item.url) continue;
        const key = String(item.id ?? item.url);
        if (seen.has(key)) continue;
        seen.add(key);
        const geo = (item.jobGeo || '').trim();
        const location = !geo || /^anywhere$/i.test(geo) ? 'Worldwide Remote' : `Remote (${geo})`;
        if (!matchesSearchTitleAndLocation(query, title, location, 'remote')) continue;

        count++;
        yield {
          id: `jobicy_${key}`,
          sourceId: this.id,
          url: item.url,
          title,
          company: decode(item.companyName) || 'Unknown',
          location,
          remoteType: 'remote',
          postedAt: item.pubDate,
          atsType: 'jobicy',
          extra: {
            rawId: key,
            cachedDescription: item.jobDescription || item.jobExcerpt,
            expiresAt: item.expiryDate,
            companyLogoUrl: item.companyLogo || undefined,
            jobType: item.jobType,
            jobLevel: item.jobLevel,
            salaryMin: item.salaryMin,
            salaryMax: item.salaryMax,
            salaryCurrency: item.salaryCurrency,
            salaryPeriod: item.salaryPeriod,
          },
        };
      }
    }
  }

  public async fetchDetail(stub: JobStub): Promise<JobPosting> {
    const cached = stub.extra?.cachedDescription as string | undefined;
    const descriptionMarkdown = cached ? htmlToMarkdown(cached) : stub.title;
    const min = stub.extra?.salaryMin as number | undefined;
    const max = stub.extra?.salaryMax as number | undefined;
    const periodRaw = String(stub.extra?.salaryPeriod || '').toLowerCase();
    const salary: SalaryRange | undefined =
      min || max
        ? {
            min,
            max,
            currency: (stub.extra?.salaryCurrency as string) || 'USD',
            period: periodRaw.startsWith('hour') ? 'hour' : periodRaw.startsWith('month') ? 'month' : 'year',
          }
        : undefined;
    const types = ((stub.extra?.jobType as string[] | undefined) ?? []).join(' ').toLowerCase();
    const employmentType: EmploymentType | undefined = types.includes('full')
      ? 'full-time'
      : types.includes('part')
        ? 'part-time'
        : types.includes('contract')
          ? 'contract'
          : types.includes('intern')
            ? 'internship'
            : undefined;
    const hashes = computeJobHashes({ url: stub.url, company: stub.company, title: stub.title, location: stub.location, descriptionMarkdown });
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
      salary,
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      expiresAt: stub.extra?.expiresAt as string | undefined,
      atsType: 'jobicy',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
