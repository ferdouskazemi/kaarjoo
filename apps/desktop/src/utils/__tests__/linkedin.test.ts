import { describe, expect, it } from 'vitest';
import { linkedinJobSearchUrl } from '../linkedin.js';

describe('LinkedIn job search link (2026-12-06)', () => {
  it('puts the desired titles and the place into LinkedIn search terms', () => {
    const url = new URL(linkedinJobSearchUrl({ titles: ['Front-End Developer', 'WordPress Designer'], location: 'Pasadena, CA' })!);
    expect(url.origin + url.pathname).toBe('https://www.linkedin.com/jobs/search/');
    expect(url.searchParams.get('keywords')).toBe('"Front-End Developer" OR "WordPress Designer"');
    expect(url.searchParams.get('location')).toBe('Pasadena, CA');
    expect(url.searchParams.has('f_WT')).toBe(false);
  });

  it('uses one title as it is, at most three, the Remote filter, and no place "Remote"', () => {
    expect(new URL(linkedinJobSearchUrl({ titles: ['Nurse'], location: 'Remote', remote: true })!).search).toBe('?keywords=Nurse&f_WT=2');
    const many = new URL(linkedinJobSearchUrl({ titles: ['A Engineer', 'B Engineer', 'C Engineer', 'D Engineer'] })!);
    expect(many.searchParams.get('keywords')!.split(' OR ')).toHaveLength(3);
  });

  it('gives no link without a title to search for', () => {
    expect(linkedinJobSearchUrl({ titles: [' ', ''] })).toBeNull();
  });
});
