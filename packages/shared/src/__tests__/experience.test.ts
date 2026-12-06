import { describe, expect, it } from 'vitest';
import { monthIndex, yearsOfExperience } from '../experience.js';

const NOW = new Date(2026, 11, 1); // 2026-12

describe('yearsOfExperience', () => {
  it('adds up dated jobs, counting overlapping months once', () => {
    const result = yearsOfExperience(
      [
        { startDate: '2018-01', endDate: '2020-12' }, // 3 years
        { startDate: '2020-06', endDate: '2021-12' }, // overlaps; adds 2021 only
        { startDate: '2023-01', isCurrent: true }, // 2023-01 .. 2026-12 = 4 years
      ],
      NOW
    );
    expect(result).toMatchObject({ years: 8, jobs: 3, since: '2018-01' });
  });

  it('reads the date spellings résumés use and treats "Present" as now', () => {
    expect(yearsOfExperience([{ startDate: 'March 2021', endDate: 'Present' }], NOW)?.years).toBe(5);
    expect(yearsOfExperience([{ startDate: '03/2021', endDate: '2022-02' }], NOW)?.years).toBe(1);
    expect(monthIndex('2021')).toBe(2021 * 12);
    expect(monthIndex('Sept. 2020')).toBe(2020 * 12 + 8);
  });

  it('never guesses: undated or unreadable jobs are left out, and none means no answer', () => {
    expect(yearsOfExperience([{ startDate: null }, { startDate: 'sometime' }], NOW)).toBeNull();
    expect(yearsOfExperience([{ startDate: '2020-01', endDate: 'a while' }], NOW)).toBeNull();
    expect(yearsOfExperience([], NOW)).toBeNull();
    expect(yearsOfExperience([{ startDate: '2026-06', isCurrent: true }], NOW)).toEqual({ years: 0, months: 7, jobs: 1, since: '2026-06' });
  });
});
