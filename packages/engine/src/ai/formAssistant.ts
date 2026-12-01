import type { FormAnswerAssistant, SavedAnswerCandidate } from '@kaarjoo/ats';
import { cosineSimilarity } from '../matching/embeddings.js';
import { defaultLlamaRuntime } from './llamaRuntime.js';

/** The parts of the local runtime the assistant needs (a fake can stand in for tests). */
export interface FormAssistantRuntime {
  isInstructModelAvailable(): boolean;
  isEmbeddingModelAvailable(): boolean;
  embedText(text: string): Promise<{ vector: Float32Array }>;
  generateStructured<T>(options: {
    systemPrompt: string;
    userPrompt: string;
    jsonSchema: unknown;
    maxTokens?: number;
    temperature?: number;
  }): Promise<{ data: T }>;
  /** The instruct model that would answer, if the runtime can tell (size decides what it may do). */
  instructModelInfo?(): { id: string; sizeBytes: number } | undefined;
}

/**
 * Calibrated on 2026-12-01 with the real bge-m3 on 28 questions from live forms
 * (eval/scripts/calibrate-question-matching.ts): the right saved question ranked first for all
 * 18 that had one, but unrelated questions reached 0.77 ("active industry certifications?" vs
 * security clearance). Embeddings alone therefore only decide above 0.78 with a clear lead
 * (7/18 matched, 0 wrong); between 0.60 and that, the instruct model double-checks the pair.
 */
export const SAME_QUESTION_SIMILARITY = 0.78;
export const SAME_QUESTION_MARGIN = 0.1;
export const CANDIDATE_SIMILARITY = 0.6;

function indexSchema(count: number) {
  return {
    type: 'object',
    properties: { index: { type: 'string', enum: ['-1', ...Array.from({ length: count }, (_, i) => String(i))] } },
    required: ['index'],
  };
}

const STOP_WORDS = new Set(['the', 'and', 'for', 'you', 'your', 'are', 'not', 'with', 'this', 'that', 'can', 'will', 'have', 'from', 'only']);

function polarity(text: string): 'yes' | 'no' | null {
  const t = text.trim().toLowerCase();
  if (/^(yes|y|true)\b/.test(t)) return 'yes';
  if (/^(no|n|false)\b/.test(t)) return 'no';
  return null;
}

function contentWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
  );
}

/**
 * A sanity check on the model's pick, since a small model sometimes picks an option for an
 * answer that matches none (real Qwen3 4B mapped "Maybe later" to "Yes"): the option must say
 * yes/no the same way the answer does, or share a real word with it.
 */
export function optionAgreesWithAnswer(answer: string, option: string): boolean {
  const a = polarity(answer);
  const o = polarity(option);
  if (a && o) return a === o;
  if (a && !o) return false;
  const words = contentWords(option);
  return [...contentWords(answer)].some((w) => words.has(w));
}

function parseIndex(value: unknown, count: number): number | null {
  const n = Number((value as { index?: string } | null)?.index);
  return Number.isInteger(n) && n >= 0 && n < count ? n : null;
}

/**
 * Local-AI helper for application forms. Uses the embedding model (bge-m3) to recognise a
 * question the applicant already answered under different wording, and the instruct model with
 * a JSON grammar to pick one of the form's options or to draft an open answer from the résumé.
 * Without models every method returns null, and the applicant is asked instead.
 */
/**
 * Smallest instruct model (file size, about 3B parameters at Q4) trusted to say two differently
 * worded questions are the same. Measured 2026-12-01 with eval/scripts/check-llm-assistant.ts:
 * Qwen3 4B (2.5 GB) 19/19 with no false match; Qwen2.5 1.5B (1.1 GB) matched "industry
 * certifications" and "driver's license" to the security-clearance answer.
 */
export const MIN_CONFIRM_MODEL_BYTES = 2_000_000_000;

function canConfirmSameQuestion(runtime: FormAssistantRuntime): boolean {
  if (!runtime.isInstructModelAvailable()) return false;
  const info = runtime.instructModelInfo?.();
  return !info || info.sizeBytes >= MIN_CONFIRM_MODEL_BYTES;
}

