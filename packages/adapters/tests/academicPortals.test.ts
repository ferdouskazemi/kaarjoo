import { describe, expect, it } from 'vitest';
import type { JobStub } from '@kaarjoo/shared';
import { academicWorkdaySitesFor, CsuCareersAdapter, parseCsuSearch, parseUcRecruitApply, UcRecruitAdapter, workdaySiteAllowed } from '../src/adapters/academicPortals.js';
import type { PoliteHttpClient } from '../src/network/client.js';
import type { AdapterContext } from '../src/types.js';

// Made-up pages in the formats the portals serve (checked live 2026-12-03).
const UC_APPLY = `<table><tbody data-section="COLLEGE OF BIOLOGICAL SCIENCES / MICROBIOLOGY AND MOLECULAR GENETICS">
<tr id="JPF09001" class="linked match"><td class="job-number"><a href="/JPF09001">JPF09001</a></td>
<td class="name"><div class='name'> Lecturer Pool - Microbiology </div></td>
<td class="submission-dates"><div class='close-date'>Applications accepted until Jun 30, 2027</div><div class='open-window'>Open Jul 1, 2026 &ndash; Jun 30, 2027</div></td></tr>
<tr id="JPF09002" class="linked match"><td class="name"><div class='name'> Assistant Professor - Theater Arts </div></td></tr>
</tbody></table>`;

const CSU_SEARCH = `<table><tbody id="search-results-content">
<tr><td><a class="job-link" href="/873/cw/en-us/job/563452/pool-for-parttime-lecturer-in-biology">Pool for Part-time Lecturer in Biology</a></td><td><span class="location">Sonoma</span></td><td class="closing-date">Jun 1, 2027</td></tr>
<tr class="summary"><td colspan="3">Part-time lecturer pool in biology.</td></tr>
<tr><td><a class="job-link" href="/873/cw/en-us/job/563500/director-of-admissions">Director of Admissions</a></td><td><span class="location">Fresno</span></td><td class="closing-date"></td></tr>
<tr class="summary"><td colspan="3">Lead the admissions office.</td></tr>
</tbody></table>`;

function ctx(body: string): AdapterContext {
  const client = {
    fetch: async () => ({ status: 200, text: async () => body, json: async <T>() => JSON.parse(body) as T, headers: new Headers(), fromCache: false }),
    clearCache: () => {},
  } as unknown as PoliteHttpClient;
  return { httpClient: client } as AdapterContext;
}
async function all(it: AsyncIterable<JobStub>): Promise<JobStub[]> {
  const out: JobStub[] = [];
  for await (const s of it) out.push(s);
  return out;
}
const biology = { titles: ['Biology Instructor', 'Microbiology Instructor'], keywords: ['microbiology', 'biology'], locations: ['Los Angeles, CA'], limit: 40 };

describe('UC Recruit', () => {
  it('reads rows with their department, closing and opening dates', () => {
    const rows = parseUcRecruitApply(UC_APPLY);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ jpf: 'JPF09001', title: 'Lecturer Pool - Microbiology', section: 'COLLEGE OF BIOLOGICAL SCIENCES / MICROBIOLOGY AND MOLECULAR GENETICS' });
    expect(rows[0].closes?.startsWith('2027-06-30')).toBe(true);
    expect(rows[0].opens?.startsWith('2026-07-01')).toBe(true);
  });

  it('keeps the target subjects on California searches only', async () => {
    const jobs = await all(new UcRecruitAdapter().search(biology, ctx(UC_APPLY)));
    expect(jobs.length).toBeGreaterThanOrEqual(1);
    expect(jobs[0]).toMatchObject({ title: 'Lecturer Pool - Microbiology', atsType: 'ucrecruit', remoteType: 'on-site' });
    expect(jobs.every((j) => !/Theater/.test(j.title))).toBe(true);
    expect(await all(new UcRecruitAdapter().search({ ...biology, locations: ['Austin, TX'] }, ctx(UC_APPLY)))).toHaveLength(0);
  });
});

describe('CSU Careers (PageUp)', () => {
  it('reads the results table with campus, closing date and summary', () => {
    const rows = parseCsuSearch(CSU_SEARCH);
    expect(rows[0]).toMatchObject({ id: '563452', title: 'Pool for Part-time Lecturer in Biology', campus: 'Sonoma', summary: 'Part-time lecturer pool in biology.' });
    expect(rows[0].link).toBe('https://careers.pageuppeople.com/873/cw/en-us/job/563452/pool-for-parttime-lecturer-in-biology');
  });

  it('yields academic jobs in the target subjects only', async () => {
    const jobs = await all(new CsuCareersAdapter().search(biology, ctx(CSU_SEARCH)));
    expect(jobs.map((j) => [j.title, j.company, j.location])).toEqual([['Pool for Part-time Lecturer in Biology', 'CSU Sonoma', 'Sonoma, CA']]);
  });
});

describe('university Workday sites', () => {
  it('honours the tenant robots.txt per career site', () => {
    const robots = 'User-agent: *\nDisallow: /CornellCareerPage/\nAllow: /StaffJobs/\n\nUser-agent: SomeBot\nDisallow: /';
    expect(workdaySiteAllowed(robots, 'CornellCareerPage')).toBe(false);
    expect(workdaySiteAllowed(robots, 'StaffJobs')).toBe(true);
    expect(workdaySiteAllowed('User-agent: *\nDisallow: /', 'Anything')).toBe(false);
  });

  it('picks the sites in the states the search names', () => {
    expect(academicWorkdaySitesFor({ locations: ['Reno, NV'] }).every((s) => s.state === 'NV')).toBe(true);
    expect(academicWorkdaySitesFor({ locations: [] }).length).toBe(8);
  });
});
