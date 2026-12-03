import { describe, expect, it } from 'vitest';
import { AcademicProfileSchema } from '@kaarjoo/shared';
import { ACADEMIC_DOC_KINDS, academicMarkdownToHtml, generateAcademicDocument, placeholdersIn } from '../documents.js';

// A made-up applicant (no real person).
const profile = {
  contact: { fullName: 'Layla Haidari', email: 'layla@example.com', phone: '+1 555 0100', location: 'Los Angeles, CA' },
  education: [
    { id: 'd1', degree: 'Ph.D.', fieldOfStudy: 'Microbiology', institution: 'Example State University', endDate: '2019' },
    { id: 'd2', degree: 'B.Sc.', fieldOfStudy: 'Biology', institution: 'Example College', endDate: '2012' },
  ],
  experiences: [{ id: 'e1', title: 'Postdoctoral Scholar', company: 'Example Research Institute', startDate: '2019-09', endDate: '2021-06', isCurrent: false, achievements: ['Studied antibiotic resistance in soil bacteria'], skillsUsed: [] }],
  skills: [{ id: 's1', name: 'PCR' }, { id: 's2', name: 'Microscopy' }],
};
const academic = AcademicProfileSchema.parse({
  publications: [{ id: 'p1', text: 'Haidari L. Antibiotic resistance in urban soil. J Example Microbiol. 2021.', year: 2021, kind: 'journal' }],
  teaching: [{ id: 't1', institution: 'Example Valley College', role: 'Adjunct Instructor', courses: ['General Microbiology (BIO 210)', 'Introduction to Biology'], start: '2021-08', current: true, source: 'section' }],
  coursesTaught: ['General Microbiology (BIO 210)', 'Introduction to Biology'],
  researchInterests: ['antimicrobial resistance', 'biofilms'],
  references: [{ id: 'r1', name: 'Dr. Sara Ahmadi', title: 'Professor of Microbiology', institution: 'Example State University', email: 'sara@example.edu' }],
});
const job = {
  title: 'Microbiology Instructor - Part-Time Faculty Pool',
  company: 'Example Coast College',
  description: "Part-time faculty pool. Minimum qualifications: Master's in any biological science or the equivalent. Required documents: cover letter, curriculum vitae, unofficial transcripts and a list of three references.",
};
const today = new Date('2026-12-03T12:00:00Z');

