import { load } from 'cheerio';
import { disciplinesInText, type AtsType, type JobPosting, type JobStub, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { directoryForSearch, FeedCache, matchesAcademicTarget, targetDisciplineIds, usLocationOk, usStatesIn } from './academicCommon.js';

/**
 * AcademicJobsOnline and MathJobs (the same software, run by Duke Mathematics; MathJobs is
 * sponsored by the AMS): one RSS 1.0 feed of the latest ~260 postings each, with institution,
 * department, place, disciplines, deadline, the full description and a direct apply link.
 * robots.txt asks for `Crawl-delay: 5` and the feed updates daily, so it is read at most once
 * every six hours and filtered locally (checked live 2026-12-03; ADR 0002).
 */

interface AjoSite {
  id: 'academicjobsonline' | 'mathjobs';
  name: string;
  homepage: string;
  feed: string;
}

export interface AjoItem {
  id: string;
  title: string;
  link: string;
  description: string;
  university: string;
  department: string;
  city?: string;
  state?: string;
  country?: string;
  disciplines: string;
  postedAt?: string;
  deadline?: string;
  applyUrl?: string;
}

const cache = new FeedCache<AjoItem[]>(6 * 60 * 60 * 1000);

const iso = (s?: string) => {
  if (!s) return undefined;
  const t = Date.parse(s.replace(/\s+(EST|EDT|CST|CDT|MST|MDT|PST|PDT)$/, ''));
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
};

/** One AJO/MathJobs RSS 1.0 feed (items with `dc:` and `ads:` fields). */
export function parseAjoRss(xml: string): AjoItem[] {
  const $ = load(xml, { xmlMode: true });
  const out: AjoItem[] = [];
  $('item').each((_, el) => {
    const fields: Record<string, string> = {};
    $(el)
      .children()
      .each((__, child) => {
        const name = ((child as { name?: string }).name ?? '').toLowerCase();
        if (name) fields[name] = $(child).text().trim();
      });
    const link = (fields['link'] ?? '').replace(/\?rss$/, '');
    const title = fields['title'] ?? '';
    if (!title || !link) return;
    out.push({
      id: fields['ads:id'] || link,
      title,
      link,
      description: fields['description'] ?? '',
      university: fields['ads:univ'] || (fields['dc:creator'] ?? '').split(',')[0].trim(),
      department: fields['ads:dept'] ?? '',
      city: fields['ads:city'] || undefined,
      state: fields['ads:state'] || undefined,
      country: fields['ads:country'] || undefined,
      disciplines: fields['ads:disciplines'] ?? '',
      postedAt: iso(fields['ads:postdate']) ?? iso(fields['dc:date']),
      deadline: iso(fields['ads:deadline']),
      applyUrl: (fields['ads:apply'] ?? '').replace(/\?rss$/, '') || undefined,
    });
  });
  return out;
}

class AjoFamilyAdapter implements SourceAdapter {
  public readonly id: AjoSite['id'];
  public readonly name: string;
  public readonly homepage: string;
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-12-03',
    notes: 'Public RSS feed; robots.txt allows /ajo with Crawl-delay 5; no clause against feed readers found.',
  };
  public readonly rateLimit = { requestsPerMinute: 12, concurrency: 1 };
  public readonly needsBrowser = false;

  constructor(private readonly site: AjoSite) {
    this.id = site.id;
    this.name = site.name;
    this.homepage = site.homepage;
  }

  private async items(ctx: AdapterContext): Promise<AjoItem[]> {
    const hit = cache.get(this.site.feed);
    if (hit) return hit;
    const res = await ctx.httpClient.fetch(this.site.feed, { rateLimitPerMinute: this.rateLimit.requestsPerMinute, signal: ctx.abortSignal });
    if (res.status >= 400) return [];
    const items = parseAjoRss(await res.text());
    cache.set(this.site.feed, items);
    return items;
  }

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 40;
    const targets = targetDisciplineIds(query);
    // MathJobs lists mathematics and statistics only: asked only for those subjects.
    if (this.site.id === 'mathjobs' && !targets.has('mathematics') && !targets.has('statistics_data')) return;
    let items: AjoItem[];
    try {
      items = await this.items(ctx);
    } catch (err) {
      ctx.logger?.error(`${this.name} feed error:`, err);
      return;
    }
    // A search for places in the US keeps US postings only; otherwise every country is kept.
    const usSearch = (query.locations ?? []).some((l) => usStatesIn(l).length > 0 || /\b(united states|usa|u\.s\.)\b/i.test(l));
    const directory = await directoryForSearch(query);
    let count = 0;
    for (const item of items) {
      if (count >= limit) break;
      const place = [item.city, item.state].filter(Boolean).join(', ');
      if (usSearch && item.country && item.country !== 'US') continue;
      const employer = [item.university, item.department].filter(Boolean).join(', ');
      if (!matchesAcademicTarget(targets, item.title, item.description, employer, `${item.disciplines} ${item.department}`)) continue;
      if (item.country === 'US' && !usLocationOk(query, place, item.description, item.university, directory)) continue;
      count++;
      yield {
        id: `${this.id}_${item.id}`,
        sourceId: this.id,
        url: item.link,
        title: item.title,
        company: item.department ? `${item.university} (${item.department})` : item.university,
        location: [place, item.country && item.country !== 'US' ? item.country : ''].filter(Boolean).join(', ') || undefined,
        postedAt: item.postedAt,
        remoteType: /\b(online|remote)\b/i.test(item.title) ? 'remote' : 'on-site',
        atsType: this.id as AtsType,
        extra: {
          rawDescription: item.description,
          deadline: item.deadline,
          applyUrl: item.applyUrl,
          disciplines: item.disciplines,
          discipline: disciplinesInText(`${item.title} ${item.disciplines}`)[0]?.discipline.id,
        },
      };
    }
  }

  public async fetchDetail(stub: JobStub): Promise<JobPosting> {
    // The feed already carries the whole description: no page is fetched.
    const descriptionMarkdown = String(stub.extra?.rawDescription ?? '');
    const hashes = computeJobHashes({ url: stub.url, company: stub.company, title: stub.title, location: stub.location, descriptionMarkdown });
    return {
      id: stub.id,
      sourceId: this.id,
      sourceName: this.name,
      canonicalUrl: hashes.canonicalUrl,
      applyUrl: typeof stub.extra?.applyUrl === 'string' ? stub.extra.applyUrl : stub.url,
      title: stub.title,
      company: stub.company,
      location: stub.location,
      remoteType: 'on-site',
      employmentType: /\b(adjunct|part[- ]time|lecturer)\b/i.test(stub.title) ? 'part-time' : 'full-time',
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      expiresAt: typeof stub.extra?.deadline === 'string' ? stub.extra.deadline : undefined,
      atsType: this.id as AtsType,
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}

export class AcademicJobsOnlineAdapter extends AjoFamilyAdapter {
  constructor() {
    super({
      id: 'academicjobsonline',
      name: 'AcademicJobsOnline',
      homepage: 'https://academicjobsonline.org',
      feed: 'https://academicjobsonline.org/ajo?joblist-0-0-0-----rss--',
    });
  }
}

export class MathJobsAdapter extends AjoFamilyAdapter {
  constructor() {
    super({ id: 'mathjobs', name: 'MathJobs.org (AMS)', homepage: 'https://www.mathjobs.org', feed: 'https://www.mathjobs.org/jobs?joblst------rss' });
  }
}
