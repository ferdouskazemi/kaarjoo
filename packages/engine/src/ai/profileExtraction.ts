import type { GbnfJsonSchema } from 'node-llama-cpp';
import { normalizeForEvidenceMatch } from './prompts.js';

/**
 * Reading a résumé with the local instruct model: the model structures the text (which line is
 * the job title, which the company, where the degree ends and the field of study begins), and
 * every value it returns must appear in the résumé text, or it is dropped. The model never adds
 * a fact; it only decides where facts that are already written belong.
 */

// No maxLength anywhere: llama.cpp expands it into one grammar rule per character, which made a
// one-page résumé take over 20 minutes on the CPU.
const S = { type: 'string' } as const;

/*
 * Three small questions instead of one big one. Measured 2026-12-01 with Qwen3 4B: given the
 * whole résumé and a schema with every field, the model filled the name and location and
 * returned every list empty; asked per section it read jobs and degrees correctly (English and
 * Persian). It still tends to return an empty list, so a section that has text must give at
 * least one entry (minItems 1); anything it would make up is removed by the text check.
 */
export const HEADER_SCHEMA = {
  type: 'object',
  properties: { fullName: S, headline: S, location: S },
} as const satisfies GbnfJsonSchema;

const JOB_ITEM = {
  type: 'object',
  properties: {
    title: S,
    company: S,
    location: S,
    startDate: S,
    endDate: S,
    isCurrent: { type: 'boolean' },
    achievements: { type: 'array', maxItems: 8, items: S },
  },
} as const;

export const JOBS_SCHEMA = {
  type: 'object',
  properties: { experiences: { type: 'array', minItems: 1, maxItems: 12, items: JOB_ITEM } },
} as const satisfies GbnfJsonSchema;

/**
 * The same without bullet points, for the CPU: copying them took 285 of 338 s on a real
 * two-page résumé (2026-12-02); the rules read bullet points themselves.
 */
export const JOBS_SCHEMA_NO_BULLETS = {
  type: 'object',
  properties: {
    experiences: {
      type: 'array',
      minItems: 1,
      maxItems: 12,
      items: { type: 'object', properties: { title: S, company: S, location: S, startDate: S, endDate: S, isCurrent: { type: 'boolean' } } },
    },
  },
} as const satisfies GbnfJsonSchema;

const EDUCATION_ITEM = {
  type: 'object',
  properties: { institution: S, degree: S, fieldOfStudy: S, startDate: S, endDate: S },
} as const;

export const EDUCATION_SCHEMA = {
  type: 'object',
  properties: { education: { type: 'array', minItems: 1, maxItems: 6, items: EDUCATION_ITEM } },
} as const satisfies GbnfJsonSchema;

export const HEADER_PROMPT =
  'Copy from the top of this résumé: the person\'s full name, their professional title (headline) and the city/country where they live (location). Copy exactly as written, never translate; "" if not stated.';

export const JOBS_PROMPT =
  'List each job in this work-experience section. Copy exactly as written, never translate or reword. title = the job title; company = the employer (a line such as "Acme Corp - Senior Engineer" holds both; decide which part is the employer). startDate and endDate as written; for a current job endDate is "" and isCurrent is true. achievements = that job\'s bullet points, copied as written.';

export const EDUCATION_PROMPT =
  'List each degree in this education section. Copy exactly as written, never translate. degree = only the degree name (e.g. "Bachelor of Science", "کارشناسی"); fieldOfStudy = the subject (e.g. "Computer Engineering"); institution = the school or university. Dates as written.';

export interface LlmResumeExperience {
  title: string;
  company: string;
  location: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  achievements: string[];
}

export interface LlmResumeEducation {
  institution: string;
  degree: string;
  fieldOfStudy: string;
  startDate: string;
  endDate: string;
}

export interface LlmResume {
  fullName: string;
  headline: string;
  location: string;
  experiences: LlmResumeExperience[];
  education: LlmResumeEducation[];
  skills: string[];
  languages: string[];
  certifications: string[];
}

