import { describe, expect, it } from 'vitest';
import { compareNewestFirst, isOldPosting, isPostedWithin, postingAgeDays } from '../postingAge.js';
import { formatRelativeTime } from '../formatters.js';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

describe('posting age', () => {
  it('uses the board date and never treats a posting without one as new', () => {
    expect(postingAgeDays(ago(10), NOW)).toBeCloseTo(10);
    expect(postingAgeDays(null, NOW)).toBeNull();
    expect(isPostedWithin(ago(10), '30', NOW)).toBe(true);
    expect(isPostedWithin(ago(40), '30', NOW)).toBe(false);
    expect(isPostedWithin(undefined, '90', NOW)).toBe(false);
    expect(isPostedWithin(undefined, 'any', NOW)).toBe(true);
    expect(isOldPosting(ago(61), NOW)).toBe(true);
    expect(isOldPosting(ago(59), NOW)).toBe(false);
    expect(isOldPosting(undefined, NOW)).toBe(false);
  });

  it('sorts newest first with undated postings last', () => {
    const dates = [ago(30), undefined, ago(2), ago(200)];
    expect([...dates].sort(compareNewestFirst)).toEqual([ago(2), ago(30), ago(200), undefined]);
  });

  it('says old dates in months and years', () => {
    expect(formatRelativeTime(new Date(Date.now() - 120 * 86_400_000), 'en')).toBe('4 months ago');
    expect(formatRelativeTime(new Date(Date.now() - 400 * 86_400_000), 'en')).toBe('last year');
    expect(formatRelativeTime(new Date(Date.now() - 10 * 86_400_000), 'en')).toBe('10 days ago');
  });
});
