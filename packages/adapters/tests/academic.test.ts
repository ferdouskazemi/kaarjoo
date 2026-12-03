import { describe, expect, it } from 'vitest';
import type { JobStub, SearchQuery } from '@kaarjoo/shared';
import { InsideHigherEdAdapter, parseMadgexRss } from '../src/adapters/madgex.js';
import { AcademicJobsOnlineAdapter, parseAjoRss } from '../src/adapters/academicJobsOnline.js';
import { EconJobMarketAdapter } from '../src/adapters/econJobMarket.js';
import { matchesAcademicTarget, targetDisciplineIds, usLocationOk, usStatesIn, withoutTracking } from '../src/adapters/academicCommon.js';
import type { PoliteHttpClient } from '../src/network/client.js';
import type { AdapterContext } from '../src/types.js';

// Made-up feeds in the formats the boards publish (checked live 2026-12-03).
const MADGEX = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel>
<item>
<title>Example Valley College: Adjunct Instructor - Biology</title>
<description>
$75.00 per hour :

Example Valley College:
The Biological Sciences department seeks part-time faculty to teach general biology and microbiology labs.
California (US)
</description>
<link>https://careers.insidehighered.com/job/111/adjunct-instructor-biology/?TrackID=10&amp;utm_source=rss</link>
<pubDate>Tue, 01 Dec 2026 20:12:00 -0500</pubDate>
</item>
<item>
<title>Example State University: Director of Admissions</title>
<description>
Example State University:
Lead the admissions office.
Texas (US)
</description>
<link>https://careers.insidehighered.com/job/222/director-of-admissions/</link>
<pubDate>Tue, 01 Dec 2026 10:00:00 -0500</pubDate>
</item>
<item>
<title>Example Tech: Lecturer in History</title>
<description>
Example Tech University:
Teach US history surveys.
Ohio (US)
</description>
<link>https://careers.insidehighered.com/job/333/lecturer-in-history/</link>
<pubDate>Mon, 30 Nov 2026 10:00:00 -0500</pubDate>
</item>
</channel></rss>`;

const AJO = `<?xml version="1.0" encoding="UTF-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:ads="https://academicjobsonline.org/ads">
<item rdf:about="https://academicjobsonline.org/ajo/Example/Biology/9001?rss">
<title>Molecular Microbiology</title>
<link>https://academicjobsonline.org/ajo/Example/Biology/9001?rss</link>
<description>The Department of Biology at Example University seeks a postdoctoral researcher in molecular microbiology. Review of applications will begin December 15, 2026.</description>
<dc:creator>Example University, Department of Biology</dc:creator>
<ads:City>Lexington</ads:City>
<ads:State>Kentucky</ads:State>
<ads:Country>US</ads:Country>
<ads:Disciplines>Biology</ads:Disciplines>
<ads:PostDate>Wed, 02 Dec 2026 12:00:00 EST</ads:PostDate>
<ads:Deadline>Tue, 15 Dec 2026 23:59:00 EST</ads:Deadline>
<ads:Apply>https://academicjobsonline.org/ajo/jobs/9001/apply?rss</ads:Apply>
<ads:ID>9001</ads:ID>
<ads:Univ>Example University</ads:Univ>
<ads:Dept>Department of Biology</ads:Dept>
</item>
<item rdf:about="https://academicjobsonline.org/ajo/Example/Physics/9002?rss">
<title>Assistant Professor of Theoretical Physics</title>
<link>https://academicjobsonline.org/ajo/Example/Physics/9002?rss</link>
<description>Tenure-track position in theoretical physics.</description>
<ads:Country>DE</ads:Country>
<ads:Disciplines>Physics</ads:Disciplines>
<ads:ID>9002</ads:ID>
<ads:Univ>Example Universität</ads:Univ>
<ads:Dept>Physics</ads:Dept>
</item>
</rdf:RDF>`;

function client(body: string): PoliteHttpClient {
  return {
    fetch: async () => ({ status: 200, text: async () => body, json: async <T>() => JSON.parse(body) as T, headers: new Headers(), fromCache: false }),
    clearCache: () => {},
  } as unknown as PoliteHttpClient;
}
const ctx = (body: string): AdapterContext => ({ httpClient: client(body) }) as AdapterContext;
async function all(it: AsyncIterable<JobStub>): Promise<JobStub[]> {
  const out: JobStub[] = [];
  for await (const s of it) out.push(s);
  return out;
}
const biologyQuery: SearchQuery = { titles: ['Biology Instructor', 'Microbiology Instructor'], keywords: ['microbiology', 'biology'], limit: 40 };

describe('academic board helpers', () => {
  it('reads the target disciplines, US states and links', () => {
    expect([...targetDisciplineIds(biologyQuery)]).toEqual(['biological_sciences']);
    expect(usStatesIn('Los Angeles, CA')).toEqual(['CA']);
    expect(usStatesIn('Florida (US)')).toEqual(['FL']);
    expect(usLocationOk({ locations: ['Los Angeles, CA'] }, 'Texas (US)')).toBe(false);
    expect(usLocationOk({ locations: ['Los Angeles, CA'] }, 'California (US)')).toBe(true);
    expect(usLocationOk({ locations: ['Kabul, Afghanistan'] }, 'Texas (US)')).toBe(true);
    expect(withoutTracking('https://x.org/job/1/?TrackID=10&utm_source=rss')).toBe('https://x.org/job/1/');
  });

  it('keeps academic roles in the target disciplines only', () => {
    const targets = targetDisciplineIds(biologyQuery);
    expect(matchesAcademicTarget(targets, 'Adjunct Instructor - Biology', '', 'Example Valley College')).toBe(true);
    expect(matchesAcademicTarget(targets, 'Director of Admissions', '', 'Example State University')).toBe(false);
    expect(matchesAcademicTarget(targets, 'Lecturer in History', '', 'Example Tech University')).toBe(false);
  });

  it('lets the title decide the subject before the ad text (live test, 2026-12-03)', () => {
    const bio = targetDisciplineIds(biologyQuery);
    // The ad mentions biology, but the title names another subject.
    expect(matchesAcademicTarget(bio, 'Instructor of Mathematics', 'Students from biology and chemistry take this course.', 'Example Tech University')).toBe(false);
    // No subject in the title: the board's subject field, then the text.
    expect(matchesAcademicTarget(bio, 'Post-Doctoral Fellow', 'Join a microbiology lab.', 'Example University')).toBe(true);
    expect(matchesAcademicTarget(bio, 'Postdoctoral Fellowship', 'History of science seminar.', 'Example University', 'Political Science')).toBe(false);
    // "Art History" names Art, not History.
    const history = targetDisciplineIds({ titles: ['History Instructor'] });
    expect(matchesAcademicTarget(history, 'Assistant Professor of Graphic Design, in Art & Art History', '', 'Example University')).toBe(false);
  });

  it('drops places outside the US for a search in a US state', () => {
    const q = { locations: ['Los Angeles, CA'] };
    expect(usLocationOk(q, 'Benguerir, Morocco (MA)')).toBe(false);
    expect(usLocationOk(q, 'Beijing, CN')).toBe(false);
    expect(usLocationOk(q, 'Florida (US)')).toBe(false);
    expect(usLocationOk(q, 'Gainesville')).toBe(true); // a city alone: the board was asked for the state
    expect(usLocationOk(q, 'Abu Dhabi, United Arab Emirates')).toBe(false);
    expect(parseMadgexRss('<rss><channel><item><title>Example Health Center: Hematology &amp;amp; Oncology Faculty</title><link>https://x.org/job/1/</link></item></channel></rss>')[0].title).toBe(
      'Hematology & Oncology Faculty'
    );
  });
});

describe('Inside Higher Ed (Madgex RSS)', () => {
  it('splits employer, salary, snippet and location', () => {
    const [first] = parseMadgexRss(MADGEX);
    expect(first).toMatchObject({ title: 'Adjunct Instructor - Biology', employer: 'Example Valley College', salary: '$75.00 per hour', location: 'California (US)' });
    expect(first.snippet).toMatch(/part-time faculty/);
  });

  it('takes the employer from the title when the salary line also ends in a colon', () => {
    const [item] = parseMadgexRss(`<rss><channel><item>
