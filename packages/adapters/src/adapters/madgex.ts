import { load } from 'cheerio';
import type { JobPosting, JobStub, SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import { extractJobPostingJsonLd } from '../extractors/jsonld.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { academicSearchWords, directoryForSearch, firstWantedStateName, matchesAcademicTarget, targetDisciplineIds, usLocationOk, withoutTracking } from './academicCommon.js';

/**
 * Higher-education job boards on the Madgex platform, read through the RSS feed each board
 * publishes for job seekers (`/jobsrss/?keywords=...`, 20 per page; checked live 2026-12-03).
 * Only boards whose robots.txt and terms allow a personal job-search tool to read the feed are
 * enabled: Inside Higher Ed (personal use, no redistribution). The Chronicle, Physics Today and
 * Science Careers run the same software but their terms forbid automated access or are unclear,
 * so they are not read (ADR 0002).
 */
export class InsideHigherEdAdapter implements SourceAdapter {
  public readonly id = 'insidehighered';
  public readonly name = 'Inside Higher Ed Careers';
  public readonly homepage = 'https://careers.insidehighered.com';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-12-03',
    notes: 'Public job-seeker RSS feed (/jobsrss/ and /job/ allowed by robots.txt); terms allow personal use, no redistribution.',
  };
  // One request every 3 s at most (no Crawl-delay is set; the research advised 3-5 s).
  public readonly rateLimit = { requestsPerMinute: 20, concurrency: 1 };
  /** Up to nine feed pages, 3 s apart at the polite rate (2026-12-05: 25 s cut a search short). */
  public readonly searchTimeoutMs = 60_000;
  public readonly needsBrowser = false;

  private readonly host = 'https://careers.insidehighered.com';

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 40;
    const targets = targetDisciplineIds(query);
    const words = academicSearchWords(query, 2);
    if (words.length === 0) return;
    // Many listings give a city only, so a search in one state also names the state: the board's
    // keyword search covers the whole ad, its place included.
    const state = firstWantedStateName(query);
    const directory = await directoryForSearch(query);
    const seen = new Set<string>();
    let count = 0;
    for (const [wi, word] of words.entries()) {
      // "history faculty" in the board's relevance order: 18 of 20 results were history teaching
      // jobs, against 0 of 20 for "history" newest first (the word appears in many staff ads).
      // Kaarjoo's own ranking puts the newest first afterwards.
      // The whole country holds many more ads than one state: more pages (20 ads each).
      const pages = state ? (wi === 0 ? 2 : 1) : wi === 0 ? 6 : 3;
      for (let page = 1; page <= pages && count < limit; page++) {
        const keywords = [word, 'faculty', state].filter(Boolean).join(' ');
        const url = `${this.host}/jobsrss/?keywords=${encodeURIComponent(keywords)}&countrycode=US${page > 1 ? `&page=${page}` : ''}`;
        let xml: string;
        try {
          const res = await ctx.httpClient.fetch(url, { rateLimitPerMinute: this.rateLimit.requestsPerMinute, signal: ctx.abortSignal });
          if (res.status >= 400) break;
          xml = await res.text();
        } catch (err) {
          ctx.logger?.error(`Inside Higher Ed feed error for ${word}:`, err);
          break;
        }
        const items = parseMadgexRss(xml);
        if (items.length === 0) break;
        for (const item of items) {
          if (count >= limit) break;
          const link = withoutTracking(item.link);
          if (seen.has(link)) continue;
          seen.add(link);
          if (!matchesAcademicTarget(targets, item.title, item.snippet, item.employer)) continue;
          if (!usLocationOk(query, item.location, item.snippet, item.employer, directory)) continue;
          count++;
          yield {
            id: `ihe_${(/\/job\/(\d+)/.exec(link)?.[1] ?? encodeURIComponent(link))}`,
            sourceId: this.id,
            url: link,
            title: item.title,
            company: item.employer,
            location: item.location,
            postedAt: item.pubDate ? new Date(item.pubDate).toISOString() : undefined,
            // Every job needs a remote type: one without it failed the ranking of a whole search.
            remoteType: /\bonline|remote|distance education\b/i.test(`${item.title} ${item.location ?? ''}`) ? 'remote' : 'on-site',
            atsType: 'insidehighered',
            extra: { rawDescription: [item.salary, item.snippet].filter(Boolean).join('\n\n'), salary: item.salary },
          };
        }
        if (items.length < 20) break;
      }
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    let descriptionMarkdown = htmlToMarkdown(String(stub.extra?.rawDescription ?? ''));
    let expiresAt: string | undefined;
    let applyUrl = stub.url;
    try {
      const res = await ctx.httpClient.fetch(stub.url, { rateLimitPerMinute: this.rateLimit.requestsPerMinute, signal: ctx.abortSignal });
      const ld = extractJobPostingJsonLd(await res.text());
      if (ld?.descriptionMarkdown) descriptionMarkdown = ld.descriptionMarkdown;
      if (ld?.expiresAt) expiresAt = ld.expiresAt;
      const raw = ld?.rawJsonLd as { url?: unknown; applicationURL?: unknown } | undefined;
      const direct = typeof raw?.applicationURL === 'string' ? raw.applicationURL : undefined;
      if (direct && /^https?:\/\//i.test(direct)) applyUrl = direct;
    } catch (err) {
      ctx.logger?.error(`Inside Higher Ed job page error for ${stub.url}:`, err);
    }
    const hashes = computeJobHashes({ url: stub.url, company: stub.company, title: stub.title, location: stub.location, descriptionMarkdown });
    return {
      id: stub.id,
      sourceId: this.id,
      sourceName: this.name,
      canonicalUrl: hashes.canonicalUrl,
      applyUrl,
      title: stub.title,
      company: stub.company,
      location: stub.location,
      remoteType: /\bonline|remote\b/i.test(`${stub.title} ${stub.location ?? ''}`) ? 'remote' : 'on-site',
      employmentType: /\b(adjunct|part[- ]time|hourly)\b/i.test(stub.title) ? 'part-time' : 'full-time',
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      expiresAt,
      atsType: 'insidehighered',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}

export interface MadgexItem {
  title: string;
  employer: string;
  snippet: string;
  location?: string;
  salary?: string;
  link: string;
  pubDate?: string;
}

/**
 * One Madgex RSS feed: the title is "Employer: Job title"; the description has an optional salary
 * line ending in " :", the employer line ending in ":", a short snippet and the location last.
 */
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** "Hematology &amp; Oncology" (escaped twice in some feeds) as "Hematology & Oncology". */
const decode = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, e: string) => ENTITIES[e]).replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));

