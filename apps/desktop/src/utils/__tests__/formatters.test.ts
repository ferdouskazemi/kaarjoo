import { describe, it, expect } from 'vitest';
import { formatDate, formatDateTime, formatNumber, toPersianDigits } from '../formatters.js';

describe('formatters (locale digits)', () => {
  const date = new Date(2026, 10, 29, 9, 5); // 29 Nov 2026 = 1405/09/08 (Jalali)

  it('converts ASCII digits to Persian digits', () => {
    expect(toPersianDigits('1405/09/08 · 12')).toBe('۱۴۰۵/۰۹/۰۸ · ۱۲');
  });

  it('formats Jalali dates with Persian digits in fa', () => {
    expect(formatDate(date, 'fa')).toBe('۱۴۰۵/۰۹/۰۸');
    expect(formatDateTime(date, 'fa')).toBe('۱۴۰۵/۰۹/۰۸ ۰۹:۰۵');
  });

  it('keeps Gregorian dates with Latin digits in en', () => {
    expect(formatDate(date, 'en')).toBe('Nov 29, 2026');
  });

  it('formats numbers with Persian digits in fa', () => {
    expect(formatNumber(1234, 'fa')).toBe('۱٬۲۳۴');
    expect(formatNumber(1234, 'en')).toBe('1,234');
  });
});