export function createFormAnswerAssistant(runtime: FormAssistantRuntime = defaultLlamaRuntime as unknown as FormAssistantRuntime): FormAnswerAssistant {
  const vectors = new Map<string, Float32Array>();
  const embed = async (text: string) => {
    const key = text.trim().toLowerCase();
    let v = vectors.get(key);
    if (!v) {
      v = (await runtime.embedText(text)).vector;
      vectors.set(key, v);
    }
    return v;
  };

  return {
    async matchSavedAnswer(question: string, candidates: SavedAnswerCandidate[]) {
      if (candidates.length === 0) return null;
      if (runtime.isEmbeddingModelAvailable()) {
        const q = await embed(question);
        const scored: Array<{ key: string; sim: number }> = [];
        for (const c of candidates) scored.push({ key: c.key, sim: cosineSimilarity(q, await embed(c.question)) });
        scored.sort((a, b) => b.sim - a.sim);
        const [best, second] = scored;
        if (!best || best.sim < CANDIDATE_SIMILARITY) return null;
        if (best.sim >= SAME_QUESTION_SIMILARITY && (!second || best.sim - second.sim >= SAME_QUESTION_MARGIN)) {
          return { key: best.key, confidence: Math.max(0.8, best.sim) };
        }
        // Close but not certain: only a capable instruct model may confirm it; otherwise ask the user.
        if (!canConfirmSameQuestion(runtime)) return null;
        const candidate = candidates.find((c) => c.key === best.key)!;
        const { data } = await runtime.generateStructured<{ verdict: string }>({
          systemPrompt:
            'You help fill job application forms. Decide whether the applicant\'s saved answer to question B also correctly answers question A because both ask about the same fact, even if worded differently. Answer "same" or "different".',
          userPrompt: `Question A (on the form): ${question}\nQuestion B (already answered): ${candidate.question}\nSaved answer to B: ${candidate.answer}\nDoes the answer to B answer A?`,
          jsonSchema: { type: 'object', properties: { verdict: { type: 'string', enum: ['same', 'different'] } }, required: ['verdict'] },
          maxTokens: 48,
          temperature: 0,
        });
        return data?.verdict === 'same' ? { key: best.key, confidence: 0.8 } : null;
      }
      if (!canConfirmSameQuestion(runtime)) return null;
      const list = candidates.map((c, i) => `${i}. ${c.question}`).join('\n');
      const { data } = await runtime.generateStructured<{ index: string }>({
        systemPrompt:
          'You match questions on job application forms. Answer only with the number of the saved question that asks exactly the same thing, so its saved answer can be reused unchanged. If none asks the same thing, answer -1.',
        userPrompt: `Form question: ${question}\n\nSaved questions:\n${list}`,
        jsonSchema: indexSchema(candidates.length),
        maxTokens: 48,
        temperature: 0,
      });
      const idx = parseIndex(data, candidates.length);
      return idx === null ? null : { key: candidates[idx].key, confidence: 0.8 };
    },

    async chooseOption(question: string, answer: string, options: string[]) {
      if (options.length === 0 || !runtime.isInstructModelAvailable()) return null;
      const list = options.map((o, i) => `${i}. ${o}`).join('\n');
      const { data } = await runtime.generateStructured<{ index: string }>({
        systemPrompt:
          "You pick the option on a job application form that states the applicant's answer. Answer with the option's number. If no option states exactly that answer, answer -1. Never pick an option that adds facts the answer does not contain.",
        userPrompt: `Question: ${question}\nApplicant's answer: ${answer}\n\nOptions:\n${list}`,
        jsonSchema: indexSchema(options.length),
        maxTokens: 48,
        temperature: 0,
      });
      const idx = parseIndex(data, options.length);
      return idx !== null && optionAgreesWithAnswer(answer, options[idx]) ? idx : null;
    },

    async draftOpenAnswer(question, context) {
      if (!runtime.isInstructModelAvailable() || !context.resume.trim()) return null;
      const { data } = await runtime.generateStructured<{ answer: string }>({
        systemPrompt:
          'You draft a short first-person answer (2 to 4 sentences) to a job application question for the applicant to review and edit. Use ONLY facts stated in the résumé and the job description below. Never invent employers, dates, numbers, degrees, skills or experiences. If the question asks for facts that are not given (salary, visa status, references, personal details), return an empty answer.',
        userPrompt: [
          `Question: ${question}`,
          context.jobTitle || context.company ? `Job: ${context.jobTitle ?? ''} at ${context.company ?? ''}` : '',
          context.jobDescription ? `Job description:\n${context.jobDescription}` : '',
          `Résumé:\n${context.resume}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        jsonSchema: { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] },
        maxTokens: 220,
        temperature: 0.3,
      });
      const text = String(data?.answer ?? '').trim();
      return text.length >= 20 ? text : null;
    },
  };
}
