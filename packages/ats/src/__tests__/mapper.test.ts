import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { UserProfile } from '@kaarjoo/shared';
import { detectFieldsFromHtml } from '../detector.js';
import { mapFields } from '../mapper.js';

describe('ATS Profile and Answer Mapper', () => {
  const fixturesDir = path.resolve(__dirname, '../../fixtures');

  const mockProfile: UserProfile = {
    id: 'usr_test_123',
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    contact: {
      fullName: 'Ahmad Karimi',
      email: 'ahmad.karimi@example.com',
      phone: '+1 555-0199',
      location: 'San Francisco, CA',
      linkedinUrl: 'https://linkedin.com/in/ahmadkarimi',
      githubUrl: 'https://github.com/ahmadkarimi',
      portfolioUrl: 'https://ahmadkarimi.dev',
    },
    experiences: [
      {
        id: 'exp_1',
        title: 'Senior Software Engineer',
        company: 'Stripe',
        startDate: '2022-01',
        isCurrent: true,
        achievements: [],
        skillsUsed: ['TypeScript', 'Node.js'],
      },
    ],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    targetTitles: ['Senior Software Engineer'],
    workAuthorization: ['US'],
  };

  it('maps profile into Greenhouse fields with EEO decline and screening answers', () => {
    const html = fs.readFileSync(path.join(fixturesDir, 'greenhouse_mock.html'), 'utf-8');
    const fields = detectFieldsFromHtml(html);

    const mapping = mapFields(fields, {
      profile: mockProfile,
      tailoredResumePath: path.join(fixturesDir, 'test_resume.pdf'),
      coverLetterText: 'I am excited to apply for this engineering role at your company.',
      answers: {
        work_auth: 'Yes',
      },
    });

    expect(mapping.missingRequiredFields.length).toBe(0);

    const firstField = mapping.filledFields.find((f) => f.canonicalField === 'first_name');
    expect(firstField?.value).toBe('Ahmad');

    const lastField = mapping.filledFields.find((f) => f.canonicalField === 'last_name');
    expect(lastField?.value).toBe('Karimi');

    const emailField = mapping.filledFields.find((f) => f.canonicalField === 'email');
    expect(emailField?.value).toBe('ahmad.karimi@example.com');

    const eeoField = mapping.filledFields.find((f) => f.canonicalField === 'eeo_gender');
    expect(eeoField?.displayValue).toContain('decline');

    expect(mapping.reviewChecklist.length).toBeGreaterThanOrEqual(8);
  });

  it('flags missing required fields if candidate info is absent', () => {
    const html = fs.readFileSync(path.join(fixturesDir, 'greenhouse_mock.html'), 'utf-8');
    const fields = detectFieldsFromHtml(html);

    const incompleteProfile: UserProfile = {
      ...mockProfile,
      contact: {
        fullName: 'Unknown',
        email: 'test@example.com',
        // missing phone number
      },
    };

    const mapping = mapFields(fields, {
      profile: incompleteProfile,
    });

    expect(mapping.missingRequiredFields).toContain('Phone');
    const phoneChecklist = mapping.reviewChecklist.find((i) => i.id === 'phone');
    expect(phoneChecklist?.status).toBe('empty_required');
  });
});

describe('academic uploads (ADR 0002, Phase 7)', () => {
  const profile = {
    id: 'u',
    version: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    contact: { fullName: 'Sam Rivera', email: 'sam@example.com' },
    experiences: [],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    targetTitles: [],
    workAuthorization: [],
  } as unknown as UserProfile;
  const html = `<form>
    <label for="cv">Curriculum Vitae</label><input type="file" id="cv" name="cv">
    <label for="tp">Statement of Teaching Philosophy</label><input type="file" id="tp" name="tp">
    <label for="tr">Unofficial Transcripts</label><input type="file" id="tr" name="tr">
    <label for="eq">Equivalency Request</label><input type="file" id="eq" name="eq">
  </form>`;

  it('puts each finished document in its own field and never the CV in transcripts', () => {
    const fields = detectFieldsFromHtml(html);
    const mapping = mapFields(fields, {
      profile,
      tailoredResumePath: '/exports/resume.pdf',
      academicDocuments: { cv: '/exports/academic-cv.pdf', teaching_philosophy: '/exports/tp.pdf' },
    });
    const valueOf = (id: string) => mapping.filledFields.find((f) => f.fieldId === id)?.value;
    expect(valueOf('cv')).toBe('/exports/academic-cv.pdf');
    expect(valueOf('tp')).toBe('/exports/tp.pdf');
    expect(valueOf('tr')).toBeUndefined();
    expect(valueOf('eq')).toBeUndefined();
  });

  it('falls back to the résumé for a CV field when there is no academic CV', () => {
    const fields = detectFieldsFromHtml(html);
    const mapping = mapFields(fields, { profile, tailoredResumePath: '/exports/resume.pdf' });
    expect(mapping.filledFields.find((f) => f.fieldId === 'cv')?.value).toBe('/exports/resume.pdf');
    expect(mapping.filledFields.find((f) => f.fieldId === 'tp')?.value).toBeUndefined();
  });
});

