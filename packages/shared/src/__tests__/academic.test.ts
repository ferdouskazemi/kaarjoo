import { describe, expect, it } from 'vitest';
import {
  academicJobFit,
  commutePenalty,
  academicReminders,
  matchApplicationForEmail,
  parseAcademicTracker,
  readAcademicEmail,
  courseworkIn,
  equivalencyPlan,
  graduateUnitsIn,
  NACES_MEMBERS,
  academicKeywords,
  academicSearchTitles,
  academicTargets,
  classifyAcademicRole,
  inferCareerTrack,
  disciplinesInText,
  disciplinesInTitle,
  DISCIPLINE_BY_ID,
  parseUsDate,
  qualifyForDiscipline,
  readAcademicPosting,
} from '../academic/index.js';

// Made-up applicants and ads in several fields: the academic rules are general, not one person's.
const biologist = [
  { degree: 'Ph.D.', fieldOfStudy: 'Microbiology', institution: 'Example State University' },
  { degree: 'B.Sc.', fieldOfStudy: 'Biology', institution: 'Example College' },
];
const mathematician = [{ degree: "Master's", fieldOfStudy: 'Applied Mathematics' }];
const nurse = [
  { degree: 'MSN', fieldOfStudy: 'Nursing' },
  { degree: 'BSN', fieldOfStudy: 'Nursing' },
];
const historian = [{ degree: 'M.A.', fieldOfStudy: 'History' }];
const chemBachelorBiochemMaster = [
  { degree: 'B.S.', fieldOfStudy: 'Chemistry' },
  { degree: 'M.S.', fieldOfStudy: 'Biochemistry' },
];
const welder = [{ degree: 'Associate', fieldOfStudy: 'Welding Technology' }];
const persian = [{ degree: 'دکتری', fieldOfStudy: 'میکروب‌شناسی' }];

const poolAd = `
Biological Sciences – Part-Time Faculty Pool
Cypress Example College is accepting applications for a part-time (adjunct) faculty pool for future assignments.
This pool will remain active until June 30, 2027.
Assignments may include day, evening and weekend classes, in-person and online.
Minimum Qualifications: Master's in any biological science OR bachelor's in any biological science AND master's in biochemistry, biophysics, or marine science OR the equivalent.
Applicants with degrees from institutions outside the United States must submit a foreign transcript evaluation from a NACES member agency.
If you do not meet the minimum qualifications, you may complete the equivalency form.
Required documents: cover letter, curriculum vitae, unofficial transcripts, and a list of three professional references.
A teaching philosophy statement is optional.
Salary: $85.50 per lecture hour equivalent (LHE).
`;

describe('academic roles', () => {
  it('recognises college teaching roles and their appointment', () => {
    const r = classifyAcademicRole('Adjunct Faculty - Biology', '', 'Cypress Example College');
    expect(r).toMatchObject({ isAcademic: true, sector: 'higher_ed', partTime: true, rank: 'adjunct' });
    expect(r.appointments).toEqual(expect.arrayContaining(['adjunct', 'part_time']));
    expect(classifyAcademicRole('Mathematics Instructor (Part-Time Pool)', '', 'Example Community College District').isPool).toBe(true);
    expect(classifyAcademicRole('Assistant Professor of Microbiology, Tenure-Track', '', 'Example University')).toMatchObject({
      rank: 'assistant_professor',
      partTime: false,
    });
    expect(classifyAcademicRole('Postdoctoral Scholar - Immunology', '', 'Example University').rank).toBe('postdoc');
  });

  it('chooses the career track from the desired titles when the person has not chosen one', () => {
    // 2026-12-05: with no choice, an adjunct biology instructor searched only company job boards.
    expect(inferCareerTrack(['Adjunct Instructor, Biology'])).toBe('academic');
    expect(inferCareerTrack(['Chemistry Instructor', 'Lecturer in History'])).toBe('academic');
    expect(inferCareerTrack(['Chemistry Instructor', 'Laboratory Technician'])).toBe('both');
    expect(inferCareerTrack(['Software Engineer', 'Fitness Instructor', 'Online Math Tutor'])).toBe('industry');
    expect(inferCareerTrack([])).toBe('industry');
  });

  it('finds "a pool of part-time lecturers" anywhere in a long ad', () => {
    // 2026-12-05: the sentence stood after a long campus description and the post was read as a single opening.
    const ad = `${'About the campus and its students. '.repeat(200)}\nAPPLICATION PROCEDURE: This is a pool of part-time lecturers for the department to draw on as necessary.`;
    expect(classifyAcademicRole('Lecturer AY - Chemistry', ad, 'Example State University')).toMatchObject({ isPool: true, partTime: true });
    // A full-time ad that only says unsuccessful applicants stay "in the pool" is not a pool.
    const fullTime = `${'About the campus. '.repeat(250)}\nApplicants not hired will remain in the pool for future consideration.`;
    expect(classifyAcademicRole('Assistant Professor of Chemistry', `Full-time, tenure-track. ${fullTime}`, 'Example State University')).toMatchObject({ isPool: false, partTime: false });
  });

  it('leaves out instructors and teachers outside higher education', () => {
    expect(classifyAcademicRole('Fitness Instructor', '', 'Example Gym').isAcademic).toBe(false);
    expect(classifyAcademicRole('Science Teacher', '', 'Example Unified School District')).toMatchObject({ isAcademic: false, sector: 'k12' });
    expect(classifyAcademicRole('Driving Instructor', 'Teach students to drive.', 'Example Driving School').isAcademic).toBe(false);
  });
});

