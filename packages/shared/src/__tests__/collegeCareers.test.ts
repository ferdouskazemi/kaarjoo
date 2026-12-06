import { describe, expect, it } from 'vitest';
import { CollegeCareers, READABLE_CAREER_SYSTEMS } from '../academic/collegeCareers.js';

// Made-up lines in the pass's format: id, system, job page, extra.
const TSV = [
  'c1\tworkday\thttps://exu.wd1.myworkdayjobs.com/ExU\texu.wd1.myworkdayjobs.com|exu|ExU',
  'c2\tworkday\thttps://exu.wd1.myworkdayjobs.com/ExU\texu.wd1.myworkdayjobs.com|exu|ExU', // a second campus on the same site
  'c3\toracle\thttps://exc-abc.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1\texc-abc.fa.ocs.oraclecloud.com|CX_1',
  'c4\tpeopleadmin\thttps://jobs.example.edu/postings/search\t',
  'c5\town\thttps://www.example-college.edu/employment\t',
  'c6\town\tnot-a-url\t',
].join('\n');

describe('college job pages from the pass', () => {
  const careers = CollegeCareers.fromTsv(TSV);
  it('reads each line, with the Workday and Oracle site details', () => {
    expect(careers.pages).toHaveLength(5); // the line without an address is left out
    expect(careers.forCollege('c1')).toMatchObject({ system: 'workday', workday: { host: 'exu.wd1.myworkdayjobs.com', tenant: 'exu', site: 'ExU' } });
    expect(careers.forCollege('c3')?.oracle).toEqual({ host: 'exc-abc.fa.ocs.oraclecloud.com', site: 'CX_1' });
    expect(careers.forCollege('c5')).toMatchObject({ system: 'own', url: 'https://www.example-college.edu/employment' });
  });

  it('lists each readable site once, and tells readable systems from the others', () => {
    expect(careers.workdaySites().map((p) => p.collegeId)).toEqual(['c1']);
    expect(careers.oracleSites().map((p) => p.collegeId)).toEqual(['c3']);
    expect(READABLE_CAREER_SYSTEMS.has('workday') && READABLE_CAREER_SYSTEMS.has('oracle')).toBe(true);
    expect(READABLE_CAREER_SYSTEMS.has('peopleadmin')).toBe(false);
  });
});