<title>Example Southern University: Temporary Faculty Biology</title>
<description>
Commensurate with experience:

Example Southern University:
Teach introductory biology.
Georgia (US)
</description>
<link>https://careers.insidehighered.com/job/444/temporary-faculty-biology/</link>
</item></channel></rss>`);
    expect(item).toMatchObject({ employer: 'Example Southern University', title: 'Temporary Faculty Biology', salary: 'Commensurate with experience', snippet: 'Teach introductory biology.' });
  });

  it('yields only matching academic postings, without tracking parameters', async () => {
    const jobs = await all(new InsideHigherEdAdapter().search(biologyQuery, ctx(MADGEX)));
    expect(jobs.map((j) => j.title)).toEqual(['Adjunct Instructor - Biology']);
    expect(jobs[0]).toMatchObject({ id: 'ihe_111', atsType: 'insidehighered', url: 'https://careers.insidehighered.com/job/111/adjunct-instructor-biology/' });
    // Every job carries a remote type: one without it failed the ranking of a whole search.
    expect(jobs[0].remoteType).toBe('on-site');
  });
});

describe('AcademicJobsOnline (RSS 1.0)', () => {
  it('reads the ads: fields', () => {
    const [item] = parseAjoRss(AJO);
    expect(item).toMatchObject({ id: '9001', university: 'Example University', department: 'Department of Biology', state: 'Kentucky', country: 'US', disciplines: 'Biology' });
    expect(item.link).toBe('https://academicjobsonline.org/ajo/Example/Biology/9001');
    expect(item.applyUrl).toBe('https://academicjobsonline.org/ajo/jobs/9001/apply');
    expect(item.deadline?.startsWith('2026-12-')).toBe(true);
  });

  it('keeps a postdoc whose title names only the subject, and leaves other subjects out', async () => {
    const jobs = await all(new AcademicJobsOnlineAdapter().search(biologyQuery, ctx(AJO)));
    expect(jobs.map((j) => j.title)).toEqual(['Molecular Microbiology']);
    expect(jobs[0]).toMatchObject({ company: 'Example University (Department of Biology)', location: 'Lexington, Kentucky', remoteType: 'on-site' });
  });
});

describe('EconJobMarket (JSON)', () => {
  const ads = JSON.stringify([
    { adtitle: 'Assistant Professor of Economics /', adtext: '<p>Teach and research.</p>', startdate: '2026-11-20', enddate: '2099-01-01', department: 'Economics', name: 'Example University', url: 'https://econjobmarket.org/positions/1', locations: [{ city: 'Austin', state: 'TX', country_code: 'US' }], position_types: [{ name: 'Assistant Professor' }] },
    { adtitle: 'Old ad', startdate: '2020-01-01', enddate: '2020-02-01', name: 'Old University', url: 'https://econjobmarket.org/positions/2' },
  ]);

  it('reads economics searches only, and drops ads that have ended', async () => {
    expect(await all(new EconJobMarketAdapter().search(biologyQuery, ctx(ads)))).toHaveLength(0);
    const jobs = await all(new EconJobMarketAdapter().search({ titles: ['Economics Instructor'], limit: 10 }, ctx(ads)));
    expect(jobs.map((j) => j.title)).toEqual(['Assistant Professor of Economics']);
    expect(jobs[0]).toMatchObject({ id: 'ejm_1', location: 'Austin, TX' });
  });
});

describe('city-only postings placed by the college directory (ADR 0002, Phase 5B)', () => {
  it('keeps a city-only posting in the searched state and drops one in another state', async () => {
    const { loadCollegeDirectory } = await import('@kaarjoo/shared');
    const dir = await loadCollegeDirectory();
    const florida = { locations: ['Gainesville, FL'] } as never;
    const georgia = { locations: ['Atlanta, GA'] } as never;
    expect(usLocationOk(florida, 'Gainesville', '', 'University of Florida', dir)).toBe(true);
    expect(usLocationOk(georgia, 'Gainesville', '', 'University of Florida', dir)).toBe(false);
    // An employer the directory does not know is kept, as before.
    expect(usLocationOk(georgia, 'Gainesville', '', 'Example Unknown Institute', dir)).toBe(true);
    // A place that names its state decides on its own.
    expect(usLocationOk(georgia, 'Gainesville, GA', '', 'University of Florida', dir)).toBe(true);
    // "Miami University" in Oxford is Ohio's: not a California posting.
    expect(usLocationOk({ locations: ['San Jose, CA'] } as never, 'Oxford', '', 'Miami University', dir)).toBe(false);
  });
});
