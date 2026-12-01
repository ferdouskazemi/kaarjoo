import { describe, expect, it } from 'vitest';
import { isRemoteLocation, isUsLocation, nonUsCountry } from '../locations.js';
import { boardFacts, slugGuesses } from '../build-directory.js';

describe('isUsLocation', () => {
  it.each([
    ['San Francisco, CA', undefined, true],
    ['New York, NY; London, UK', undefined, true],
    ['Remote - US', undefined, true],
    ['Remote (United States)', undefined, true],
    ['Austin, Texas', undefined, true],
    ['Seattle', undefined, true],
    ['Anywhere', 'US', true],
    ['', 'United States', true],
    ['London, United Kingdom', undefined, false],
    ['Toronto, CA', undefined, false],
    ['Bengaluru, India', undefined, false],
    ['Berlin', 'DE', false],
    ['Remote', undefined, false],
    ['Sydney, New South Wales', undefined, false],
  ])('%s (%s) -> %s', (text, country, expected) => {
    expect(isUsLocation(text, country)).toBe(expected);
  });
});

describe('nonUsCountry and isRemoteLocation', () => {
  it('names the country of a non-US posting', () => {
    expect(nonUsCountry('Dublin, Ireland')).toBe('IE');
    expect(nonUsCountry('Anywhere', 'gb')).toBe('GB');
    expect(nonUsCountry('Remote')).toBeNull();
  });
  it('spots remote postings', () => {
    expect(isRemoteLocation('Remote - US')).toBe(true);
    expect(isRemoteLocation('Chicago, IL')).toBe(false);
  });
});

describe('boardFacts', () => {
  it('derives US share, remote share and role families from postings only', () => {
    const facts = boardFacts([
      {
        title: 'Senior Frontend Engineer',
        location: 'Remote - US',
        remote: true,
      },
      { title: 'Account Executive', location: 'New York, NY' },
      { title: 'Backend Engineer', location: 'London, UK' },
      { title: 'Product Designer', location: 'Remote' },
    ]);
    expect(facts.openings).toBe(4);
    expect(facts.usShare).toBeCloseTo(2 / 3); // the plain "Remote" posting has no country
    expect(facts.remoteShare).toBe(0.5);
    expect(facts.topCountry).toBe('US');
    expect(facts.roleFamilies.frontend).toBe(1);
  });

  it('labels a mostly non-US board by its main country', () => {
    const facts = boardFacts([
      { title: 'Engineer', location: 'Berlin, Germany' },
      { title: 'Engineer', location: 'Munich, Germany' },
      { title: 'Engineer', location: 'Boston, MA' },
    ]);
    expect(facts.topCountry).toBe('DE');
  });
});

describe('slugGuesses', () => {
  it('derives joined and hyphenated slugs, or uses explicit hints', () => {
    expect(slugGuesses('Warby Parker').slugs).toEqual(['warbyparker', 'warby-parker']);
    expect(slugGuesses("Harry's").slugs).toEqual(['harrys']);
    expect(slugGuesses('Block|block,square')).toEqual({
      name: 'Block',
      slugs: ['block', 'square'],
    });
  });
});
