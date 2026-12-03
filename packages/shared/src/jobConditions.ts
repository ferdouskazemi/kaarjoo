/**
 * Conditions a job ad states (visa sponsorship, work authorization, years of experience, degree,
 * security clearance, language), read by rules only, and how the candidate stands against each:
 * met, unmet or unknown. They are shown next to the match score, never folded into it, and an
 * unknown is never guessed into a yes or no (JobApplyAI's eligibility report, career-agent's
 * rules_extract; 2026-12-02).
 */

import { degreeLevel } from './experience.js';
import { cleanJobText } from './htmlText.js';

export type JobConditionKind = 'visa' | 'authorization' | 'experience' | 'degree' | 'clearance' | 'language';
export type JobConditionStatus = 'met' | 'unmet' | 'unknown';

export interface JobCondition {
  kind: JobConditionKind;
  status: JobConditionStatus;
  /** The ad's own words. */
  evidence: string;
  /** Visa: offered or not. Authorization: the country. Experience: minimum years. Degree: level name. Language: the language. */
  value?: string | number | boolean;
}

export interface CandidateFacts {
  /** Years of experience, overlapping jobs counted once. */
  years?: number | null;
  /** Highest degree (any spelling: "B.Sc", "Master's"). */
  degrees?: string[];
  /** The candidate's answer: will they need visa sponsorship? */
  needsSponsorship?: boolean | null;
  /** Countries the candidate may already work in (ISO-ish names: "United States", "US", "Germany"). */
  workAuthorization?: string[];
  /** Answer to "Are you legally authorized to work in the United States?" */
  usAuthorized?: boolean | null;
  languages?: string[];
}

