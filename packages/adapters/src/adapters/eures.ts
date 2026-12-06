import type { JobPosting, JobStub, SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { queryTitleTerms } from './remoteQuery.js';

/**
 * EURES, the European Commission's public employment service: every occupation (health, public
 * sector, trades, admin ...) across the EU/EEA, published by the national employment services.
 * Its public search API answers without a key; europa.eu/robots.txt does not cover /eures/api/.
 * Checked live on 2026-12-02 (69,495 "nurse" postings).
 */

interface EuresJobRaw {
  id?: string;
  title?: string;
  description?: string;
  creationDate?: string | number;
  locationMap?: Record<string, string[]>;
  employer?: { name?: string | null; website?: string | null } | null;
  translations?: Record<string, { title?: string; description?: string }>;
}

const API = 'https://europa.eu/eures/api/jv-searchengine/public/jv-search/search';
const MAX_SEARCHES = 2;

const COUNTRY_NAMES: Record<string, string> = {
  AT: 'Austria', BE: 'Belgium', BG: 'Bulgaria', HR: 'Croatia', CY: 'Cyprus', CZ: 'Czechia', DK: 'Denmark', EE: 'Estonia',
  FI: 'Finland', FR: 'France', DE: 'Germany', GR: 'Greece', HU: 'Hungary', IE: 'Ireland', IT: 'Italy', LV: 'Latvia',
  LT: 'Lithuania', LU: 'Luxembourg', MT: 'Malta', NL: 'Netherlands', PL: 'Poland', PT: 'Portugal', RO: 'Romania',
  SK: 'Slovakia', SI: 'Slovenia', ES: 'Spain', SE: 'Sweden', NO: 'Norway', IS: 'Iceland', LI: 'Liechtenstein', CH: 'Switzerland',
};

/** Country, capital or Persian name -> EURES country code. */
const LOCATION_CODES: Array<[RegExp, string]> = [
  ...Object.entries(COUNTRY_NAMES).map(([code, name]) => [new RegExp(`\\b${name}\\b`, 'i'), code] as [RegExp, string]),
  [/\b(czech republic)\b/i, 'CZ'],
  [/\b(holland)\b/i, 'NL'],
  [/\b(vienna|wien)\b/i, 'AT'], [/\b(brussels|antwerp)\b/i, 'BE'], [/\b(copenhagen)\b/i, 'DK'], [/\b(helsinki)\b/i, 'FI'],
  [/\b(paris|lyon|marseille)\b/i, 'FR'], [/\b(berlin|munich|münchen|hamburg|frankfurt|cologne|köln)\b/i, 'DE'],
  [/\b(athens)\b/i, 'GR'], [/\b(dublin|cork)\b/i, 'IE'], [/\b(rome|milan|milano)\b/i, 'IT'], [/\b(amsterdam|rotterdam|utrecht|the hague)\b/i, 'NL'],
  [/\b(warsaw|krakow|kraków)\b/i, 'PL'], [/\b(lisbon|porto)\b/i, 'PT'], [/\b(madrid|barcelona|valencia)\b/i, 'ES'],
  [/\b(stockholm|gothenburg)\b/i, 'SE'], [/\b(oslo)\b/i, 'NO'], [/\b(zurich|zürich|geneva|bern)\b/i, 'CH'],
  [/آلمان/, 'DE'], [/فرانسه/, 'FR'], [/هلند/, 'NL'], [/سوئد|سویدن/, 'SE'], [/ایتالیا/, 'IT'], [/اسپانیا/, 'ES'], [/اتریش/, 'AT'],
  [/بلژیک/, 'BE'], [/دنمارک/, 'DK'], [/فنلاند/, 'FI'], [/ناروی|نروژ/, 'NO'], [/سویس|سوئیس/, 'CH'], [/ایرلند/, 'IE'], [/پرتگال|پرتغال/, 'PT'],
  [/یونان/, 'GR'], [/پولند|لهستان/, 'PL'],
];

/** EURES country codes for a search's locations; ["ALL"] for "Europe"/"EU"; [] when none is European. */
export function euCountryCodes(locations: string[]): string[] {
  const codes = new Set<string>();
  for (const loc of locations) {
    if (/\b(europe|european union|eu|eea)\b|اروپا/i.test(loc)) return ['ALL'];
    for (const [rx, code] of LOCATION_CODES) if (rx.test(loc)) codes.add(code);
  }
  return Array.from(codes);
}

export class EuresAdapter implements SourceAdapter {
  public readonly id = 'eures';
  public readonly name = 'EURES (European public employment service)';
  public readonly homepage = 'https://europa.eu/eures';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-12-02',
    notes:
      "Public, keyless search API behind the EURES portal (POST /eures/api/jv-searchengine/public/jv-search/search); " +
      'europa.eu/robots.txt does not disallow it. Postings come from the national public employment services; ' +
      'Kaarjoo links each one to its EURES page and applies through it.',
  };
  public readonly rateLimit = { requestsPerMinute: 10, concurrency: 1 };
  public readonly needsBrowser = false;

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 30;
    // The engine passes country codes as locations; plain place names work too.
    const codes = (query.locations ?? []).every((l) => /^[A-Z]{2,3}$/.test(l)) ? query.locations ?? [] : euCountryCodes(query.locations ?? []);
    if (codes.length === 0) return;
    const terms = queryTitleTerms(query).slice(0, MAX_SEARCHES);
    if (terms.length === 0) return;
    const seen = new Set<string>();
    let count = 0;
    for (const term of terms) {
      if (count >= limit || ctx.abortSignal?.aborted) break;
      let jobs: EuresJobRaw[] = [];
      try {
        const res = await ctx.httpClient.fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            resultsPerPage: 50,
            page: 1,
            sortSearch: 'MOST_RECENT',
            keywords: [{ keyword: term, specificSearchCode: 'EVERYWHERE' }],
            publicationPeriod: null,
            occupationUris: [],
            skillUris: [],
            requiredExperienceCodes: [],
            positionScheduleCodes: [],
            sectorCodes: [],
            educationAndQualificationLevelCodes: [],
            positionOfferingCodes: [],
            locationCodes: codes.includes('ALL') ? [] : codes.map((c) => c.toLowerCase()),
            euresFlagCodes: [],
            otherBenefitsCodes: [],
            requiredLanguages: [],
            minNumberPost: null,
            sessionId: 'kaarjoo',
          }),
          rateLimitPerMinute: this.rateLimit.requestsPerMinute,
          concurrency: this.rateLimit.concurrency,
          useCache: false,
          signal: ctx.abortSignal,
        });
        if (res.status !== 200) continue;
        jobs = (await res.json<{ jvs?: EuresJobRaw[] }>()).jvs ?? [];
      } catch (err) {
        ctx.logger?.error('EuresAdapter search error:', err);
        continue;
      }
      for (const item of jobs) {
        if (count >= limit) break;
        if (!item.id || seen.has(item.id)) continue;
        seen.add(item.id);
        const title = (item.translations?.en?.title || item.title || '').trim();
        if (!title) continue;
        const countries = Object.keys(item.locationMap ?? {});
        const location = countries.map((c) => COUNTRY_NAMES[c.toUpperCase()] ?? c).join(', ');
        // EURES searches the whole posting for the keyword, and many titles are in the local
        // language ("Gesundheits- und Krankenpfleger" for "nurse"): its matches are kept and the
        // multilingual ranking model scores them.
        const created = Number(item.creationDate);
        count++;
        yield {
          id: `eures_${item.id}`,
          sourceId: this.id,
          url: `https://europa.eu/eures/portal/jv-se/jv-details/${encodeURIComponent(item.id)}?lang=en`,
          title,
          company: item.employer?.name?.trim() || 'Employer on EURES',
          location: location || undefined,
          remoteType: 'on-site',
          postedAt: Number.isFinite(created) && created > 0 ? new Date(created).toISOString() : undefined,
          atsType: 'eures',
          extra: {
            rawId: item.id,
            cachedDescription: item.translations?.en?.description || item.description,
          },
        };
      }
    }
  }

  public async fetchDetail(stub: JobStub): Promise<JobPosting> {
    const descriptionMarkdown = (stub.extra?.cachedDescription as string | undefined) || stub.title;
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
      remoteType: 'on-site',
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      atsType: 'eures',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
