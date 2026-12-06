import { describe, expect, it } from 'vitest';
import { credentialExpired, credentialLine, holderMatches, mergeCredentials, ownCredentials, parseProfileDocuments } from '../credentials.js';
import { academicJobFit, academicTargets, licenseFits } from '../academic/academicMatch.js';
import { DISCIPLINES } from '../academic/disciplines.js';

// Made-up people and credentials.
describe('credentials', () => {
  it('checks the holder name against the profile', () => {
    expect(holderMatches('Maria Santos', 'Maria Santos, MSN, RN')).toBe(true);
    expect(holderMatches('Jane Smith', 'Jane Rivera')).toBe(false);
    expect(holderMatches('Jane Rivera', 'Dr. Jane Q. Rivera')).toBe(true);
    expect(holderMatches('John Miller', 'Layla Rahimi')).toBe(false);
    expect(holderMatches(undefined, 'Layla Rahimi')).toBeNull();
    expect(holderMatches('نرگس احمدی', 'نرگس احمدی')).toBe(true);
  });

  it('keeps one of each credential and leaves someone else\'s out of matching until confirmed', () => {
    const merged = mergeCredentials(
      [{ id: 'a', kind: 'certificate', name: 'Certified Welding Inspector (CWI)', source: 'resume' }],
      [
        { id: 'b', kind: 'certificate', name: 'Certified Welding Inspector (CWI)', issuer: 'Example Welding Institute', issued: '2019-03', source: 'document', documentId: 'd1' },
        { id: 'c', kind: 'certificate', name: 'OSHA 30-Hour Construction Safety', holder: 'John Miller', source: 'document' },
      ]
    );
    expect(merged.map((c) => [c.name, c.issuer, c.source])).toEqual([
      ['Certified Welding Inspector (CWI)', 'Example Welding Institute', 'document'],
      ['OSHA 30-Hour Construction Safety', undefined, 'document'],
    ]);
    const docs = { credentials: merged, documents: [] };
    expect(ownCredentials(docs, 'Robert Hayes').map((c) => c.name)).toEqual(['Certified Welding Inspector (CWI)']);
    expect(ownCredentials({ ...docs, credentials: merged.map((c) => ({ ...c, confirmed: true })) }, 'Robert Hayes')).toHaveLength(2);
    expect(credentialLine(merged[0])).toBe('Certified Welding Inspector (CWI) (Example Welding Institute, 2019)');
    expect(credentialExpired({ expires: '2020-05' }, new Date('2026-12-03'))).toBe(true);
    expect(credentialExpired({ expires: '2028-03' }, new Date('2026-12-03'))).toBe(false);
    expect(parseProfileDocuments('broken')).toEqual({ credentials: [], documents: [] });
  });

  it('treats a closing note in brackets as the same credential, and keeps the certificate\'s full name', () => {
    const merged = mergeCredentials(
      [
        { id: 'a', kind: 'certificate', name: 'Teaching Online Courses', issuer: 'Example Community College', source: 'resume' },
        { id: 'b', kind: 'certificate', name: 'Certified Welding Inspector (CWI)', source: 'resume' },
      ],
      [
        { id: 'c', kind: 'certificate', name: 'Teaching Online Courses (30 hours)', issued: '2021-06', credentialId: 'TOC-1182', source: 'document', documentId: 'd7' },
        { id: 'd', kind: 'certificate', name: 'Certified Welding Inspector (CWE)', source: 'document' },
      ]
    );
    expect(merged.map((c) => [c.name, c.issued, c.credentialId, c.documentId])).toEqual([
      ['Teaching Online Courses (30 hours)', '2021-06', 'TOC-1182', 'd7'],
      ['Certified Welding Inspector (CWI)', undefined, undefined, undefined],
      ['Certified Welding Inspector (CWE)', undefined, undefined, undefined], // a different abbreviation: another credential
    ]);
  });
});

describe('suggestions from credentials and work', () => {
  const welding = DISCIPLINES.find((d) => d.id === 'welding')!;
  const nursing = DISCIPLINES.find((d) => d.id === 'nursing')!;
  it('counts years of work in a trade with any degree (the Disciplines List rule)', () => {
    const degrees = [{ degree: 'Associate of Science', fieldOfStudy: 'Welding Technology' }];
    const work = [{ title: 'Pipe Welder', startDate: '2013', endDate: '2019' }, { title: 'Welding Inspector', startDate: '2019', isCurrent: true }];
    const t = academicTargets(degrees, work).find((x) => x.discipline === welding)!;
    expect(t.qualification.status).toBe('meets');
    expect(t.qualification.experienceYears).toBeGreaterThanOrEqual(6);
    // Too few years: still needs experience.
    expect(academicTargets(degrees, [{ title: 'Welder', startDate: '2024', isCurrent: true }]).find((x) => x.discipline === welding)?.qualification.status).toBe('experience_needed');
  });

  it('treats a held license as met and a certification as not a license', () => {
    expect(licenseFits(nursing, 'Registered Nurse (RN)')).toBe(true);
    expect(licenseFits(nursing, 'Registered Nurse License')).toBe(true);
    expect(licenseFits(nursing, 'Certified Medical-Surgical Registered Nurse (CMSRN)')).toBe(false);
    const job = { title: 'Nursing Clinical Instructor - Adjunct', company: 'Example Valley College', description: "Master's degree in nursing required; current RN license." };
    const degrees = [{ degree: 'MSN', fieldOfStudy: 'Nursing' }];
    expect(academicJobFit(job, { degrees, licenses: ['Registered Nurse (RN)'] }).gaps.some((g) => g.code === 'license')).toBe(false);
    expect(academicJobFit(job, { degrees }).gaps.some((g) => g.code === 'license')).toBe(true);
  });

  it('expects a doctorate for a university professorship unless the ad accepts a master\'s', () => {
    const ms = { degrees: [{ degree: 'M.S.', fieldOfStudy: 'Biology' }] };
    const gap = (job: { title: string; company: string; description: string }) => academicJobFit(job, ms).gaps.some((g) => g.code === 'degree_level');
    expect(gap({ title: 'Assistant Professor of Biological Sciences', company: 'Example State University', description: 'Tenure-track position.' })).toBe(true);
    expect(gap({ title: 'Assistant Professor, Biology (Tenure Track)', company: 'Example Community College District', description: 'Full-time biology faculty.' })).toBe(false);
    expect(gap({ title: 'Assistant Professor of Biology', company: 'Example State University', description: "Master's degree in biology required; Ph.D. preferred." })).toBe(false);
    expect(gap({ title: 'Postdoctoral Scholar in Microbiology', company: 'Example University', description: 'Research position.' })).toBe(true);
    expect(gap({ title: 'Assistant/Associate Teaching Professor - Biology', company: 'Example State University', description: '' })).toBe(true);
    expect(gap({ title: 'Adjunct Professor of Biology', company: 'Example State University', description: '' })).toBe(false);
  });
});
