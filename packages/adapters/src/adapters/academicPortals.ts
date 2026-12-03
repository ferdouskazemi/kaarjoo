import { load } from 'cheerio';
import type { AtsType, JobPosting, JobStub, SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import { extractJobPostingJsonLd } from '../extractors/jsonld.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { academicSearchWords, FeedCache, matchesAcademicTarget, targetDisciplineIds, usStatesIn } from './academicCommon.js';

/**
 * University job portals that serve their listings to anonymous visitors and allow reading them
 * (ADR 0002, Phase 5; checked live 2026-12-03): UC Recruit (all ten UC campuses), the CSU
 * system's PageUp board (all 23 campuses) and Workday career sites whose robots.txt allows them.
 * Applying needs an account on each portal, so these are opened in the user's browser.
 */

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** "Mar 26, 2027" as an ISO date, or undefined. */
function usDate(s?: string): string | undefined {
  const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/i.exec(s ?? '');
  return m ? new Date(Date.UTC(Number(m[3]), MONTHS[m[1].toLowerCase()] - 1, Number(m[2]))).toISOString() : undefined;
}

/** Whether a search could want California jobs (a place in California, or no US place at all). */
const wantsCalifornia = (query: SearchQuery) => {
  const states = (query.locations ?? []).flatMap(usStatesIn);
  return states.length === 0 || states.includes('CA');
};

function postingFromStub(stub: JobStub, sourceName: string, atsType: AtsType, descriptionMarkdown: string, extra: { expiresAt?: string; applyUrl?: string } = {}): JobPosting {
  const hashes = computeJobHashes({ url: stub.url, company: stub.company, title: stub.title, location: stub.location, descriptionMarkdown });
  return {
    id: stub.id,
    sourceId: stub.sourceId,
    sourceName,
    canonicalUrl: hashes.canonicalUrl,
    applyUrl: extra.applyUrl ?? stub.url,
    title: stub.title,
    company: stub.company,
    location: stub.location,
    remoteType: stub.remoteType ?? 'on-site',
    employmentType: /\b(lecturer|adjunct|part[- ]time|pool)\b/i.test(stub.title) ? 'part-time' : 'full-time',
    descriptionMarkdown,
    requirements: [],
    postedAt: stub.postedAt,
    expiresAt: extra.expiresAt ?? (typeof stub.extra?.deadline === 'string' ? stub.extra.deadline : undefined),
    atsType,
    contentHash: hashes.urlHash,
    simHash: hashes.simHash,
  };
}

async function descriptionFromPage(ctx: AdapterContext, url: string, rate: number, selectors: string[]): Promise<{ markdown?: string; expiresAt?: string }> {
  const res = await ctx.httpClient.fetch(url, { rateLimitPerMinute: rate, signal: ctx.abortSignal });
  const html = await res.text();
  const ld = extractJobPostingJsonLd(html);
  if (ld?.descriptionMarkdown) return { markdown: ld.descriptionMarkdown, expiresAt: ld.expiresAt };
  const $ = load(html);
  for (const sel of selectors) {
    const part = $(sel).first().html();
    if (part && part.length > 200) return { markdown: htmlToMarkdown(part), expiresAt: ld?.expiresAt };
  }
  return { expiresAt: ld?.expiresAt };
}

// ---------------------------------------------------------------------------------------------
// UC Recruit: every open academic recruitment of a campus on one page (/apply), by department.

export const UC_RECRUIT_CAMPUSES: Array<{ host: string; campus: string; city: string }> = [
  { host: 'aprecruit.berkeley.edu', campus: 'UC Berkeley', city: 'Berkeley, CA' },
  { host: 'recruit.ucdavis.edu', campus: 'UC Davis', city: 'Davis, CA' },
  { host: 'recruit.ap.uci.edu', campus: 'UC Irvine', city: 'Irvine, CA' },
  { host: 'recruit.apo.ucla.edu', campus: 'UCLA', city: 'Los Angeles, CA' },
  { host: 'aprecruit.ucmerced.edu', campus: 'UC Merced', city: 'Merced, CA' },
  { host: 'aprecruit.ucr.edu', campus: 'UC Riverside', city: 'Riverside, CA' },
  { host: 'apol-recruit.ucsd.edu', campus: 'UC San Diego', city: 'San Diego, CA' },
  { host: 'aprecruit.ucsf.edu', campus: 'UC San Francisco', city: 'San Francisco, CA' },
  { host: 'recruit.ap.ucsb.edu', campus: 'UC Santa Barbara', city: 'Santa Barbara, CA' },
  { host: 'recruit.ucsc.edu', campus: 'UC Santa Cruz', city: 'Santa Cruz, CA' },
];

export interface UcRecruitRow {
  jpf: string;
  title: string;
  section: string;
  closes?: string;
  opens?: string;
}

/** The rows of a UC Recruit /apply page (checked live 2026-12-03). */
export function parseUcRecruitApply(html: string): UcRecruitRow[] {
  const $ = load(html);
  const out: UcRecruitRow[] = [];
  $('tbody[data-section]').each((_, body) => {
    const section = $(body).attr('data-section') ?? '';
    $(body)
      .find('tr[id^="JPF"]')
      .each((__, tr) => {
        const row = $(tr);
        const title = row.find('div.name').first().text().replace(/\s+/g, ' ').trim();
        const jpf = row.attr('id') ?? '';
        if (!title || !jpf) return;
        const closeText = row.find('.close-date').text();
        const openText = row.find('.open-window').text();
        out.push({ jpf, title, section, closes: usDate(closeText), opens: usDate(openText) });
      });
  });
  return out;
}

const ucCache = new FeedCache<UcRecruitRow[]>(6 * 60 * 60 * 1000);

export class UcRecruitAdapter implements SourceAdapter {
  public readonly id = 'ucrecruit';
  public readonly name = 'UC Recruit (University of California)';
  public readonly homepage = 'https://www.ucop.edu/academic-personnel-programs/programs-and-initiatives/academic-job-openings/index.html';
  public readonly mode = 'link-only';
  public readonly termsReviewed = { date: '2026-12-03', notes: 'Public /apply listing on every UC campus; robots.txt disallows only /survey/take/.' };
  public readonly rateLimit = { requestsPerMinute: 12, concurrency: 1 };
  public readonly needsBrowser = false;

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    if (!wantsCalifornia(query)) return;
    const limit = query.limit ?? 40;
    const targets = targetDisciplineIds(query);
    let count = 0;
    for (const c of UC_RECRUIT_CAMPUSES) {
      if (count >= limit || ctx.abortSignal?.aborted) break;
      let rows = ucCache.get(c.host);
      if (!rows) {
        try {
          const res = await ctx.httpClient.fetch(`https://${c.host}/apply`, { rateLimitPerMinute: this.rateLimit.requestsPerMinute, signal: ctx.abortSignal });
          rows = res.status < 400 ? parseUcRecruitApply(await res.text()) : [];
          ucCache.set(c.host, rows);
        } catch (err) {
          ctx.logger?.error(`UC Recruit ${c.campus}:`, err);
          continue;
        }
      }
      for (const r of rows) {
        if (count >= limit) break;
        const employer = `University of California, ${c.campus.replace(/^UC\s+/, '')}`;
        // Department names in capitals ("DEPARTMENT OF MICROBIOLOGY") name the subject too.
        if (!matchesAcademicTarget(targets, r.title, '', employer, r.section.toLowerCase())) continue;
        count++;
        yield {
          id: `ucr_${c.host.split('.')[1] ?? c.host}_${r.jpf}`,
          sourceId: this.id,
          url: `https://${c.host}/${r.jpf}`,
          title: r.title,
          company: c.campus,
          location: c.city,
          remoteType: 'on-site',
          postedAt: r.opens,
          atsType: 'ucrecruit',
          extra: { rawDescription: `${r.section}\n\n${r.title}`, deadline: r.closes, department: r.section },
        };
      }
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    let markdown = String(stub.extra?.rawDescription ?? '');
    let expiresAt: string | undefined;
    try {
      const page = await descriptionFromPage(ctx, stub.url, this.rateLimit.requestsPerMinute, ['#description', '.description', 'main']);
      markdown = page.markdown ?? markdown;
      expiresAt = page.expiresAt;
    } catch (err) {
      ctx.logger?.error(`UC Recruit job page ${stub.url}:`, err);
    }
    return postingFromStub(stub, this.name, 'ucrecruit', markdown, { expiresAt });
  }
}

// ---------------------------------------------------------------------------------------------
// CSU: the system's PageUp board (instance 873) with its keyword search (the RSS ignores keywords
// and is 24 MB, so the HTML results page is read instead).

export interface CsuRow {
  id: string;
  title: string;
  link: string;
  campus: string;
  closes?: string;
  summary: string;
}

export function parseCsuSearch(html: string, base = 'https://careers.pageuppeople.com'): CsuRow[] {
  const $ = load(html);
  const out: CsuRow[] = [];
  $('#search-results-content tr').each((_, tr) => {
    const a = $(tr).find('a.job-link').first();
    if (!a.length) return;
    const href = a.attr('href') ?? '';
    const id = /\/job\/(\d+)/.exec(href)?.[1];
    if (!id) return;
    const summary = $(tr).next('tr.summary').text().replace(/\s+/g, ' ').trim();
    out.push({
      id,
      title: a.text().replace(/\s+/g, ' ').trim(),
      link: href.startsWith('http') ? href : `${base}${href}`,
      campus: $(tr).find('.location').text().replace(/\s+/g, ' ').trim(),
      closes: usDate($(tr).find('.closing-date').text()),
      summary,
    });
  });
  return out;
}

export class CsuCareersAdapter implements SourceAdapter {
  public readonly id = 'csucareers';
  public readonly name = 'CSU Careers (California State University)';
  public readonly homepage = 'https://csucareers.calstate.edu';
  public readonly mode = 'link-only';
  public readonly termsReviewed = { date: '2026-12-03', notes: 'PageUp public search; robots.txt blocks only admin/test paths.' };
  public readonly rateLimit = { requestsPerMinute: 12, concurrency: 1 };
  public readonly needsBrowser = false;

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    if (!wantsCalifornia(query)) return;
    const limit = query.limit ?? 40;
    const targets = targetDisciplineIds(query);
    const seen = new Set<string>();
    let count = 0;
    for (const word of academicSearchWords(query, 2)) {
      if (count >= limit) break;
      let rows: CsuRow[];
      try {
        const res = await ctx.httpClient.fetch(`https://careers.pageuppeople.com/873/cw/en-us/search/?search-keyword=${encodeURIComponent(word)}&page-items=20`, {
          rateLimitPerMinute: this.rateLimit.requestsPerMinute,
          signal: ctx.abortSignal,
        });
        rows = res.status < 400 ? parseCsuSearch(await res.text()) : [];
      } catch (err) {
        ctx.logger?.error(`CSU search for ${word}:`, err);
        continue;
      }
      for (const r of rows) {
        if (count >= limit || seen.has(r.id)) continue;
        seen.add(r.id);
        const campus = r.campus ? `CSU ${r.campus}` : 'California State University';
        if (!matchesAcademicTarget(targets, r.title, r.summary, `California State University ${r.campus}`)) continue;
        count++;
        yield {
          id: `csu_${r.id}`,
          sourceId: this.id,
          url: r.link,
          title: r.title,
          company: campus,
          location: r.campus ? `${r.campus}, CA` : 'California',
          remoteType: /\bonline\b/i.test(r.title) ? 'remote' : 'on-site',
          atsType: 'csucareers',
          extra: { rawDescription: r.summary, deadline: r.closes },
        };
      }
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    let markdown = String(stub.extra?.rawDescription ?? '');
    let expiresAt: string | undefined;
    try {
      const page = await descriptionFromPage(ctx, stub.url, this.rateLimit.requestsPerMinute, ['#job-details', '#job-content', '.job-details', '#content']);
      markdown = page.markdown ?? markdown;
      expiresAt = page.expiresAt;
    } catch (err) {
      ctx.logger?.error(`CSU job page ${stub.url}:`, err);
    }
    return postingFromStub(stub, this.name, 'csucareers', markdown, { expiresAt });
  }
}

// ---------------------------------------------------------------------------------------------
// Workday career sites of colleges and universities whose robots.txt allows them (checked
// 2026-12-03). Sites a tenant's robots.txt disallows (Cornell, Yale, UVA, Dallas College, UCF's
// main site) are not listed, and each site is checked again against robots.txt before reading.

export interface AcademicWorkdaySite {
  host: string;
  tenant: string;
  site: string;
  name: string;
  state: string;
}

export const ACADEMIC_WORKDAY_SITES: AcademicWorkdaySite[] = [
  { host: 'gcccd.wd1.myworkdayjobs.com', tenant: 'gcccd', site: 'gcccdcareers', name: 'Grossmont-Cuyamaca Community College District', state: 'CA' },
  { host: 'usc.wd5.myworkdayjobs.com', tenant: 'usc', site: 'ExternalUSCCareers', name: 'University of Southern California', state: 'CA' },
  { host: 'miamioh.wd5.myworkdayjobs.com', tenant: 'miamioh', site: 'miamioh-faculty', name: 'Miami University', state: 'OH' },
  { host: 'osu.wd1.myworkdayjobs.com', tenant: 'osu', site: 'OSUCareers', name: 'The Ohio State University', state: 'OH' },
  { host: 'psu.wd1.myworkdayjobs.com', tenant: 'psu', site: 'PSU_Academic', name: 'Penn State University', state: 'PA' },
  { host: 'isu.wd1.myworkdayjobs.com', tenant: 'isu', site: 'IowaStateJobs', name: 'Iowa State University', state: 'IA' },
  { host: 'uchicago.wd5.myworkdayjobs.com', tenant: 'uchicago', site: 'External', name: 'University of Chicago', state: 'IL' },
  { host: 'tamus.wd1.myworkdayjobs.com', tenant: 'tamus', site: 'TAMU_External', name: 'Texas A&M University', state: 'TX' },
  { host: 'umd.wd1.myworkdayjobs.com', tenant: 'umd', site: 'UMCP', name: 'University of Maryland', state: 'MD' },
  { host: 'wustl.wd1.myworkdayjobs.com', tenant: 'wustl', site: 'External', name: 'Washington University in St. Louis', state: 'MO' },
  { host: 'american.wd1.myworkdayjobs.com', tenant: 'american', site: 'AU', name: 'American University', state: 'DC' },
  { host: 'nshe.wd1.myworkdayjobs.com', tenant: 'nshe', site: 'UNLV-External', name: 'University of Nevada, Las Vegas', state: 'NV' },
  { host: 'nshe.wd1.myworkdayjobs.com', tenant: 'nshe', site: 'UNR-external', name: 'University of Nevada, Reno', state: 'NV' },
  { host: 'nshe.wd1.myworkdayjobs.com', tenant: 'nshe', site: 'CSN-External', name: 'College of Southern Nevada', state: 'NV' },
  { host: 'nshe.wd1.myworkdayjobs.com', tenant: 'nshe', site: 'TMCC-External', name: 'Truckee Meadows Community College', state: 'NV' },
];

/** The sites worth asking for a search: in the states it names, else a spread of all. */
export function academicWorkdaySitesFor(query: SearchQuery, max = 8): AcademicWorkdaySite[] {
  const states = (query.locations ?? []).flatMap(usStatesIn);
  const inState = states.length ? ACADEMIC_WORKDAY_SITES.filter((s) => states.includes(s.state)) : ACADEMIC_WORKDAY_SITES;
  return inState.slice(0, max);
}

const robotsCache = new Map<string, string>();

/** Whether the tenant's robots.txt leaves this career site allowed (Disallow lines name sites). */
export function workdaySiteAllowed(robots: string, site: string): boolean {
  let applies = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.trim();
    const ua = /^user-agent:\s*(.+)$/i.exec(line);
    if (ua) {
      applies = ua[1].trim() === '*';
      continue;
    }
    const dis = /^disallow:\s*(\S+)/i.exec(line);
    if (applies && dis) {
      const path = dis[1].toLowerCase();
      if (path === '/' || path.startsWith(`/${site.toLowerCase()}`) || path.includes(`/${site.toLowerCase()}/`)) return false;
    }
  }
  return true;
}

