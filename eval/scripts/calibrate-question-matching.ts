/**
 * Calibrates how the local embedding model (bge-m3) matches form questions to saved answers
 * (manual run, needs the model: KAARJOO_MODELS_DIR or the app's models folder):
 *
 *   pnpm tsx eval/scripts/calibrate-question-matching.ts
 *
 * Embeds realistic questions from live forms, finds the closest saved question for each, and
 * prints how many would be matched correctly or wrongly at each threshold. The thresholds in
 * packages/engine/src/ai/formAssistant.ts come from this (2026-12-01).
 */
async function main() {
  const { defaultLlamaRuntime: rt } = await import('../../packages/engine/src/ai/llamaRuntime.js');
  const { cosineSimilarity } = await import('../../packages/engine/src/matching/embeddings.js');
  const { SAVED_ANSWER_QUESTIONS } = await import('../../packages/ats/src/assistant.js');
  const keys = ['work_authorization', 'visa_sponsorship', 'us_person', 'age_18', 'relocation', 'onsite', 'security_clearance', 'government_official', 'government_relative', 'employee_relative', 'referral', 'how_heard', 'notice_period', 'salary', 'years_of_experience'];
  // [question as forms phrase it, correct saved key or '' when none fits]
  const cases: Array<[string, string]> = [
    ['Can you work for any US employer without restrictions?', 'work_authorization'],
    ['Do you have the legal right to work in the United States?', 'work_authorization'],
    ['Are you eligible to work in the US without employer sponsorship?', 'visa_sponsorship'],
    ['Do you need H-1B or other visa support to take this job?', 'visa_sponsorship'],
    ['Will you require the company to sponsor a work visa?', 'visa_sponsorship'],
    ['Are you a U.S. citizen or lawful permanent resident?', 'us_person'],
    ['Are you over the age of 18?', 'age_18'],
    ['Would you be open to moving to our Denver office?', 'relocation'],
    ['Are you comfortable working from our office four days a week?', 'onsite'],
    ['Do you currently hold a Secret or Top Secret clearance?', 'security_clearance'],
    ['Have you ever held public office or a government position?', 'government_official'],
    ['Is any member of your family a public official?', 'government_relative'],
    ['Do you know anyone who currently works here?', 'employee_relative'],
    ['Did an employee refer you to this role?', 'referral'],
    ['Where did you first learn about this opening?', 'how_heard'],
    ['What is your earliest available start date?', 'notice_period'],
    ['What base salary are you targeting?', 'salary'],
    ['How long have you worked as a software engineer?', 'years_of_experience'],
    ['Why do you want to work at our company?', ''],
    ['Describe a project you are proud of.', ''],
    ['Do you have experience with React Native?', ''],
    ['Have you shipped production Android applications?', ''],
    ['What is your highest level of education?', ''],
    ['Do you have any active industry certifications?', ''],
    ['Are you currently subject to a non-compete agreement?', ''],
    ['What is your full street address?', ''],
    ['Please share a link to your portfolio.', ''],
    ['Do you have experience shipping FDA regulated software?', ''],
  ];
  const savedVecs = await Promise.all(keys.map(async (k) => [k, (await rt.embedText(SAVED_ANSWER_QUESTIONS[k])).vector] as const));
  const rows: Array<{ q: string; want: string; best: string; sim: number; margin: number }> = [];
  for (const [q, want] of cases) {
    const v = (await rt.embedText(q)).vector;
    const scored = savedVecs.map(([k, sv]) => ({ k, s: cosineSimilarity(v, sv) })).sort((a, b) => b.s - a.s);
    rows.push({ q, want, best: scored[0].k, sim: scored[0].s, margin: scored[0].s - scored[1].s });
  }
  for (const r of rows) console.log(r.sim.toFixed(3), r.margin.toFixed(3), (r.best === r.want ? 'ok ' : r.want ? 'WRONG' : 'none').padEnd(6), r.best.padEnd(20), '|', r.q);
  for (const t of [0.6, 0.62, 0.65, 0.68, 0.7, 0.72, 0.75]) for (const m of [0.02, 0.04, 0.06]) {
    const fired = rows.filter((r) => r.sim >= t && r.margin >= m);
    const correct = fired.filter((r) => r.best === r.want).length;
    const wrong = fired.length - correct;
    const possible = rows.filter((r) => r.want).length;
    console.log(`threshold ${t} margin ${m}: correct ${correct}/${possible}, wrong ${wrong}`);
  }
  await rt.unloadAll();
}
main().catch((e) => { console.error(e); process.exit(1); });
