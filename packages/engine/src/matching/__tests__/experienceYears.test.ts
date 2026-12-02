import { describe, expect, it } from 'vitest';
import type { UserProfile } from '@kaarjoo/shared';
import { calculateTotalExperienceYears } from '../hardFilters.js';

const profileWith = (experiences: Array<{ startDate: string; endDate?: string | null; isCurrent?: boolean }>) =>
  ({ experiences: experiences.map((e, i) => ({ id: `e${i}`, title: 'Developer', company: `C${i}`, achievements: [], skillsUsed: [], ...e })) }) as unknown as UserProfile;

describe('years of experience', () => {
  it('counts overlapping jobs once (a part-time job next to a full-time one)', () => {
    // Four jobs held at the same time, like the owner's résumé: 2022-08 to 2024-07 is 2 years.
    const years = calculateTotalExperienceYears(
      profileWith([
        { startDate: '2022-08', endDate: '2024-07' },
        { startDate: '2022-08', endDate: '2024-07' },
        { startDate: '2023-11', endDate: '2024-07' },
        { startDate: '2023', endDate: '2024-07' },
      ])
    );
    expect(years).toBe(2);
  });

  it('adds jobs that do not overlap', () => {
    expect(calculateTotalExperienceYears(profileWith([{ startDate: '2018-01', endDate: '2019-12' }, { startDate: '2021-01', endDate: '2021-12' }]))).toBe(3);
  });

  it('is 0 without dated jobs', () => {
    expect(calculateTotalExperienceYears({ experiences: [] } as unknown as UserProfile)).toBe(0);
  });
});
