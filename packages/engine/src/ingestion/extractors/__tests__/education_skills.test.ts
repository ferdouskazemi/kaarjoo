import { describe, it, expect } from 'vitest';
import { extractEducation } from '../education.js';
import { extractSkills } from '../skills.js';

describe('Education Extractor', () => {
  it('extracts Persian education items with Jalali dates', () => {
    const text = `
      کارشناسی مهندسی نرم‌افزار | دانشگاه کابل
      ۱۳۹۲ تا ۱۳۹۶
    `;

    const items = extractEducation(text);
    expect(items.length).toBeGreaterThanOrEqual(1);
    expect(items[0].degree).toBe('کارشناسی');
    expect(items[0].fieldOfStudy).toBe('مهندسی نرم‌افزار');
    expect(items[0].institution).toContain('دانشگاه کابل');
    expect(items[0].startDate).toBe('1392');
    expect(items[0].endDate).toBe('1396');
  });

  it('extracts English education items with Gregorian dates', () => {
    const text = `
      Bachelor of Science in Computer Science - Herat University
      2015 to 2019
    `;

    const items = extractEducation(text);
    expect(items.length).toBe(1);
    expect(items[0].degree).toBe('Bachelor of Science');
    expect(items[0].fieldOfStudy).toBe('Computer Science');
    expect(items[0].institution).toContain('Herat University');
    expect(items[0].startDate).toBe('2015');
    expect(items[0].endDate).toBe('2019');
  });
});

describe('Education Extractor: one entry per degree, with the degree as written', () => {
  it('joins a school line and the degree line under it, and splits degree and field', () => {
    // Regression for 2026-12-01: these were two entries, the degree stored as "bachelor".
    const items = extractEducation(`Kabul Polytechnic University
Bachelor of Science in Computer Engineering
2015 to 2019`);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      institution: 'Kabul Polytechnic University',
      degree: 'Bachelor of Science',
      fieldOfStudy: 'Computer Engineering',
      startDate: '2015',
      endDate: '2019',
    });
  });

  it('reads Persian and short degree spellings', () => {
    const fa = extractEducation(`دانشگاه صنعتی شریف
کارشناسی ارشد in مهندسی کامپیوتر
1395 to 1397`);
    expect(fa[0]).toMatchObject({ institution: 'دانشگاه صنعتی شریف', degree: 'کارشناسی ارشد', fieldOfStudy: 'مهندسی کامپیوتر' });
    const short = extractEducation('MSc, Software Engineering | Example Tech Institute | 2018 - 2020');
    expect(short[0]).toMatchObject({ degree: 'MSc', fieldOfStudy: 'Software Engineering', institution: 'Example Tech Institute', endDate: '2020' });
    const two = extractEducation(`Example State University
BSc Computer Science
2011 - 2015
Example Tech Institute
MSc Data Science
2016 - 2018`);
    expect(two.map((e) => [e.institution, e.degree, e.fieldOfStudy, e.endDate])).toEqual([
      ['Example State University', 'BSc', 'Computer Science', '2015'],
      ['Example Tech Institute', 'MSc', 'Data Science', '2018'],
    ]);
  });

  it('does not read a credential-evaluation note as another degree', () => {
    // 2026-12-05: "Degree evaluation: U.S. equivalency of a Master of Science" became a fourth degree.
    const items = extractEducation(`Ph.D. in Chemistry, Example University of Technology, 2014
M.Sc. in Analytical Chemistry, Example University, 2009
Foreign credential evaluation: course-by-course, Example Evaluators, 2022
U.S. equivalency: Master of Science in Chemistry`);
    expect(items.map((e) => [e.degree, e.fieldOfStudy, e.institution, e.endDate])).toEqual([
      ['Ph.D', 'Chemistry', 'Example University of Technology', '2014'],
      ['M.Sc', 'Analytical Chemistry', 'Example University', '2009'],
    ]);
    // The school first, and a year on the line under it.
    const other = extractEducation(`Example State University, Example City, M.A. in History
2011
M.S., Chemistry
Example Valley College | 2016`);
    expect(other.map((e) => [e.degree, e.fieldOfStudy, e.institution, e.endDate])).toEqual([
      ['M.A', 'History', 'Example State University, Example City', '2011'],
      ['M.S', 'Chemistry', 'Example Valley College', '2016'],
    ]);
  });
});

describe('Skills Extractor with Taxonomy', () => {
  it('maps Persian and English skill aliases to canonical taxonomy', () => {
    const text = `
      مهارت‌های فنی:
      تسلط به ری‌اکت و پایتون و نودجی‌اس
      همچنین تجربه‌ی کار با Docker, PostgreSQL, و Redis
    `;

    const skills = extractSkills(text);
    const names = skills.map((s) => s.name);

    expect(names).toContain('React');
    expect(names).toContain('Python');
    expect(names).toContain('Node.js');
    expect(names).toContain('Docker');
    expect(names).toContain('PostgreSQL');
    expect(names).toContain('Redis');
  });

  it('extracts Angular, Vue, finance, nurse, and uncatalogued explicit SKILLS tokens', () => {
    const accountantSkills = extractSkills('', [
      'Technical Skills: IFRS, Microsoft Excel, QuickBooks, Budgeting, CustomLedgerX, Angular, Vue',
    ]).map((s) => s.name);

    expect(accountantSkills).toContain('IFRS');
    expect(accountantSkills).toContain('Microsoft Excel');
    expect(accountantSkills).toContain('QuickBooks');
    expect(accountantSkills).toContain('Budgeting');
    expect(accountantSkills).toContain('CustomLedgerX');
    expect(accountantSkills).toContain('Angular');
    expect(accountantSkills).toContain('Vue.js');

    const nurseSkills = extractSkills('', [
      'Patient Care, Emergency Triage, ICU, EMR, Vital Signs, Wound Care, ACLS',
    ]).map((s) => s.name);

    expect(nurseSkills).toContain('Patient Care');
    expect(nurseSkills).toContain('Triage');
    expect(nurseSkills).toContain('ICU / Critical Care');
    expect(nurseSkills).toContain('EMR / EHR');
    expect(nurseSkills).toContain('Vital Signs Monitoring');
    expect(nurseSkills).toContain('Wound Care');
  });
});
