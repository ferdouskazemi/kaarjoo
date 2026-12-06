import { describe, expect, it } from 'vitest';
import {
  classifyDocument,
  credentialsFromLines,
  documentFacts,
  gregorianFromPersian,
  publicationCitation,
  readAward,
  readCertificate,
  readEmploymentLetter,
  readEvaluationReport,
  readPublication,
  readRecommendation,
  readTeachingEvaluations,
  readTranscript,
} from '../documents.js';

// Made-up documents (no real person, number or organization), worded unlike the sample set the
// owner tests with, so the rules are checked on other letters too.

const EMPLOYMENT = `Example Valley College
Human Resources Department · 400 Sample Road, Fresno, CA 93700
March 2, 2026
Verification of Employment
To Whom It May Concern:
This letter confirms that Mr. Daniel Reyes worked at Example Valley College as an Associate Faculty member in the
Department of Mathematics from January 2019 to December 2024. He taught Intermediate Algebra (MATH 101), Statistics (MATH 140)
and Calculus I (MATH 170).
Sincerely,
Ana Lopez
Payroll Manager`;

const EMPLOYMENT_FA = `آموزشکده نمونه شیراز
گواهی اشتغال به کار
بدینوسیله گواهی میشود جناب آقای دانیال رضایی از بهمن ۱۳۹۵ تا تیر ۱۳۹۹ به عنوان مدرس حق‌التدریس در گروه ریاضی این آموزشکده
به تدریس دروس ریاضی عمومی، آمار و معادلات دیفرانسیل اشتغال داشته‌اند.
این گواهی بنا به درخواست نامبرده صادر شده است.`;

const ARTICLE = `Example Letters in Mathematics Education, Vol. 7, No. 1 (2022), pp. 33–41
Peer Instruction in Remedial Algebra
at a Rural Community College
Daniel Reyes, Hannah Brooks and Omar Said
Example Valley College, Fresno, CA · Corresponding author: d.reyes@example.org
Abstract. We report on peer instruction in two remedial algebra sections.
Keywords: peer instruction; algebra; community college
1. Introduction
References
[1] Sample A. A study. 2019.`;

const AWARD_EN = `Example Valley College
CERTIFICATE OF RECOGNITION
is presented to
Daniel Reyes
who was named Associate Faculty of the Year
for his dedication to student success
May 20, 2023`;

const AWARD_FA = `آموزشکده نمونه شیراز
لوح تقدیر
جناب آقای دانیال رضایی
بدینوسیله از زحمات بی‌دریغ جنابعالی در آموزش دانشجویان و کسب عنوان استاد برگزیده آموزشکده در سال تحصیلی ۱۳۹۷-۱۳۹۸ قدردانی می‌گردد.
تاریخ: ۱۳۹۸/۰۳/۱۵`;

const RECOMMENDATION = `Example Valley College
October 1, 2026
Dear Hiring Committee,
I am delighted to write this letter of recommendation for Daniel Reyes, who taught statistics in our department for six years.
His students' pass rates were consistently above the department average. I recommend him highly.
Respectfully,
Prof. Grace Kim
Dean of Mathematics and Science | Example Valley College
gkim@example.org · 559-555-0199`;

const EVALUATIONS = `Example Valley College — Course Evaluations Summary
Instructor: Daniel Reyes
Term Course Responses Mean (out of 5)
Fall 2023 MATH 101 Intermediate Algebra 28 4.4
Spring 2024 MATH 140 Statistics 31 4.6
Fall 2024 MATH 170 Calculus I 19 4.2`;

const EVALUATION_REPORT = `Sample Credential Evaluators, Inc.
Report Date: July 9, 2021
DOCUMENT-BY-DOCUMENT EVALUATION
Name: Daniel Reyes
Credential: Master of Science in Applied Mathematics, Example University of Shiraz, 2016
U.S. Equivalency: Master of Science in Applied Mathematics
NACES member`;

