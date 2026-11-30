/**
 * Per-source fillability audit (live network, manual run):
 *
 *   pnpm tsx eval/scripts/audit-fillability.ts [--per-source 3]
 *   pnpm tsx eval/scripts/audit-fillability.ts --directory 10   # sample boards of the bundled directory
 *
 * Samples real postings from every job source, opens each apply URL in a hidden system
 * Chrome/Edge window, follows a single clear Apply link when the page is a listing, and records
 * whether an application form is detectable. It only READS pages: nothing is typed, uploaded,
 * signed in or submitted. Results go to eval/fillability-report.json and the console.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argNumber = (flag: string) => (process.argv.includes(flag) ? Number(process.argv[process.argv.indexOf(flag) + 1]) || 0 : 0);
/** --directory N: instead of searching every source, open one posting from N boards per ATS of the bundled directory. */
const DIRECTORY_PER_ATS = argNumber('--directory');
const REPORT_PATH = path.resolve(__dirname, DIRECTORY_PER_ATS ? '../directory-form-check.json' : '../fillability-report.json');
const PER_SOURCE = argNumber('--per-source') || 3;
const PAGE_TIMEOUT_MS = 25_000;

process.env.KAARJOO_APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-fillability-'));

type Outcome =
  | 'form'
  | 'form_via_apply_link'
  | 'login_wall'
  | 'captcha'
  | 'no_form'
  | 'ambiguous_apply'
  | 'error';

interface Sample {
  source: string;
  title: string;
  company: string;
  applyUrl: string;
  method: string;
  outcome: Outcome;
  fields: number;
  detail?: string;
}

/** Broad role mix so every kind of source returns something. */
const QUERIES = [
  { titles: ['Software Engineer', 'Frontend Engineer'], remoteOnly: true },
  { titles: ['Product Manager', 'Product Designer'], remoteOnly: true },
  { titles: ['Accountant', 'Finance Officer'], locations: ['Kabul'] },
  { titles: ['Programme Officer', 'Registered Nurse'], locations: ['Kabul'] },
];

async function settle(page: Page) {
  await page.waitForLoadState('domcontentloaded', { timeout: PAGE_TIMEOUT_MS }).catch(() => {});
  // Many ATS pages render client-side; give them a moment to settle without hanging forever.
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(800);
}

function fillerFor(url: string, ats: typeof import('../../packages/ats/src/index.js')) {
  const fillers = [new ats.GreenhouseFiller(), new ats.LeverFiller(), new ats.AshbyFiller(), new ats.WorkableFiller()];
  return fillers.find((f) => f.canHandle(url)) ?? new ats.GenericFormFiller();
}

async function inspect(
  browser: Browser,
  url: string,
  ats: typeof import('../../packages/ats/src/index.js')
): Promise<{ outcome: Outcome; fields: number; detail?: string }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    await page.goto(url, { timeout: PAGE_TIMEOUT_MS, waitUntil: 'domcontentloaded' });
    await settle(page);

    const classify = async (via: boolean): Promise<{ outcome: Outcome; fields: number; detail?: string } | null> => {
      const captcha = await ats.detectCaptchaInPage(page);
      if (captcha.detected) return { outcome: 'captcha', fields: 0, detail: captcha.type };
      // The same filler the app would use, so site-specific steps (e.g. Ashby's Apply tab) count.
      const fields = await fillerFor(page.url(), ats).detectFields(page);
      if (ats.looksLikeApplicationForm(fields)) return { outcome: via ? 'form_via_apply_link' : 'form', fields: fields.length };
      const login = await ats.detectLoginWall(page);
      if (login.detected) return { outcome: 'login_wall', fields: fields.length, detail: login.reason };
      return null;
    };

    const direct = await classify(false);
    if (direct) return direct;

    const target = await ats.findApplyTarget(page);
    if (target.kind === 'none') return { outcome: 'no_form', fields: 0 };
    if (target.kind === 'ambiguous') return { outcome: 'ambiguous_apply', fields: 0, detail: target.labels.join(' | ') };
    if (target.kind === 'link') {
      if (ats.looksLikeAuthUrl(target.href)) return { outcome: 'login_wall', fields: 0, detail: new URL(target.href).host };
      await page.goto(target.href, { timeout: PAGE_TIMEOUT_MS, waitUntil: 'domcontentloaded' });
    } else {
      const popup = context.waitForEvent('page', { timeout: 6000 }).catch(() => null);
      await page.locator(`[${ats.APPLY_CANDIDATE_ATTR}="${target.index}"]`).first().click({ timeout: 6000 });
      const opened = await popup;
      if (opened) {
        await opened.waitForLoadState('domcontentloaded').catch(() => {});
        await page.close();
        return await inspectFollowed(opened, ats);
      }
    }
    await settle(page);
    return (await classify(true)) ?? { outcome: 'no_form', fields: 0, detail: 'followed Apply, no form' };
  } catch (err) {
    return { outcome: 'error', fields: 0, detail: err instanceof Error ? err.message.split('\n')[0].slice(0, 120) : String(err) };
  } finally {
    await context.close().catch(() => {});
  }
}

async function inspectFollowed(page: Page, ats: typeof import('../../packages/ats/src/index.js')) {
  await settle(page);
  const captcha = await ats.detectCaptchaInPage(page);
  if (captcha.detected) return { outcome: 'captcha' as Outcome, fields: 0, detail: captcha.type };
  const fields = await fillerFor(page.url(), ats).detectFields(page);
  if (ats.looksLikeApplicationForm(fields)) return { outcome: 'form_via_apply_link' as Outcome, fields: fields.length };
  const login = await ats.detectLoginWall(page);
  if (login.detected) return { outcome: 'login_wall' as Outcome, fields: fields.length, detail: login.reason };
  return { outcome: 'no_form' as Outcome, fields: fields.length, detail: 'followed Apply (new tab), no form' };
}

