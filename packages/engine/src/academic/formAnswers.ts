import { academicAnswerKey as key, academicJobFit, classifyAcademicRole, parseAcademicProfile, teachingYears, type AcademicProfile, type UserProfile } from '@kaarjoo/shared';
import { placeholdersIn, type AcademicDocKind } from './documents.js';

/**
 * Academic answers and documents for a faculty application form (ADR 0002, Phase 7). Answers
 * come from the academic check and the user's own records only; a question the records cannot
 * answer truthfully is left out (the form then asks the user). Documents are the drafts the user
 * finished (no [prompt] left), exported as PDF for the matching upload fields.
 */

/** What the app sends with a fill: the academic settings as stored. */
export interface AcademicFillContext {
  careerTrack?: string | null;
  academicProfile?: unknown;
  foreignDegree?: string | boolean | null;
  evaluationDone?: string | boolean | null;
  /** `academic.documents`: draft key -> { markdown } */
  drafts?: unknown;
}

const yesNo = (v: unknown): boolean | null => (v === true || v === 'yes' ? true : v === false || v === 'no' ? false : null);

export function academicProfileOf(ctx?: AcademicFillContext | null): AcademicProfile | null {
  const raw = ctx?.academicProfile;
  if (!raw) return null;
  return parseAcademicProfile(typeof raw === 'string' ? raw : JSON.stringify(raw));
}

/** Answers to common academic questions, under `academic:<question>` (see academicQuestionOf). */
export function academicFormAnswers(
  job: { title: string; company: string; descriptionMarkdown?: string | null },
  profile: Pick<UserProfile, 'education'>,
  ctx?: AcademicFillContext | null
): Record<string, string> {
  if (!classifyAcademicRole(job.title, job.descriptionMarkdown ?? '', job.company).isAcademic) return {};
  const academic = academicProfileOf(ctx);
  const foreign = yesNo(ctx?.foreignDegree);
  const evaluated = yesNo(ctx?.evaluationDone);
  const fit = academicJobFit(
    { title: job.title, description: job.descriptionMarkdown, company: job.company },
    { degrees: (profile.education ?? []).map((e) => ({ degree: e.degree, fieldOfStudy: e.fieldOfStudy, institution: e.institution })) }
  );
  const out: Record<string, string> = {};
  const status = fit.qualification?.status;
  if (status === 'meets' || status === 'meets_combination') {
    out[key('meets_minimum')] = 'Yes';
    out[key('equivalency')] = 'No';
  } else if (status === 'equivalency') {
    out[key('equivalency')] = 'Yes';
  }
  if (foreign !== null) out[key('foreign_degree')] = foreign ? 'Yes' : 'No';
  if (foreign && evaluated !== null) out[key('foreign_evaluated')] = evaluated ? 'Yes' : 'No';
  if (academic && academic.teaching.length > 0) {
    out[key('teaching_years')] = String(Math.floor(teachingYears(academic.teaching)));
    out[key('currently_teaching')] = academic.teaching.some((t) => t.current) ? 'Yes' : 'No';
  }
  const courses = academic ? [...new Set([...academic.coursesTaught, ...academic.canTeach])] : [];
  if (courses.length) out[key('courses')] = courses.join('; ');
  if (academic && academic.publications.length) out[key('publications')] = String(academic.publications.length);
  return out;
}

/** Which form upload field each generated document goes to. */
export const FILL_KIND: Partial<Record<AcademicDocKind, string>> = {
  academic_cv: 'cv',
  cover_letter: 'cover_letter',
  teaching_philosophy: 'teaching_philosophy',
  research_statement: 'research_statement',
  diversity_statement: 'diversity_statement',
  references_list: 'references_document',
  equivalency_statement: 'equivalency_document',
  teaching_portfolio: 'other_document',
};
const PER_JOB: AcademicDocKind[] = ['cover_letter', 'equivalency_statement', 'letter_of_interest'];

export interface ReadyDraft {
  kind: AcademicDocKind;
  fillKind: string;
  markdown: string;
}

/** The finished drafts (no prompt left) for one job: its own letters, and the general documents. */
export function readyDraftsFor(drafts: unknown, jobKey: string): ReadyDraft[] {
  const map = (drafts && typeof drafts === 'object' ? drafts : typeof drafts === 'string' ? safeJson(drafts) : {}) as Record<string, { markdown?: string }>;
  const out: ReadyDraft[] = [];
  for (const [kind, fillKind] of Object.entries(FILL_KIND) as Array<[AcademicDocKind, string]>) {
    const key = PER_JOB.includes(kind) ? `${kind}:${jobKey}` : kind;
    const markdown = map[key]?.markdown;
    if (markdown && placeholdersIn(markdown).length === 0) out.push({ kind, fillKind, markdown });
  }
  return out;
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}
