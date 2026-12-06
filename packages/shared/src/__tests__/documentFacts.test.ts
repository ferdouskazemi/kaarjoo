import { describe, expect, it } from 'vitest';
import { emptyAcademicProfile, mergeAcademicReading, mergeDocumentFacts, sameCourse, sameOrganization, type AcademicProfile } from '../academic/index.js';
import { holderMatches } from '../credentials.js';
import type { ExperienceItem } from '../profile.js';

// Made-up people and institutions.
const job = (over: Partial<ExperienceItem>): ExperienceItem => ({ id: 'e1', isCurrent: false, achievements: [], skillsUsed: [], ...over });
const academicWith = (over: Partial<AcademicProfile>): AcademicProfile => ({ ...emptyAcademicProfile(), ...over });

describe('names of the same employer, course and person', () => {
  it('matches a shorter name inside a longer one, in order', () => {
    expect(sameOrganization('Example State University, Fresno', 'Example State University')).toBe(true);
    expect(sameOrganization('University of Example', 'Example State University')).toBe(false);
    expect(sameCourse('Statistics (MATH 140)', 'MATH 140 Statistics (online)')).toBe(true);
    expect(sameCourse('Statistics (MATH 140)', 'Calculus I (MATH 170)')).toBe(false);
  });

  it('cannot compare a Persian name with an English one, so it is not a mismatch', () => {
    expect(holderMatches('دانیال رضایی', 'Daniel Reyes')).toBeNull();
    expect(holderMatches('Daniel Reyes', 'Dr. Daniel A. Reyes')).toBe(true);
    expect(holderMatches('Maria Lopez', 'Daniel Reyes')).toBe(false);
  });
});

