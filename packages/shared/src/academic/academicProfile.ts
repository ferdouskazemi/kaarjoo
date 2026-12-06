import { z } from 'zod';
import { monthIndex as sharedMonthIndex } from '../experience.js';

/**
 * The academic side of a profile (ADR 0002, Phase 2): what an academic CV has beyond jobs and
 * degrees. Read from the résumé by rules (engine `academic.extractProfile`), edited by the user,
 * stored on the device (setting `academic.profile`) and used by the academic panel, documents
 * and forms. Every item keeps the résumé's own words.
 */

const item = { id: z.string(), text: z.string(), year: z.number().int().optional() };

export const PublicationSchema = z.object({
  ...item,
  kind: z.enum(['journal', 'conference', 'book', 'chapter', 'preprint', 'other']).default('other'),
  doi: z.string().optional(),
});

export const TeachingEntrySchema = z.object({
  id: z.string(),
  institution: z.string().optional(),
  role: z.string().optional(),
  courses: z.array(z.string()).default([]),
  start: z.string().optional(),
  end: z.string().optional(),
  current: z.boolean().default(false),
  /** From an academic "Teaching" section, a teaching job among the work experience, an uploaded letter, or the user. */
  source: z.enum(['section', 'experience', 'document', 'user']).default('section'),
});

export const AcademicReferenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string().optional(),
  institution: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  /** The uploaded recommendation letter this person wrote, when there is one. */
  letterDocumentId: z.string().optional(),
});

/** A graduate or upper-division course from a transcript (Phase 4: equivalency). */
export const CourseworkSchema = z.object({
  id: z.string(),
  course: z.string(),
  units: z.number().nonnegative().default(0),
  unitType: z.enum(['semester', 'quarter']).default('semester'),
  level: z.enum(['graduate', 'upper', 'lower']).default('graduate'),
  grade: z.string().optional(),
  /** The subject the course belongs to, when its name does not say ("Advanced Topics I"). */
  subject: z.string().optional(),
});

/** One degree's foreign-credential status (Phase 4). */
export const CredentialSchema = z.object({
  /** "Ph.D., Microbiology, Example University": the degree as the profile lists it. */
  degree: z.string(),
  foreign: z.boolean().default(false),
  evaluation: z.enum(['not_needed', 'not_started', 'ordered', 'received']).default('not_started'),
  evaluator: z.string().optional(),
  reportType: z.enum(['course_by_course', 'document']).optional(),
  translationNeeded: z.boolean().optional(),
});

export const AcademicProfileSchema = z.object({
  publications: z.array(PublicationSchema).default([]),
  presentations: z.array(z.object(item)).default([]),
  grants: z.array(z.object({ ...item, amount: z.string().optional() })).default([]),
  teaching: z.array(TeachingEntrySchema).default([]),
  coursesTaught: z.array(z.string()).default([]),
  researchInterests: z.array(z.string()).default([]),
  awards: z.array(z.object(item)).default([]),
  memberships: z.array(z.string()).default([]),
  service: z.array(z.string()).default([]),
  references: z.array(AcademicReferenceSchema).default([]),
  /** Courses the user says they can teach (beyond those taught). */
  canTeach: z.array(z.string()).default([]),
  /** Graduate and upper-division coursework, for equivalency requests (Phase 4). */
  coursework: z.array(CourseworkSchema).default([]),
  /** Foreign degree evaluations (Phase 4). */
  credentials: z.array(CredentialSchema).default([]),
  updatedAt: z.string().optional(),
});

export type Publication = z.infer<typeof PublicationSchema>;
export type TeachingEntry = z.infer<typeof TeachingEntrySchema>;
export type AcademicReference = z.infer<typeof AcademicReferenceSchema>;
export type AcademicProfile = z.infer<typeof AcademicProfileSchema>;
export type Coursework = z.infer<typeof CourseworkSchema>;
export type Credential = z.infer<typeof CredentialSchema>;

export function emptyAcademicProfile(): AcademicProfile {
  return AcademicProfileSchema.parse({});
}

/** A stored `academic.profile` value, or an empty profile when missing or unreadable. */
export function parseAcademicProfile(json: string | null | undefined): AcademicProfile {
  if (!json) return emptyAcademicProfile();
  try {
    const parsed = AcademicProfileSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : emptyAcademicProfile();
  } catch {
    return emptyAcademicProfile();
  }
}

// The same month reading as years of experience (Persian years included).
const monthIndex = (s?: string): number | null => sharedMonthIndex(s);

/**
 * Years of college teaching, overlapping appointments counted once (several colleges in one
 * term is one term of teaching). Entries without dates are not counted.
 */
export function teachingYears(teaching: TeachingEntry[], now = new Date()): number {
  const nowIndex = now.getFullYear() * 12 + now.getMonth();
  const spans = teaching
    .map((t) => {
      const start = monthIndex(t.start);
      if (start === null) return null;
      const end = t.current ? nowIndex : monthIndex(t.end) ?? start + 4;
      return [start, Math.max(start, end)] as [number, number];
    })
    .filter((s): s is [number, number] => s !== null)
    .sort((a, b) => a[0] - b[0]);
  let months = 0;
  let cur: [number, number] | null = null;
  for (const s of spans) {
    if (!cur || s[0] > cur[1]) {
      if (cur) months += cur[1] - cur[0] + 1;
      cur = [s[0], s[1]];
    } else cur[1] = Math.max(cur[1], s[1]);
  }
  if (cur) months += cur[1] - cur[0] + 1;
  return Math.round((months / 12) * 10) / 10;
}
