import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { classifyDocument, credentialsFromLines, isoMonth, readCertificate, readTranscript } from '../documents.js';
import { parseDocument } from '../parsers/index.js';

// Made-up documents (no real person, number or organization).
const here = path.dirname(fileURLToPath(import.meta.url));

const CERT = `Example Welding Institute
CERTIFICATE
This is to certify that
Robert Hayes
has successfully completed the requirements for
Certified Welding Inspector (CWI)
Certificate No. CWI-1902847 Issued: March 15, 2019 Expires: March 15, 2028`;

const LICENSE = `Example State Board of Registered Nursing
REGISTERED NURSE LICENSE
Licensee: Maria Santos
License No. RN-482913
Issued: 06/01/2012 Expiration Date: 05/31/2027
Status: Active`;

const PERSIAN = `گواهی پایان دوره
بدینوسیله گواهی می‌شود خانم نرگس احمدی دوره آموزشی
روش‌های تدریس آنلاین
را به مدت ۴۰ ساعت با موفقیت به پایان رسانده است.
شماره گواهی: ۱۴۰۱-۷۷۲۱ تاریخ: ۱۴۰۱/۰۳/۱۵`;

const TRANSCRIPT = `Example State University
Office of the Registrar — Unofficial Transcript
Graduate Coursework (Semester units)
MATH 230 Advanced Engineering Mathematics 3.0 A
MATH 233 Numerical Analysis 3.0 A-
MATH 238 Partial Differential Equations 3.0 B+
ME 280 Finite Element Methods 3.0 A
Cumulative GPA: 3.78`;

const RESUME = `Robert Hayes
robert.hayes@example.com
SUMMARY
Welding inspector and instructor.
EXPERIENCE
Welding Inspector
Example Pipeline Services, Bakersfield, CA | 2019 – Present
EDUCATION
Associate of Science, Welding Technology
CERTIFICATIONS
AWS Certified Welding Inspector (CWI), 2019`;

describe('what kind of file it is', () => {
  it('tells résumés, certificates, licenses, transcripts and evaluations apart', () => {
    expect(classifyDocument(RESUME)).toBe('resume');
    expect(classifyDocument(CERT)).toBe('certificate');
    expect(classifyDocument(LICENSE)).toBe('license');
    expect(classifyDocument(PERSIAN)).toBe('certificate');
    expect(classifyDocument(TRANSCRIPT)).toBe('transcript');
    expect(classifyDocument('Example Evaluation Services\nCourse-by-Course Credential Evaluation Report\nU.S. Equivalency: Master of Science in Chemistry')).toBe('evaluation');
    expect(classifyDocument('', { isImage: true })).toBe('photo');
    expect(classifyDocument('Grocery list: apples, bread')).toBe('other');
  });
});

describe('certificates and licenses', () => {
  it('reads name, issuer, holder, dates and number', () => {
    expect(readCertificate(CERT)).toEqual({
      holder: 'Robert Hayes',
      credential: expect.objectContaining({ kind: 'certificate', name: 'Certified Welding Inspector (CWI)', issuer: 'Example Welding Institute', holder: 'Robert Hayes', issued: '2019-03', expires: '2028-03', credentialId: 'CWI-1902847' }),
    });
    expect(readCertificate(LICENSE).credential).toEqual(
      expect.objectContaining({ kind: 'license', name: 'Registered Nurse License', issuer: 'Example State Board of Registered Nursing', holder: 'Maria Santos', issued: '2012-06', expires: '2027-05', credentialId: 'RN-482913', status: 'active' })
    );
    expect(readCertificate(PERSIAN).credential).toEqual(expect.objectContaining({ name: 'روش‌های تدریس آنلاین', holder: 'نرگس احمدی', issued: '1401-03', credentialId: '1401-7721' }));
    expect(isoMonth('03/05/2019')).toBe('2019-03');
    expect(isoMonth('5 March 2019')).toBe('2019-03');
  });

  it('reads a résumé\'s certificate lines and leaves awards out', () => {
    expect(credentialsFromLines(['Registered Nurse (RN), California Board of Registered Nursing, active', '• AWS Certified Welder: SMAW, GMAW (pipe and plate)', 'Certified Medical-Surgical Registered Nurse (CMSRN), 2020', 'Best Poster Award, 2022'])).toEqual([
      expect.objectContaining({ kind: 'license', name: 'Registered Nurse (RN)', issuer: 'California Board of Registered Nursing', status: 'active' }),
      expect.objectContaining({ kind: 'certificate', name: 'AWS Certified Welder: SMAW, GMAW (pipe and plate)' }),
      expect.objectContaining({ kind: 'certificate', name: 'Certified Medical-Surgical Registered Nurse (CMSRN)', issued: '2020' }),
    ]);
  });
});

describe('transcripts', () => {
  it('reads courses with units, grades and level, the institution and the GPA', () => {
    const t = readTranscript(TRANSCRIPT);
    expect(t.institution).toBe('Example State University');
    expect(t.gpa).toBe('3.78');
    expect(t.courses.map((c) => [c.course, c.units, c.grade, c.level])).toEqual([
      ['MATH 230 Advanced Engineering Mathematics', 3, 'A', 'graduate'],
      ['MATH 233 Numerical Analysis', 3, 'A-', 'graduate'],
      ['MATH 238 Partial Differential Equations', 3, 'B+', 'graduate'],
      ['ME 280 Finite Element Methods', 3, 'A', 'graduate'],
    ]);
  });
});

describe('images', () => {
  it('reads a certificate image through OCR and knows a portrait from a document', async () => {
    const cert = await parseDocument(path.join(here, 'fixtures', 'made-up-certificate.png'));
    expect(classifyDocument(cert.rawText, { isImage: true })).toBe('certificate');
    expect(readCertificate(cert.rawText).credential).toEqual(expect.objectContaining({ name: 'Certified Welding Inspector (CWI)', holder: 'Robert Hayes', issued: '2019-03' }));
    const photo = await parseDocument(path.join(here, 'fixtures', 'made-up-portrait.png'));
    expect(classifyDocument(photo.rawText, { isImage: true })).toBe('photo');
  }, 60_000);
});
