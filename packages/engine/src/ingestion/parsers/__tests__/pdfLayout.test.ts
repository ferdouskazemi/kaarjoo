import { describe, expect, it } from 'vitest';
import { layoutPageLines, normalizeShapedText, type LayoutPiece } from '../pdfLayout.js';

const piece = (text: string, x: number, y: number, width = text.length * 6, height = 10): LayoutPiece => ({ text, x, y, width, height });

describe('layoutPageLines', () => {
  it('reads a two-column page column by column, in the order the PDF stores it', () => {
    // Regression for 2026-12-01: lines were sorted top to bottom across both columns.
    const pieces = [
      piece('Omar Farooq', 21, 35),
      piece('Email:', 21, 77),
      piece('omar@example.org', 21, 91),
      piece('Skills', 21, 148),
      piece('Work Experience', 223, 33),
      piece('NordCloud GmbH - Lead DevOps Engineer', 223, 62),
      piece('2021 - Present', 223, 74),
    ];
    expect(layoutPageLines(pieces)).toEqual([
      'Omar Farooq',
      'Email:',
      'omar@example.org',
      'Skills',
      'Work Experience',
      'NordCloud GmbH - Lead DevOps Engineer',
      '2021 - Present',
    ]);
  });

  it('reads Persian stored letter by letter, left to right as drawn, in reading order', () => {
    // "بهرام توسلی" stored as presentation-form glyphs in visual order (resume_09).
    const glyphs: Array<[string, number, number]> = [
      ['ی', 498, 10], ['ﻠ', 508, 4], ['ﺳ', 512, 11], ['و', 523, 8], ['ﺗ', 531, 5],
      ['رام', 541, 18], ['ﮭ', 559, 8], ['ﺑ', 567, 5],
    ];
    const pieces = glyphs.map(([t, x, w]) => piece(t, x, 43, w));
    expect(layoutPageLines(pieces)).toEqual(['بهرام توسلی']);
  });

  it('keeps Latin text inside a Persian line left to right, with its punctuation', () => {
    const pieces = [piece('تهران، ایران', 400, 20, 60), piece(':', 462, 20, 3), piece('Location', 466, 20, 40)];
    expect(layoutPageLines(pieces)).toEqual(['Location: تهران، ایران']);
  });

  it('puts a right-to-left date range back in reading order', () => {
    const pieces = [piece('1400- 1397', 300, 50, 50), piece('نگار سیستم', 360, 50, 60)];
    expect(layoutPageLines(pieces)[0]).toBe('نگار سیستم 1397 - 1400');
  });

  it('falls back to top-to-bottom order when the stored order is scrambled', () => {
    const ys = [90, 10, 70, 30, 50, 20, 80, 40];
    const pieces = ys.map((y) => piece(`line at ${y}`, 20, y));
    expect(layoutPageLines(pieces)).toEqual([...ys].sort((a, b) => a - b).map((y) => `line at ${y}`));
  });

  it('turns presentation forms and ligatures into ordinary characters', () => {
    expect(normalizeShapedText('ﻣﮭﻧدس')).toBe('مهندس');
    expect(normalizeShapedText('ﬁnance')).toBe('finance');
    expect(normalizeShapedText('Plain text 2021')).toBe('Plain text 2021');
  });
});
