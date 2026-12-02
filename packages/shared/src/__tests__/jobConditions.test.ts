import { describe, expect, it } from 'vitest';
import { checkJobConditions, readJobConditions } from '../jobConditions.js';

const AD = `## About us
Founded 12 years ago, we have been in business for over 10 years.

## Requirements
- 3+ years of professional experience with React and TypeScript
- Bachelor's degree in Computer Science
- Fluent in English and German
- You must be legally authorized to work in the United States. We are unable to provide visa sponsorship for this role.

## Nice to have
- 8 years of experience leading teams (preferred)`;

describe('job conditions', () => {
  it("reads the ad's conditions, skipping the company's age and preferred extras", () => {
    const c = readJobConditions(AD);
    const by = Object.fromEntries(c.map((x) => [x.kind === 'language' ? `language:${x.value}` : x.kind, x.value]));
    expect(by).toEqual({
      visa: false,
      authorization: 'United States',
      experience: 3,
      degree: "Bachelor's degree",
      'language:english': 'english',
      'language:german': 'german',
    });
    expect(c.find((x) => x.kind === 'visa')?.evidence).toContain('unable to provide visa sponsorship');
  });

  it('judges each condition against the profile and answers, leaving what it cannot know as unknown', () => {
    const c = checkJobConditions(AD, {
      years: 4.1,
      degrees: ['B.Sc'],
      needsSponsorship: true,
      usAuthorized: false,
      languages: ['English', 'Persian'],
    });
    const by = Object.fromEntries(c.map((x) => [x.kind === 'language' ? `language:${x.value}` : x.kind, x.status]));
    expect(by).toEqual({
      visa: 'unmet',
      authorization: 'unmet',
      experience: 'met',
      degree: 'met',
      'language:english': 'met',
      'language:german': 'unknown',
    });
  });

  it('treats "or equivalent experience" degrees as not required and "more than 3 years" as 4', () => {
    const c = readJobConditions('Requirements:\n- More than 3 years of experience in sales\n- BA/BS or equivalent experience');
    expect(c.find((x) => x.kind === 'experience')?.value).toBe(4);
    expect(c.find((x) => x.kind === 'degree')).toBeUndefined();
  });

  it('finds offered sponsorship, citizenship and clearance', () => {
    expect(readJobConditions('Visa sponsorship is available for this role.').find((x) => x.kind === 'visa')?.value).toBe(true);
    expect(readJobConditions('U.S. citizens only due to export rules.').find((x) => x.kind === 'authorization')?.value).toBe('United States');
    expect(readJobConditions('Requires an active TS/SCI clearance.').some((x) => x.kind === 'clearance')).toBe(true);
    expect(readJobConditions('We build great tools.')).toEqual([]);
  });
});
