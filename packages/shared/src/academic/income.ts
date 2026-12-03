import type { AcademicPay } from './academicPosting.js';

/**
 * Life and income (ADR 0002, Phase 10): pay from an ad normalised per course and per unit,
 * a term, monthly and yearly income estimate across several colleges, part-time load limits,
 * and straight-line distance with a commute estimate from the user's own speed. Every figure is
 * an estimate from stated assumptions the user can change; nothing is fetched.
 */

export interface PayAssumptions {
  /** Units (credit hours) of a typical course. */
  unitsPerCourse: number;
  /** Teaching weeks in a term (semester about 17.5, quarter about 11). */
  weeksPerTerm: number;
  /** Weekly class hours per unit (1 for lecture). */
  weeklyHoursPerUnit: number;
}

export const DEFAULT_PAY_ASSUMPTIONS: PayAssumptions = { unitsPerCourse: 3, weeksPerTerm: 17.5, weeklyHoursPerUnit: 1 };

export interface Range {
  min: number;
  max: number;
}

export interface NormalizedPay {
  perCourse?: Range;
  perUnit?: Range;
  /** For a salaried post (monthly or yearly pay). */
  perMonth?: Range;
  /** Pay for the whole term's assignment (the ad's own unit). */
  perTerm?: Range;
  /** True when the figure needed an assumption (units per course, weeks, hours). */
  estimated: boolean;
  /** Which assumptions were used. */
  assumed: Array<'units_per_course' | 'weeks_per_term' | 'hours_per_unit'>;
}

const range = (min: number, max: number, k = 1): Range => ({ min: Math.round(min * k), max: Math.round(max * k) });

/** Pay per course and per unit from what the ad states (per LHE, unit, credit hour, course, hour...). */
export function normalizePay(pay: AcademicPay | undefined | null, a: PayAssumptions = DEFAULT_PAY_ASSUMPTIONS): NormalizedPay | null {
  if (!pay || !(pay.amount > 0)) return null;
  const min = pay.amount;
  const max = pay.max && pay.max >= pay.amount ? pay.max : pay.amount;
  const units = Math.max(0.5, a.unitsPerCourse);
  switch (pay.unit) {
    case 'course':
      return { perCourse: range(min, max), perUnit: range(min, max, 1 / units), estimated: false, assumed: [] };
    case 'unit':
    case 'credit_hour':
    case 'lhe':
      // A lecture hour equivalent is about one unit of a lecture course.
      return { perUnit: range(min, max), perCourse: range(min, max, units), estimated: true, assumed: ['units_per_course'] };
    case 'hour': {
      const hours = units * a.weeklyHoursPerUnit * a.weeksPerTerm;
      return { perCourse: range(min, max, hours), perUnit: range(min, max, hours / units), estimated: true, assumed: ['units_per_course', 'weeks_per_term', 'hours_per_unit'] };
    }
    case 'semester':
      return { perTerm: range(min, max), estimated: false, assumed: [] };
    case 'month':
      return { perMonth: range(min, max), estimated: false, assumed: [] };
    case 'year':
      return { perMonth: range(min, max, 1 / 12), estimated: false, assumed: [] };
    default:
      return null;
  }
}

/** Part-time load rules known by state; elsewhere the user sets the share (and checks the contract). */
export const PART_TIME_LOAD_RULES: Record<string, { share: number; source: string }> = {
  CA: { share: 0.67, source: 'California Education Code 87482.5: part-time faculty teach not more than 67% of a full-time load in one district.' },
};

export interface LoadSettings {
  /** Units in a full-time load per term at one college (15 is common). */
  fullLoadUnits: number;
  /** Share of a full load a part-time instructor may teach at one college or district. */
  share: number;
}

export const DEFAULT_LOAD: LoadSettings = { fullLoadUnits: 15, share: 0.67 };

export interface LoadCheck {
  units: number;
  maxUnits: number;
  over: boolean;
}

export function loadCheck(units: number, s: LoadSettings = DEFAULT_LOAD): LoadCheck {
  const maxUnits = Math.floor(s.fullLoadUnits * s.share * 10) / 10;
  return { units, maxUnits, over: units > maxUnits + 1e-9 };
}

export interface PlanItem {
  id: string;
  title: string;
  institution: string;
  courses: number;
  perCourse: number;
  unitsPerCourse?: number;
}

export interface IncomeSettings {
  termsPerYear: number;
  /** Months a term lasts, for the monthly figure while teaching. */
  termMonths: number;
}

export const DEFAULT_INCOME: IncomeSettings = { termsPerYear: 2, termMonths: 4 };

export interface IncomeEstimate {
  perTerm: number;
  /** While the term lasts. */
  perMonthDuringTerm: number;
  perYear: number;
  /** The year's income spread over twelve months (including months without teaching). */
  perMonthAveraged: number;
  courses: number;
  byInstitution: Array<{ institution: string; courses: number; units: number; perTerm: number; load: LoadCheck }>;
}

/** Income from teaching several courses at several colleges in one term, and over a year. */
export function estimateIncome(items: PlanItem[], income: IncomeSettings = DEFAULT_INCOME, load: LoadSettings = DEFAULT_LOAD, unitsPerCourse = DEFAULT_PAY_ASSUMPTIONS.unitsPerCourse): IncomeEstimate {
  const active = items.filter((i) => i.courses > 0 && i.perCourse > 0);
  const groups = new Map<string, { institution: string; courses: number; units: number; perTerm: number }>();
  for (const i of active) {
    const key = i.institution.trim().toLowerCase();
    const g = groups.get(key) ?? { institution: i.institution.trim(), courses: 0, units: 0, perTerm: 0 };
    g.courses += i.courses;
    g.units += i.courses * (i.unitsPerCourse ?? unitsPerCourse);
    g.perTerm += i.courses * i.perCourse;
    groups.set(key, g);
  }
  const perTerm = Math.round(active.reduce((sum, i) => sum + i.courses * i.perCourse, 0));
  const perYear = Math.round(perTerm * Math.max(0, income.termsPerYear));
  return {
    perTerm,
    perMonthDuringTerm: Math.round(perTerm / Math.max(1, income.termMonths)),
    perYear,
    perMonthAveraged: Math.round(perYear / 12),
    courses: active.reduce((sum, i) => sum + i.courses, 0),
    byInstitution: [...groups.values()].map((g) => ({ ...g, perTerm: Math.round(g.perTerm), load: loadCheck(g.units, load) })),
  };
}

/** The US state code a location names ("Los Angeles, CA" or "California" -> "CA"), when it is one we know a rule for. */
export function loadRuleStateOf(location?: string | null): string | null {
  if (!location) return null;
  if (/\b(?:CA|California)\b/.test(location)) return 'CA';
  return null;
}

/** Straight-line distance in kilometres between two points (latitude, longitude in degrees). */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Minutes of commute from a straight-line distance, the user's usual speed and a road detour factor. */
export function commuteMinutes(straightKm: number, speedKmh: number, detour = 1.3): number {
  if (!(speedKmh > 0)) return 0;
  return Math.round(((straightKm * detour) / speedKmh) * 60);
}