export function parseMadgexRss(xml: string): MadgexItem[] {
  const $ = load(xml, { xmlMode: true });
  const out: MadgexItem[] = [];
  $('item').each((_, el) => {
    const node = $(el);
    const rawTitle = decode(node.find('title').first().text().trim());
    const link = node.find('link').first().text().trim();
    if (!rawTitle || !link) return;
    const lines = node
      .find('description')
      .first()
      .text()
      .split(/\r?\n/)
      .map((l) => decode(l.trim()))
      .filter(Boolean);
    // The title's "Employer: " prefix names the employer; the description repeats it on a line
    // ending in ":", after an optional salary line that also ends in ":" (live test 2026-12-03:
    // "Commensurate with experience:" was taken for the employer).
    const colon = rawTitle.indexOf(': ');
    const titleEmployer = colon > 0 ? rawTitle.slice(0, colon).trim() : '';
    const title = colon > 0 ? rawTitle.slice(colon + 2).trim() : rawTitle;
    const bare = (l: string) => l.replace(/\s*:$/, '').trim().toLowerCase();
    let employerLine = titleEmployer ? lines.findIndex((l) => /:$/.test(l) && bare(l) === titleEmployer.toLowerCase()) : -1;
    if (employerLine < 0) employerLine = lines.findIndex((l, i) => /:$/.test(l) && !/\s:$/.test(l) && (i > 0 || !titleEmployer));
    const employer = titleEmployer || (employerLine >= 0 ? lines[employerLine].replace(/:$/, '').trim() : '');
    const before = employerLine > 0 ? lines.slice(0, employerLine) : lines[0] && /\s:$/.test(lines[0]) ? [lines[0]] : [];
    const salary = before.length > 0 ? before.join(' ').replace(/\s*:$/, '').trim() : undefined;
    const location = lines.length > 1 ? lines[lines.length - 1] : undefined;
    const snippetLines = lines.slice(employerLine >= 0 ? employerLine + 1 : before.length, location ? -1 : undefined);
    out.push({
      title,
      employer: employer || 'Unknown institution',
      snippet: snippetLines.join(' '),
      location,
      salary,
      link,
      pubDate: node.find('pubDate').first().text().trim() || undefined,
    });
  });
  return out;
}