const clip = (s: string, i: number, len: number) => {
  const start = Math.max(0, s.lastIndexOf('\n', i) + 1);
  const endNl = s.indexOf('\n', i + len);
  return s.slice(start, endNl < 0 ? undefined : endNl).replace(/[*_#>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
};

const NO_SPONSOR =
  /\b(?:(?:unable|not able|cannot|can ?not|can't|won't|will not|do not|don't|does not|doesn't|are not able|is not able|not in a position)\s+(?:to\s+)?(?:provide|offer|sponsor|support|consider)\s+(?:\w+\s+){0,3}?(?:visa|sponsorship|work permits?)|no (?:visa )?sponsorship|sponsorship (?:is )?not (?:available|provided|offered|possible)|without (?:the need for )?(?:current or future )?(?:visa |employer )?sponsorship|not (?:eligible|able) for (?:visa )?sponsorship)/i;
const YES_SPONSOR =
  /\b(?:visa sponsorship (?:is )?(?:available|provided|offered|possible)|(?:we|company) (?:can|will|do|does) (?:provide |offer )?(?:visa )?sponsor(?:ship)?|sponsorship (?:is )?available|(?:relocation|visa) (?:and visa )?support (?:is )?(?:available|provided|offered))/i;
const AUTH =
  /\b(?:must|need to|needs to|required to|should)\s+(?:be\s+)?(?:legally\s+)?(?:authori[sz]ed|eligible|permitted|able)\s+to\s+work\s+in\s+(?:the\s+)?([A-Z][A-Za-z.]+(?:\s+[A-Z][A-Za-z.]+){0,3})/;
const CITIZEN = /\b(u\.?s\.? citizens? only|must be (?:a )?u\.?s\.? citizen|u\.?s\.? citizenship (?:is )?required|green card holders?|permanent residents? only|eu citizens? only|right to work in the uk)\b/i;
const CLEARANCE = /\b(active (?:security )?clearance|security clearance|secret clearance|ts\/sci|top secret clearance|public trust clearance)\b/i;
const YEARS = /\b(?:at least |minimum (?:of )?|more than |over )?(\d{1,2})\s*\+?\s*(?:(?:-|–|to)\s*(\d{1,2})\s*)?\+?\s*years?(?:'|’)?\s+(?:of\s+)?(?:[\w/&-]+\s+){0,5}?(?:experience|exp\b)/i;
const DEGREE =
  /\b(ph\.?\s?d|doctorate|master'?s(?: degree)?|mba|m\.?sc|bachelor'?s(?: degree)?|b\.?sc|ba\/bs|bs\/ba|undergraduate degree|university degree|college degree|associate'?s degree|high school diploma)\b/i;
const OR_EQUIVALENT = /\bor (?:equivalent|comparable|related) (?:practical |work |professional )?(?:experience|combination)\b/i;
const LANGUAGE =
  /\b(?:fluent|fluency|proficien(?:t|cy)|native|business[- ]level|excellent|strong)\s+(?:written and spoken\s+|spoken and written\s+|level of\s+|command of\s+)?(?:in\s+)?(english|german|french|spanish|dutch|italian|portuguese|arabic|persian|farsi|dari|pashto|turkish|russian|polish|swedish|japanese|mandarin|chinese)\b/i;
const LANGUAGE_NAMES = new Set(['english', 'german', 'french', 'spanish', 'dutch', 'italian', 'portuguese', 'arabic', 'persian', 'dari', 'pashto', 'turkish', 'russian', 'polish', 'swedish', 'japanese', 'mandarin', 'chinese']);
/** Sentences about the employer's age or a preferred extra, not a requirement. */
const NOT_A_REQUIREMENT = /\b(founded|in business|for over|company|track record|nice to have|preferred|bonus|a plus|ideally)\b/i;

const COUNTRY_ALIASES: Array<[RegExp, string]> = [
  [/^(u\.?s\.?a?|united states(?: of america)?|america)$/i, 'United States'],
  [/^(u\.?k\.?|united kingdom|great britain|england)$/i, 'United Kingdom'],
  [/^(eu|european union|europe)$/i, 'European Union'],
];
const countryName = (raw: string) => {
  // "United States. We are unable ..." -> "United States".
  const t = raw.split(/[.;:,](?:\s|$)/)[0].replace(/[.,;:]+$/, '').trim();
  for (const [rx, name] of COUNTRY_ALIASES) if (rx.test(t)) return name;
  return t;
};

/** The conditions an ad states, without judging the candidate yet. */
export function readJobConditions(description: string): JobCondition[] {
  // An ad that still holds HTML is read (and quoted as evidence) without its tags.
  const text = cleanJobText(description);
  const out: JobCondition[] = [];
  const no = NO_SPONSOR.exec(text);
  const yes = no ? null : YES_SPONSOR.exec(text);
  if (no) out.push({ kind: 'visa', status: 'unknown', value: false, evidence: clip(text, no.index, no[0].length) });
  else if (yes) out.push({ kind: 'visa', status: 'unknown', value: true, evidence: clip(text, yes.index, yes[0].length) });

  const auth = AUTH.exec(text);
  const citizen = CITIZEN.exec(text);
  if (auth) out.push({ kind: 'authorization', status: 'unknown', value: countryName(auth[1]), evidence: clip(text, auth.index, auth[0].length) });
  else if (citizen) {
    const c = citizen[1].toLowerCase();
    const country = /u\.?s|green card|permanent/.test(c) ? 'United States' : /eu/.test(c) ? 'European Union' : 'United Kingdom';
    out.push({ kind: 'authorization', status: 'unknown', value: country, evidence: clip(text, citizen.index, citizen[0].length) });
  }

  const clearance = CLEARANCE.exec(text);
  if (clearance) out.push({ kind: 'clearance', status: 'unknown', evidence: clip(text, clearance.index, clearance[0].length) });

  // The first "N years of experience" that is a requirement (not the company's age or a bonus).
  for (const m of text.matchAll(new RegExp(YEARS.source, 'gi'))) {
    const line = clip(text, m.index ?? 0, m[0].length);
    if (NOT_A_REQUIREMENT.test(line)) continue;
    let min = Number(m[1]);
    if (/more than|over/i.test(m[0])) min += 1;
    if (min < 1 || min > 25) continue;
    out.push({ kind: 'experience', status: 'unknown', value: min, evidence: line });
    break;
  }

  for (const m of text.matchAll(new RegExp(DEGREE.source, 'gi'))) {
    const line = clip(text, m.index ?? 0, m[0].length);
    if (/\b(preferred|nice to have|bonus|a plus|ideally)\b/i.test(line)) continue;
    // A degree "or equivalent experience" is not a hard requirement.
    if (OR_EQUIVALENT.test(line)) break;
    out.push({ kind: 'degree', status: 'unknown', value: m[1], evidence: line });
    break;
  }

  const seen = new Set<string>();
  for (const m of text.matchAll(new RegExp(LANGUAGE.source, 'gi'))) {
    const evidence = clip(text, m.index ?? 0, m[0].length);
    // "Fluent in English and German": every language joined to the first one.
    const tail = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 60);
    const joined = /^((?:\s*(?:,|and|or|&)\s*[A-Z][a-z]+)+)/.exec(tail)?.[1] ?? '';
    const langs = [m[1], ...joined.split(/,|and|or|&/).map((w) => w.trim())]
      .map((l) => l.toLowerCase().replace('farsi', 'persian'))
      .filter((l) => LANGUAGE_NAMES.has(l));
    for (const lang of langs) {
      if (seen.has(lang) || seen.size >= 3) continue;
      seen.add(lang);
      out.push({ kind: 'language', status: 'unknown', value: lang, evidence });
    }
  }
  return out;
}

const sameCountry = (a: string, b: string) => countryName(a).toLowerCase() === countryName(b).toLowerCase();

/** The ad's conditions, each judged against what the candidate's profile and answers say. */
export function checkJobConditions(description: string, facts: CandidateFacts): JobCondition[] {
  return readJobConditions(description).map((c) => {
    switch (c.kind) {
      case 'visa':
        if (c.value === false && facts.needsSponsorship === true) return { ...c, status: 'unmet' };
        if (c.value === false && facts.needsSponsorship === false) return { ...c, status: 'met' };
        if (c.value === true) return { ...c, status: 'met' };
        return c;
      case 'authorization': {
        const country = String(c.value ?? '');
        const listed = facts.workAuthorization?.some((w) => sameCountry(w, country));
        if (listed) return { ...c, status: 'met' };
        if (country === 'United States' && facts.usAuthorized === true) return { ...c, status: 'met' };
        if (country === 'United States' && facts.usAuthorized === false) return { ...c, status: 'unmet' };
        return c;
      }
      case 'experience': {
        if (typeof facts.years !== 'number') return c;
        const min = Number(c.value);
        // Within half a year counts: résumé dates are often months only.
        return { ...c, status: facts.years + 0.5 >= min ? 'met' : 'unmet' };
      }
      case 'degree': {
        const need = degreeLevel(String(c.value))?.level ?? (/university|college|undergraduate/i.test(String(c.value)) ? 3 : undefined);
        const have = Math.max(0, ...(facts.degrees ?? []).map((d) => degreeLevel(d)?.level ?? 0));
        if (!need || have === 0) return c;
        return { ...c, status: have >= need ? 'met' : 'unmet' };
      }
      case 'language': {
        const lang = String(c.value);
        const known = (facts.languages ?? []).some((l) => l.toLowerCase().includes(lang) || (lang === 'persian' && /farsi|dari|فارسی|دری/i.test(l)));
        return known ? { ...c, status: 'met' } : c;
      }
      default:
        return c;
    }
  });
}