describe('what an uploaded document adds', () => {
  const experiences = [
    job({ id: 'e1', company: 'Example Valley College', title: 'Associate Faculty, Mathematics', startDate: '2019', endDate: '2024-12' }),
    job({ id: 'e2', company: 'Example Data Labs', title: 'Analyst', startDate: '2016-03', endDate: '2018-11' }),
  ];

  it('completes a job the résumé lists instead of adding it twice, and adds a new one', () => {
    const same = mergeDocumentFacts({
      experiences,
      academic: emptyAcademicProfile(),
      docId: 'doc_a',
      fullName: 'Daniel Reyes',
      facts: { holder: 'Mr. Daniel Reyes', experience: { company: 'Example Valley College', title: 'Associate Faculty member', startDate: '2019-01', endDate: '2024-12', isCurrent: false, achievements: [], skillsUsed: [] } },
    });
    expect(same.added.experience).toBe('merged');
    expect(same.experiences).toHaveLength(2);
    expect(same.experiences[0]).toMatchObject({ title: 'Associate Faculty, Mathematics', startDate: '2019-01' });

    const added = mergeDocumentFacts({
      experiences,
      academic: emptyAcademicProfile(),
      docId: 'doc_b',
      fullName: 'Daniel Reyes',
      facts: { experience: { company: 'Example Adult School', title: 'Tutor', startDate: '2015-01', endDate: '2015-12', isCurrent: false, achievements: [], skillsUsed: [] } },
    });
    expect(added.added.experience).toBe('added');
    expect(added.experiences.map((e) => e.id)).toEqual(['e1', 'e2', 'exp_doc_b']);
  });

  it('treats a Persian letter for the same years as the job the résumé lists in English', () => {
    const out = mergeDocumentFacts({
      experiences,
      academic: emptyAcademicProfile(),
      docId: 'doc_c',
      fullName: 'Daniel Reyes',
      facts: { holder: 'دانیال رضایی', experience: { company: 'آموزشکده نمونه', title: 'مدرس', startDate: '2019-02', endDate: '2024-06', isCurrent: false, achievements: [], skillsUsed: [] } },
    });
    expect(out.holderMismatch).toBe(false);
    expect(out.added.experience).toBe('same');
    expect(out.experiences).toHaveLength(2);
  });

  it('adds nothing from a letter about someone else', () => {
    const out = mergeDocumentFacts({ experiences, academic: emptyAcademicProfile(), docId: 'doc_d', fullName: 'Daniel Reyes', facts: { holder: 'Maria Lopez', awards: [{ text: 'Teacher of the Year', year: 2020 }] } });
    expect(out.holderMismatch).toBe(true);
    expect(out.academic.awards).toEqual([]);
  });

  it('adds an article once, only when the person is an author', () => {
    const academic = academicWith({ publications: [{ id: 'pub_1', text: 'Reyes D, Brooks H. Peer instruction in remedial algebra at a rural community college. Example Letters. 2022;7(1):33-41.', kind: 'journal', year: 2022 }] });
    const article = { text: 'Daniel Reyes, Hannah Brooks. Peer Instruction in Remedial Algebra at a Rural Community College. Example Letters. 2022.', title: 'Peer Instruction in Remedial Algebra at a Rural Community College', authors: ['Daniel Reyes', 'Hannah Brooks'], year: 2022, kind: 'journal' as const };
    expect(mergeDocumentFacts({ experiences, academic, docId: 'doc_e', fullName: 'Daniel Reyes', facts: { publications: [article] } }).added.publications).toBe(0);
    const other = { ...article, text: 'Omar Said. Graphing Calculators in Algebra. Example Letters. 2021.', title: 'Graphing Calculators in Algebra', authors: ['Omar Said'] };
    expect(mergeDocumentFacts({ experiences, academic, docId: 'doc_e', fullName: 'Daniel Reyes', facts: { publications: [other] } }).added.publications).toBe(0);
    const mine = { ...article, text: 'Daniel Reyes. Statistics Projects with Local Data. Example Letters. 2023.', title: 'Statistics Projects with Local Data', year: 2023 };
    const out = mergeDocumentFacts({ experiences, academic, docId: 'doc_e', fullName: 'Daniel Reyes', facts: { publications: [mine] } });
    expect(out.academic.publications.map((p) => p.id)).toEqual(['pub_1', 'pub_doc_e_1']);
    expect(out.academic.publications[1]).not.toHaveProperty('authors');
  });

  it('adds courses to the teaching post the letter is about, and links a letter to its writer', () => {
    const academic = academicWith({
      teaching: [{ id: 't1', institution: 'Example Valley College', role: 'Associate Faculty', courses: ['MATH 101 Intermediate Algebra'], start: '2019', current: false, end: '2024', source: 'section' }],
      references: [{ id: 'r1', name: 'Prof. Grace Kim' }],
    });
    const out = mergeDocumentFacts({
      experiences,
      academic,
      docId: 'doc_f',
      fullName: 'Daniel Reyes',
      facts: {
        teaching: [{ institution: 'Example Valley College', role: 'Associate Faculty member', courses: ['Intermediate Algebra (MATH 101)', 'Statistics (MATH 140)'], start: '2019-01', end: '2024-12', current: false }],
        references: [{ name: 'Grace Kim', title: 'Dean of Mathematics and Science', email: 'gkim@example.org', letterDocumentId: 'doc_f' }],
      },
    });
    expect(out.academic.teaching).toHaveLength(1);
    expect(out.academic.teaching[0]).toMatchObject({ courses: ['MATH 101 Intermediate Algebra', 'Statistics (MATH 140)'], start: '2019-01', end: '2024-12' });
    expect(out.added.courses).toBe(1);
    expect(out.academic.references).toEqual([{ id: 'r1', name: 'Prof. Grace Kim', title: 'Dean of Mathematics and Science', email: 'gkim@example.org', letterDocumentId: 'doc_f' }]);
  });

  it('marks foreign degrees evaluated when an evaluation report is read', () => {
    const academic = academicWith({ credentials: [{ degree: 'M.S., Applied Mathematics, Example University of Shiraz', foreign: true, evaluation: 'not_started' }] });
    const out = mergeDocumentFacts({ experiences, academic, docId: 'doc_g', fullName: 'Daniel Reyes', facts: { evaluation: { evaluator: 'Sample Credential Evaluators, Inc.', reportType: 'document' } } });
    expect(out.evaluationReceived).toBe(true);
    expect(out.academic.credentials[0]).toMatchObject({ evaluation: 'received', evaluator: 'Sample Credential Evaluators, Inc.', reportType: 'document' });
  });
});

describe('reading the résumé again', () => {
  it('keeps items from documents and the user, and a first CV’s articles when a shorter résumé is read', () => {
    const stored = academicWith({
      publications: [{ id: 'pub_1', text: 'Reyes D. Statistics projects with local data. Example Letters. 2023.', kind: 'journal', year: 2023 }],
      awards: [{ id: 'award_doc_x_1', text: 'استاد برگزیده آموزشکده', year: 2019 }],
      coursework: [{ id: 'cw_doc_y_1', course: 'MATH 601 Real Analysis', units: 3, unitType: 'semester', level: 'graduate' }],
      canTeach: ['Linear Algebra'],
    });
    const fresh = academicWith({ awards: [{ id: 'award_1', text: 'Associate Faculty of the Year, Example Valley College', year: 2023 }], canTeach: [] });
    const out = mergeAcademicReading(stored, fresh);
    expect(out.publications).toHaveLength(1);
    expect(out.awards.map((a) => a.id)).toEqual(['award_doc_x_1', 'award_1']);
    expect(out.coursework).toHaveLength(1);
    expect(out.canTeach).toEqual(['Linear Algebra']);
    // Reading the same résumé twice adds nothing.
    expect(mergeAcademicReading(out, fresh)).toEqual(out);
  });
});
