import { describe, expect, it } from 'vitest';
import { cleanPastedJobText, guessPastedJob, PASTED_JOB_MAX_CHARS } from '../pastedJob.js';

// A job added by pasting its text (2026-12-06). Made-up postings in the layouts boards use.
describe('guessPastedJob', () => {
  it('reads a LinkedIn-style copy: title, then "Company · Place · when · applicants"', () => {
    const text = [
      'Senior Frontend Engineer',
      'Northwind Labs · San Diego, CA (Hybrid) · 2 weeks ago · Over 100 applicants',
      'Promoted by hirer · Actively reviewing applicants',
      'About the job',
      'Northwind Labs is hiring a Senior Frontend Engineer to build our customer portal in React and TypeScript.',
    ].join('\n');
    expect(guessPastedJob(text)).toEqual({ title: 'Senior Frontend Engineer', company: 'Northwind Labs', location: 'San Diego, CA (Hybrid)' });
  });

  it('reads "Title at Company"', () => {
    const g = guessPastedJob('Adjunct Instructor, Biology at Example Community College\nPasadena, CA\nTeach general biology lecture and lab sections.');
    expect(g.title).toBe('Adjunct Instructor, Biology');
    expect(g.company).toBe('Example Community College');
    expect(g.location).toBe('Pasadena, CA');
  });

  it('reads title and company on their own lines', () => {
    const g = guessPastedJob('Registered Nurse\nExample Health Clinic\nRemote\nWe are looking for a registered nurse for our telehealth team.');
    expect(g).toEqual({ title: 'Registered Nurse', company: 'Example Health Clinic', location: 'Remote' });
  });

  it('guesses nothing it cannot see: a description without a header', () => {
    const g = guessPastedJob('About the job\nWe build tools for teachers. You will plan lessons with our product team and run workshops.');
    expect(g.company).toBeUndefined();
    expect(g.location).toBeUndefined();
  });
});

describe('cleanPastedJobText', () => {
  it('tidies line breaks and keeps at most the limit', () => {
    expect(cleanPastedJobText('Line one  \r\n\r\n\r\n\r\nLine two\u2028Line three')).toBe('Line one\n\nLine two\nLine three');
    expect(cleanPastedJobText('x'.repeat(PASTED_JOB_MAX_CHARS + 10))).toHaveLength(PASTED_JOB_MAX_CHARS);
  });
});
