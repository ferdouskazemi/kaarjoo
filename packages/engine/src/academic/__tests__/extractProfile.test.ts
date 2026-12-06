import { describe, expect, it } from 'vitest';
import { teachingYears } from '@kaarjoo/shared';
import { academicSections, coursesIn, extractAcademicProfile } from '../extractProfile.js';

// A made-up academic CV (no real person): the layouts academic CVs commonly use.
const CV = `
Layla Haidari, Ph.D.
Kabul, Afghanistan • layla@example.com

EDUCATION
Ph.D. in Microbiology, Example State University, 2019

TEACHING EXPERIENCE
Example Valley College, Adjunct Instructor, Fall 2021 – Present
• Courses: General Microbiology (BIO 210); Microbiology Lab (BIO 210L)
• Introduction to Biology
Example State University | Teaching Assistant | 2015 – 2019
• Taught Cell Biology lab sections to biology majors.

RESEARCH EXPERIENCE
Postdoctoral Scholar, Example Institute, 2019 – 2021
• Studied antibiotic resistance in soil bacteria.

PUBLICATIONS
1. Haidari L, Rahimi A. Antibiotic resistance genes in urban soil. Journal of Example Microbiology.
2021;12(3):45-52. doi:10.1234/jem.2021.045
2. Haidari L, Karimi S. A preprint on biofilms. bioRxiv 2023.
Haidari, L., & Noori, F. (2018). Quorum sensing in pathogens. In: Methods in Microbiology (eds. Smith, J.), pp. 10-20.

PRESENTATIONS
• Poster: Soil resistomes, Annual Meeting of the Example Society for Microbiology, 2022
• Invited talk: Biofilms, Example University, 2020

GRANTS
• Example Foundation Early Career Grant, $25,000, 2020

RESEARCH INTERESTS
Antimicrobial resistance, biofilms; soil microbiology

AWARDS
• Best Poster Award, 2022

PROFESSIONAL MEMBERSHIPS
American Society for Microbiology; Example Society of Biology

REFERENCES
Dr. Sara Ahmadi
Professor of Microbiology, Example State University
sara.ahmadi@example.edu
Prof. Omar Rahimi, PhD
Department Chair, Example Valley College
(555) 123-4567
`;

describe('academic sections of a résumé', () => {
  it('groups lines under academic headings and stops at other headings', () => {
    const s = academicSections(CV);
    expect(s.teaching.join(' ')).not.toMatch(/Postdoctoral Scholar/); // "RESEARCH EXPERIENCE" ends the teaching section
    expect(s.publications.length).toBeGreaterThanOrEqual(4);
    expect(s.references[0]).toBe('Dr. Sara Ahmadi');
  });

  it('reads courses from course lines and teaching sentences', () => {
    expect(coursesIn('• Courses: General Microbiology (BIO 210); Microbiology Lab (BIO 210L)')).toEqual(['General Microbiology (BIO 210)', 'Microbiology Lab (BIO 210L)']);
    expect(coursesIn('Taught Cell Biology lab sections to biology majors.')).toEqual(['Cell Biology lab sections']);
  });
});