export interface VerifiedResume extends LlmResume {
  droppedCount: number;
}

const stripBullet = (s: string) => s.replace(/^[\s•●▪◦‣·*\-–—]+/, '').trim();

/** A value counts only if it appears in the résumé text (spacing, digits, ي/ی and case aside). */
function makeChecker(sourceText: string) {
  const source = normalizeForEvidenceMatch(sourceText).replace(/\s*([-–—|,،/])\s*/g, ' $1 ');
  const compact = source.replace(/\s+/g, '');
  return (value: string): boolean => {
    const v = normalizeForEvidenceMatch(stripBullet(value)).replace(/\s*([-–—|,،/])\s*/g, ' $1 ');
    if (v.length < 2) return false;
    // A value split by a line or column break is still the same text.
    return source.includes(v) || compact.includes(v.replace(/\s+/g, ''));
  };
}

const YEAR = /(\d{4})/;

/** Year order fixed when a right-to-left date range was read backwards ("1400 - 1397"). */
function chronological(start: string, end: string): [string, string] {
  const a = YEAR.exec(normalizeForEvidenceMatch(start))?.[1];
  const b = YEAR.exec(normalizeForEvidenceMatch(end))?.[1];
  return a && b && Number(a) > Number(b) ? [end, start] : [start, end];
}

/**
 * Keeps only what the résumé actually says: every text value must appear in it; a date must
 * contain a year that appears in it. Items left without their main fact are dropped.
 */
export function verifyResumeAgainstText(sourceText: string, raw: Partial<LlmResume>): VerifiedResume {
  const has = makeChecker(sourceText);
  let dropped = 0;
  const keep = (value: unknown): string => {
    const s = typeof value === 'string' ? value.trim() : '';
    if (!s) return '';
    if (has(s)) return s;
    dropped++;
    return '';
  };
  const keepDate = (value: unknown): string => {
    const s = typeof value === 'string' ? value.trim() : '';
    if (!s) return '';
    const year = YEAR.exec(normalizeForEvidenceMatch(s))?.[1];
    if (year && has(year)) return s;
    dropped++;
    return '';
  };
  const keepList = (values: unknown, max: number): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const v of Array.isArray(values) ? values : []) {
      const s = keep(stripBullet(String(v ?? '')));
      const k = normalizeForEvidenceMatch(s);
      if (s && !seen.has(k)) {
        seen.add(k);
        out.push(s);
      }
      if (out.length >= max) break;
    }
    return out;
  };

  const experiences: LlmResumeExperience[] = [];
  for (const e of Array.isArray(raw.experiences) ? raw.experiences : []) {
    const title = keep(e?.title);
    const company = keep(e?.company);
    if (!title && !company) continue;
    const presentWord = /present|current|now|today|اکنون|تاکنون|حال|کنون/i.test(String(e?.endDate ?? ''));
    let startDate = keepDate(e?.startDate);
    let endDate = presentWord ? '' : keepDate(e?.endDate);
    [startDate, endDate] = chronological(startDate, endDate);
    experiences.push({
      title,
      company,
      location: keep(e?.location),
      startDate,
      endDate: presentWord ? '' : endDate,
      // A written end date wins over the model's flag; "Present" always means current.
      isCurrent: presentWord || (Boolean(e?.isCurrent) && !endDate),
      achievements: keepList(e?.achievements, 8),
    });
  }

  const education: LlmResumeEducation[] = [];
  for (const d of Array.isArray(raw.education) ? raw.education : []) {
    const institution = keep(d?.institution);
    const degree = keep(d?.degree);
    if (!institution && !degree) continue;
    let startDate = keepDate(d?.startDate);
    let endDate = keepDate(d?.endDate);
    [startDate, endDate] = chronological(startDate, endDate);
    education.push({ institution, degree, fieldOfStudy: keep(d?.fieldOfStudy), startDate, endDate });
  }

  return {
    fullName: keep(raw.fullName),
    headline: keep(raw.headline),
    location: keep(raw.location),
    experiences,
    education,
    skills: keepList(raw.skills, 40),
    languages: keepList(raw.languages, 8),
    certifications: keepList(raw.certifications, 10),
    droppedCount: dropped,
  };
}

