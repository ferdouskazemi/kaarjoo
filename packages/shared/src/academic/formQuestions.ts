/**
 * Common questions on faculty application forms (ADR 0002, Phase 7), recognised by meaning
 * rather than exact wording: "Do you possess the minimum qualifications as stated in the
 * announcement?" and "Do you meet the minimum qualifications for this position?" are the same
 * question. The answers are stored under `academic:<key>`, so the user's own saved answers (by
 * question text) are tried first and always win.
 */

export const ACADEMIC_QUESTION_KEYS = [
  'foreign_evaluated',
  'foreign_degree',
  'equivalency',
  'meets_minimum',
  'currently_teaching',
  'teaching_years',
  'courses',
  'publications',
] as const;
export type AcademicQuestionKey = (typeof ACADEMIC_QUESTION_KEYS)[number];

export const academicAnswerKey = (key: AcademicQuestionKey) => `academic:${key}`;

const COLLEGE = String.raw`(?:college|university|community college|post-?secondary|higher[- ]education|collegiate)`;

/** Checked in this order: the more specific question first. */
const PATTERNS: Array<[AcademicQuestionKey, RegExp]> = [
  ['foreign_evaluated', /\b(?:evaluat(?:ed|ion)|credential evaluation)\b.*\b(?:foreign|naces|outside (?:of )?the (?:united states|u\.?s\.?a?)|international)\b|\b(?:foreign|international)\b.*\b(?:degree|transcripts?|credentials?)\b.*\bevaluat|\bnaces\b/i],
  ['foreign_degree', /\b(?:degrees?|education|diploma)\b.*\b(?:outside (?:of )?the (?:united states|u\.?s\.?a?)|from a foreign|abroad|non-u\.?s\.?)\b|\bforeign (?:degree|institution|university|college)\b/i],
  ['equivalency', /\bequivalen(?:cy|t)\b.*\b(?:request|apply|applying|basis|claim|seek|submit)|\b(?:request|apply|applying|claim|seek|submit)\w*\b.*\bequivalen(?:cy|t)\b/i],
  ['meets_minimum', /\b(?:meet|possess|have|satisfy)\b.*\bminimum (?:qualifications?|requirements?|education)\b/i],
  ['currently_teaching', new RegExp(String.raw`\b(?:currently|presently|now)\b.*\bteach(?:ing)?\b.*\b(?:at|for)\b.*\b${COLLEGE}\b`, 'i')],
  ['teaching_years', new RegExp(String.raw`\byears?\b.*\b${COLLEGE}\b.*\bteaching\b|\byears?\b.*\bteaching\b.*\b(?:at|in)\b.*\b${COLLEGE}\b|\b${COLLEGE}\b.*\bteaching experience\b.*\byears?\b|\bhow many years\b.*\btaught\b`, 'i')],
  ['courses', /\b(?:courses?|subjects?|classes|disciplines?)\b.*\b(?:qualified|able|prepared|willing|interested|can)\b(?: to)? teach\b|\bwhich (?:courses?|classes|subjects)\b/i],
  ['publications', /\b(?:number of|how many)\b.*\bpublications?\b|\bpublications?\b.*\b(?:number|how many|count)\b/i],
];

/** Which academic question a form label asks, if any. */
export function academicQuestionOf(label: string): AcademicQuestionKey | null {
  const text = label.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  for (const [key, rx] of PATTERNS) if (rx.test(text)) return key;
  return null;
}
