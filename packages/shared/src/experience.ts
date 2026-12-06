/**
 * Facts application forms ask for that can be worked out from the résumé alone. Nothing here
 * guesses: a job without a readable start date is left out, and no dated job means no answer.
 */

export interface DatedExperience {
  startDate?: string | null;
  endDate?: string | null;
  isCurrent?: boolean | null;
}

export interface YearsOfExperience {
  /** Whole years, rounded down (overlapping jobs are counted once). */
  years: number;
  /** The same time in months (overlapping jobs counted once). */
  months: number;
  /** How many jobs had a readable start date. */
  jobs: number;
  /** The earliest start, as YYYY-MM. */
  since: string;
}

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * A Persian (Solar Hijri) year and month as a Gregorian month index: Farvardin starts around
 * 21 March, so month 1 is about April and Dey (10) about January of the next Gregorian year.
 */
export function jalaliMonthIndex(year: number, month?: number): number {
  const m = month && month >= 1 && month <= 12 ? month : 1;
  const gYear = year + (m >= 10 ? 622 : 621);
  const gMonth = ((m + 2) % 12) + 1;
  return gYear * 12 + gMonth - 1;
}

/** Years 1300-1499 in a résumé are Persian years (1396 is 2017), never Gregorian ones. */
const isJalaliYear = (y: number) => y >= 1300 && y <= 1499;

/** A month index (year * 12 + month - 1) for "2021-03", "03/2021", "March 2021", "2021", or a Persian year ("1396", "1397-07"). */
export function monthIndex(value?: string | null): number | null {
  const v = (value ?? '').trim();
  if (!v) return null;
  const iso = /^(\d{4})-(\d{1,2})\b/.exec(v);
  if (iso && isJalaliYear(Number(iso[1]))) return jalaliMonthIndex(Number(iso[1]), Number(iso[2]));
  if (iso) return Number(iso[1]) * 12 + Number(iso[2]) - 1;
  const slash = /^(\d{1,2})\/(\d{4})$/.exec(v);
  if (slash) return Number(slash[2]) * 12 + Number(slash[1]) - 1;
  const named = /^([A-Za-z]{3,})\.?\s+(\d{4})$/.exec(v);
  if (named) {
    const m = MONTH_NAMES.indexOf(named[1].slice(0, 3).toLowerCase());
    if (m >= 0) return Number(named[2]) * 12 + m;
  }
  const year = /^(\d{4})$/.exec(v);
  if (year && isJalaliYear(Number(year[1]))) return jalaliMonthIndex(Number(year[1]));
  if (year) return Number(year[1]) * 12;
  return null;
}

const PRESENT = /^(present|current|now|today|ongoing)$/i;

/** Total time in dated jobs, counting overlapping jobs once. */
export function yearsOfExperience(experiences: readonly DatedExperience[] | null | undefined, now: Date = new Date()): YearsOfExperience | null {
  const nowIdx = now.getFullYear() * 12 + now.getMonth();
  const spans: Array<[number, number]> = [];
  for (const exp of experiences ?? []) {
    const start = monthIndex(exp.startDate);
    if (start === null || start > nowIdx) continue;
    const endRaw = (exp.endDate ?? '').trim();
    let end = exp.isCurrent || PRESENT.test(endRaw) ? nowIdx : monthIndex(endRaw);
    if (end === null) continue; // an end we cannot read: leave the job out rather than guess
    end = Math.min(end, nowIdx);
    if (end >= start) spans.push([start, end + 1]); // the end month counts
  }
  if (spans.length === 0) return null;
  spans.sort((a, b) => a[0] - b[0]);
  let months = 0;
  let [curStart, curEnd] = spans[0];
  for (const [s, e] of spans.slice(1)) {
    if (s <= curEnd) curEnd = Math.max(curEnd, e);
    else {
      months += curEnd - curStart;
      [curStart, curEnd] = [s, e];
    }
  }
  months += curEnd - curStart;
  const first = spans[0][0];
  return {
    years: Math.floor(months / 12),
    months,
    jobs: spans.length,
    since: `${Math.floor(first / 12)}-${String((first % 12) + 1).padStart(2, '0')}`,
  };
}

