import type { UserProfile } from '@kaarjoo/shared';
import { isEmployerDescription } from './extractors/experience.js';

/**
 * Last touches on a reading (the rules' and the AI's alike), found on the owner's résumé
 * (2026-12-02): dates as written ("2022 Dec"), a name in capitals ("LAYLA HAIDARI") that forms
 * would get as is, the school's city in the school's name, an employer description as a location.
 */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FULL_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function monthOf(word: string): string | null {
  const w = word.toLowerCase().replace(/\.$/, '');
  const i = MONTHS.indexOf(w.slice(0, 3));
  if (i < 0 || !(w.length === 3 || (w === 'sept') || FULL_MONTHS[i].startsWith(w))) return null;
  return String(i + 1).padStart(2, '0');
}

/** "2022 Dec", "Dec 2022", "December, 2022", "12/2022", "2022/12" as "2022-12"; anything else unchanged. */
export function normalizeMonthYear<T extends string | null | undefined>(value: T): T {
  if (!value) return value;
  const v = value.trim();
  let m = /^((?:19|20)\d{2})\s+([A-Za-z]{3,9}\.?)$/.exec(v);
  if (m && monthOf(m[2])) return `${m[1]}-${monthOf(m[2])}` as T;
  m = /^([A-Za-z]{3,9}\.?),?\s+((?:19|20)\d{2})$/.exec(v);
  if (m && monthOf(m[1])) return `${m[2]}-${monthOf(m[1])}` as T;
  m = /^((?:19|20)\d{2})[/.-](\d{1,2})$/.exec(v);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return `${m[1]}-${m[2].padStart(2, '0')}` as T;
  m = /^(\d{1,2})[/.-]((?:19|20)\d{2})$/.exec(v);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return `${m[2]}-${m[1].padStart(2, '0')}` as T;
  return value;
}

/** "LAYLA HAIDARI" as "Layla Haidari"; a name with any lower-case letter is left as written. */
export function properCaseName<T extends string | null | undefined>(name: T): T {
  if (!name || !/[A-Z]/.test(name) || /[a-z]/.test(name)) return name;
  return name.toLowerCase().replace(/(^|[\s'’-])([a-z])/g, (_, before: string, c: string) => before + c.toUpperCase()) as T;
}

/** "Kabul University, Kabul, Afghanistan" as "Kabul University" ("University of X, Berkeley" stays). */
export function institutionName(text: string): string {
  const parts = text.split(/\s*,\s*/);
  if (parts.length > 1 && /\b(?:university|college|institute|polytechnic|academy)$/i.test(parts[0])) return parts[0];
  return text;
}

/** The profile with the touches above (changed in place and returned). */
export function tidyProfile(profile: UserProfile): UserProfile {
  if (profile.contact) profile.contact.fullName = properCaseName(profile.contact.fullName);
  for (const job of profile.experiences ?? []) {
    job.startDate = normalizeMonthYear(job.startDate);
    job.endDate = normalizeMonthYear(job.endDate);
    if (isEmployerDescription(job.location)) job.location = null;
  }
  for (const degree of profile.education ?? []) {
    if (degree.institution) degree.institution = institutionName(degree.institution);
    degree.startDate = normalizeMonthYear(degree.startDate);
    degree.endDate = normalizeMonthYear(degree.endDate);
  }
  return profile;
}

/**
 * A summary paragraph at the top of a résumé without a "Summary" heading ("With over three years
 * of experience in American startups, I am ..."): the first run of prose lines in the header.
 */
export function summaryFromHeader(lines: string[]): string | undefined {
  const words = (l: string) => l.trim().split(/\s+/).length;
  const labelOrBullet = (l: string) => /^[^:：]{2,40}[:：]/.test(l) || /^[-*•·–—]/.test(l);
  const prose = (l: string) =>
    words(l) >= 6 && !/@|https?:\/\/|www\./i.test(l) && (l.match(/[•·|]/g) ?? []).length < 2 && !labelOrBullet(l);
  const start = lines.findIndex((l) => prose(l) && words(l) >= 10);
  if (start < 0) return undefined;
  const out = [lines[start].trim()];
  for (let i = start + 1; i < lines.length && out.length < 10; i++) {
    const line = lines[i].trim();
    const unfinished = !/[.!?]$/.test(out[out.length - 1]);
    if (prose(line) || (unfinished && line && !labelOrBullet(line) && (line.match(/[•·|]/g) ?? []).length < 2)) out.push(line);
    else break;
  }
  const text = out.join(' ').replace(/\s+/g, ' ').trim();
  return text.length >= 40 ? text.slice(0, 1200) : undefined;
}
