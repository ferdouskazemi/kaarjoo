import type { AcademicProfile, Coursework } from './academicProfile.js';
import { disciplinesInText, type Discipline } from './disciplines.js';

/**
 * Equivalency and foreign credentials (ADR 0002, Phase 4). A college may accept applicants whose
 * degree is not the exact one in its minimum qualifications ("or the equivalent"), and degrees
 * from outside the US usually need a course-by-course evaluation by a NACES member. These helpers
 * count the graduate coursework in a subject and list the steps, from the user's own records.
 */

/** NACES (naces.org/members): the evaluation services US colleges usually accept (checked 2026-12-03). */
export const NACES_MEMBERS_URL = 'https://www.naces.org/members';
// As listed on naces.org/members (2026-12-03); abbreviations where the list gives them. The page
// itself is the authority and is linked next to this list.
export const NACES_MEMBERS = [
  'AES',
  'CAREE',
  'CED',
  'ECE (Educational Credential Evaluators)',
  'Educational Perspectives',
  'ERES',
  'FACS',
  'FIS',
  'GCE',
  'Globe Language',
  'ICD',
  'IEE',
  'IERF (International Education Research Foundation)',
  'IFCS',
  'Josef Silny & Associates',
  'The Evaluation Company (formerly SpanTran)',
  'Transcript Research',
  'WES (World Education Services)',
] as const;

/** Graduate semester hours in the subject many colleges ask for when the master's is in another field. */
export const COMMON_GRADUATE_HOURS = 18;

/** Units as semester units (a quarter unit is two thirds of a semester unit). */
export function semesterUnits(c: Pick<Coursework, 'units' | 'unitType'>): number {
  return c.unitType === 'quarter' ? (c.units * 2) / 3 : c.units;
}

/** The coursework in a discipline: by the subject the user gave, or by the course name. */
export function courseworkIn(coursework: Coursework[], discipline: Discipline): Coursework[] {
  return coursework.filter((c) => disciplinesInText(c.subject || c.course).some((h) => h.discipline.id === discipline.id));
}

/** Graduate semester units in a discipline, rounded to one decimal. */
export function graduateUnitsIn(coursework: Coursework[], discipline: Discipline): number {
  const total = courseworkIn(coursework, discipline)
    .filter((c) => c.level === 'graduate')
    .reduce((sum, c) => sum + semesterUnits(c), 0);
  return Math.round(total * 10) / 10;
}

export type EquivalencyStepCode = 'translation' | 'evaluation' | 'coursework' | 'request' | 'attach';
export interface EquivalencyStep {
  code: EquivalencyStepCode;
  status: 'done' | 'todo' | 'in_progress';
}

export interface EquivalencyPlan {
  graduateUnits: number;
  meetsCommonHours: boolean;
  foreign: boolean;
  steps: EquivalencyStep[];
}

/** What an equivalency request for a discipline still needs, from the user's records. */
export function equivalencyPlan(
  academic: Pick<AcademicProfile, 'coursework' | 'credentials'>,
  discipline: Discipline,
  opts: { foreignDegree?: boolean | null; evaluationDone?: boolean | null; requestReady?: boolean } = {}
): EquivalencyPlan {
  const graduateUnits = graduateUnitsIn(academic.coursework, discipline);
  const foreignCreds = academic.credentials.filter((c) => c.foreign);
  const foreign = foreignCreds.length > 0 || opts.foreignDegree === true;
  const steps: EquivalencyStep[] = [];
  if (foreign) {
    if (foreignCreds.some((c) => c.translationNeeded)) steps.push({ code: 'translation', status: 'todo' });
    const received = foreignCreds.length > 0 ? foreignCreds.every((c) => c.evaluation === 'received' || c.evaluation === 'not_needed') : opts.evaluationDone === true;
    const ordered = foreignCreds.some((c) => c.evaluation === 'ordered');
    steps.push({ code: 'evaluation', status: received ? 'done' : ordered ? 'in_progress' : 'todo' });
  }
  steps.push({ code: 'coursework', status: graduateUnits > 0 ? 'done' : 'todo' });
  steps.push({ code: 'request', status: opts.requestReady ? 'done' : 'todo' });
  steps.push({ code: 'attach', status: 'todo' });
  return { graduateUnits, meetsCommonHours: graduateUnits >= COMMON_GRADUATE_HOURS, foreign, steps };
}