describe('reading an academic ad', () => {
  it('reads the pool, qualifications, foreign degree rule, documents, pay and schedule', () => {
    const p = readAcademicPosting('Biological Sciences – Part-Time Faculty Pool', poolAd, 'Cypress Example College');
    expect(p.role.isPool).toBe(true);
    expect(p.pool?.expires).toBe('2027-06-30');
    expect(p.minimumQualifications).toMatchObject({ level: 'masters', orEquivalent: true });
    expect(p.minimumQualifications?.subjects[0]).toMatch(/biological science/);
    expect(p.foreignDegree).toMatchObject({ evaluationRequired: true, naces: true });
    expect(p.equivalency?.offered).toBe(true);
    const docs = Object.fromEntries(p.documents.map((d) => [d.kind, d.need]));
    expect(docs).toMatchObject({ cover_letter: 'required', cv: 'required', transcripts: 'required', references: 'required', teaching_philosophy: 'optional' });
    expect(p.pay).toMatchObject({ amount: 85.5, unit: 'lhe' });
    expect(p.modality).toBe('hybrid');
    expect(p.schedule).toEqual(['day', 'evening', 'weekend']);
  });

  it('reads deadlines and start terms', () => {
    expect(readAcademicPosting('Lecturer in History', 'Closing date: March 15, 2027. Begins Fall 2027.').deadline).toMatchObject({ kind: 'closing', date: '2027-03-15' });
    expect(readAcademicPosting('Lecturer in History', 'Begins Fall 2027.').startTerm).toBe('Fall 2027');
    expect(readAcademicPosting('Adjunct English', 'This position is open until filled.').deadline?.kind).toBe('open_until_filled');
    expect(readAcademicPosting('Chemistry Lecturer', 'Review of applications will begin 1/10/2027.').deadline).toMatchObject({ kind: 'first_review', date: '2027-01-10' });
    expect(parseUsDate('15 March 2027')).toBe('2027-03-15');
  });

  it('reads pay per unit, per credit hour and per course', () => {
    expect(readAcademicPosting('Adjunct Math', 'Compensation: $1,250 per unit.').pay).toMatchObject({ amount: 1250, unit: 'unit' });
    expect(readAcademicPosting('Adjunct Math', 'Pay is $900 per credit hour.').pay).toMatchObject({ amount: 900, unit: 'credit_hour' });
    expect(readAcademicPosting('Adjunct Math', 'Adjuncts earn $3,600 - $4,200 per course.').pay).toMatchObject({ amount: 3600, max: 4200, unit: 'course' });
  });
});

