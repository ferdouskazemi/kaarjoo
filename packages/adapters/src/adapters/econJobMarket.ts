import type { JobPosting, JobStub, SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { directoryForSearch, FeedCache, targetDisciplineIds, usLocationOk, usStatesIn } from './academicCommon.js';

/**
 * EconJobMarket: academic and research jobs in economics, from its documented public JSON feed
 * (`/data/zz_public/json/Ads`, "Ad-Redisplay" docs: free for personal use and academic research;
 * checked live 2026-12-03). About 1.2 MB, so it is read at most every six hours and only for
 * searches that include economics (ADR 0002).
 */

interface EjmAd {
  adtitle?: string;
  adtext?: string;
  startdate?: string;
  enddate?: string;
  deadline_date?: string;
  department?: string;
  name?: string;
  url?: string;
  logo_url?: string;
  locations?: Array<{ city?: string; state?: string; country_code?: string; country?: string }>;
  position_types?: Array<{ name?: string }>;
  categories?: Array<{ name?: string }>;
}

const FEED = 'https://backend.econjobmarket.org/data/zz_public/json/Ads';
const cache = new FeedCache<EjmAd[]>(6 * 60 * 60 * 1000);

export class EconJobMarketAdapter implements SourceAdapter {
  public readonly id = 'econjobmarket';
  public readonly name = 'EconJobMarket';
  public readonly homepage = 'https://econjobmarket.org';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-12-03',
    notes: 'Documented public JSON feed (Ad-Redisplay); personal use and academic research allowed; robots.txt allows it.',
  };
  public readonly rateLimit = { requestsPerMinute: 6, concurrency: 1 };
  public readonly needsBrowser = false;

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    if (!targetDisciplineIds(query).has('economics')) return;
    const limit = query.limit ?? 30;
    let ads = cache.get(FEED);
    if (!ads) {
      try {
        const res = await ctx.httpClient.fetch(FEED, { rateLimitPerMinute: this.rateLimit.requestsPerMinute, signal: ctx.abortSignal });
        if (res.status >= 400) return;
        const data = await res.json<unknown>();
        ads = Array.isArray(data) ? (data as EjmAd[]) : [];
        cache.set(FEED, ads);
      } catch (err) {
        ctx.logger?.error('EconJobMarket feed error:', err);
        return;
      }
    }
    const usSearch = (query.locations ?? []).some((l) => usStatesIn(l).length > 0 || /\b(united states|usa)\b/i.test(l));
    const now = Date.now();
    const directory = await directoryForSearch(query);
    let count = 0;
    for (const ad of ads) {
      if (count >= limit) break;
      if (!ad.adtitle || !ad.url || !ad.name) continue;
      const end = Date.parse(ad.enddate ?? ad.deadline_date ?? '');
      if (Number.isFinite(end) && end < now) continue;
      const loc = ad.locations?.[0];
      const country = loc?.country_code ?? '';
      if (usSearch && country && country !== 'US') continue;
      const place = [loc?.city, loc?.state, country && country !== 'US' ? country : ''].filter(Boolean).join(', ');
      if (country === 'US' && !usLocationOk(query, place, '', ad.name, directory)) continue;
      const types = (ad.position_types ?? []).map((p) => p.name).filter(Boolean).join(', ');
      count++;
      yield {
        id: `ejm_${/\/positions\/(\d+)/.exec(ad.url)?.[1] ?? encodeURIComponent(ad.url)}`,
        sourceId: this.id,
        url: ad.url,
        title: ad.adtitle.replace(/\s*\/\s*$/, '').trim(),
        company: ad.department ? `${ad.name} (${ad.department})` : ad.name,
        location: place || undefined,
        postedAt: ad.startdate ? new Date(ad.startdate).toISOString() : undefined,
        remoteType: 'on-site',
        atsType: 'econjobmarket',
        extra: {
          rawDescription: `${types ? `<p>Position types: ${types}</p>` : ''}${ad.adtext ?? ''}`,
          deadline: ad.deadline_date,
          companyLogoUrl: ad.logo_url,
        },
      };
    }
  }

  public async fetchDetail(stub: JobStub): Promise<JobPosting> {
    const descriptionMarkdown = htmlToMarkdown(String(stub.extra?.rawDescription ?? ''));
    const hashes = computeJobHashes({ url: stub.url, company: stub.company, title: stub.title, location: stub.location, descriptionMarkdown });
    const deadline = typeof stub.extra?.deadline === 'string' ? Date.parse(stub.extra.deadline) : NaN;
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
      employmentType: 'full-time',
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      expiresAt: Number.isFinite(deadline) ? new Date(deadline).toISOString() : undefined,
      atsType: 'econjobmarket',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
