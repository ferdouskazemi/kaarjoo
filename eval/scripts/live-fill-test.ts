/**
 * Live fill test (manual run): fills real application forms the way the app does, then reads
 * back what each form actually accepted.
 *
 *   pnpm tsx eval/scripts/live-fill-test.ts [--with-ai] [--only <company>]
 *
 * Uses the same 20 forms as measure-form-answers.ts (eval/form-corpus.json), a synthetic profile
 * and synthetic saved answers. It NEVER submits and attaches no résumé (no file is sent to an
 * employer). --with-ai adds the local-AI assistant when models are installed
 * (KAARJOO_MODELS_DIR). Results: eval/live-fill-report.json.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORPUS_PATH = path.resolve(__dirname, '../form-corpus.json');
const REPORT_PATH = path.resolve(__dirname, '../live-fill-report.json');
const WITH_AI = process.argv.includes('--with-ai');
const ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1]?.toLowerCase() : undefined;

process.env.KAARJOO_APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-livefill-'));

async function main() {
  const { SYNTHETIC_PROFILE, SYNTHETIC_ANSWERS } = await import('./synthetic-applicant.js');
  const ats = await import('../../packages/ats/src/index.js');
  const assistant = WITH_AI ? (await import('../../packages/engine/src/ai/formAssistant.js')).createFormAnswerAssistant() : undefined;
  const corpus = (JSON.parse(fs.readFileSync(CORPUS_PATH, 'utf-8')) as Array<{ ats: string; company: string; title: string; url: string }>).filter(
    (e) => !ONLY || e.company.toLowerCase().includes(ONLY)
  );
  const browserInfo = ats.discoverSystemBrowsers()[0];
  if (!browserInfo) throw new Error('No system Chrome/Edge found');
  const browser = await chromium.launch({ executablePath: browserInfo.executablePath, headless: true });
  const results: Array<Record<string, unknown>> = [];

  try {
    for (const entry of corpus) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      const t0 = Date.now();
      try {
        await page.goto(entry.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        if (entry.ats === 'lever' && !/\/apply/.test(page.url())) {
          await page.goto(page.url().replace(/\/?$/, '/apply'), { waitUntil: 'domcontentloaded', timeout: 30_000 });
          await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        }
        const filler =
          [new ats.GreenhouseFiller(), new ats.LeverFiller(), new ats.AshbyFiller(), new ats.WorkableFiller()].find((f) => f.canHandle(page.url())) ??
          new ats.GenericFormFiller();
        const res = await filler.fillForm(page, {
          profile: SYNTHETIC_PROFILE as never,
          answers: SYNTHETIC_ANSWERS,
          company: entry.company,
          jobTitle: entry.title,
          mode: 'review',
          assistant,
        });
        const items = res.reviewChecklist.filter((i) => i.fieldType !== 'file');
        const required = items.filter((i) => i.required);
        const count = (pred: (i: (typeof items)[number]) => boolean) => required.filter(pred).length;
        const row = {
          ...entry,
          seconds: Math.round((Date.now() - t0) / 1000),
          status: res.status,
          stopReason: res.stopReason,
          stopMessage: res.stopMessage,
          required: required.length,
          filledOk: count((i) => i.status === 'ok' || i.status === 'warning'),
          viaAi: count((i) => i.source === 'ai'),
          empty: count((i) => i.status === 'empty_required'),
          failed: required.filter((i) => i.status === 'failed').map((i) => `${i.label.slice(0, 60)}: ${(i.error ?? i.note ?? '').slice(0, 100)}`),
          mismatch: items.filter((i) => i.status === 'mismatch').map((i) => `${i.label.slice(0, 60)}: ${i.note ?? ''}`.slice(0, 160)),
          suggestions: items.filter((i) => i.suggestion).map((i) => ({ q: i.label.slice(0, 80), draft: i.suggestion })),
        };
        results.push(row);
        console.log(
          `${entry.ats.padEnd(10)} ${entry.company.slice(0, 22).padEnd(23)} required ${String(row.required).padStart(3)}  filled ${String(row.filledOk).padStart(3)}  (ai ${row.viaAi})  empty ${String(row.empty).padStart(3)}  failed ${row.failed.length}  mismatch ${row.mismatch.length}  ${row.seconds}s`
        );
      } catch (err) {
        results.push({ ...entry, error: err instanceof Error ? err.message.split('\n')[0] : String(err) });
        console.log(`${entry.ats.padEnd(10)} ${entry.company.slice(0, 22).padEnd(23)} ERROR ${err instanceof Error ? err.message.split('\n')[0] : err}`);
      } finally {
        await context.close().catch(() => {});
      }
    }
  } finally {
    await browser.close();
  }

  const ok = results.filter((r) => !r.error) as Array<{ required: number; filledOk: number; viaAi: number; failed: string[]; mismatch: string[]; empty: number }>;
  const sum = (f: (r: (typeof ok)[number]) => number) => ok.reduce((n, r) => n + f(r), 0);
  const summary = {
    withAi: WITH_AI,
    forms: results.length,
    formsFilled: ok.length,
    requiredQuestions: sum((r) => r.required),
    filledAndReadBack: sum((r) => r.filledOk),
    filledShare: sum((r) => r.required) ? Math.round((sum((r) => r.filledOk) / sum((r) => r.required)) * 100) / 100 : 0,
    viaAi: sum((r) => r.viaAi),
    leftForApplicant: sum((r) => r.empty),
    fillFailures: sum((r) => r.failed.length),
    mismatches: sum((r) => r.mismatch.length),
    formsComplete: ok.filter((r) => r.required > 0 && r.filledOk === r.required).length,
  };
  console.log('\nSummary:', summary);
  fs.writeFileSync(REPORT_PATH, JSON.stringify({ generatedAt: new Date().toISOString(), summary, results }, null, 2) + '\n');
  console.log(`Report: ${path.relative(process.cwd(), REPORT_PATH)}`);
  fs.rmSync(process.env.KAARJOO_APP_DATA_DIR!, { recursive: true, force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
