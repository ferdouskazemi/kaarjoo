import { matchesSearchTitleAndLocation, type EmploymentType, type JobPosting, type JobStub, type RemoteType, type SalaryRange, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { remoteSearchTerms } from './remoteQuery.js';

interface HimalayasJobRaw {
  /** Not part of the documented response; kept for older payloads. */
  id?: string | number;
  title: string;
  companyName?: string;
  companySlug?: string;
  /** The employer's logo on Himalayas' image CDN (checked against the live API on 2026-12-02). */
  companyLogo?: string;
  applicationLink?: string;
  guid?: string;
  excerpt?: string;
  description?: string;
  pubDate?: string | number;
  categories?: string[];
  minSalary?: number;
  maxSalary?: number;
  currency?: string;
  salaryCurrency?: string;
  employmentType?: string;
  locationRestrictions?: string[];
  /** Older single-string form. */
  locationRestriction?: string;
}

const API_BASE = 'https://himalayas.app/jobs/api';
/** Distinct searches per discovery run; the search endpoint returns 20 jobs per page. */
const MAX_SEARCHES = 3;

function jobKey(item: HimalayasJobRaw): string {
  if (item.guid) {
    const m = item.guid.match(/\/companies\/([^/]+)\/jobs\/([^/?#]+)/);
    if (m) return `${m[1]}_${m[2]}`;
    return item.guid;
  }
  return String(item.id ?? `${item.companyName}_${item.title}`);
}

function toIsoDate(value: string | number | undefined): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'number') return new Date(value < 1e12 ? value * 1000 : value).toISOString();
  return value;
}

export class HimalayasAdapter implements SourceAdapter {
  public readonly id = 'himalayas';
  public readonly name = 'Himalayas Remote Jobs';
  public readonly homepage = 'https://himalayas.app';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-11-29',
    notes:
      'Free keyless JSON API (https://himalayas.app/api): GET /jobs/api (browse) and GET /jobs/api/search ' +
      '(q, country, worldwide, seniority, employment_type, company, timezone, sort, page). Terms: use ' +
      'applicationLink unchanged for Apply, show Himalayas as the source, do not pass jobs on to other boards. ' +
      'Only page 1 of a search is read because robots.txt disallows "/jobs*&page=".',
  };
  public readonly rateLimit = {
    // Keyless callers share one public allowance; three searches per run stay well inside it.
    requestsPerMinute: 20,
    concurrency: 1,
  };
  public readonly needsBrowser = false;

  /** URLs for one discovery run: a filtered search per term, or the browse feed without terms. */
  public buildSearchUrls(query: SearchQuery): string[] {
    const terms = remoteSearchTerms(query, MAX_SEARCHES);
    if (terms.length === 0) return [`${API_BASE}?limit=20`];
    return terms.map((term) => `${API_BASE}/search?q=${encodeURIComponent(term)}`);
  }

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 50;
    const seen = new Set<string>();
    let count = 0;

    for (const url of this.buildSearchUrls(query)) {
      if (count >= limit || ctx.abortSignal?.aborted) break;
      let jobs: HimalayasJobRaw[] = [];
      try {
        const res = await ctx.httpClient.fetch(url, {
          rateLimitPerMinute: this.rateLimit.requestsPerMinute,
          concurrency: this.rateLimit.concurrency,
          signal: ctx.abortSignal,
        });
        const data = await res.json<{ jobs?: HimalayasJobRaw[] }>();
        jobs = data.jobs || [];
      } catch (err) {
        ctx.logger?.error('HimalayasAdapter search error:', err);
        continue;
      }

      for (const item of jobs) {
        if (count >= limit) break;
        const key = jobKey(item);
        if (seen.has(key)) continue;
        seen.add(key);

        const title = item.title || '';
        const company = item.companyName || 'Unknown';
        const restrictions = item.locationRestrictions?.length
          ? item.locationRestrictions
          : item.locationRestriction
            ? [item.locationRestriction]
            : [];
        const locName = restrictions.length ? `Remote (${restrictions.join(', ')})` : 'Worldwide Remote';

        if (!matchesSearchTitleAndLocation(query, title, locName, 'remote')) {
          continue;
        }

        // Checked against the live API on 2026-11-30: `applicationLink` is Himalayas' own listing
        // (`/companies/<slug>/jobs/<job>?utm_source=api`); no employer URL is published. The terms ask
        // for `applicationLink` to be used unchanged, so it stays the apply target and the review
        // window follows the listing's Apply button. `guid` (the clean listing) backs "View posting".
        const listingUrl =
          item.guid || item.applicationLink || `https://himalayas.app/companies/${encodeURIComponent(item.companySlug || company)}/jobs`;
        const applyUrl = item.applicationLink || listingUrl;

        const stub: JobStub = {
          id: `hml_${key}`,
          sourceId: this.id,
          url: applyUrl,
          title,
          company,
          location: locName,
          remoteType: 'remote',
          postedAt: toIsoDate(item.pubDate),
          atsType: 'himalayas',
          extra: {
            rawId: key,
            sourceUrl: listingUrl,
            cachedDescription: item.description || item.excerpt,
            minSalary: item.minSalary,
            maxSalary: item.maxSalary,
            currency: item.currency || item.salaryCurrency,
            employmentType: item.employmentType,
            companyLogoUrl: item.companyLogo || undefined,
          },
        };

        count++;
        yield stub;
      }
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    const cachedDesc = stub.extra?.cachedDescription as string | undefined;
    const descriptionMarkdown = cachedDesc ? htmlToMarkdown(cachedDesc) : stub.title;

    let salary: SalaryRange | undefined;
    const min = stub.extra?.minSalary as number | undefined;
    const max = stub.extra?.maxSalary as number | undefined;
    if (min || max) {
      salary = {
        min,
        max,
        currency: (stub.extra?.currency as string) || 'USD',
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
      atsType: 'himalayas',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