describe('what kind of file it is: the rest of an academic file', () => {
  it('tells employment letters, articles, awards, recommendations, statements and evaluations apart', () => {
    expect(classifyDocument(EMPLOYMENT)).toBe('employment');
    expect(classifyDocument(EMPLOYMENT_FA)).toBe('employment');
    expect(classifyDocument(ARTICLE)).toBe('publication');
    expect(classifyDocument(AWARD_EN)).toBe('award');
    expect(classifyDocument(AWARD_FA)).toBe('award');
    expect(classifyDocument(RECOMMENDATION)).toBe('recommendation');
    expect(classifyDocument(EVALUATIONS)).toBe('teaching_evaluation');
    expect(classifyDocument(EVALUATION_REPORT)).toBe('evaluation');
    expect(classifyDocument('Teaching Statement\nDaniel Reyes\nI teach algebra by starting from what students already know.')).toBe('teaching_statement');
    expect(classifyDocument('Statement on Diversity, Equity and Inclusion\nMany of my students are the first in their families to attend college.')).toBe('diversity_statement');
    expect(classifyDocument('Research Statement\nMy research asks how students learn statistics online.')).toBe('research_statement');
    // A certificate of completion stays a certificate.
    expect(classifyDocument('Example Online Academy\nCertificate of Completion\nThis certifies that Daniel Reyes has successfully completed Teaching with Video (12 hours)\nIssued: May 1, 2024')).toBe('certificate');
  });
});

describe('employment letters', () => {
  it('reads employer, post, department, dates and courses from an English letter', () => {
    const r = readEmploymentLetter(EMPLOYMENT);
    expect(r).toMatchObject({ employer: 'Example Valley College', role: 'Associate Faculty member', department: 'Department of Mathematics', start: '2019-01', end: '2024-12', current: false, holder: 'Mr. Daniel Reyes' });
    expect(r.courses).toEqual(['Intermediate Algebra (MATH 101)', 'Statistics (MATH 140)', 'Calculus I (MATH 170)']);
  });

  it('reads a Persian letter, with its dates as Gregorian months', () => {
    const r = readEmploymentLetter(EMPLOYMENT_FA);
    expect(r.employer).toBe('آموزشکده نمونه شیراز');
    expect(r.role).toBe('مدرس حق‌التدریس');
    expect(r.department).toBe('گروه ریاضی');
    expect(r.holder).toBe('دانیال رضایی');
    expect(r.start).toBe('2017-02');
    expect(r.end).toBe('2020-07');
    expect(r.courses).toEqual(['ریاضی عمومی', 'آمار', 'معادلات دیفرانسیل']);
    expect(gregorianFromPersian('1399')).toBe('2020');
    expect(gregorianFromPersian('2019-03')).toBe('2019-03');
  });

  it('gives a job and a teaching post to the profile', () => {
    const { facts, summary } = documentFacts('employment', EMPLOYMENT);
    expect(facts.experience).toMatchObject({ company: 'Example Valley College', title: 'Associate Faculty member', startDate: '2019-01', endDate: '2024-12' });
    expect(facts.teaching?.[0].courses).toHaveLength(3);
    expect(summary).toContain('Example Valley College');
  });
});

describe('articles', () => {
  it('reads title, authors, journal, year, volume, pages and DOI', () => {
    const p = readPublication(`${ARTICLE}\ndoi:10.5555/elme.2022.007.`);
    expect(p).toMatchObject({ title: 'Peer Instruction in Remedial Algebra at a Rural Community College', venue: 'Example Letters in Mathematics Education', year: 2022, volume: '7', issue: '1', pages: '33-41', doi: '10.5555/elme.2022.007', kind: 'journal' });
    expect(p.authors).toEqual(['Daniel Reyes', 'Hannah Brooks', 'Omar Said']);
    expect(publicationCitation(p)).toBe('Daniel Reyes, Hannah Brooks, Omar Said. Peer Instruction in Remedial Algebra at a Rural Community College. Example Letters in Mathematics Education. 2022;7(1):33-41. doi:10.5555/elme.2022.007');
  });
});