describe('disciplines and qualifications', () => {
  it('names the discipline and specialty of a course title, most specific first', () => {
    expect(disciplinesInText('Medical Microbiology Instructor')[0]).toMatchObject({ term: 'medical microbiology' });
    expect(disciplinesInText('Anatomy & Physiology Lecturer')[0].specialty?.name).toBe('Anatomy and Physiology');
    expect(disciplinesInText('Adjunct Instructor, ESL')[0].discipline.id).toBe('esl');
  });

  it('checks degrees against discipline minimum qualifications', () => {
    expect(qualifyForDiscipline(biologist, DISCIPLINE_BY_ID.biological_sciences).status).toBe('meets');
    expect(qualifyForDiscipline(mathematician, DISCIPLINE_BY_ID.mathematics).status).toBe('meets');
    expect(qualifyForDiscipline(nurse, DISCIPLINE_BY_ID.nursing).status).toBe('meets');
    expect(qualifyForDiscipline(historian, DISCIPLINE_BY_ID.history).status).toBe('meets');
    expect(qualifyForDiscipline(historian, DISCIPLINE_BY_ID.chemistry).status).toBe('not_met');
    expect(qualifyForDiscipline(chemBachelorBiochemMaster, DISCIPLINE_BY_ID.chemistry).status).toBe('meets');
    expect(qualifyForDiscipline(biologist, DISCIPLINE_BY_ID.biotechnology).status).toBe('experience_needed');
    expect(qualifyForDiscipline(welder, DISCIPLINE_BY_ID.biological_sciences).status).toBe('not_met');
    expect(qualifyForDiscipline([], DISCIPLINE_BY_ID.history).status).toBe('unknown');
    expect(qualifyForDiscipline(persian, DISCIPLINE_BY_ID.biological_sciences).status).toBe('meets');
  });

  it('plans academic searches from the degrees, with priorities', () => {
    const targets = academicTargets(biologist);
    const byName = Object.fromEntries(targets.map((t) => [t.specialty?.name ?? t.discipline.name, t.priority]));
    expect(byName).toMatchObject({ 'General Biology': 'very_high', Microbiology: 'very_high', Genetics: 'high', 'Anatomy and Physiology': 'check', Biotechnology: 'high' });
    expect(academicSearchTitles(targets)).toEqual(expect.arrayContaining(['Biology Instructor', 'Microbiology Instructor', 'Microbiology Adjunct Faculty']));
    expect(academicKeywords(targets)).toEqual(expect.arrayContaining(['microbiology']));
    expect(academicSearchTitles(academicTargets(historian))).toContain('History Instructor');
    // Welding is a career-technical discipline: an associate degree plus years of work in the field.
    expect(academicTargets(welder).map((t) => [t.discipline.id, t.qualification.status])).toEqual([['welding', 'experience_needed']]);
  });
});

describe('academic job fit', () => {
  it('explains a strong fit and what is still missing', () => {
    const fit = academicJobFit(
      { title: 'Microbiology Instructor - Part-Time Faculty Pool', description: poolAd, company: 'Cypress Example College' },
      { degrees: biologist, foreignDegree: true, evaluationDone: false, documentsReady: ['cv'] }
    );
    expect(fit.qualification?.status).toBe('meets');
    expect(fit.specialtyFit).toBe('exact');
    expect(fit.subjectFit).toBeGreaterThanOrEqual(95);
    expect(fit.gaps).toEqual(expect.arrayContaining([{ code: 'foreign_evaluation' }, { code: 'document', kind: 'cover_letter' }]));
    expect(fit.gaps).not.toContainEqual({ code: 'document', kind: 'cv' });
    expect(fit.gaps).not.toContainEqual({ code: 'document', kind: 'teaching_philosophy' }); // optional in the ad
  });

  it('ranks a different specialty and a different discipline lower', () => {
    const facts = { degrees: biologist };
    const ap = academicJobFit({ title: 'Anatomy & Physiology Instructor', company: 'Example College' }, facts);
    const chem = academicJobFit({ title: 'Chemistry Instructor', company: 'Example College' }, facts);
    const general = academicJobFit({ title: 'Biology Instructor', company: 'Example College' }, facts);
    expect(general.subjectFit).toBeGreaterThan(ap.subjectFit);
    expect(ap.subjectFit).toBeGreaterThan(chem.subjectFit);
    expect(chem.qualification?.status).toBe('not_met');
  });

  it('flags a degree level the ad asks for that the candidate lacks, and ranks it lower', () => {
    const phd = academicJobFit(
      { title: 'Assistant Professor of History', description: 'Minimum qualifications: Ph.D. in History by the start date.', company: 'Example University' },
      { degrees: historian }
    );
    const adjunct = academicJobFit(
      { title: 'Adjunct Instructor of History', description: "Minimum qualifications: Master's in history.", company: 'Example College' },
      { degrees: historian }
    );
    expect(phd.gaps).toContainEqual({ code: 'degree_level', level: 'Doctorate' });
    expect(adjunct.subjectFit - phd.subjectFit).toBeGreaterThanOrEqual(25);
  });

  it('adds teaching experience and a course taught before (academic profile)', () => {
    const fit = academicJobFit(
      { title: 'Microbiology Instructor', company: 'Example College' },
      { degrees: biologist, teachingYears: 3.5, coursesTaught: ['General Microbiology (BIO 210)'] }
    );
    expect(fit.reasons).toEqual(expect.arrayContaining([{ code: 'taught_course', course: 'General Microbiology (BIO 210)' }, { code: 'teaching_experience', years: 3.5 }]));
  });
});

