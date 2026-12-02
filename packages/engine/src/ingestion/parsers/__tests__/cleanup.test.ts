import { describe, expect, it } from 'vitest';
import { normalizeBullets, removeRepeatedPageHeaders } from '../cleanup.js';
import { extractEducation } from '../../extractors/education.js';

describe('document clean-up (from a real two-page résumé, 2026-12-02)', () => {
  it('turns symbol-font bullets into ordinary bullets', () => {
    const symbolBullet = String.fromCharCode(0xf0b7);
    expect(normalizeBullets(`Tasks:\n${symbolBullet} Implemented the official website.\n${symbolBullet}Designed UI & UX.`)).toBe(
      'Tasks:\n• Implemented the official website.\n• Designed UI & UX.'
    );
  });

  it('removes the page header repeated at the top of later pages, and only there', () => {
    const page1 = 'Jane Doe\nKabul, Afghanistan\njane@example.com • +93 70 000 0000\nResume\nFront-End Developer\nPROFESSIONAL EXPERIENCE\nExample Corp • 2022 – current';
    const page2 = 'Jane Doe\nKabul, Afghanistan\njane@example.com • +93 70 000 0000\nResume\nTechnologies: React, TypeScript\nExample Studio • 2020 – 2022';
    const [, cleaned] = removeRepeatedPageHeaders([page1, page2]);
    expect(cleaned).toBe('Technologies: React, TypeScript\nExample Studio • 2020 – 2022');
  });

  it('keeps a date written as "2018 Jan" out of the school\'s name', () => {
    const [edu] = extractEducation('Kabul University, Kabul, Afghanistan 2018 Jan – 2022 Dec\nB.Sc in Computer Science');
    expect(edu.institution).toBe('Kabul University, Kabul, Afghanistan');
  });
});
