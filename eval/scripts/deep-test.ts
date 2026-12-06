/**
 * Deep end-to-end check of the installed app's engine with a real résumé (owner-run, local):
 *
 *   KAARJOO_DEEP_SOURCE_DATA="%APPDATA%\com.kaarjoo.desktop" KAARJOO_DEEP_CV="<path to cv.pdf>" \
 *   KAARJOO_DEEP_OUT="<folder for the report>" pnpm tsx eval/scripts/deep-test.ts
 *
 * Runs the INSTALLED engine (node.exe + engine/bundle.mjs under %LOCALAPPDATA%\Kaarjoo) with the
 * same environment the app gives it, on a COPY of the app data (the real data is never written),
 * and goes through: résumé reading (every value checked against the résumé text), job search,
 * ranking, tailored documents, "still open?" checks and filling the local mock forms
 * (packages/ats/fixtures: Greenhouse, Lever, Ashby) with the profile and saved answers. Nothing is
 * sent to an employer and nothing is submitted. The report holds personal data: it is written to
 * KAARJOO_DEEP_OUT only (keep it out of the repository).
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const SOURCE_DATA = process.env.KAARJOO_DEEP_SOURCE_DATA || '';
const CV = process.env.KAARJOO_DEEP_CV || '';
const OUT = process.env.KAARJOO_DEEP_OUT || '';
const INSTALL_DIR = process.env.KAARJOO_INSTALL_DIR || path.join(process.env.LOCALAPPDATA || '', 'Kaarjoo');
if (!SOURCE_DATA || !CV || !OUT) throw new Error('Set KAARJOO_DEEP_SOURCE_DATA, KAARJOO_DEEP_CV and KAARJOO_DEEP_OUT');

class Rpc {
  private proc: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private buffer = '';
  readonly stderr: string[] = [];

  constructor(nodeBin: string, bundle: string, env: Record<string, string>) {
    this.proc = spawn(nodeBin, [bundle], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk.toString('utf-8');
      let nl: number;
      while ((nl = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          const p = msg.id ? this.pending.get(msg.id) : undefined;
          if (!p) continue;
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(`[${msg.error.code}] ${msg.error.message}`));
          else p.resolve(msg.result);
        } catch {
          // notifications and non-JSON lines
        }
      }
    });
    this.proc.stderr.on('data', (d) => this.stderr.push(...d.toString('utf-8').split(/\r?\n/).filter(Boolean)));
  }

  call<T = any>(method: string, params: Record<string, unknown>, timeoutMs: number): Promise<T> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`timed out after ${timeoutMs / 1000} s (the app's limit for ${method})`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  stop() {
    this.proc.kill();
  }
}

/** The app's own time limits (apps/desktop/src-tauri/src/engine.rs). */
const LIMIT = { parse: 600_000, search: 150_000, rank: 180_000, tailor: 180_000, pdf: 60_000, checkOpen: 20_000, execute: 180_000, other: 60_000 };

const problems: string[] = [];
const lines: string[] = [];
const log = (s = '') => {
  lines.push(s);
  console.log(s);
};
const problem = (s: string) => {
  problems.push(s);
  log(`  PROBLEM: ${s}`);
};
async function timed<T>(label: string, fn: () => Promise<T>): Promise<{ value?: T; ms: number; error?: string }> {
  const t0 = Date.now();
  try {
    const value = await fn();
    const ms = Date.now() - t0;
    log(`- ${label}: ${(ms / 1000).toFixed(1)} s`);
    return { value, ms };
  } catch (err) {
    const ms = Date.now() - t0;
    const error = err instanceof Error ? err.message : String(err);
    log(`- ${label}: FAILED after ${(ms / 1000).toFixed(1)} s: ${error}`);
    problem(`${label} failed: ${error}`);
    return { ms, error };
  }
}

