import type { FormField } from '@kaarjoo/shared';
import { resolveMapping, type MappedFieldInfo } from './mapper.js';
import type { FormFillerContext } from './types.js';

export interface SavedAnswerCandidate {
  key: string;
  question: string;
  answer: string;
}

/**
 * Optional local-AI helper for questions the rules could not answer. Implemented by the engine
 * with the downloaded models (packages/engine/src/ai/formAssistant.ts); every method may return
 * null, e.g. when no model is installed. It never invents facts:
 * - matchSavedAnswer only says WHICH of the applicant's saved answers a question asks for;
 * - chooseOption only maps an answer the applicant gave onto one of the form's own options;
 * - draftOpenAnswer writes a suggestion that is shown to the applicant, never typed in by itself.
 */
export interface FormAnswerAssistant {
  matchSavedAnswer?(question: string, candidates: SavedAnswerCandidate[]): Promise<{ key: string; confidence: number } | null>;
  chooseOption?(question: string, answer: string, options: string[]): Promise<number | null>;
  draftOpenAnswer?(question: string, context: { resume: string; jobTitle?: string; company?: string; jobDescription?: string }): Promise<string | null>;
}

/** Plain-language wording of each saved "Common questions" key, for matching paraphrases. */
export const SAVED_ANSWER_QUESTIONS: Record<string, string> = {
  work_authorization: 'Are you legally authorized to work in the country where this job is located?',
  work_auth: 'Are you legally authorized to work in the country where this job is located?',
  visa_sponsorship: 'Will you now or in the future require visa sponsorship for employment?',
  us_person: 'Are you a US citizen, US national, permanent resident, asylee or refugee (US person for export control)?',
  age_18: 'Are you at least 18 years old?',
  relocation: 'Are you willing to relocate for this job?',
  onsite: 'Are you able to work in person from the office?',
  security_clearance: 'Do you currently hold an active security clearance?',
  government_official: 'Are you, or were you recently, a government official?',
  government_relative: 'Is a close relative of yours a government official?',
  employee_relative: 'Do you have relatives or close friends who work at this company?',
  referral: 'Were you referred to this job by someone at the company?',
  how_heard: 'How did you hear about this job?',
  notice_period: 'When can you start, or what is your notice period?',
  salary: 'What are your salary expectations?',
  years_of_experience: 'How many years of relevant work experience do you have?',
  experience_years: 'How many years of relevant work experience do you have?',
  pronouns: 'What are your pronouns?',
  travel: 'Are you willing to travel for work?',
  preferred_name: 'What name do you prefer to be called?',
  current_company: 'Who is your current or most recent employer?',
  current_title: 'What is your current or most recent job title?',
  education_school: 'Which school or university did you attend?',
  education_degree: 'What is the highest degree you have earned?',
  education_field: 'What was your field of study or major?',
  education_end_year: 'What year did you graduate?',
};

const NEVER_ASSISTED = /^(consent|eeo_|resume$|cover_letter$)/;
const MAX_DRAFTS = 2;

/** A short plain-text résumé for grounding drafts (only facts from the profile). */
export function resumeDigest(context: FormFillerContext): string {
  const p = context.profile;
  const lines: string[] = [];
  if (p.summary) lines.push(`Summary: ${p.summary}`);
  for (const e of p.experiences.slice(0, 5)) {
    lines.push(`- ${e.title ?? ''} at ${e.company ?? ''} (${e.startDate ?? '?'} to ${e.isCurrent ? 'present' : (e.endDate ?? '?')})`);
    for (const a of (e.achievements ?? []).slice(0, 3)) lines.push(`  * ${typeof a === 'string' ? a : JSON.stringify(a)}`);
  }
  const skills = (p.skills ?? []).map((s: { name?: string } | string) => (typeof s === 'string' ? s : s.name)).filter(Boolean);
  if (skills.length) lines.push(`Skills: ${skills.slice(0, 25).join(', ')}`);
  return lines.join('\n').slice(0, 3000);
}

/**
 * Asks the assistant about required questions the rules left open, within a time budget.
 * Answers it finds come from the applicant's own saved answers and are marked source "ai" with
 * a confidence below 0.8, so the review shows them as "please verify". Drafts for open
 * questions are returned as suggestions only.
 */
export async function assistUnansweredQuestions(
  fields: FormField[],
  mapped: Map<string, MappedFieldInfo>,
  context: FormFillerContext,
  budgetMs = 25_000
): Promise<{ added: Map<string, MappedFieldInfo>; suggestions: Map<string, string> }> {
  const added = new Map<string, MappedFieldInfo>();
  const suggestions = new Map<string, string>();
  const assistant = context.assistant;
  if (!assistant) return { added, suggestions };

  const deadline = Date.now() + budgetMs;
  const candidates: SavedAnswerCandidate[] = Object.entries(context.answers ?? {})
    .filter(([key, answer]) => key !== 'cover_letter' && String(answer ?? '').trim() !== '')
    .map(([key, answer]) => ({ key, question: SAVED_ANSWER_QUESTIONS[key] ?? key, answer: String(answer).trim() }));
  let drafts = 0;

  for (const field of fields) {
    if (Date.now() > deadline) break;
    if (!field.required || mapped.has(field.selector) || field.type === 'file') continue;
    if (field.canonicalField && NEVER_ASSISTED.test(field.canonicalField)) continue;
    try {
      if (candidates.length > 0 && assistant.matchSavedAnswer) {
        const match = await assistant.matchSavedAnswer(field.label, candidates);
        const saved = match && match.confidence >= 0.8 ? candidates.find((c) => c.key === match.key) : undefined;
        if (saved) {
          let mapping = resolveMapping(field, { value: saved.answer, confidence: 0.75, source: 'ai', category: 'screening' });
          if (!mapping && field.options?.length && assistant.chooseOption && Date.now() < deadline) {
            const labels = field.options.map((o) => o.label);
            const idx = await assistant.chooseOption(field.label, saved.answer, labels);
            const option = idx !== null && idx >= 0 ? field.options[idx] : undefined;
            if (option) mapping = { value: option.value, option, confidence: 0.75, source: 'ai', category: 'screening' };
          }
          if (mapping) {
            added.set(field.selector, mapping);
            continue;
          }
        }
      }
      const openText = (field.type === 'textarea' || field.type === 'text') && !field.options?.length;
      if (openText && assistant.draftOpenAnswer && drafts < MAX_DRAFTS && Date.now() < deadline) {
        drafts++;
        const draft = await assistant.draftOpenAnswer(field.label, {
          resume: resumeDigest(context),
          jobTitle: context.jobTitle,
          company: context.company,
          jobDescription: context.jobDescription?.slice(0, 2500),
        });
        if (draft && draft.trim()) suggestions.set(field.selector, draft.trim());
      }
    } catch {
      // The assistant is optional: a model error leaves the question for the applicant.
    }
  }
  return { added, suggestions };
}
