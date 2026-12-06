import { load } from 'cheerio';
import { disciplinesInText, type JobPosting, type JobStub, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { matchesAcademicTarget, targetDisciplineIds, usLocationOk } from './academicCommon.js';

/**
 * HigherEdJobs, the largest US higher-education job board, read only through the public RSS feeds
 * it lists for RSS readers (one per faculty category: `/rss/categoryFeed.cfm?catID=101` is every
 * current chemistry faculty posting, 136 on 2026-12-05). Its terms let job seekers view and use
 * listings for their own job search and robots.txt allows `/rss/`; its web pages sit behind bot
 * detection, so the app never opens them: the feed item is all it reads, and the person opens the
 * posting in the browser (owner, 2026-12-05: "use every resource, the whole of America").
 */

/** The faculty categories on the feed list (`/rss/`, read 2026-12-05): feed id and name. */
export const HIGHEREDJOBS_FACULTY_FEEDS: ReadonlyArray<readonly [number, string]> = [
  [50, 'Agricultural Economics and Agribusiness'], [51, 'Animal Science'], [52, 'Entomology'], [54, 'Environmental Science, Ecology, and Forestry'],
  [140, 'Agricultural Extension'], [53, 'Food Science'], [123, 'Horticulture and Landscape Architecture'], [49, 'Plant and Soil Science'],
  [57, 'Veterinary Medicine'], [58, 'Other Agriculture Faculty'], [45, 'Accounting'], [256, 'Business Administration'], [285, 'Business Analytics'],
  [228, 'Business Law'], [255, 'Entrepreneurship'], [44, 'Finance'], [183, 'Hospitality and Tourism'], [203, 'Human Resources'],
  [144, 'Information Systems and Technology'], [229, 'International Business'], [46, 'Management'], [47, 'Marketing and Sales'], [286, 'Real Estate'],
  [48, 'Other Business Faculty'], [130, 'Broadcast Journalism'], [132, 'Journalism'], [152, 'Media and Communication Studies'],
  [129, 'Public Relations and Advertising'], [131, 'Radio, Television, and Film'], [128, 'Speech and Public Speaking'], [133, 'Other Communications Faculty'],
  [59, 'Adult and Workforce Education Instructors'], [62, 'Counselor Education'], [63, 'Curriculum and Instruction'], [64, 'Educational Administration and Leadership'],
  [226, 'Educational Psychology'], [68, 'Higher Education'], [69, 'Instructional Technology and Design'], [166, 'Reading and Literacy'], [227, 'School Psychology'],
  [72, 'Special Education'], [184, 'Teacher Education'], [73, 'Teacher Education - Early Childhood'], [67, 'Teacher Education - Elementary'],
  [180, 'Teacher Education - Middle School'], [71, 'Teacher Education - Secondary Education'], [75, 'Other Education Faculty'], [110, 'Aerospace Engineering'],
  [111, 'Agricultural Engineering'], [113, 'Biological and Biomedical Engineering'], [114, 'Chemical Engineering'], [115, 'Civil and Environmental Engineering'],
  [116, 'Computer Engineering'], [117, 'Electrical Engineering'], [146, 'Industrial and Manufacturing Engineering'], [118, 'Mechanical Engineering'],
  [120, 'Other Engineering Faculty'], [121, 'Architecture'], [126, 'Art'], [122, 'Art History'], [260, 'Dance'], [230, 'Digital Arts'],
  [197, 'Fashion and Textile Design'], [155, 'Graphic Design'], [201, 'Industrial Design'], [167, 'Interior Design'], [124, 'Music'], [196, 'Photography'],
  [125, 'Theatre'], [127, 'Other Fine and Applied Arts Faculty'], [262, 'Athletic Training'], [287, 'Biostatistics'], [151, 'Communication Sciences and Disorders'],
  [193, 'Health Education and Promotion'], [259, 'Health Information Technology'], [200, 'Healthcare Administration'], [288, 'Human Anatomy and Physiology'],
  [105, 'Kinesiology, Exercise Science, and Phys Ed'], [289, 'Neuroscience'], [136, 'Nursing'], [185, 'Nutrition and Dietetics'], [153, 'Occupational Therapy'],
  [263, 'Physical Therapy'], [221, 'Public and Environmental Health'], [208, 'Recreation and Leisure Studies'], [264, 'Sport Management'],
  [138, 'Other Health Sciences Faculty'], [134, 'Law and Legal Studies'], [77, 'American Studies'], [78, 'Anthropology'], [156, 'Criminal Justice'],
  [81, 'Economics'], [82, 'English and Literature'], [83, 'English as a Second Language'], [76, 'Ethnic and Multicultural Studies'], [139, 'History'],
  [199, 'Human Development and Family Studies'], [204, 'Humanities'], [88, 'Linguistics'], [89, 'Philosophy'], [90, 'Political Science'], [91, 'Psychology'],
  [209, 'Public Administration and Policy'], [92, 'Religious Studies and Theology'], [222, 'Security Studies'], [261, 'Sign Language'], [169, 'Social Work'],
  [93, 'Sociology'], [202, 'Urban Studies and Planning'], [96, "Women's and Gender Studies"], [157, 'World Languages and Literatures'],
  [97, 'Other Liberal Arts Faculty'], [265, 'Chiropractic'], [181, 'Dentistry'], [137, 'Medical Research'], [154, 'Pharmacy and Pharmacology'],
  [223, 'Physician Assistants'], [135, 'Physicians'], [210, 'Other Medicine Faculty'], [98, 'Astronomy and Astrophysics'],
  [99, 'Biochemistry and Molecular Biology'], [100, 'Biology'], [101, 'Chemistry'], [102, 'Computer Science'], [290, 'Data Science'], [103, 'Geography'],
  [170, 'Geology, Earth Sciences, and Oceanography'], [182, 'Library and Information Science'], [104, 'Mathematics'], [106, 'Physics'], [107, 'Statistics'],
  [108, 'Other Science Faculty'], [190, 'Automotive Tech and Heavy Equipment'], [187, 'Aviation'], [292, 'CDL and Driver Education'],
  [189, 'Construction and Building Trades'], [224, 'Cosmetology'], [188, 'Culinary Arts'], [266, 'Dental Hygienists and Assistants'],
  [168, 'Diagnostic Imaging and Radiography'], [195, 'Electronics and Electrical Trades'], [198, 'Fire Science'], [225, 'Massage Therapy'],
  [257, 'Medical Assistants'], [258, 'Medical Billing and Coding'], [192, 'Paramedics and EMTs'], [267, 'Respiratory Care'], [268, 'Surgical Technology'],
  [191, 'Telecommunications'], [291, 'Welding'], [74, 'Other Technical and Career Faculty'],
];

/** The feeds for the disciplines a search asks for: a category whose name names one of them, most specific first. */
export function higherEdJobsFeedsFor(targets: Set<string>, max = 3): number[] {
  if (targets.size === 0) return [];
  const scored: Array<{ id: number; exact: boolean }> = [];
  for (const [id, name] of HIGHEREDJOBS_FACULTY_FEEDS) {
    const named = disciplinesInText(name).map((d) => d.discipline.id);
    if (!named.some((d) => targets.has(d))) continue;
    // "Chemistry" before "Biochemistry and Molecular Biology" for a chemistry search.
    scored.push({ id, exact: named.length === 1 && targets.has(named[0]) });
  }
  return scored.sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, max).map((s) => s.id);
}