const DEGREE_LEVELS: Array<{ level: number; rx: RegExp; names: string[] }> = [
  { level: 5, rx: /\b(ph\.?\s?d|doctor(ate|al)?|d\.?phil)\b/i, names: ['Doctorate', 'Doctoral', 'PhD', 'Doctor of Philosophy'] },
  { level: 4, rx: /\b(m\.?\s?sc|m\.?\s?s|m\.?\s?a|mba|m\.?\s?eng|m\.?\s?tech|master'?s?)\b/i, names: ["Master's Degree", "Master's", 'Master', 'Masters'] },
  { level: 3, rx: /\b(b\.?\s?sc|b\.?\s?s|b\.?\s?a|b\.?\s?eng|b\.?\s?tech|bachelor'?s?|licen[cs]e)\b/i, names: ["Bachelor's Degree", "Bachelor's", 'Bachelor', 'Bachelors'] },
  { level: 2, rx: /\bassociate'?s?\b/i, names: ["Associate's Degree", "Associate's", 'Associate'] },
  { level: 1, rx: /\b(high school|secondary|diploma|ged)\b/i, names: ['High School', 'High School Diploma', 'High school or equivalent'] },
];

/** Level and common spellings of a degree ("BSc Computer Science" -> Bachelor's), or null. */
export function degreeLevel(degree?: string): { level: number; names: string[] } | null {
  if (!degree) return null;
  const hit = DEGREE_LEVELS.find((d) => d.rx.test(degree));
  return hit ? { level: hit.level, names: hit.names } : null;
}

export type CvAnswerKey =
  | 'current_company'
  | 'current_title'
  | 'years_of_experience'
  | 'education_degree'
  | 'education_school'
  | 'education_field'
  | 'education_end_year';

interface CvFactsInput {
  experiences?: ReadonlyArray<DatedExperience & { company?: string | null; title?: string | null }> | null;
  education?: ReadonlyArray<{
    institution?: string | null;
    degree?: string | null;
    fieldOfStudy?: string | null;
    field?: string | null;
    endDate?: string | null;
  }> | null;
}

/**
 * The values forms receive from the résumé for the "Application answers" page, picked the same
 * way the form mapper picks them: the current job (or the first listed), the first education
 * entry, the highest degree, and years of experience from dated jobs.
 */
export function cvAnswerFacts(
  profile: CvFactsInput,
  now: Date = new Date()
): { values: Partial<Record<CvAnswerKey, string>>; years: YearsOfExperience | null } {
  const experiences = profile.experiences ?? [];
  const current = experiences.find((e) => e.isCurrent) ?? experiences[0];
  const education = profile.education ?? [];
  const first = education[0];
  const best = [...education]
    .map((d) => ({ raw: d.degree ?? undefined, lvl: degreeLevel(d.degree ?? undefined) }))
    .sort((x, y) => (y.lvl?.level ?? 0) - (x.lvl?.level ?? 0))[0];
  const endIdx = monthIndex(first?.endDate);
  const years = yearsOfExperience(experiences, now);
  const values: Partial<Record<CvAnswerKey, string>> = {
    current_company: current?.company?.trim() || undefined,
    current_title: current?.title?.trim() || undefined,
    years_of_experience: years ? String(years.years) : undefined,
    education_degree: (best?.raw || first?.degree || '').trim() || undefined,
    education_school: first?.institution?.trim() || undefined,
    education_field: (first?.fieldOfStudy || first?.field || '').trim() || undefined,
    education_end_year: endIdx === null ? undefined : String(Math.floor(endIdx / 12)),
  };
  return { values, years };
}
