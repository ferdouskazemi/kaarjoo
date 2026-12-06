import { describe, expect, it } from 'vitest';
import { monthIndex, yearsOfExperience } from '@kaarjoo/shared';
import { detectSectionType } from '../sections.js';
import { extractExperiences, titleLike } from '../extractors/experience.js';
import { extractContactInfo, extractHeaderLocation } from '../extractors/contact.js';
import { splitDegreeAndField } from '../extractors/education.js';
import { layoutPageLines, type LayoutPiece } from '../parsers/pdfLayout.js';
import { extractAcademicProfile } from '../../academic/extractProfile.js';

// Reading problems found on made-up academic CVs (2026-12-03); every rule here is general.

describe('academic CV headings', () => {
  it('reads teaching, research and appointments as jobs, and publications, references and the like as other parts', () => {
    for (const h of ['TEACHING EXPERIENCE', 'Research Experience', 'Academic Appointments', 'Clinical Experience', 'Professional Experience'])
      expect([h, detectSectionType(h)]).toEqual([h, 'experience']);
    for (const h of ['PUBLICATIONS', 'Conference Presentations', 'Grants and Fellowships', 'Research Interests', 'Service', 'Courses Taught', 'Professional Memberships', 'References', 'Graduate Coursework in Mathematics', 'مقالات', 'دروس تدریس‌شده'])
      expect([h, detectSectionType(h)]).toEqual([h, 'other']);
    for (const h of ['Licenses and Certifications', 'CERTIFICATIONS', 'Publications:']) expect(detectSectionType(h)).not.toBe('unknown');
    expect(detectSectionType('سوابق تدریس')).toBe('experience');
    // A sentence that only mentions a heading word is not a heading.
    expect(detectSectionType('مدرس اقتصاد با پنج سال تجربه تدریس در دانشگاه‌های مختلف کشور')).toBe('unknown');
  });
});

describe('jobs in PDFs without bullet marks', () => {
  it('takes a short Title Case line above "Employer, City | dates" as the title and keeps duties', () => {
    const items = extractExperiences(
      [
        'Welding Inspector',
        'Example Pipeline Services, Bakersfield, CA | 2019 – Present',
        'Inspect pipeline welds to API 1104 and AWS D1.1',
        'Pipe Welder',
        'Example Energy Construction, Bakersfield, CA | 2013 – 2019',
        'Structural and pipe welding in refinery shutdowns',
      ].join('\n')
    );
    expect(items.map((e) => [e.title, e.company, e.location])).toEqual([
      ['Welding Inspector', 'Example Pipeline Services', 'Bakersfield, CA'],
      ['Pipe Welder', 'Example Energy Construction', 'Bakersfield, CA'],
    ]);
    expect(items[1].achievements).toEqual(['Structural and pipe welding in refinery shutdowns']);
    expect(titleLike('Part-Time Welding Instructor (evenings)')).toBe(true);
    expect(titleLike('Structural and pipe welding in refinery shutdowns')).toBe(false);
  });

  it('keeps the months of "Aug 2021 – Present" and Persian "مهر ۱۳۹۷ – تیر ۱۴۰۲"', () => {
    const [a] = extractExperiences('Adjunct Instructor, Biology\nExample Valley College, Pasadena, CA | Aug 2021 – Present');
    expect([a.company, a.location, a.startDate, a.isCurrent]).toEqual(['Example Valley College', 'Pasadena, CA', '2021-08', true]);
    const [b] = extractExperiences('مدرس حق‌التدریس اقتصاد\nدانشگاه نمونه | مهر ۱۳۹۷ – تیر ۱۴۰۲');
    expect([b.startDate, b.endDate]).toEqual(['1397-07', '1402-04']);
  });
});

describe('Persian years in counts', () => {
  it('reads years 1300-1499 as Persian years', () => {
    expect(monthIndex('1396')).toBe(2017 * 12 + 3); // Farvardin 1396 is about April 2017
    expect(monthIndex('1402-04')).toBe(2023 * 12 + 6); // Tir 1402 is about July 2023
    // A current job since 1396 is about nine years, not 630.
    const y = yearsOfExperience([{ startDate: '1396', isCurrent: true }], new Date('2026-12-03'));
    expect(y?.years).toBeGreaterThanOrEqual(9);
    expect(y?.years).toBeLessThan(11);
  });
});

describe('US contact details', () => {
  it('reads a US phone as US, "00 1" as international, and "City, ST ZIP" as the location', () => {
    const c = extractContactInfo([{ pageNumber: 1, text: 'Layla Rahimi\nBiology Instructor\nPasadena, CA 91106 | layla@example.com | (626) 555-0142' }]);
    expect(c?.phone).toBe('+1 626 555 0142');
    expect(c?.location).toBe('Pasadena, CA');
    expect(extractContactInfo([{ pageNumber: 1, text: 'نرگس احمدی\nnarges@example.com | ۰۰۱-۲۱۳-۵۵۵-۰۱۷۶' }])?.phone).toBe('+1 213 555 0176');
    expect(extractContactInfo([{ pageNumber: 1, text: 'Ahmad\nahmad@example.com | 0799 123 456' }])?.phone).toMatch(/^\+93/);
    expect(extractHeaderLocation(['Austin, Texas'])).toBe('Austin, Texas');
    expect(extractHeaderLocation(['لس‌آنجلس، کالیفرنیا'])).toBe('لس‌آنجلس، کالیفرنیا');
  });
});

describe('degrees and references', () => {
  it('reads "Ph.D., Analytical Chemistry" without a leftover dot', () => {
    expect(splitDegreeAndField('Ph.D., Analytical Chemistry')).toEqual({ degree: 'Ph.D', fieldOfStudy: 'Analytical Chemistry' });
  });

  it('reads one-line references', () => {
    const p = extractAcademicProfile(
      'REFERENCES\nDr. Maria Ortega, Professor of Biology, Example State University, maria@example.edu, (323) 555-0110\nDr. James Lee, Chair, Department of Biology, Example Valley College, jlee@example.edu'
    );
    expect(p.references.map((r) => [r.name, r.title, r.institution, r.email])).toEqual([
      ['Dr. Maria Ortega', 'Professor of Biology', 'Example State University', 'maria@example.edu'],
      ['Dr. James Lee', 'Chair', 'Example Valley College', 'jlee@example.edu'],
    ]);
  });
});

describe('right-to-left PDF lines', () => {
  const glyphs = (text: string, x: number, y = 100, w = 6): LayoutPiece[] => [...text].map((c, i) => ({ text: c, x: x + i * w, y, width: w, height: 12 }));
  it('keeps digits stored one glyph at a time in order, and orders separate numbers right to left', () => {
    // "دانشگاه | ۱۳۹۶" drawn: digits left (x 10..), word right (x 200).
    const line1 = layoutPageLines([...glyphs('۱۳۹۶', 10), { text: '|', x: 50, y: 100, width: 4, height: 12 }, { text: 'دانشگاه', x: 200, y: 100, width: 40, height: 12 }]);
    expect(line1[0]).toContain('۱۳۹۶');
    // "۱۳۹۷ - ۱۴۰۰" in a Persian line is drawn "1400 - 1397" left to right, as whole numbers.
    const line2 = layoutPageLines([
      { text: '1400', x: 10, y: 100, width: 24, height: 12 },
      { text: '-', x: 40, y: 100, width: 4, height: 12 },
      { text: '1397', x: 50, y: 100, width: 24, height: 12 },
      { text: 'سابقه', x: 200, y: 100, width: 30, height: 12 },
    ]);
    expect(line2[0]).toMatch(/1397 - 1400/);
  });
});