describe('academic questions by meaning (ADR 0002, Phase 7)', () => {
  const profile = {
    id: 'u',
    version: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    contact: { fullName: 'Sam Rivera', email: 'sam@example.com' },
    experiences: [{ id: 'e1', title: 'Lab Manager', company: 'Example Labs', startDate: '2010-01', endDate: '2022-01', isCurrent: false, achievements: [], skillsUsed: [] }],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    targetTitles: [],
    workAuthorization: [],
  } as unknown as UserProfile;
  const html = `<form>
    <label for="mq">Do you possess the minimum qualifications as stated in the job announcement?</label><select id="mq" name="mq"><option value="">Select</option><option value="y">Yes</option><option value="n">No</option></select>
    <label for="eq">If not, are you applying on the basis of equivalency?</label><select id="eq" name="eq"><option value="">Select</option><option value="y">Yes</option><option value="n">No</option></select>
    <label for="ty">Number of years of teaching experience at a community college or university</label><input type="text" id="ty" name="ty">
    <label for="fd">Were any of your degrees earned outside of the United States?</label><select id="fd" name="fd"><option value="">Select</option><option value="y">Yes</option><option value="n">No</option></select>
  </form>`;
  const valueOf = (m: ReturnType<typeof mapFields>, id: string) => m.filledFields.find((f) => f.fieldId === id)?.displayValue;

  it('answers differently worded questions from the academic check', () => {
    const m = mapFields(detectFieldsFromHtml(html), {
      profile,
      answers: { 'academic:meets_minimum': 'Yes', 'academic:equivalency': 'No', 'academic:teaching_years': '3', 'academic:foreign_degree': 'Yes' },
    });
    expect(valueOf(m, 'mq')).toBe('Yes');
    expect(valueOf(m, 'eq')).toBe('No');
    expect(valueOf(m, 'ty')).toBe('3');
    expect(valueOf(m, 'fd')).toBe('Yes');
  });

  it('lets the user\'s own answer win and never puts total work years in college teaching years', () => {
    const m = mapFields(detectFieldsFromHtml(html), {
      profile,
      answers: { 'Do you possess the minimum qualifications as stated in the job announcement?': 'No', 'academic:meets_minimum': 'Yes' },
    });
    expect(valueOf(m, 'mq')).toBe('No');
    expect(valueOf(m, 'ty')).toBeUndefined();
    expect(valueOf(m, 'fd')).toBeUndefined();
  });
});

describe('the user\'s own uploaded files in forms (2026-12-03)', () => {
  const profile = {
    id: 'u', version: 1, createdAt: '', updatedAt: '', contact: { fullName: 'Maria Santos', email: 'maria@example.com' },
    experiences: [], education: [], skills: [], languages: [], certifications: [], targetTitles: [], workAuthorization: [],
  } as unknown as UserProfile;
  const html = `<form>
    <label for="lic">Copy of current RN license</label><input type="file" id="lic" name="lic">
    <label for="cert">BLS certificate</label><input type="file" id="cert" name="cert">
    <label for="ph">Photo</label><input type="file" id="ph" name="ph">
    <label for="tr">Official transcripts</label><input type="file" id="tr" name="tr">
    <label for="cv">Resume</label><input type="file" id="cv" name="cv">
  </form>`;
  it('puts each uploaded file in its own field and nothing else there', () => {
    const m = mapFields(detectFieldsFromHtml(html), {
      profile,
      tailoredResumePath: '/exports/resume.pdf',
      academicDocuments: { license_document: '/sources/lic.jpg', certificate_document: '/sources/bls.pdf', photo: '/sources/me.png', transcripts: '/sources/tr.pdf' },
    });
    const v = (id: string) => m.filledFields.find((f) => f.fieldId === id)?.value;
    expect([v('lic'), v('cert'), v('ph'), v('tr'), v('cv')]).toEqual(['/sources/lic.jpg', '/sources/bls.pdf', '/sources/me.png', '/sources/tr.pdf', '/exports/resume.pdf']);
    const none = mapFields(detectFieldsFromHtml(html), { profile, tailoredResumePath: '/exports/resume.pdf' });
    expect(none.filledFields.filter((f) => ['lic', 'cert', 'ph', 'tr'].includes(f.fieldId))).toEqual([]);
  });
});