describe('extractAcademicProfile', () => {
  const p = extractAcademicProfile(CV, {
    experiences: [{ id: 'e1', title: 'Lecturer in Biology', company: 'Example University', startDate: '2022-01', isCurrent: true, achievements: ['Taught General Biology to first-year students'], skillsUsed: [] }],
  } as never);

  it('reads publications with year, kind and DOI, joining wrapped citations', () => {
    expect(p.publications).toHaveLength(3);
    expect(p.publications[0]).toMatchObject({ year: 2021, kind: 'journal', doi: '10.1234/jem.2021.045' });
    expect(p.publications[0].text).toMatch(/Journal of Example Microbiology\. 2021/);
    expect(p.publications[1].kind).toBe('preprint');
    expect(p.publications[2].kind).toBe('chapter');
  });

  it('reads teaching entries, courses and teaching jobs from the work experience', () => {
    const [first, second] = p.teaching;
    expect(first).toMatchObject({ institution: 'Example Valley College', role: 'Adjunct Instructor', start: '2021-08', current: true, source: 'section' });
    expect(first.courses).toEqual(['General Microbiology (BIO 210)', 'Microbiology Lab (BIO 210L)', 'Introduction to Biology']);
    expect(second).toMatchObject({ institution: 'Example State University', role: 'Teaching Assistant', start: '2015', end: '2019' });
    expect(p.teaching.find((t) => t.source === 'experience')).toMatchObject({ institution: 'Example University', role: 'Lecturer in Biology', courses: ['General Biology'] });
    expect(p.coursesTaught).toEqual(expect.arrayContaining(['General Microbiology (BIO 210)', 'Cell Biology lab sections', 'General Biology']));
  });

  it('reads presentations, grants, interests, awards, memberships and references', () => {
    expect(p.presentations).toHaveLength(2);
    expect(p.grants[0]).toMatchObject({ amount: '$25,000', year: 2020 });
    expect(p.researchInterests).toEqual(['Antimicrobial resistance', 'biofilms', 'soil microbiology']);
    expect(p.awards[0]).toMatchObject({ text: 'Best Poster Award, 2022', year: 2022 });
    expect(p.memberships).toEqual(['American Society for Microbiology', 'Example Society of Biology']);
    expect(p.references).toEqual([
      expect.objectContaining({ name: 'Dr. Sara Ahmadi', title: 'Professor of Microbiology', institution: 'Example State University', email: 'sara.ahmadi@example.edu' }),
      expect.objectContaining({ name: 'Prof. Omar Rahimi, PhD', title: 'Department Chair', institution: 'Example Valley College', phone: '(555) 123-4567' }),
    ]);
  });

  it('counts teaching years with overlaps counted once', () => {
    const years = teachingYears(
      [
        { id: 'a', courses: [], start: '2021-08', end: '2022-07', current: false, source: 'section' },
        { id: 'b', courses: [], start: '2022-01', end: '2022-12', current: false, source: 'section' },
      ],
      new Date('2026-12-01')
    );
    expect(years).toBeCloseTo(1.4, 1);
  });

  it('reads a teaching section that puts the role before the institution, and skips footer sentences', () => {
    // Another common layout (made-up person): role line, then institution and dates, then courses.
    const cv = `
Omid Sadeghi, Ph.D.

TEACHING EXPERIENCE
Adjunct Professor of Physics
Example Coast College, Example City, CA | Aug 2020 – Present
General Physics I (PHYS 101)
Physics for Life Sciences
(online)
Lecturer
Example Technical University, Example City | 2012 – 2019
Mechanics; Electricity and Magnetism; Modern Physics
Mentored undergraduate students in laboratory safety and research methods across many semesters

PUBLICATIONS
1. Sadeghi O, Karimi R. Thin-film optics in teaching labs. Example Journal of Physics Education. 2019;4(2):11-19.
References and further publications are available upon request.
`;
    const r = extractAcademicProfile(cv);
    const sections = r.teaching.filter((t) => t.source === 'section');
    expect(sections).toHaveLength(2);
    expect(sections[0]).toMatchObject({ role: 'Adjunct Professor of Physics', institution: expect.stringMatching(/^Example Coast College/), start: '2020-08', current: true });
    expect(sections[0].courses).toEqual(expect.arrayContaining(['General Physics I (PHYS 101)', expect.stringMatching(/^Physics for Life Sciences/)]));
    expect(sections[0].courses.some((c) => /^\(?online\)?$/i.test(c))).toBe(false);
    expect(sections[1]).toMatchObject({ role: 'Lecturer', institution: expect.stringMatching(/^Example Technical University/), start: '2012', end: '2019' });
    expect(r.publications).toHaveLength(1);
  });

  it('reads nothing from a résumé without academic sections', () => {
    const empty = extractAcademicProfile('Jane Doe\nEXPERIENCE\nSoftware Engineer, Acme, 2020 - 2023\nSKILLS\nReact');
    expect(empty.publications).toHaveLength(0);
    expect(empty.teaching).toHaveLength(0);
  });
});
