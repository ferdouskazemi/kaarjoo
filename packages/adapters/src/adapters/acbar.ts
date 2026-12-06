import { decodeEntities, matchesSearchTitleAndLocation, type EmploymentType, type JobPosting, type JobStub, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';

const LIST_URL = 'https://www.acbar.org/en/jobs';
/** ACBAR lists 20 jobs a page, newest first (2026-12-06: 191 jobs on 10 pages). */
const MAX_PAGES = 10;

export interface AcbarJobParsed {
  id: string;
  title: string;
  organization: string;
  location: string;
  employment?: string;
  closingDate?: string;
  url: string;
}

const text = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/**
 * The job cards of one page of ACBAR's job list (`/en/jobs`, the layout since late 2026; the old
 * `/jobs` table now answers with the home page, so the previous reader found nothing).
 */
export function parseAcbarJobList(html: string): AcbarJobParsed[] {
  const jobs: AcbarJobParsed[] = [];
  const cards = html.split(/<div class="job-card">/).slice(1);
  for (const card of cards) {
    const link = /<a href="(https:\/\/www\.acbar\.org\/[a-z]{2}\/jobs\/details\/(\d+)\/[^"]*)"[^>]*class="job-card__title"[^>]*>([\s\S]*?)<\/a>/.exec(card);
    if (!link) continue;
    const company = /<div class="job-card__company[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(card)?.[1] ?? '';
    // "REHA Organization <span class="job-dot">•</span> <span class="job-pill">Full Time </span>"
    const organization = text(company.split(/<span class="job-dot">/)[0]);
    const employment = /<span class="job-pill">([^<]*)<\/span>/.exec(company)?.[1]?.trim();
    const place = /fa-map-marker[^>]*><\/i>([^<]*)<\/span>/.exec(card)?.[1];
    const closing = /fa-calendar[^>]*><\/i>([^<]*)<\/span>/.exec(card)?.[1];
    const city = place ? text(place) : '';
    jobs.push({
      id: link[2],
      url: link[1],
      title: text(link[3]),
      organization: organization || 'NGO in Afghanistan',
      // Every ACBAR job is in Afghanistan; the card names only the province or city.
      location: city ? (/afghanistan/i.test(city) ? city : `${city}, Afghanistan`) : 'Afghanistan',
      employment: employment || undefined,
      closingDate: closing ? text(closing) || undefined : undefined,
    });
  }
  return jobs;
}

export function acbarEmploymentType(label: string | undefined): EmploymentType | undefined {
  const l = (label ?? '').toLowerCase();
  if (/part[\s-]?time/.test(l)) return 'part-time';
  if (/full[\s-]?time/.test(l)) return 'full-time';
  if (/consult|contract/.test(l)) return 'contract';
  if (/intern/.test(l)) return 'internship';
  if (/temporar|short[\s-]?term/.test(l)) return 'temporary';
  return undefined;
}

/** A job page's sections ("Job Summary", "Job Requirements", "Submission Guideline", ...) as Markdown. */
export function parseAcbarJobDetail(html: string): string {
  const parts: string[] = [];
  const re = /<h2 class="acbar-jd__card-title">([\s\S]*?)<\/h2>[\s\S]*?<div class="acbar-jd__rich acbar-rich-content">([\s\S]*?)<\/article>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const heading = text(m[1]);
    const body = htmlToMarkdown(m[2]).trim();
    if (body) parts.push(`## ${heading}\n\n${body}`);
  }
  return parts.join('\n\n');
}

export class AcbarAdapter implements SourceAdapter {
  public readonly id = 'acbar';
  public readonly name = 'ACBAR Afghanistan NGO Jobs';
  public readonly homepage = 'https://www.acbar.org';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-12-06',
    notes: 'robots.txt allows all paths. The public job list at /en/jobs (20 a page) and its job pages are read; applying happens on ACBAR or the employer\'s site.',
  };
  public readonly rateLimit = {
    requestsPerMinute: 30,
    concurrency: 1,
  };
  public readonly needsBrowser = false;
  /** Up to ten list pages at the polite rate (2 s apart). */
  public readonly searchTimeoutMs = 45_000;

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 50;
    let count = 0;
    const seen = new Set<string>();
    for (let page = 1; page <= MAX_PAGES && count < limit; page++) {
      if (ctx.abortSignal?.aborted) return;
      let html: string;
      try {
        const res = await ctx.httpClient.fetch(page === 1 ? LIST_URL : `${LIST_URL}?page=${page}`, {
          rateLimitPerMinute: this.rateLimit.requestsPerMinute,
          concurrency: this.rateLimit.concurrency,
          signal: ctx.abortSignal,
        });
        if (res.status >= 400) throw new Error(`ACBAR answered ${res.status} for page ${page}`);
        html = await res.text();
      } catch (err) {
        // The first page failing means the source failed; a later page only shortens the list.
        if (page === 1) ctx.logger?.error('AcbarAdapter search error:', err);
        return;
      }
      const items = parseAcbarJobList(html);
      if (items.length === 0) {
        if (page === 1) ctx.logger?.error('AcbarAdapter search error:', new Error('no job cards on the job list (the page layout may have changed)'));
        return;
      }
      // A page with nothing new (a site that ignores ?page=) ends the list.
      if (items.every((item) => seen.has(item.id))) return;
      for (const item of items) {
        if (count >= limit) break;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        if (!matchesSearchTitleAndLocation(query, item.title, item.location, 'on-site')) continue;
        count++;
        yield {
          id: `acbar_${item.id}`,
          sourceId: this.id,
          url: item.url,
          title: item.title,
          company: item.organization,
          location: item.location,
          remoteType: 'on-site',
          postedAt: undefined,
          atsType: 'acbar',
          extra: {
            rawId: item.id,
            closingDate: item.closingDate,
            employment: item.employment,
          },
        };
      }
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    let descriptionMarkdown = `${stub.title} at ${stub.company} (${stub.location})`;
    try {
      const res = await ctx.httpClient.fetch(stub.url, {
        rateLimitPerMinute: this.rateLimit.requestsPerMinute,
        concurrency: this.rateLimit.concurrency,
        signal: ctx.abortSignal,
      });
      const detail = parseAcbarJobDetail(await res.text());
      if (detail) descriptionMarkdown = detail;
    } catch (err) {
      ctx.logger?.warn(`AcbarAdapter fetchDetail error for ${stub.id}:`, err);
    }

    const hashes = computeJobHashes({
      url: stub.url,
      company: stub.company,
      title: stub.title,
      location: stub.location,
      descriptionMarkdown,
    });
    const extra = (stub.extra ?? {}) as { employment?: string; closingDate?: string };

    return {
      id: stub.id,
      sourceId: this.id,
      sourceName: this.name,
      canonicalUrl: hashes.canonicalUrl,
      applyUrl: stub.url,
      title: stub.title,
      company: stub.company,
      location: stub.location,
      remoteType: 'on-site',
      employmentType: acbarEmploymentType(extra.employment) ?? 'full-time',
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      expiresAt: extra.closingDate && /^\d{4}-\d{2}-\d{2}$/.test(extra.closingDate) ? `${extra.closingDate}T23:59:59Z` : undefined,
      atsType: 'acbar',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