describe('degree names and hiring units (2026-12-05)', () => {
  // Made-up applicants: a chemist with a "Doctor of Philosophy", a nurse with a "Master of Science".
  const chemistPhd = [{ degree: 'Doctor of Philosophy', fieldOfStudy: 'Analytical Chemistry' }];
  it('does not read "Doctor of Philosophy" or "Master of Arts" as a subject', () => {
    expect(academicJobFit({ title: 'Philosophy Instructor (Adjunct)', company: 'Example College' }, { degrees: chemistPhd }).qualification?.status).not.toBe('meets');
    expect(academicJobFit({ title: 'Humanities Instructor', company: 'Example College' }, { degrees: chemistPhd }).qualification?.status).not.toBe('meets');
    expect(academicJobFit({ title: 'Chemistry Instructor', company: 'Example College' }, { degrees: chemistPhd }).qualification?.status).toBe('meets');
    // A degree written as one phrase keeps its subject.
    const oneLine = [{ degree: 'Doctor of Philosophy in Chemistry' }];
    expect(academicJobFit({ title: 'Chemistry Instructor', company: 'Example College' }, { degrees: oneLine }).qualification?.status).toBe('meets');
    const artsHistory = [{ degree: 'Master of Arts', fieldOfStudy: 'History' }];
    expect(academicJobFit({ title: 'Art Instructor', company: 'Example College' }, { degrees: artsHistory }).qualification?.status).not.toBe('meets');
  });

  it('names a post by its subject, not by the school that hires for it', () => {
    expect(disciplinesInTitle('Chemistry Instructor (Part-Time) - School of Mathematics, Science & Engineering')[0].discipline.id).toBe('chemistry');
    expect(disciplinesInTitle('Department of Mathematics: Adjunct Instructor, Statistics')[0].term).toBe('statistics');
    // When the title names only the school, the school is the subject.
    expect(disciplinesInTitle('Adjunct Faculty - School of Nursing')[0].discipline.id).toBe('nursing');
    const fit = academicJobFit({ title: 'Chemistry Instructor - School of Mathematics & Science', company: 'Example College' }, { degrees: chemistPhd });
    expect(fit.qualification?.status).toBe('meets');
  });
});

describe('the drive from home (2026-12-05)', () => {
  const pool = readAcademicPosting('Chemistry Instructor (Part-Time Pool)', 'Part-time faculty pool for future assignments.', 'Example Valley College');
  const tenure = readAcademicPosting('Assistant Professor of Chemistry, Tenure-Track', 'A full-time tenure-track position.', 'Example State University');
  const online = readAcademicPosting('Adjunct Instructor, Chemistry (Online)', 'Part-time. All classes are taught online.', 'Example Valley College');

  it('lowers a far part-time post a lot and a far full-time post a little', () => {
    expect(commutePenalty(pool, 40)).toBe(0); // within an hour
    expect(commutePenalty(pool, 120)).toBe(10);
    expect(commutePenalty(pool, 600)).toBe(20); // at most 20
    expect(commutePenalty(tenure, 80)).toBe(0); // within 90 minutes
    expect(commutePenalty(tenure, 600)).toBe(6); // at most 6
  });

  it('leaves an online post, a remote one and an unknown drive alone', () => {
    expect(online.modality).toBe('online');
    expect(commutePenalty(online, 600)).toBe(0);
    expect(commutePenalty(pool, 600, true)).toBe(0);
    expect(commutePenalty(pool, undefined)).toBe(0);
    expect(commutePenalty({ ...pool, modality: 'hybrid' }, 600)).toBe(10); // half
  });

  it('does not call a post online when the ad only says it may include online teaching', () => {
    const maybe = readAcademicPosting('Lecturer Pool - Chemistry', 'Part-time lecturer pool. Candidates may be called upon to teach in a distance education mode.', 'Example State University');
    expect(maybe.modality).toBe('hybrid');
    expect(commutePenalty(maybe, 600)).toBe(10);
    const sure = readAcademicPosting('Adjunct Instructor, Chemistry', 'Part-time. This position is fully online; courses may be asynchronous.', 'Example Valley College');
    expect(sure.modality).toBe('online');
  });
});

