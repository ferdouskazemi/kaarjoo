import { describe, expect, it } from 'vitest';
import { academicFormAnswers, readyDraftsFor } from '../formAnswers.js';

// Made-up applicants and postings (no real person).
const job = {
  title: 'Biology Instructor - Part-Time Faculty Pool',
  company: 'Example Coast College',
  descriptionMarkdown: "Part-time faculty pool. Minimum qualifications: Master's in biology or any biological science, or the equivalent.",
};
const academicProfile = {
  teaching: [{ id: 't1', institution: 'Example Valley College', role: 'Adjunct Instructor', courses: ['Introduction to Biology'], start: '2020-08', end: '2023-06', current: false, source: 'section' }],
  coursesTaught: ['Introduction to Biology'],
  canTeach: ['General Microbiology'],
  publications: [{ id: 'p1', text: 'Example paper. 2021.', year: 2021, kind: 'journal' }],
};

describe('academic form answers', () => {
  it('says the applicant meets the minimum only when the check says so', () => {
    const meets = academicFormAnswers(job, { education: [{ id: 'd1', degree: 'M.S.', fieldOfStudy: 'Biology', institution: 'Example State University' }] } as any, { academicProfile });
    expect(meets['academic:meets_minimum']).toBe('Yes');
    expect(meets['academic:equivalency']).toBe('No');
    expect(meets['academic:teaching_years']).toBe('2');
    expect(meets['academic:currently_teaching']).toBe('No');
    expect(meets['academic:courses']).toBe('Introduction to Biology; General Microbiology');
    expect(meets['academic:publications']).toBe('1');

    const short = academicFormAnswers(job, { education: [{ id: 'd1', degree: 'B.A.', fieldOfStudy: 'Business Administration', institution: 'Example College' }] } as any, {});
    expect(short['academic:meets_minimum']).toBeUndefined();
    expect(short['academic:equivalency']).toBeUndefined();
  });

  it('answers the foreign-degree questions only from what the user said', () => {
    const edu = { education: [{ id: 'd1', degree: 'M.S.', fieldOfStudy: 'Biology', institution: 'Example University' }] } as any;
    expect(academicFormAnswers(job, edu, {})['academic:foreign_degree']).toBeUndefined();
    const foreign = academicFormAnswers(job, edu, { foreignDegree: 'yes', evaluationDone: 'no' });
    expect(foreign['academic:foreign_degree']).toBe('Yes');
    expect(foreign['academic:foreign_evaluated']).toBe('No');
    expect(academicFormAnswers(job, edu, { foreignDegree: 'no', evaluationDone: 'yes' })['academic:foreign_evaluated']).toBeUndefined();
  });

  it('adds nothing to a non-academic posting', () => {
    expect(academicFormAnswers({ title: 'Senior Software Engineer', company: 'Example Corp', descriptionMarkdown: 'Build APIs.' }, { education: [] } as any, { foreignDegree: 'yes' })).toEqual({});
  });
});

describe('finished drafts for a form', () => {
  it('takes the job\'s own letters and the general documents, and skips any with a prompt left', () => {
    const drafts = {
      academic_cv: { markdown: '# Sam Rivera\n\nCurriculum vitae.' },
      teaching_philosophy: { markdown: 'I teach by [describe one class activity].' },
      'cover_letter:job-1': { markdown: 'Dear Committee, ...' },
      'cover_letter:job-2': { markdown: 'Dear other committee, ...' },
    };
    const ready = readyDraftsFor(drafts, 'job-1');
    expect(ready.map((d) => d.fillKind).sort()).toEqual(['cover_letter', 'cv']);
    expect(ready.find((d) => d.fillKind === 'cover_letter')?.markdown).toContain('Dear Committee');
    expect(readyDraftsFor(JSON.stringify(drafts), 'job-3').map((d) => d.fillKind)).toEqual(['cv']);
    expect(readyDraftsFor(null, 'job-1')).toEqual([]);
  });
});