export interface ResumeModelRuntime {
  isInstructModelAvailable(): boolean;
  /** True when models run on the CPU only (then only incomplete parts are asked about). */
  usesCpuOnly?(): Promise<boolean>;
  generateStructured<T>(options: {
    systemPrompt: string;
    userPrompt: string;
    jsonSchema: unknown;
    maxTokens?: number;
    temperature?: number;
  }): Promise<{ data: T; tokensPerSec?: number }>;
}

/** Longest section text sent to the model (about 4,000 tokens); longer text is cut there. */
export const MAX_RESUME_CHARS = 10_000;

/** The résumé text, and its parts as the rules split them (any part may be empty). */
export interface ResumeSections {
  rawText: string;
  header: string;
  experience: string;
  education: string;
  /** The rules already read the name and location: do not ask about the header. */
  skipHeader?: boolean;
  /** Ask about jobs without their bullet points (on the CPU). */
  jobsWithoutBullets?: boolean;
}

function dedupeJobs(jobs: LlmResumeExperience[]): LlmResumeExperience[] {
  const seen = new Set<string>();
  return jobs.filter((j) => {
    const key = normalizeForEvidenceMatch(`${j.title}|${j.company}|${j.startDate}`);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function extractResumeWithLlm(
  sections: ResumeSections,
  runtime: ResumeModelRuntime,
  onStep?: (step: number, total: number) => void
): Promise<(VerifiedResume & { tokensPerSec?: number }) | null> {
  if (!runtime.isInstructModelAvailable()) return null;
  const clip = (t: string) => (t.length > MAX_RESUME_CHARS ? t.slice(0, MAX_RESUME_CHARS) : t);
  const header = sections.header.trim() || sections.rawText.slice(0, 1500);
  const ask = <T>(systemPrompt: string, text: string, jsonSchema: unknown, maxTokens: number) =>
    runtime.generateStructured<T>({ systemPrompt, userPrompt: clip(text), jsonSchema, maxTokens, temperature: 0 });

  onStep?.(1, 3);
  const head = sections.skipHeader
    ? { data: { fullName: '', headline: '', location: '' } }
    : await ask<Pick<LlmResume, 'fullName' | 'headline' | 'location'>>(HEADER_PROMPT, header.slice(0, 1500), HEADER_SCHEMA, 200);
  onStep?.(2, 3);
  const jobs = sections.experience.trim()
    ? sections.jobsWithoutBullets
      ? await ask<{ experiences: LlmResumeExperience[] }>(JOBS_PROMPT.replace(/ achievements = .*$/, ''), sections.experience, JOBS_SCHEMA_NO_BULLETS, 700)
      : await ask<{ experiences: LlmResumeExperience[] }>(JOBS_PROMPT, sections.experience, JOBS_SCHEMA, 2000)
    : { data: { experiences: [] as LlmResumeExperience[] } };
  onStep?.(3, 3);
  const edu = sections.education.trim()
    ? await ask<{ education: LlmResumeEducation[] }>(EDUCATION_PROMPT, sections.education, EDUCATION_SCHEMA, 800)
    : { data: { education: [] as LlmResumeEducation[] } };

  const raw: Partial<LlmResume> = {
    ...(head.data ?? {}),
    experiences: dedupeJobs(jobs.data?.experiences ?? []),
    education: edu.data?.education ?? [],
  };
  return { ...verifyResumeAgainstText(sections.rawText, raw), tokensPerSec: (jobs as { tokensPerSec?: number }).tokensPerSec };
}
