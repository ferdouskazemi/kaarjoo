import { describe, expect, it } from 'vitest';
import { describeApplication, findReviewWindowHolder } from '../reviewWindow.js';

const apps = [
  { id: 'a1', status: 'ready_to_fill', jobTitle: 'Front End Developer', company: 'Brixio' },
  { id: 'a2', status: 'needs_review', jobTitle: 'Front-end Developer', company: 'Ethereum Community Fund' },
  { id: 'a4', status: 'needs_user', jobTitle: 'Closed window', company: 'Y' },
  { id: 'a3', status: 'withdrawn', jobTitle: 'Old', company: 'X' },
];

describe('findReviewWindowHolder', () => {
  it('finds the other application that still holds the review window', () => {
    expect(findReviewWindowHolder(apps, 'a1')?.id).toBe('a2');
  });

  it('never returns the application that was just started', () => {
    expect(findReviewWindowHolder(apps, 'a2')).toBeUndefined();
  });

  it('describes the holder as "title · company"', () => {
    expect(describeApplication(findReviewWindowHolder(apps, 'a1'))).toBe(
      'Front-end Developer · Ethereum Community Fund'
    );
    expect(describeApplication(undefined)).toBe('');
  });
});