export interface HigherEdJobsItem {
  title: string;
  employer: string;
  location?: string;
  link: string;
  pubDate?: string;
}

/** Items of a category feed: the description is "Employer (City, ST)". */
export function parseHigherEdJobsRss(xml: string): HigherEdJobsItem[] {
  const $ = load(xml, { xmlMode: true });
  const out: HigherEdJobsItem[] = [];
  $('item').each((_, el) => {
    const node = $(el);
    const title = node.find('title').first().text().trim();
    const link = node.find('link').first().text().trim();
    if (!title || !/^https:\/\/www\.higheredjobs\.com\//i.test(link)) return;
    const desc = node.find('description').first().text().replace(/\s+/g, ' ').trim();
    const m = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(desc);
    out.push({ title, employer: (m ? m[1] : desc).trim(), location: m?.[2].trim(), link, pubDate: node.find('pubDate').first().text().trim() || undefined });
  });
  return out;
}

export class HigherEdJobsAdapter implements SourceAdapter {
  public readonly id = 'higheredjobs';
  public readonly name = 'HigherEdJobs';
  public readonly homepage = 'https://www.higheredjobs.com';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-12-05',
    notes:
      'Public RSS feeds listed for RSS readers (/rss/, allowed by robots.txt); terms let job seekers view and use listings for their own job search. Web pages are behind bot detection, so only the feeds are read and job pages are never fetched.',
  };
  public readonly rateLimit = { requestsPerMinute: 10, concurrency: 1 };
  public readonly needsBrowser = false;

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 40;
    const targets = targetDisciplineIds(query);
    const seen = new Set<string>();
    let count = 0;
    let blocked = 0;
    for (const feed of higherEdJobsFeedsFor(targets)) {
      if (count >= limit) break;
      let xml: string;
      try {
        const res = await ctx.httpClient.fetch(`https://www.higheredjobs.com/rss/categoryFeed.cfm?catID=${feed}`, {
          rateLimitPerMinute: this.rateLimit.requestsPerMinute,
          signal: ctx.abortSignal,
        });
        if (res.status >= 400) continue;
        xml = await res.text();
      } catch (err) {
        ctx.logger?.error(`HigherEdJobs feed ${feed}:`, err);
        continue;
      }
      // A bot check instead of the feed: stop, never work around it.
      if (!/<rss[\s>]/i.test(xml)) {
        blocked++;
        ctx.logger?.warn(`HigherEdJobs feed ${feed} did not return a feed; skipped.`);
        continue;
      }
      for (const item of parseHigherEdJobsRss(xml)) {
        if (count >= limit) break;
        if (seen.has(item.link)) continue;
        seen.add(item.link);
        if (!matchesAcademicTarget(targets, item.title, '', item.employer)) continue;
        if (!usLocationOk(query, item.location, '', item.employer)) continue;
        count++;
        const code = /JobCode=(\d+)/i.exec(item.link)?.[1] ?? encodeURIComponent(item.link);
        yield {
          id: `hej_${code}`,
          sourceId: this.id,
          url: item.link,
          title: item.title,
          company: item.employer,
          location: item.location,
          postedAt: item.pubDate && !Number.isNaN(Date.parse(item.pubDate)) ? new Date(item.pubDate).toISOString() : undefined,
          remoteType: /\bonline|remote\b/i.test(`${item.title} ${item.location ?? ''}`) ? 'remote' : 'on-site',
          atsType: 'higheredjobs',
          extra: { rawDescription: `${item.title}\n\n${item.employer}${item.location ? ` (${item.location})` : ''}` },
        };
      }
    }
    // Said plainly in the search's source list, not shown as a source that simply had no jobs.
    if (blocked > 0 && count === 0) throw new Error('HigherEdJobs answered with a bot check instead of its feed, so it was not read.');
  }

  /** The feed item is the whole posting the app reads: the full ad opens on HigherEdJobs. */
  public async fetchDetail(stub: JobStub): Promise<JobPosting> {
    const descriptionMarkdown = String(stub.extra?.rawDescription ?? `${stub.title}\n\n${stub.company}`);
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
      atsType: 'higheredjobs',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
