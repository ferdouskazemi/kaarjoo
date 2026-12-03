import { describe, expect, it } from 'vitest';
import { commuteMinutes, distanceKm, estimateIncome, loadCheck, loadRuleStateOf, normalizePay, PART_TIME_LOAD_RULES } from '../academic/income.js';

const pay = (amount: number, unit: string, max?: number) => ({ amount, unit: unit as never, max, evidence: '' });

describe('pay normalisation', () => {
  it('turns each kind of pay into per course and per unit', () => {
    expect(normalizePay(pay(4500, 'course'))).toMatchObject({ perCourse: { min: 4500, max: 4500 }, perUnit: { min: 1500, max: 1500 }, estimated: false });
    expect(normalizePay(pay(1800, 'lhe', 2100))).toMatchObject({ perCourse: { min: 5400, max: 6300 }, perUnit: { min: 1800, max: 2100 }, estimated: true, assumed: ['units_per_course'] });
    expect(normalizePay(pay(1250, 'credit_hour'))?.perCourse).toEqual({ min: 3750, max: 3750 });
    // 3 units x 1 hour x 17.5 weeks = 52.5 class hours.
    expect(normalizePay(pay(80, 'hour'))?.perCourse).toEqual({ min: 4200, max: 4200 });
    expect(normalizePay(pay(80, 'hour'), { unitsPerCourse: 4, weeksPerTerm: 11, weeklyHoursPerUnit: 1 })?.perCourse).toEqual({ min: 3520, max: 3520 });
    expect(normalizePay(pay(72000, 'year'))?.perMonth).toEqual({ min: 6000, max: 6000 });
    expect(normalizePay(pay(9000, 'semester'))?.perTerm).toEqual({ min: 9000, max: 9000 });
    expect(normalizePay(undefined)).toBeNull();
    expect(normalizePay(pay(0, 'course'))).toBeNull();
  });
});

describe('income across colleges', () => {
  it('adds courses per term, per month and per year, and checks each college\'s load', () => {
    const e = estimateIncome(
      [
        { id: 'a', title: 'Biology Instructor', institution: 'Example Valley College', courses: 2, perCourse: 5400 },
        { id: 'b', title: 'Biology Lab Instructor', institution: 'Example Valley College', courses: 2, perCourse: 4800 },
        { id: 'c', title: 'Adjunct Biology', institution: 'Example Coast College', courses: 1, perCourse: 4500 },
        { id: 'd', title: 'Not chosen', institution: 'Example Hills College', courses: 0, perCourse: 5000 },
      ],
      { termsPerYear: 2, termMonths: 4 }
    );
    expect(e.perTerm).toBe(2 * 5400 + 2 * 4800 + 4500);
    expect(e.perMonthDuringTerm).toBe(Math.round(24900 / 4));
    expect(e.perYear).toBe(49800);
    expect(e.perMonthAveraged).toBe(4150);
    expect(e.courses).toBe(5);
    const valley = e.byInstitution.find((g) => g.institution === 'Example Valley College')!;
    expect(valley).toMatchObject({ courses: 4, units: 12, load: { maxUnits: 10, over: true } });
    expect(e.byInstitution.find((g) => g.institution === 'Example Coast College')!.load.over).toBe(false);
    expect(e.byInstitution).toHaveLength(2);
  });

  it('knows the California part-time rule and leaves other states to the user', () => {
    expect(PART_TIME_LOAD_RULES.CA.share).toBe(0.67);
    expect(loadRuleStateOf('Los Angeles, CA')).toBe('CA');
    expect(loadRuleStateOf('Sacramento, California, United States')).toBe('CA');
    expect(loadRuleStateOf('Austin, TX')).toBeNull();
    expect(loadCheck(9, { fullLoadUnits: 15, share: 0.67 })).toEqual({ units: 9, maxUnits: 10, over: false });
    expect(loadCheck(12, { fullLoadUnits: 12, share: 1 }).over).toBe(false);
  });
});

describe('distance and commute', () => {
  it('measures straight-line distance and estimates the drive', () => {
    // Two made-up points about 0.5 degrees of latitude apart (~55.6 km).
    const km = distanceKm({ lat: 34.0, lon: -118.0 }, { lat: 34.5, lon: -118.0 });
    expect(km).toBeGreaterThan(55);
    expect(km).toBeLessThan(56.5);
    expect(commuteMinutes(30, 60)).toBe(39);
    expect(commuteMinutes(30, 0)).toBe(0);
  });
});