function recommend(samples: Sample[]): string {
  if (samples.length === 0) return 'no postings sampled';
  const forms = samples.filter((s) => s.outcome === 'form' || s.outcome === 'form_via_apply_link').length;
  const blocked = samples.filter((s) => s.outcome === 'login_wall' || s.outcome === 'captcha').length;
  if (forms === samples.length) return 'keep: forms detected on every sample';
  if (forms > 0) return `keep (partial): ${forms}/${samples.length} with a form`;
  if (blocked === samples.length) return 'manual only: always behind sign-in or anti-bot';
  return 'manual only: no application form found';
}

async function main() {
  const ats = await import('../../packages/ats/src/index.js');
  const { defaultJobSourcesManager } = await import('../../packages/engine/src/sources/handler.js');
  const { toJobPostingDto } = await import('../../packages/engine/src/sources/dto.js');
  const { classifyApplyMethod } = await import('../../packages/shared/src/index.js');

  const browserInfo = ats.discoverSystemBrowsers()[0];
  if (!browserInfo) throw new Error('No system Chrome/Edge found');

  // 1. Sample postings per source
  const bySource = new Map<string, Array<ReturnType<typeof toJobPostingDto>>>();
  if (DIRECTORY_PER_ATS) {
    const { loadBundledDirectory } = await import('../../packages/adapters/src/index.js');
    const directory = loadBundledDirectory();
    for (const atsType of ['greenhouse', 'lever', 'ashby', 'workable']) {
      const boards = directory.filter((b) => b.atsType === atsType);
      // Evenly spread over the list (largest boards first), so big and small employers are both checked.
      const step = Math.max(1, Math.floor(boards.length / DIRECTORY_PER_ATS));
      const list: Array<ReturnType<typeof toJobPostingDto>> = [];
      for (let i = 0; i < boards.length && list.length < DIRECTORY_PER_ATS; i += step) {
        const res = await defaultJobSourcesManager.searchJobsWithStatus({
          adapterId: atsType,
          companySlug: boards[i].boardSlug,
          query: { keywords: [], skills: [], limit: 1 } as never,
        });
        const job = res.jobs.map(toJobPostingDto)[0];
        if (job) list.push({ ...job, company: boards[i].name });
      }
      bySource.set(atsType, list);
    }
  }
  for (const q of DIRECTORY_PER_ATS ? [] : QUERIES) {
    const res = await defaultJobSourcesManager.searchJobsWithStatus({ query: { keywords: [], skills: [], limit: 200, ...q } as never });
    for (const job of res.jobs.map(toJobPostingDto)) {
      const key = String(job.atsType || job.sourceId || 'unknown');
      const list = bySource.get(key) ?? [];
      if (list.length < PER_SOURCE && !list.some((j) => j.applyUrl === job.applyUrl)) list.push(job);
      bySource.set(key, list);
    }
  }
  console.log(`Sampled ${[...bySource.values()].flat().length} postings from ${bySource.size} sources\n`);

  // 2. Inspect each apply page (read-only)
  const browser = await chromium.launch({ executablePath: browserInfo.executablePath, headless: true });
  const samples: Sample[] = [];
  try {
    for (const [source, jobs] of bySource) {
      for (const job of jobs) {
        const method = classifyApplyMethod({ atsType: job.atsType, sourceId: job.sourceId, applyUrl: job.applyUrl });
        const result = method === 'manual' && /linkedin|indeed/i.test(job.applyUrl)
          ? { outcome: 'login_wall' as Outcome, fields: 0, detail: 'assist-only site, not opened' }
          : await inspect(browser, job.applyUrl, ats);
        samples.push({ source, title: job.title, company: job.company, applyUrl: job.applyUrl, method, ...result });
        console.log(`${source.padEnd(16)} ${result.outcome.padEnd(20)} ${String(result.fields).padStart(3)} fields  ${job.title.slice(0, 50)}`);
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  } finally {
    await browser.close();
  }

  // 3. Summary per source
  const summary = [...bySource.keys()].sort().map((source) => {
    const s = samples.filter((x) => x.source === source);
    const count = (o: Outcome) => s.filter((x) => x.outcome === o).length;
    return {
      source,
      sampled: s.length,
      form: count('form'),
      viaApplyLink: count('form_via_apply_link'),
      loginWall: count('login_wall'),
      captcha: count('captcha'),
      noForm: count('no_form') + count('ambiguous_apply'),
      error: count('error'),
      currentMethod: s[0]?.method ?? 'n/a',
      recommendation: recommend(s),
    };
  });

  console.log('\n| source | sampled | form | via Apply link | sign-in | anti-bot | no form | error | badge now | recommendation |');
  console.log('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of summary) {
    console.log(`| ${r.source} | ${r.sampled} | ${r.form} | ${r.viaApplyLink} | ${r.loginWall} | ${r.captcha} | ${r.noForm} | ${r.error} | ${r.currentMethod} | ${r.recommendation} |`);
  }

  fs.writeFileSync(
    REPORT_PATH,
    JSON.stringify(
      { generatedAt: new Date().toISOString(), mode: DIRECTORY_PER_ATS ? 'directory' : 'sources', perSource: DIRECTORY_PER_ATS || PER_SOURCE, summary, samples },
      null,
      2
    )
  );
  console.log(`\nReport: ${path.relative(process.cwd(), REPORT_PATH)}`);
  fs.rmSync(process.env.KAARJOO_APP_DATA_DIR!, { recursive: true, force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
