import { describe, expect, it, vi } from 'vitest';
import { createFormAnswerAssistant, optionAgreesWithAnswer, type FormAssistantRuntime } from '../formAssistant.js';

/** A tiny bag-of-words "embedding" so similar wording gives similar vectors without a model. */
function fakeEmbedding(text: string): Float32Array {
  const vocab = ['authorized', 'work', 'legally', 'sponsorship', 'visa', 'age', '18', 'relocate', 'country', 'employer', 'require'];
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/);
  return Float32Array.from(vocab.map((v) => (words.includes(v) ? 1 : 0)));
}

function runtime(opts: { embedding?: boolean; instruct?: boolean; reply?: unknown }): FormAssistantRuntime & { generateStructured: ReturnType<typeof vi.fn> } {
  return {
    isEmbeddingModelAvailable: () => Boolean(opts.embedding),
    isInstructModelAvailable: () => Boolean(opts.instruct),
    embedText: async (text: string) => ({ vector: fakeEmbedding(text) }),
    generateStructured: vi.fn(async () => ({ data: opts.reply })),
  };
}

const CANDIDATES = [
  { key: 'work_authorization', question: 'Are you legally authorized to work in the country where this job is located?', answer: 'Yes' },
  { key: 'visa_sponsorship', question: 'Will you now or in the future require visa sponsorship for employment?', answer: 'No' },
];

describe('createFormAnswerAssistant', () => {
  it('does nothing without a downloaded model', async () => {
    const a = createFormAnswerAssistant(runtime({}));
    expect(await a.matchSavedAnswer!('Can you legally work here?', CANDIDATES)).toBeNull();
    expect(await a.chooseOption!('q', 'Yes', ['Yes', 'No'])).toBeNull();
    expect(await a.draftOpenAnswer!('Why us?', { resume: 'Frontend Engineer at Example Corp' })).toBeNull();
  });

  it('recognises a saved answer asked in other words with the embedding model', async () => {
    const rt = runtime({ embedding: true });
    const a = createFormAnswerAssistant(rt);
    const match = await a.matchSavedAnswer!('Are you legally authorized to work for any employer in this country?', CANDIDATES);
    expect(match?.key).toBe('work_authorization');
    expect(match!.confidence).toBeGreaterThanOrEqual(0.8);
    expect(rt.generateStructured).not.toHaveBeenCalled();
    // Unrelated wording: no match, and no language model to fall back on.
    expect(await a.matchSavedAnswer!('Are you willing to relocate?', CANDIDATES)).toBeNull();
  });

  it('asks the language model only for a number within range, and refuses -1 / out of range', async () => {
    expect(
      await createFormAnswerAssistant(runtime({ instruct: true, reply: { index: '1' } })).chooseOption!('q', 'No', ['Yes, I need it', 'No, I do not'])
    ).toBe(1);
    expect(await createFormAnswerAssistant(runtime({ instruct: true, reply: { index: '-1' } })).chooseOption!('q', 'Maybe', ['Yes', 'No'])).toBeNull();
    expect(await createFormAnswerAssistant(runtime({ instruct: true, reply: { index: '7' } })).chooseOption!('q', 'No', ['Yes', 'No'])).toBeNull();
    const rt = runtime({ instruct: true, reply: { index: '0' } });
    expect(await createFormAnswerAssistant(rt).matchSavedAnswer!('Can you work here legally?', CANDIDATES)).toEqual({
      key: 'work_authorization',
      confidence: 0.8,
    });
    const schema = rt.generateStructured.mock.calls[0][0].jsonSchema as { properties: { index: { enum: string[] } } };
    expect(schema.properties.index.enum).toEqual(['-1', '0', '1']);
  });

  it('drops empty or too-short drafts', async () => {
    const empty = createFormAnswerAssistant(runtime({ instruct: true, reply: { answer: '' } }));
    expect(await empty.draftOpenAnswer!('What is your salary?', { resume: 'Frontend Engineer' })).toBeNull();
    const ok = createFormAnswerAssistant(runtime({ instruct: true, reply: { answer: 'I have built React interfaces at Example Corp for three years.' } }));
    expect(await ok.draftOpenAnswer!('Why this role?', { resume: 'Frontend Engineer at Example Corp' })).toContain('React');
  });

  it('lets the language model confirm or reject a close-but-uncertain embedding match', async () => {
    // "legally work" shares only part of the wording: similar, below the embedding-only bar.
    const question = 'Can you legally work here?';
    const confirm = runtime({ embedding: true, instruct: true, reply: { verdict: 'same' } });
    expect(await createFormAnswerAssistant(confirm).matchSavedAnswer!(question, CANDIDATES)).toEqual({ key: 'work_authorization', confidence: 0.8 });
    expect(confirm.generateStructured).toHaveBeenCalledTimes(1);
    const reject = runtime({ embedding: true, instruct: true, reply: { verdict: 'different' } });
    expect(await createFormAnswerAssistant(reject).matchSavedAnswer!(question, CANDIDATES)).toBeNull();
    // Without the language model, an uncertain match is not used.
    expect(await createFormAnswerAssistant(runtime({ embedding: true })).matchSavedAnswer!(question, CANDIDATES)).toBeNull();
  });

  it('rejects a model pick that contradicts or has nothing to do with the answer', async () => {
    // Real Qwen3 4B mapped "Maybe later" to "Yes" on 2026-12-01.
    expect(optionAgreesWithAnswer('Maybe later', 'Yes')).toBe(false);
    expect(optionAgreesWithAnswer('No', 'Yes, I need sponsorship')).toBe(false);
    expect(optionAgreesWithAnswer('No', 'No, I am not a current or former Government Official')).toBe(true);
    expect(optionAgreesWithAnswer('Job board', 'Job Board')).toBe(true);
    expect(optionAgreesWithAnswer('No, I can only work remotely', 'No, I’m only able to work remotely')).toBe(true);
    const lying = createFormAnswerAssistant(runtime({ instruct: true, reply: { index: '0' } }));
    expect(await lying.chooseOption!('Will you need sponsorship?', 'Maybe later', ['Yes', 'No'])).toBeNull();
  });

  it('does not let a small model confirm that two questions are the same; the user is asked instead', async () => {
    // Real Qwen2.5 1.5B said "same" for "industry certifications" vs "security clearance" on 2026-12-01.
    const clearance = [{ key: 'security_clearance', question: 'Do you currently hold an active security clearance?', answer: 'No' }];
    const small = { ...runtime({ instruct: true, reply: { index: '0' } }), instructModelInfo: () => ({ id: 'qwen2.5-1.5b-instruct-q4', sizeBytes: 1_117_320_736 }) };
    expect(await createFormAnswerAssistant(small).matchSavedAnswer!('Do you have any active industry certifications?', clearance)).toBeNull();
    expect(small.generateStructured).not.toHaveBeenCalled();
    const capable = { ...runtime({ instruct: true, reply: { index: '0' } }), instructModelInfo: () => ({ id: 'qwen3-4b-instruct-q4', sizeBytes: 2_497_280_256 }) };
    expect((await createFormAnswerAssistant(capable).matchSavedAnswer!('Do you hold a security clearance right now?', clearance))?.key).toBe('security_clearance');
    // Option choices stay allowed for small models (a deterministic check guards them).
    const smallChoice = { ...runtime({ instruct: true, reply: { index: '1' } }), instructModelInfo: small.instructModelInfo };
    expect(await createFormAnswerAssistant(smallChoice).chooseOption!('Need sponsorship?', 'No', ['Yes', 'No'])).toBe(1);
  });
});