describe('academic documents', () => {
  it('writes every kind, each with only the profile facts and prompts for the rest', () => {
    for (const kind of ACADEMIC_DOC_KINDS) {
      const doc = generateAcademicDocument({ kind, profile, academic, job, today });
      expect(doc.markdown.length).toBeGreaterThan(80);
      expect(doc.markdown).not.toMatch(/undefined|null|NaN/);
    }
  });

  it('writes a cover letter from the qualification check, teaching, research and the documents asked for', () => {
    const doc = generateAcademicDocument({ kind: 'cover_letter', profile, academic, job, today });
    expect(doc.markdown).toMatch(/considered for your part-time faculty pool in Microbiology/);
    expect(doc.markdown).toMatch(/My doctorate in Microbiology meets the minimum qualifications for Biological Sciences\./);
    expect(doc.markdown).toMatch(/I have taught at the college level for 5\.4 years, at Example Valley College\./);
    expect(doc.markdown).toMatch(/My courses have included General Microbiology \(BIO 210\)/);
    expect(doc.markdown).toMatch(/1 publication/);
    expect(doc.markdown).toMatch(/As requested, I have enclosed my curriculum vitae, transcripts and list of references\./);
    expect(doc.placeholders).toHaveLength(1); // why this college: only the applicant can say
    expect(doc.markdown).toMatch(/December 3, 2026/);
  });

  it('never claims a qualification the check did not find', () => {
    const history = { title: 'History Instructor', company: 'Example College', description: '' };
    const doc = generateAcademicDocument({ kind: 'cover_letter', profile, academic, job: history, today });
    expect(doc.markdown).not.toMatch(/meets the minimum qualifications/);
  });

  it('builds an academic CV with teaching, publications and references', () => {
    const doc = generateAcademicDocument({ kind: 'academic_cv', profile, academic, today });
    expect(doc.markdown).toMatch(/^# Layla Haidari/);
    expect(doc.markdown).toMatch(/\*\*Ph\.D\., Microbiology\*\*, Example State University, 2019/);
    expect(doc.markdown).toMatch(/\*\*Adjunct Instructor\*\*, Example Valley College \(Aug 2021 – Present\)/);
    expect(doc.markdown).toMatch(/## Publications\n1\. Haidari L\./);
    expect(doc.placeholders).toHaveLength(0);
  });

  it('writes an equivalency request with the discipline summary and a coursework table to fill', () => {
    const doc = generateAcademicDocument({ kind: 'equivalency_statement', profile, academic, job, foreignDegree: true, today });
    expect(doc.markdown).toMatch(/Request for Equivalency — Biological Sciences/);
    expect(doc.markdown).toMatch(/A master's in biology/);
    expect(doc.markdown).toMatch(/credential evaluation by a NACES member is attached/);
    expect(doc.markdown).toMatch(/\| Course \| Units \| Level \| Grade \|/);
  });

  it('fills the equivalency coursework table from the transcript courses (Phase 4)', () => {
    const withCourses = AcademicProfileSchema.parse({
      ...academic,
      coursework: [
        { id: 'c1', course: 'Advanced Microbial Physiology', units: 4, level: 'graduate', grade: 'A' },
        { id: 'c2', course: 'Molecular Genetics', units: 6, unitType: 'quarter', level: 'graduate' },
      ],
    });
    const doc = generateAcademicDocument({ kind: 'equivalency_statement', profile, academic: withCourses, job, today });
    expect(doc.markdown).toMatch(/coursework in Biological Sciences, 8 graduate semester units in total/);
    expect(doc.markdown).toMatch(/\| Advanced Microbial Physiology \| 4 semester \| Graduate \| A \|/);
    expect(doc.markdown).not.toMatch(/\[Course\]/);
  });

  it('leaves the teaching philosophy and diversity statement to the applicant, with prompts', () => {
    const tp = generateAcademicDocument({ kind: 'teaching_philosophy', profile, academic, job, today });
    expect(tp.markdown).toMatch(/I have taught General Microbiology \(BIO 210\) and Introduction to Biology at Example Valley College\./);
    expect(tp.placeholders.length).toBeGreaterThanOrEqual(4);
    const div = generateAcademicDocument({ kind: 'diversity_statement', profile, academic, today });
    expect(div.markdown).toMatch(/only from your own experience/);
  });

  it('renders print HTML with lists, tables and highlighted prompts', () => {
    const html = academicMarkdownToHtml('# Title\n## Section\n- **Bold** item\n1. First\n| A | B |\n| --- | --- |\n| 1 | 2 |\n[Write something here.]', 'Doc');
    expect(html).toMatch(/<h1>Title<\/h1>/);
    expect(html).toMatch(/<li><strong>Bold<\/strong> item<\/li>/);
    expect(html).toMatch(/<td>1<\/td><td>2<\/td>/);
    expect(html).toMatch(/<mark>\[Write something here\.\]<\/mark>/);
    expect(placeholdersIn('Text [Write a line here.] and [x]')).toEqual(['[Write a line here.]']);
  });
  it('addresses a letter of interest to the person the user chose (Phase 8)', () => {
    const md = generateAcademicDocument({
      kind: 'letter_of_interest',
      profile,
      academic,
      institution: 'Example Valley College',
      subject: 'Microbiology',
      recipient: { name: 'Dr. Jane Q. Rivera', title: 'Professor and Department Chair', role: 'chair', department: 'Department of Biology' },
      today,
    }).markdown;
    expect(md).toContain('Dr. Jane Q. Rivera\nProfessor and Department Chair\nDepartment of Biology\nExample Valley College');
    expect(md).toContain('Dear Dr. Rivera,');
    expect(md).toContain('teaching Microbiology courses in the Department of Biology at Example Valley College');
    expect(md).not.toContain('Dear Department Chair');
    // Without a person it stays general.
    const general = generateAcademicDocument({ kind: 'letter_of_interest', profile, academic, institution: 'Example Valley College', subject: 'Microbiology', today }).markdown;
    expect(general).toContain('Dear Department Chair,');
  });
});
