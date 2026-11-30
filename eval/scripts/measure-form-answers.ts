/**
 * Measures how well Kaarjoo understands and answers live application forms (manual run):
 *
 *   pnpm tsx eval/scripts/measure-form-answers.ts [--forms 20] [--refresh]
 *
 * Picks a fixed set of real postings from the bundled directory (Greenhouse, Lever, Ashby; the
 * URL list is cached in eval/form-corpus.json so before/after runs use the same forms), opens
 * each form in a hidden system Chrome/Edge window and runs the app's own detection and mapping
 * with a synthetic profile and a synthetic answer bank. Nothing is typed or submitted.
 *
 * Per form it counts required questions, how many get an answer, and how many answers look
 * wrong (a yes/no or multiple-choice question answered with something that is not one of its
 * options, or a contact value given to a question). Results: eval/form-answers-report.json.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORPUS_PATH = path.resolve(__dirname, '../form-corpus.json');
const REPORT_PATH = path.resolve(__dirname, '../form-answers-report.json');
const argValue = (flag: string) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined);
const FORMS = Number(argValue('--forms')) || 20;

process.env.KAARJOO_APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-forms-'));

export const SYNTHETIC_PROFILE = {
  id: 'synthetic',
  contact: {
    fullName: 'Jane Q Doe',
    email: 'jane.doe@example.com',
    phone: '+1 415 555 0100',
    location: 'Austin, TX, United States',
    linkedinUrl: 'https://www.linkedin.com/in/jane-doe-example',
    githubUrl: 'https://github.com/jane-doe-example',
    portfolioUrl: 'https://jane-doe.example.com',
  },
  experiences: [{ title: 'Frontend Engineer', company: 'Example Corp', startDate: '2021-03', isCurrent: true, bullets: [] }],
  education: [{ institution: 'Example State University', degree: 'BSc Computer Science', field: 'Computer Science', endDate: '2020-06' }],
  skills: [{ name: 'React' }, { name: 'TypeScript' }],
  targetTitles: ['Frontend Engineer'],
};

/** What a user would answer once in "Common questions" (synthetic). */
export const SYNTHETIC_ANSWERS: Record<string, string> = {
  work_authorization: 'Yes',
  visa_sponsorship: 'No',
  age_18: 'Yes',
  how_heard: 'Job board',
  relocation: 'Yes',
  notice_period: '2 weeks',
  salary: '120000',
  experience_years: '5',
  government_official: 'No',
  government_relative: 'No',
  referral: 'No',
};

interface CorpusEntry {
  ats: string;
  company: string;
  title: string;
  url: string;
}

async function buildCorpus(): Promise<CorpusEntry[]> {
  const { loadBundledDirectory } = await import('../../packages/adapters/src/index.js');
  const { defaultJobSourcesManager } = await import('../../packages/engine/src/sources/handler.js');
  const { toJobPostingDto } = await import('../../packages/engine/src/sources/dto.js');
  const directory = loadBundledDirectory().filter((b) => b.country === 'US');
  const perAts: Record<string, number> = { greenhouse: Math.ceil(FORMS * 0.45), ashby: Math.ceil(FORMS * 0.35), lever: FORMS };
  const corpus: CorpusEntry[] = [];
  for (const ats of ['greenhouse', 'ashby', 'lever']) {
    const boards = directory.filter((b) => b.atsType === ats && (b.roleFamilies?.engineering ?? 0) + (b.roleFamilies?.frontend ?? 0) > 0);
    const step = Math.max(1, Math.floor(boards.length / perAts[ats]));
    for (let i = 0; i < boards.length && corpus.filter((c) => c.ats === ats).length < perAts[ats] && corpus.length < FORMS; i += step) {
      const res = await defaultJobSourcesManager.searchJobsWithStatus({
        adapterId: ats,
        companySlug: boards[i].boardSlug,
        query: { titles: ['Software Engineer', 'Frontend Engineer', 'Engineer'], keywords: [], skills: [], limit: 1 } as never,
      });
      const job = res.jobs.map(toJobPostingDto)[0];
      if (job) corpus.push({ ats, company: boards[i].name, title: job.title, url: job.applyUrl });
    }
  }
  return corpus;
}

