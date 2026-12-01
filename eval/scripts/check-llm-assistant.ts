/**
 * Checks the local-AI form assistant with the real models (manual run; needs an instruct model
 * and bge-m3 in KAARJOO_MODELS_DIR or the app's models folder):
 *
 *   pnpm tsx eval/scripts/check-llm-assistant.ts
 *
 * Cases come from live forms seen on 2026-11-30/12-01. Prints each answer, whether it is the
 * expected one, and how long it took. Uses a synthetic applicant only.
 */
async function main() {
  const { createFormAnswerAssistant } = await import('../../packages/engine/src/ai/formAssistant.js');
  const { defaultLlamaRuntime } = await import('../../packages/engine/src/ai/llamaRuntime.js');
  const { SAVED_ANSWER_QUESTIONS } = await import('../../packages/ats/src/assistant.js');
  console.log(`models: instruct ${defaultLlamaRuntime.isInstructModelAvailable()}, embedding ${defaultLlamaRuntime.isEmbeddingModelAvailable()}`);
  const assistant = createFormAnswerAssistant();
  let pass = 0;
  let total = 0;
  const check = (ok: boolean, label: string, detail: string, ms: number) => {
    total++;
    if (ok) pass++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${String(ms).padStart(6)} ms  ${label}  ->  ${detail}`);
  };
  const timed = async <T>(fn: () => Promise<T>) => {
    const t0 = Date.now();
    const value = await fn();
    return { value, ms: Date.now() - t0 };
  };

  // 1. Mapping the applicant's answer onto the form's own options
  const optionCases: Array<{ q: string; answer: string; options: string[]; expect: number }> = [
    {
      q: 'Are you a current government official or were you a government official in the last five years?',
      answer: 'No',
      options: ['No, I am not a current or former Government Official', 'Yes, I am a current Government Official', 'Yes, I am a former Government Official'],
      expect: 0,
    },
    {
      q: 'Are you open to relocating for this position?',
      answer: 'No',
      options: ['Yes, I am willing to relocate', 'No, I am not willing to relocate', 'I am open to relocation under certain conditions', 'I am willing to relocate temporarily', 'I need more information before deciding on relocation'],
      expect: 1,
    },
    {
      q: 'How did you hear about us?',
      answer: 'Job board',
      options: ['Referral', 'Company Website', 'Job Board', 'Social Media', 'Other'],
      expect: 2,
    },
    {
      q: 'This role is based in our San Francisco office. Are you able to work from the office 3 days per week?',
      answer: 'No, I can only work remotely',
      options: ['Yes, I’m based in this location and able to work from the office', 'No, I’m not based in this location but willing to relocate', 'No, I’m only able to work remotely'],
      expect: 2,
    },
    {
      q: 'Will you require sponsorship for employment visa status now or in the future?',
      answer: 'Maybe later',
      options: ['Yes', 'No'],
      expect: -1,
    },
  ];
  for (const c of optionCases) {
    const { value, ms } = await timed(() => assistant.chooseOption!(c.q, c.answer, c.options));
    check((value ?? -1) === c.expect, `option for "${c.answer}"`, value === null ? 'none' : c.options[value], ms);
  }

  // 2. Recognising a saved answer asked in other words (embedding first, model confirms close calls)
  const keys = ['work_authorization', 'visa_sponsorship', 'security_clearance', 'employee_relative', 'relocation', 'how_heard'];
  const candidates = keys.map((key) => ({ key, question: SAVED_ANSWER_QUESTIONS[key], answer: 'No' }));
  const matchCases: Array<[string, string | null]> = [
    ['Can you work for any US employer without restrictions?', 'work_authorization'],
    ['Do you know anyone who currently works here?', 'employee_relative'],
    ['Would you be open to moving to our Denver office?', 'relocation'],
    ['Do you have any active industry certifications?', null],
    ['Are you currently subject to a non-compete agreement?', null],
    ['Do you now or will you later need an employer to sponsor your visa?', 'visa_sponsorship'],
    ['How did you find out about this opening?', 'how_heard'],
    ['Are you able to move to Seattle for this role?', 'relocation'],
    ["Do you have a valid driver's license?", null],
    ['Are you willing to work weekends or nights?', null],
    ['Have you ever been convicted of a crime?', null],
    ['Do you have experience leading a team?', null],
    ['Are you comfortable being on call?', null],
  ];
  const cosine = (x: Float32Array, y: Float32Array) => {
    let dot = 0, nx = 0, ny = 0;
    for (let i = 0; i < x.length; i++) { dot += x[i] * y[i]; nx += x[i] * x[i]; ny += y[i] * y[i]; }
    return dot / Math.sqrt(nx * ny);
  };
  const candVectors = await Promise.all(candidates.map(async (c) => (await defaultLlamaRuntime.embedText(c.question)).vector));
  for (const [q, want] of matchCases) {
    const { value, ms } = await timed(() => assistant.matchSavedAnswer!(q, candidates));
    const qv = (await defaultLlamaRuntime.embedText(q)).vector;
    const sims = candidates.map((c, i) => ({ key: c.key, sim: cosine(qv, candVectors[i]) })).sort((x, y) => y.sim - x.sim);
    const top = `[top ${sims[0].key} ${sims[0].sim.toFixed(2)}, ${sims[1].key} ${sims[1].sim.toFixed(2)}]`;
    check((value?.key ?? null) === want, `saved answer for "${q}"`, `${value ? `${value.key} (${value.confidence.toFixed(2)})` : 'none'} ${top}`, ms);
  }

  // 3. A draft for an open question, grounded in the résumé only
  const resume = [
    'Summary: Frontend engineer building React and TypeScript web applications.',
    '- Frontend Engineer at Example Corp (2021-03 to present)',
    '  * Built a design system used by 4 product teams',
    '  * Migrated a dashboard from JavaScript to TypeScript',
    'Skills: React, TypeScript, CSS, Next.js, Jest',
  ].join('\n');
  const { value: draft, ms } = await timed(() =>
    assistant.draftOpenAnswer!('What made you want to apply to Harvey?', {
      resume,
      jobTitle: 'Senior Frontend Engineer',
      company: 'Harvey',
      jobDescription: 'Harvey builds AI tools for legal professionals. You will build React and TypeScript interfaces used by lawyers every day.',
    })
  );
  const invented = draft ? (draft.match(/\b(\d{2,}|[A-Z][a-z]+ (University|Inc|Corp|LLC))\b/g) ?? []).filter((t) => !/2021|Example Corp|4/.test(t)) : [];
  check(Boolean(draft) && invented.length === 0, 'draft for "What made you want to apply to Harvey?"', draft ? `${draft.slice(0, 220)}${invented.length ? `  [check: ${invented.join(', ')}]` : ''}` : 'none', ms);

  console.log(`\n${pass}/${total} passed`);
  await defaultLlamaRuntime.unloadAll();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
