import { classifyRoleFamily } from './roleFamily.js';

/**
 * A job added by pasting its text (owner, 2026-12-06): for postings the app may not read itself,
 * such as LinkedIn's, whose robots.txt forbids automated access. The person copies the posting
 * and pastes it; nothing is fetched from the site.
 */
export interface PastedJobGuess {
  title?: string;
  company?: string;
  location?: string;
}

/** The most text kept from a paste (a long posting is about 15,000 characters). */
export const PASTED_JOB_MAX_CHARS = 40_000;
/** Less than this is not a job description (a title or a line copied by mistake). */
export const PASTED_JOB_MIN_CHARS = 80;

const ROLE_WORD =
  /\b(engineer|developer|programmer|architect|manager|designer|analyst|scientist|researcher|instructor|professor|lecturer|faculty|teacher|tutor|nurse|physician|therapist|pharmacist|coordinator|specialist|assistant|associate|director|officer|consultant|administrator|accountant|auditor|technician|lead|intern|representative|advisor|adviser|writer|editor|recruiter|operator|supervisor|executive|strategist|head of|vp|president)\b/i;
/** Lines that are part of the page around the posting, not its title or company. */
const NOISE =
  /^(about( the)? (job|company|us|the role)|apply|easy apply|save|share|show more|show less|see more|report this job|promoted|actively recruiting|be an early applicant|\d+ applicants?|over \d+ applicants|reposted|posted|responses managed|how you match|people you can reach out to|meet the hiring team|job description|description|overview|requirements|qualifications|responsibilities)\b/i;
const AGO = /\b(\d+\s+(minute|hour|day|week|month)s?\s+ago|just now|today|yesterday)\b/i;
const PLACE_WORD = /\b(remote|hybrid|on-?site|united states|usa|canada|united kingdom|germany|worldwide)\b/i;
/** "San Diego, CA", "Berlin, Germany" (capitals matter here, so not case-blind). */
const CITY_COMMA = /\b[A-Z][a-z]+(?:\s[A-Z][a-z]+)*,\s*(?:[A-Z]{2}\b|[A-Z][a-z]+)/;
const LOCATION_HINT = { test: (s: string) => PLACE_WORD.test(s) || CITY_COMMA.test(s) };

function looksLikeTitle(line: string): boolean {
  if (line.length < 3 || line.length > 110 || NOISE.test(line) || AGO.test(line)) return false;
  if (/[.!?]$/.test(line) && line.split(' ').length > 8) return false; // a sentence
  return ROLE_WORD.test(line) || classifyRoleFamily(line) !== 'other';
}

/** A company line names no role ("Example Health Clinic" is a company, "Registered Nurse" a role). */
function looksLikeCompany(line: string): boolean {
  return line.length >= 2 && line.length <= 70 && !ROLE_WORD.test(line) && !NOISE.test(line) && !AGO.test(line) && !/applicant/i.test(line);
}

function cleanPart(s: string): string {
  return s.replace(/\s+/g, ' ').replace(/^[\s·•|,-]+|[\s·•|,-]+$/g, '').trim();
}

/**
 * The job title, company and place a pasted posting most likely names, from its first lines
 * (LinkedIn and most boards start with "Title" and "Company · City, ST (Hybrid) · 2 days ago",
 * or "Title at Company"). Only a suggestion: the person checks it before the job is added.
 */
export function guessPastedJob(text: string): PastedJobGuess {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 15);
  const guess: PastedJobGuess = {};

  // "Senior Engineer at Acme Corp"
  for (const line of lines.slice(0, 5)) {
    const m = /^(.{3,90}?)\s+(?:at|@)\s+(.{2,70})$/i.exec(line);
    if (m && looksLikeTitle(m[1]) && !AGO.test(m[2])) {
      guess.title = cleanPart(m[1]);
      guess.company = cleanPart(m[2]);
      break;
    }
  }

  // "Acme Corp · San Diego, CA (Hybrid) · 2 weeks ago · 100+ applicants"
  for (const line of lines) {
    const parts = line.split(/\s+[·•|]\s+/).map(cleanPart).filter(Boolean);
    if (parts.length < 2) continue;
    const place = parts.find((p) => LOCATION_HINT.test(p) && !AGO.test(p) && !/applicant/i.test(p));
    const company = parts[0] !== place && looksLikeCompany(parts[0]) ? parts[0] : undefined;
    if (place && !guess.location) guess.location = place.replace(/\s*\((remote|hybrid|on-?site)\)/i, ' ($1)').trim();
    if (company && !guess.company) guess.company = company;
    if (guess.location && guess.company) break;
  }

  if (!guess.title) guess.title = lines.find(looksLikeTitle);
  if (!guess.company && guess.title) {
    // The line after the title, when it is short and not a place, a time or a section heading.
    const next = lines[lines.indexOf(guess.title) + 1];
    if (next && looksLikeCompany(next) && !LOCATION_HINT.test(next)) guess.company = next;
  }
  if (!guess.location) {
    const place = lines.find((l) => l.length <= 60 && LOCATION_HINT.test(l) && !looksLikeTitle(l) && !AGO.test(l));
    if (place) guess.location = cleanPart(place);
  }
  return guess;
}

/** The pasted text as the job's description: tidy line breaks, at most PASTED_JOB_MAX_CHARS. */
export function cleanPastedJobText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2028\u2029]/g, '\n')
    .replace(/[ \t ]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, PASTED_JOB_MAX_CHARS);
}