interface WorkdayList {
  jobPostings?: Array<{ title?: string; externalPath?: string; locationsText?: string; postedOn?: string; timeType?: string }>;
}

export class AcademicWorkdayAdapter implements SourceAdapter {
  public readonly id = 'academicworkday';
  public readonly name = 'University Workday sites';
  public readonly homepage = 'https://www.myworkdayjobs.com';
  public readonly mode = 'link-only';
  public readonly termsReviewed = { date: '2026-12-03', notes: "Public CXS endpoint behind each career site; only sites the tenant's robots.txt allows." };
  public readonly rateLimit = { requestsPerMinute: 10, concurrency: 1 };
  public readonly needsBrowser = false;

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const site = ACADEMIC_WORKDAY_SITES.find((s) => `${s.tenant}/${s.site}` === (query.company || ctx.companySlug));
    if (!site) return;
    let robots = robotsCache.get(site.host);
    if (robots === undefined) {
      try {
        const res = await ctx.httpClient.fetch(`https://${site.host}/robots.txt`, { checkRobots: false, rateLimitPerMinute: this.rateLimit.requestsPerMinute, signal: ctx.abortSignal });
        robots = res.status < 400 ? await res.text() : '';
      } catch {
        robots = '';
      }
      robotsCache.set(site.host, robots);
    }
    if (!workdaySiteAllowed(robots, site.site)) return;
    const targets = targetDisciplineIds(query);
    const limit = query.limit ?? 20;
    let count = 0;
    for (const word of academicSearchWords(query, 1)) {
      let data: WorkdayList;
      try {
        const res = await ctx.httpClient.fetch(`https://${site.host}/wday/cxs/${site.tenant}/${site.site}/jobs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: word }),
          rateLimitPerMinute: this.rateLimit.requestsPerMinute,
          signal: ctx.abortSignal,
        });
        if (res.status >= 400) continue;
        data = await res.json<WorkdayList>();
      } catch (err) {
        ctx.logger?.error(`Workday ${site.name}:`, err);
        continue;
      }
      for (const item of data.jobPostings ?? []) {
        if (count >= limit || !item.title || !item.externalPath) continue;
        if (!matchesAcademicTarget(targets, item.title, '', site.name)) continue;
        count++;
        yield {
          id: `awd_${site.tenant}_${item.externalPath.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          sourceId: this.id,
          url: `https://${site.host}/en-US/${site.site}${item.externalPath}`,
          title: item.title,
          company: site.name,
          location: item.locationsText || site.state,
          remoteType: /remote/i.test(item.locationsText ?? '') ? 'remote' : 'on-site',
          atsType: 'workday',
          extra: { host: site.host, tenant: site.tenant, site: site.site, externalPath: item.externalPath },
        };
      }
    }
  }

  public async fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting> {
    let markdown = '';
    const { host, tenant, site, externalPath } = (stub.extra ?? {}) as Record<string, string>;
    try {
      const res = await ctx.httpClient.fetch(`https://${host}/wday/cxs/${tenant}/${site}${externalPath}`, { rateLimitPerMinute: this.rateLimit.requestsPerMinute, signal: ctx.abortSignal });
      const data = await res.json<{ jobPostingInfo?: { jobDescription?: string; startDate?: string } }>();
      markdown = htmlToMarkdown(data.jobPostingInfo?.jobDescription ?? '');
      if (data.jobPostingInfo?.startDate) stub.postedAt = data.jobPostingInfo.startDate;
    } catch (err) {
      ctx.logger?.error(`Workday job ${stub.url}:`, err);
    }
    return postingFromStub(stub, this.name, 'workday', markdown);
  }
}