describe('equivalency (Phase 4)', () => {
  const coursework = [
    { id: 'c1', course: 'Advanced Microbial Physiology', units: 4, unitType: 'semester' as const, level: 'graduate' as const, grade: 'A' },
    { id: 'c2', course: 'Molecular Genetics', units: 6, unitType: 'quarter' as const, level: 'graduate' as const },
    { id: 'c3', course: 'Seminar I', units: 3, unitType: 'semester' as const, level: 'graduate' as const, subject: 'Biology' },
    { id: 'c4', course: 'Organic Chemistry', units: 4, unitType: 'semester' as const, level: 'upper' as const },
  ];

  it('counts graduate semester units in a discipline (quarter units as two thirds)', () => {
    expect(graduateUnitsIn(coursework, DISCIPLINE_BY_ID.biological_sciences)).toBe(11);
    expect(graduateUnitsIn(coursework, DISCIPLINE_BY_ID.chemistry)).toBe(0);
    expect(courseworkIn(coursework, DISCIPLINE_BY_ID.chemistry).map((c) => c.id)).toEqual(['c4']);
  });

  it('lists the steps with their status from the records', () => {
    const plan = equivalencyPlan(
      { coursework, credentials: [{ degree: 'Ph.D., Microbiology', foreign: true, evaluation: 'ordered', translationNeeded: true }] },
      DISCIPLINE_BY_ID.biological_sciences
    );
    expect(plan).toMatchObject({ graduateUnits: 11, meetsCommonHours: false, foreign: true });
    expect(plan.steps.map((s) => [s.code, s.status])).toEqual([
      ['translation', 'todo'],
      ['evaluation', 'in_progress'],
      ['coursework', 'done'],
      ['request', 'todo'],
      ['attach', 'todo'],
    ]);
    expect(equivalencyPlan({ coursework: [], credentials: [] }, DISCIPLINE_BY_ID.history).steps.map((s) => s.code)).toEqual(['coursework', 'request', 'attach']);
    expect(NACES_MEMBERS.length).toBe(18);
  });
});

describe('academic tracker (Phase 6)', () => {
  const today = new Date('2026-12-03T12:00:00Z');
  const apps = [
    { id: 'a1', jobId: 'j1', title: 'Biology Instructor Pool', company: 'Example Valley College' },
    { id: 'a2', jobId: 'j2', title: 'Lecturer in History', company: 'Example State University' },
  ];

  it('reminds about expired and expiring pools and close deadlines without an application', () => {
    const tracker = parseAcademicTracker(JSON.stringify({ a1: { stage: 'in_pool', poolExpires: '2026-12-20' }, a2: { stage: 'in_pool', poolExpires: '2026-11-30' } }));
    const r = academicReminders(tracker, apps, [
      { jobId: 'j3', title: 'Chemistry Lecturer', company: 'Example College', date: '2026-12-10' },
      { jobId: 'j1', title: 'Biology Instructor Pool', company: 'Example Valley College', date: '2026-12-05' },
      { jobId: 'j4', title: 'Far away', company: 'Example', date: '2027-03-01' },
    ], today);
    expect(r.map((x) => [x.kind, x.id, x.days])).toEqual([
      ['pool_expired', 'a2', -3],
      ['deadline_soon', 'j3', 7],
      ['pool_expiring', 'a1', 17],
    ]);
  });

  it('reads the stage from a pasted university e-mail, with its words', () => {
    expect(readAcademicEmail('Dear Applicant, Thank you for applying. We regret to inform you that you were not selected for the position.').stage).toBe('not_selected');
    const invite = readAcademicEmail('Hello, The search committee at Example Valley College would like to invite you to interview for the Biology Instructor position. Please prepare a 15-minute teaching demonstration.');
    expect(invite.stage).toBe('teaching_demo');
    expect(invite.institution).toBe('Example Valley College');
    expect(readAcademicEmail('Your application has been placed in our part-time pool and will remain active for one year.').stage).toBe('in_pool');
    expect(readAcademicEmail('Your application is incomplete: please submit your official transcripts.').stage).toBe('materials_requested');
    expect(readAcademicEmail('Lunch on Friday?').stage).toBeNull();
  });

  it('finds the application an e-mail is about', () => {
    const text = 'The hiring committee at Example Valley College would like to schedule an interview.';
    expect(matchApplicationForEmail(readAcademicEmail(text), text, apps)?.id).toBe('a1');
    expect(matchApplicationForEmail(readAcademicEmail('Hello there'), 'Hello there', apps)).toBeUndefined();
  });
});
