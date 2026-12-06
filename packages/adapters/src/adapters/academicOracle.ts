import { loadCollegeCareers, loadCollegeDirectory, type JobPosting, type JobStub, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { academicSearchWords, matchesAcademicTarget, targetDisciplineIds } from './academicCommon.js';

/**
 * Universities whose own career site runs on Oracle Recruiting Cloud (found by the one-time
 * college pass, 2026-12-05): read through the same public search the career site's page uses
 * (`/hcmRestApi/resources/latest/recruitingCEJobRequisitions`). These hosts publish no robots.txt
 * rules; nothing is signed in to, and the person applies on the university's own page.
 */

interface OracleRequisition {
  Id?: string;
  Title?: string;
  PostedDate?: string;
  PrimaryLocation?: string;
  ShortDescriptionStr?: string;
  WorkplaceTypeCode?: string;
}
interface OracleSearch {
  items?: Array<{ TotalJobsCount?: number; requisitionList?: OracleRequisition[] }>;
}

/** The public search address of an Oracle career site, newest first. */
export function oracleSearchUrl(host: string, site: string, keyword: string, limit = 50): string {
  const finder = `findReqs;siteNumber=${site},facetsList=NONE,limit=${limit},keyword="${keyword.replace(/"/g, '')}",sortBy=POSTING_DATES_DESC`;
  return `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=${encodeURIComponent(finder)}`;
}

/** The career site and its college ("host/site" in the query's company field). */
async function oracleSite(key: string | undefined): Promise<{ host: string; site: string; name: string; state: string } | undefined> {
  if (!key) return undefined;
  const careers = await loadCollegeCareers().catch(() => null);
  const page = careers?.oracleSites().find((p) => `${p.oracle.host}/${p.oracle.site}` === key);
  if (!page) return undefined;
  const college = (await loadCollegeDirectory().catch(() => null))?.colleges.find((c) => c.id === page.collegeId);
  return { host: page.oracle.host, site: page.oracle.site, name: college?.name ?? page.oracle.host.split('.')[0], state: college?.state ?? '' };
}

export class AcademicOracleAdapter implements SourceAdapter {
  public readonly id = 'academicoracle';
  public readonly name = 'University career sites (Oracle)';
  public readonly homepage = 'https://www.oracle.com/human-capital-management/recruiting/';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-12-05',
    notes: "Each university's public Oracle Recruiting career site, through the search its own page uses; no robots.txt rules on these hosts.",
  };
  public readonly rateLimit = { requestsPerMinute: 12, concurrency: 1 };
  public readonly needsBrowser = false;

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const site = await oracleSite(query.company || ctx.companySlug);
    if (!site) return;
    const targets = targetDisciplineIds(query);
    const limit = query.limit ?? 20;
    const seen = new Set<string>();
    let count = 0;
    for (const word of academicSearchWords(query, 2)) {
      if (count >= limit) break;
      let data: OracleSearch;
      try {
        const res = await ctx.httpClient.fetch(oracleSearchUrl(site.host, site.site, word), {
          headers: { Accept: 'application/json' },
          rateLimitPerMinute: this.rateLimit.requestsPerMinute,
          signal: ctx.abortSignal,
        });
        if (res.status >= 400) continue;
        data = await res.json<OracleSearch>();
      } catch (err) {
        ctx.logger?.error(`Oracle ${site.name}:`, err);
        // A site that asked the app to slow down (429) is not asked again in this search.
        if (err instanceof Error && err.name === 'PoliteRateLimitError') break;
        continue;
      }
      for (const r of data.items?.[0]?.requisitionList ?? []) {
        if (count >= limit || !r.Id || !r.Title || seen.has(r.Id)) continue;
        seen.add(r.Id);
        if (!matchesAcademicTarget(targets, r.Title, r.ShortDescriptionStr ?? '', site.name)) continue;
        count++;
        yield {
          id: `aor_${site.host.split('.')[0]}_${r.Id}`,
          sourceId: this.id,
          url: `https://${site.host}/hcmUI/CandidateExperience/en/sites/${site.site}/job/${r.Id}`,
          title: r.Title,
          company: site.name,
          location: (r.PrimaryLocation ?? '').replace(/,\s*United States$/i, '') || site.state,
          postedAt: r.PostedDate ? new Date(r.PostedDate).toISOString() : undefined,
          remoteType: /remote/i.test(`${r.WorkplaceTypeCode ?? ''} ${r.PrimaryLocation ?? ''}`) ? 'remote' : 'on-site',
          atsType: 'academicoracle',
          extra: { rawDescription: r.ShortDescriptionStr ?? '' },
        };
      }
    }
  }

  /** The search's short description is kept; the full ad opens on the university's page. */
  public async fetchDetail(stub: JobStub): Promise<JobPosting> {
    const descriptionMarkdown = htmlToMarkdown(String(stub.extra?.rawDescription ?? '')) || `${stub.title}\n\n${stub.company}`;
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
      remoteType: stub.remoteType ?? 'on-site',
      employmentType: /\b(adjunct|part[- ]time|hourly)\b/i.test(stub.title) ? 'part-time' : 'full-time',
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      atsType: 'academicoracle',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