const norm = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .split(String.fromCharCode(0x200c))
    .join('')
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Saved answers in the shape the app sends to the engine (commands.rs fill_answers_from_settings). */
function answersFromSettings(dbPath: string): Record<string, string> {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db.prepare('SELECT key, value_json FROM settings').all() as Array<{ key: string; value_json: string }>;
  db.close();
  const settings = new Map<string, string>();
  for (const r of rows) {
    let v: unknown = r.value_json;
    try {
      v = JSON.parse(r.value_json);
    } catch {
      // stored as plain text
    }
    settings.set(r.key, typeof v === 'string' ? v : JSON.stringify(v));
  }
  const out: Record<string, string> = {};
  try {
    for (const row of JSON.parse(settings.get('pref.answerBank') || '[]')) if (row?.question && row?.answer) out[row.question] = String(row.answer);
  } catch {
    // no answer bank
  }
  const salary = settings.get('pref.salaryFloor')?.trim();
  if (salary) out.salary = salary;
  try {
    for (const [k, v] of Object.entries(JSON.parse(settings.get('pref.answers') || '{}'))) if (String(v).trim()) out[k] = String(v).trim();
  } catch {
    // no saved answers
  }
  return out;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const data = path.join(OUT, 'app-data-copy');
  fs.rmSync(data, { recursive: true, force: true });
  fs.mkdirSync(path.join(data, 'sources'), { recursive: true });
  for (const f of ['kaarjoo.db', 'kaarjoo.db-wal', 'kaarjoo.db-shm', 'ai-gpu-failed.json']) {
    const src = path.join(SOURCE_DATA, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(data, f));
  }
  const cvCopy = path.join(data, 'sources', `cv${path.extname(CV)}`);
  fs.copyFileSync(CV, cvCopy);
  const answers = answersFromSettings(path.join(data, 'kaarjoo.db'));

  const rpc = new Rpc(path.join(INSTALL_DIR, 'node.exe'), path.join(INSTALL_DIR, 'engine', 'bundle.mjs'), {
    KAARJOO_APP_DATA_DIR: data,
    KAARJOO_MODELS_DIR: path.join(SOURCE_DATA, 'models'),
    KAARJOO_RESOURCES_DIR: INSTALL_DIR,
    NODE_PATH: path.join(INSTALL_DIR, 'engine', 'node_modules'),
  });
  await new Promise((r) => setTimeout(r, 1500));
  log(`# Deep test ${new Date().toISOString()}`);
  log(`Installed engine: ${INSTALL_DIR}; data: a copy (${data}); models: ${path.join(SOURCE_DATA, 'models')}`);
  log(`Saved answers sent with forms: ${Object.keys(answers).length}`);

  // 1. Résumé reading
  log('\n## 1. Reading the CV');
  const parsed = await timed('profile.parseAndExtract', () => rpc.call<any>('profile.parseAndExtract', { filePath: cvCopy }, LIMIT.parse));
  const profile = parsed.value?.profile;
  if (!profile) {
    rpc.stop();
    throw new Error('No profile; stopping');
  }
  const raw = norm(parsed.value.rawText || '');
  log(`mode ${parsed.value.extractionMode}, dropped unverified ${parsed.value.droppedUnverifiedCount}, pages ${parsed.value.pagesCount}, text ${raw.length} chars`);
  const c = profile.contact || {};
  log(`name: ${c.fullName || '-'} | email: ${c.email ? 'yes' : '-'} | phone: ${c.phone ? 'yes' : '-'} | location: ${c.location || '-'} | linkedin: ${c.linkedinUrl ? 'yes' : '-'}`);
  for (const [k, v] of [['name', c.fullName], ['email', c.email], ['phone', c.phone], ['location', c.location]] as const) {
    if (!v) problem(`CV reading: no ${k} found`);
  }
  log(`jobs (${profile.experiences.length}):`);
  for (const e of profile.experiences) {
    log(`  - ${e.title || '?'} | ${e.company || '?'} | ${e.startDate || '?'} - ${e.isCurrent ? 'now' : e.endDate || '?'} | ${e.achievements?.length ?? 0} bullets`);
    if (!e.title || !e.company || !e.startDate) problem(`CV reading: incomplete job "${e.title || ''} / ${e.company || ''}"`);
    for (const v of [e.title, e.company]) if (v && !raw.includes(norm(v))) problem(`CV reading: "${v}" is not in the CV text`);
    if (e.title && e.title.split(/\s+/).length > 8) problem(`CV reading: job title looks like a sentence: "${e.title}"`);
    if (e.company && e.company.split(/\s+/).length > 7) problem(`CV reading: employer looks like a sentence: "${e.company}"`);
  }
  log(`education (${profile.education.length}):`);
  for (const d of profile.education) {
    log(`  - ${d.degree || '?'} | ${d.fieldOfStudy || '-'} | ${d.institution || '?'} | ${d.endDate || '?'}`);
    if (!d.institution || !d.degree) problem(`CV reading: incomplete education "${d.degree || ''} / ${d.institution || ''}"`);
  }
  log(`skills (${profile.skills.length}): ${profile.skills.slice(0, 25).map((s: any) => s.name).join(', ')}`);
  log(`target titles: ${(profile.targetTitles || []).join(' | ')}`);
  log(`issues flagged by the app: ${(parsed.value.issues || []).map((i: any) => i.code || i.type || i.message).join(', ') || 'none'}`);
  if (profile.experiences.length === 0) problem('CV reading: no jobs found');
  if (profile.education.length === 0) problem('CV reading: no education found');
  if ((profile.targetTitles || []).length === 0) problem('CV reading: no target titles (job search would have nothing to look for)');
  if (parsed.ms > 120_000) problem(`CV reading took ${(parsed.ms / 1000).toFixed(0)} s`);

  // 2. Job search
  log('\n## 2. Job search');
  const titles = (profile.targetTitles || []).slice(0, 4);
  const search = await timed('jobs.search', () =>
    rpc.call<any>('jobs.search', { query: { titles, keywords: [], locations: c.location ? [c.location] : [], remoteOnly: false, limit: 200 } }, LIMIT.search)
  );
  const jobs: any[] = search.value?.jobs || [];
  const sources: any[] = search.value?.sources || [];
  const failedSources = sources.filter((s) => s.status !== 'ok');
  log(`jobs ${jobs.length}; sources ${sources.length - failedSources.length}/${sources.length} answered`);
  if (failedSources.length) log(`  failed sources: ${failedSources.slice(0, 8).map((s) => `${s.id} (${String(s.error).slice(0, 60)})`).join('; ')}`);
  const dated = jobs.filter((j) => j.postedAt).length;
  const now = Date.now();
  const age = (j: any) => (now - Date.parse(j.postedAt)) / 86_400_000;
  log(`with a posting date: ${dated}/${jobs.length}; under 30 days: ${jobs.filter((j) => j.postedAt && age(j) <= 30).length}; over 60 days: ${jobs.filter((j) => j.postedAt && age(j) > 60).length}`);
  const dupKeys = new Map<string, number>();
  for (const j of jobs) dupKeys.set(`${j.company}|${j.title}`.toLowerCase(), (dupKeys.get(`${j.company}|${j.title}`.toLowerCase()) ?? 0) + 1);
  log(`same company + title more than once: ${[...dupKeys.values()].filter((n) => n > 1).length} groups (the list shows them as one row)`);
  if (jobs.length === 0) problem('Job search found nothing');
  if (failedSources.length > sources.length / 3) problem(`${failedSources.length} of ${sources.length} job sources failed`);

  // 3. Ranking
  log('\n## 3. Ranking');
  const rank = await timed('matching.rankAllJobs', () => rpc.call<any[]>('matching.rankAllJobs', { profile, jobs }, LIMIT.rank));
  const scored = (rank.value || []).map((m: any) => ({ m, job: jobs.find((j) => j.id === m.jobId) })).filter((x) => x.job);
  scored.sort((a: any, b: any) => (b.m.score ?? b.m.overallScore ?? 0) - (a.m.score ?? a.m.overallScore ?? 0));
  for (const { m, job } of scored.slice(0, 10)) log(`  ${String(Math.round(m.score ?? m.overallScore ?? 0)).padStart(3)}  ${job.title} | ${job.company} | ${job.atsType}`);
  const good = scored.filter((x: any) => (x.m.score ?? x.m.overallScore ?? 0) >= 60).length;
  log(`good matches (score 60+): ${good}`);
  if (rank.value && good === 0) problem('No job scored 60 or more: the "Good matches" tab would be empty');

  // 4. Documents
  log('\n## 4. Tailored résumé and cover letter');
  const docsFor = scored.slice(0, 2).map((x: any) => x.job);
  let resumePdf = '';
  let coverPdf = '';
  let coverText = '';
  for (const job of docsFor) {
    const t = await timed(`documents.tailor (${job.company})`, () => rpc.call<any>('documents.tailor', { profile, job, templateId: 'ats-clean', language: 'en' }, LIMIT.tailor));
    if (!t.value) continue;
    log(`  truthfulness ${t.value.truthfulnessScore} (${t.value.truthfulnessPassed ? 'passed' : 'FAILED'}), warnings ${t.value.warnings?.length ?? 0}; cover letter ${t.value.coverLetterText?.length ?? 0} chars`);
    if (!t.value.truthfulnessPassed) problem(`Tailored résumé for ${job.company} failed the truthfulness check (${t.value.truthfulnessScore})`);
    const r = await timed('documents.exportPdf (résumé)', () => rpc.call<any>('documents.exportPdf', { html: t.value.resumeHtml, filename: `deep_resume_${job.id}.pdf` }, LIMIT.pdf));
    const letterHtml = `<html><body style="font-family:Arial;padding:40px;white-space:pre-wrap">${String(t.value.coverLetterText || '').replace(/</g, '&lt;')}</body></html>`;
    const l = await timed('documents.exportPdf (cover letter)', () => rpc.call<any>('documents.exportPdf', { html: letterHtml, filename: `deep_cover_${job.id}.pdf` }, LIMIT.pdf));
    const pathOf = (v: any) => v?.path || v?.filePath || v?.outputPath || '';
    resumePdf ||= pathOf(r.value);
    coverPdf ||= pathOf(l.value);
    coverText ||= t.value.coverLetterText || '';
  }
  if (!resumePdf || !fs.existsSync(resumePdf)) problem('No tailored résumé PDF was produced');
  else log(`  résumé PDF ${Math.round(fs.statSync(resumePdf).size / 1024)} KB`);

  // 5. Still open?
  log('\n## 5. "Still open?" checks');
  for (const { job } of scored.slice(0, 5)) {
    const r = await timed(`jobs.checkOpen (${job.company})`, () =>
      rpc.call<any>('jobs.checkOpen', { job: { id: job.id, atsType: job.atsType, canonicalUrl: job.canonicalUrl, applyUrl: job.applyUrl, expiresAt: job.expiresAt } }, LIMIT.checkOpen)
    );
    if (r.value) log(`  ${r.value.status}: ${r.value.reason}`);
  }

  // 6. Form filling on the local mock forms (nothing leaves this computer, nothing is submitted)
  log('\n## 6. Filling the local mock forms');
  const fixtures = path.join(ROOT, 'packages', 'ats', 'fixtures');
  const server = http.createServer((req, res) => {
    const file = path.join(fixtures, path.basename((req.url || '/').split('?')[0]));
    if (!fs.existsSync(file)) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(fs.readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as any).port;
  const forms = [
    ['greenhouse_mock.html', 'greenhouse'],
    ['greenhouse_remix_mock.html', 'greenhouse'],
    ['lever_mock.html', 'lever'],
    ['ashby_mock.html', 'ashby'],
    ['ashby_modern_mock.html', 'ashby'],
  ];
  for (const [file, ats] of forms) {
    const url = `http://127.0.0.1:${port}/${file}`;
    const job = { ...(scored[0]?.job || jobs[0]), id: `deep_${file}`, applyUrl: url, canonicalUrl: url, atsType: ats };
    const id = `deep_app_${file.replace(/\W/g, '_')}`;
    const r = await timed(`application.execute (${file})`, () =>
      rpc.call<any>(
        'application.execute',
        { id, job, profile, mode: 'review', tailoredResumePath: resumePdf || undefined, coverLetterText: coverText || undefined, coverLetterPath: coverPdf || undefined, answers },
        LIMIT.execute
      )
    );
    const rec = r.value;
    if (rec) {
      const list: any[] = rec.reviewChecklist || [];
      const by = (s: string) => list.filter((i) => i.status === s);
      const required = list.filter((i) => i.required);
      const requiredDone = required.filter((i) => ['ok', 'user_edited', 'warning'].includes(i.status));
      log(`  ${file}: status ${rec.status}${rec.stopReason && rec.stopReason !== 'none' ? ` (${rec.stopReason})` : ''}; required filled ${requiredDone.length}/${required.length}; ok ${by('ok').length}, empty required ${by('empty_required').length}, failed ${by('failed').length}, mismatch ${by('mismatch').length}`);
      for (const i of [...by('empty_required'), ...by('failed'), ...by('mismatch')]) log(`     [${i.status}] ${i.label}${i.note ? ` - ${i.note}` : ''}`);
      for (const i of by('failed')) problem(`${file}: "${i.label}" failed (${i.note || 'no detail'})`);
      for (const i of by('mismatch')) problem(`${file}: "${i.label}" read back differently than filled`);
      const nameRow = list.find((i) => /first.?name|full.?name|^name$/i.test(i.label || i.id || ''));
      if (nameRow && nameRow.status !== 'ok') problem(`${file}: the name was not filled`);
    }
    await rpc.call('application.cancel', { id }, LIMIT.other).catch(() => {});
  }
  server.close();
  await rpc.call('application.closeAll', {}, LIMIT.other).catch(() => {});

  log('\n## Engine messages (warnings and errors)');
  for (const l of rpc.stderr.filter((s) => /warn|error|fail|timed out/i.test(s) && !/control-looking token|vocab missing newline/i.test(s)).slice(-25)) log(`  ${l.slice(0, 220)}`);
  rpc.stop();

  log(`\n## Problems found: ${problems.length}`);
  for (const p of problems) log(`- ${p}`);
  fs.writeFileSync(path.join(OUT, 'deep-test-report.md'), lines.join('\n'));
  fs.writeFileSync(path.join(OUT, 'deep-test-profile.json'), JSON.stringify(profile, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