async function main() {
  let corpus: CorpusEntry[];
  if (fs.existsSync(CORPUS_PATH) && !process.argv.includes('--refresh')) {
    corpus = JSON.parse(fs.readFileSync(CORPUS_PATH, 'utf-8'));
  } else {
    corpus = await buildCorpus();
    fs.writeFileSync(CORPUS_PATH, JSON.stringify(corpus, null, 2) + '\n');
  }
  console.log(`${corpus.length} forms`);

  const ats = await import('../../packages/ats/src/index.js');
  const browserInfo = ats.discoverSystemBrowsers()[0];
  if (!browserInfo) throw new Error('No system Chrome/Edge found');
  const browser = await chromium.launch({ executablePath: browserInfo.executablePath, headless: true });
  const results: Array<Record<string, unknown>> = [];
  try {
    for (const entry of corpus) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      try {
        await page.goto(entry.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        let filler = [new ats.GreenhouseFiller(), new ats.LeverFiller(), new ats.AshbyFiller(), new ats.WorkableFiller()].find((f) => f.canHandle(page.url()));
        // Lever listings link to the form via Apply.
        const target = filler ? null : await ats.findApplyTarget(page);
        if (target?.kind === 'link') {
          await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
          await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        }
        filler =
          filler ??
          [new ats.LeverFiller(), new ats.GreenhouseFiller(), new ats.AshbyFiller()].find((f) => f.canHandle(page.url())) ??
          new ats.GenericFormFiller();
        if (entry.ats === 'lever' && !/\/apply/.test(page.url())) {
          await page.goto(page.url().replace(/\/?$/, '/apply'), { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
          await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        }
        const fields = await filler.detectFields(page);
        for (const f of fields) f.canonicalField = f.canonicalField ?? ats.identifyCanonicalField(f);
        // Same as the real fill: dropdown options are read (opened briefly, nothing chosen) before mapping.
        if (typeof ats.readComboboxOptions === 'function') await ats.readComboboxOptions(page, fields);
        const { mappedValues } = ats.mapFields(fields, { profile: SYNTHETIC_PROFILE, answers: SYNTHETIC_ANSWERS, company: entry.company } as never);

        const required = fields.filter((f) => f.required && f.type !== 'file');
        const answered = required.filter((f) => mappedValues.has(f.selector));
        const suspicious: string[] = [];
        for (const f of fields) {
          const m = mappedValues.get(f.selector);
          if (!m) continue;
          const isQuestion = /\?\s*$/.test(f.label) || /^(are|do|did|will|have|has|is|can|would)\b/i.test(f.label);
          const contactCanon = ['first_name', 'last_name', 'full_name', 'email', 'phone', 'location', 'linkedin', 'github', 'portfolio', 'current_company'];
          if (isQuestion && contactCanon.includes(String(f.canonicalField))) suspicious.push(`${f.label} -> ${String(m.value)}`);
          if ((f.type === 'radio' || f.type === 'select' || f.type === 'combobox') && f.options?.length && !m.option) {
            suspicious.push(`${f.label} -> ${String(m.value)} (not one of its options)`);
          }
        }
        const unanswered = required.filter((f) => !mappedValues.has(f.selector)).map((f) => f.label);
        results.push({ ...entry, fields: fields.length, required: required.length, answered: answered.length, unanswered, suspicious });
        console.log(
          `${entry.ats.padEnd(10)} ${entry.company.slice(0, 22).padEnd(23)} fields ${String(fields.length).padStart(3)}  required ${String(required.length).padStart(3)}  answered ${String(answered.length).padStart(3)}  wrong ${suspicious.length}`
        );
      } catch (err) {
        results.push({ ...entry, error: err instanceof Error ? err.message.split('\n')[0] : String(err) });
        console.log(`${entry.ats.padEnd(10)} ${entry.company.slice(0, 22).padEnd(23)} ERROR ${err instanceof Error ? err.message.split('\n')[0] : err}`);
      } finally {
        await context.close().catch(() => {});
      }
      await new Promise((r) => setTimeout(r, 800));
    }
  } finally {
    await browser.close();
  }

  const ok = results.filter((r) => !r.error) as Array<{ required: number; answered: number; suspicious: string[]; unanswered: string[] }>;
  const totalRequired = ok.reduce((n, r) => n + r.required, 0);
  const totalAnswered = ok.reduce((n, r) => n + r.answered, 0);
  const summary = {
    forms: results.length,
    formsRead: ok.length,
    requiredQuestions: totalRequired,
    answeredAutomatically: totalAnswered,
    answeredShare: totalRequired ? Math.round((totalAnswered / totalRequired) * 100) / 100 : 0,
    formsFullyAnswered: ok.filter((r) => r.required > 0 && r.answered === r.required).length,
    suspiciousAnswers: ok.reduce((n, r) => n + r.suspicious.length, 0),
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