describe('awards and letters of appreciation', () => {
  it('reads the honour, who gave it and the year', () => {
    expect(readAward(AWARD_EN)).toMatchObject({ title: 'Associate Faculty of the Year', issuer: 'Example Valley College', year: 2023 });
    const fa = readAward(AWARD_FA);
    expect(fa).toMatchObject({ title: 'استاد برگزیده آموزشکده', issuer: 'آموزشکده نمونه شیراز', year: 2019, holder: 'دانیال رضایی' });
    expect(documentFacts('award', AWARD_FA).facts.awards).toEqual([{ text: 'استاد برگزیده آموزشکده، آموزشکده نمونه شیراز', year: 2019 }]);
  });
});

describe('recommendation letters and student evaluations', () => {
  it('reads the writer of a recommendation and whom it recommends', () => {
    const r = readRecommendation(RECOMMENDATION);
    expect(r.writer).toMatchObject({ name: 'Prof. Grace Kim', title: 'Dean of Mathematics and Science', institution: 'Example Valley College', email: 'gkim@example.org', phone: '559-555-0199' });
  });

  it('averages the overall ratings on their scale', () => {
    expect(readTeachingEvaluations(EVALUATIONS)).toEqual({ ratings: [4.4, 4.6, 4.2], scale: 5, average: 4.4, courses: ['MATH 101', 'MATH 140', 'MATH 170'] });
  });

  it('reads an evaluation report: agency, kind of report and U.S. equivalent', () => {
    expect(readEvaluationReport(EVALUATION_REPORT)).toMatchObject({ evaluator: 'Sample Credential Evaluators, Inc.', reportType: 'document', date: '2021-07', equivalencies: ['Master of Science in Applied Mathematics'], holder: 'Daniel Reyes' });
  });
});

describe('small reading fixes', () => {
  it('joins a certificate name the layout wrapped onto the next line', () => {
    const open = readCertificate('Example Online Academy\nCertificate of Completion\nThis certifies that\nDaniel Reyes\nhas successfully completed\nTeaching Statistics with Real Data (24\nhours)\nIssued: May 1, 2024');
    expect(open.credential?.name).toBe('Teaching Statistics with Real Data (24 hours)');
    const word = readCertificate('Example Safety Council\nCertificate\nawarded to\nDaniel Reyes\nfor successfully completing\nFirst Aid and CPR\nRecertification\nDate completed: June 3, 2025');
    expect(word.credential?.name).toBe('First Aid and CPR Recertification');
    // A signature line after the name is not part of it.
    const signed = readCertificate('Example Safety Council\nCertificate\nawarded to\nDaniel Reyes\nfor successfully completing\nFirst Aid and CPR\nProgram Director\nDate completed: June 3, 2025');
    expect(signed.credential?.name).toBe('First Aid and CPR');
  });

  it('leaves a footer sentence out of the certificates section', () => {
    const items = credentialsFromLines(['CPR and First Aid, Example Red Cross Chapter, 2024', 'Certified in Teaching Online by the Example Academy.', 'Sample document for testing — this is not a real record.']);
    expect(items.map((c) => c.name)).toEqual(['CPR and First Aid', 'Certified in Teaching Online by the Example Academy.']);
  });

  it('keeps the scale of a GPA that is not out of 4', () => {
    expect(readTranscript('Example University of Shiraz\nTranscript\nMATH 601 Real Analysis 3 17.5\nMATH 602 Numerical Methods 3 18\nOverall average: 17.75 out of 20').gpa).toBe('17.75/20');
    expect(readTranscript('Example College\nTranscript\nCumulative GPA: 3.62 / 4.0').gpa).toBe('3.62');
  });
});
