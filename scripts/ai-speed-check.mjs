// Measures the local AI the way the installed app uses it, on the machine it runs on: model
// downloads, the AI reading of a résumé, and the ranking of a search's jobs, with time and memory.
// Written for the first Mac tester's MacBook Pro (2019, Intel Core i5 1.4 GHz, 8 GB, no usable GPU)
// and run on GitHub's Intel Mac (same Coffee Lake processor family) (2026-12-07): it shows whether
// llama.cpp's Intel build runs there at all, and how close each step comes to the app's time limits
// (apps/desktop/src-tauri/src/engine.rs: rankAllJobs 180 s, refineWithAi 600 s, application.execute
// 180 s for a whole form fill, whose AI questions share a 25 s budget but cannot stop a call midway).
//
// On the CPU the app asks the AI only about the parts of a résumé its rules could not read fully,
// so several résumés are given and the AI reading is timed on those that need it. One open answer
// (the kind a form fill drafts) is always timed.
//
// Usage: <App>/Contents/MacOS/node scripts/ai-speed-check.mjs <engine dir> <work dir> <résumé>...
//   KAARJOO_AI_MODELS  instruct models to try, smallest first (default: both "lite" models)
//   KAARJOO_AI_JOBS    jobs in the ranking (default 300, the most one search returns)
//   KAARJOO_AI_CPU_ONLY=1      never touch the GPU (as after a GPU failure; the tester's Mac has none
//                              llama.cpp can use), and skip the hardware report, which starts the GPU
//   KAARJOO_AI_MODELS_DIR=dir  use models already there instead of downloading (read only)
// Prints a summary and writes ai-speed.json in the work dir. Exits 1 if a step fails or passes a limit.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [engineDir, workDir, ...resumes] = process.argv.slice(2);
if (!engineDir || !workDir || resumes.length === 0) {
  console.error('usage: ai-speed-check.mjs <engine dir> <work dir> <résumé>...');
  process.exit(2);
}
const MODELS = (process.env.KAARJOO_AI_MODELS || 'qwen2.5-1.5b-instruct-q4,qwen3-4b-instruct-q4').split(',').filter(Boolean);
const JOBS = Number(process.env.KAARJOO_AI_JOBS || 300);
const LIMITS = { rankSec: 180, refineSec: 600, answerSec: 120 };

const report = {
  system: `${os.type()} ${os.release()} ${process.arch}`,
  cpu: os.cpus()[0]?.model,
  cpuThreads: os.cpus().length,
  ramGb: Math.round(os.totalmem() / 2 ** 30),
  steps: [],
  problems: [],
};
const log = (line) => console.log(line);

function spawnSameChip(args, options) {
  if (process.platform !== 'darwin') return spawn(process.execPath, args, options);
  return spawn('arch', [process.arch === 'x64' ? '-x86_64' : '-arm64', process.execPath, ...args], options);
}

/** Resident memory of a process in MB, or null where it cannot be read. */
function rssMb(pid) {
  try {
    if (process.platform === 'win32') {
      const csv = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
      const kb = Number((csv.split('","')[4] || '').replace(/[^\d]/g, ''));
      return kb ? Math.round(kb / 1024) : null;
    }
    const kb = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim());
    return kb ? Math.round(kb / 1024) : null;
  } catch {
    return null;
  }
}

function startEngine(appDataDir) {
  const proc = spawnSameChip([path.join(engineDir, 'bundle.mjs')], {
    env: {
      ...process.env,
      KAARJOO_APP_DATA_DIR: appDataDir,
      KAARJOO_MODELS_DIR: process.env.KAARJOO_AI_MODELS_DIR || path.join(appDataDir, 'models'),
      KAARJOO_RESOURCES_DIR: path.dirname(engineDir),
      NODE_PATH: path.join(engineDir, 'node_modules'),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buffer = '';
  let nextId = 1;
  const pending = new Map();
  const downloads = new Map();
  proc.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      try {
        const msg = JSON.parse(line);
        // Download progress arrives as notifications; the last one per model is kept.
        if (msg.method === 'models.downloadProgress' && msg.params?.modelId) downloads.set(msg.params.modelId, msg.params);
        const waiter = msg.id != null ? pending.get(msg.id) : undefined;
        if (!waiter) continue;
        pending.delete(msg.id);
        if (msg.error) waiter.reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else waiter.resolve(msg.result);
      } catch {
        // not a JSON-RPC line
      }
    }
  });
  // The engine's own warnings (an AI step that failed and fell back to the rules) are kept.
  proc.stderr.on('data', (d) => {
    for (const line of d.toString('utf8').split('\n')) {
      if (/\[ai\]|\[profile\]|error|failed/i.test(line)) report.problems.push(`engine: ${line.trim().slice(0, 300)}`);
    }
  });
  proc.on('exit', (code, signal) => {
    for (const w of pending.values()) w.reject(new Error(`engine exited (${code ?? signal})`));
    pending.clear();
  });
  const call = (method, params = {}, timeoutMs = 120_000) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} timed out after ${timeoutMs / 1000}s`));
      }, timeoutMs);
      pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve(v)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  /**
   * models.download only starts a background download (so a large file is never cut off by an RPC
   * time limit) and answers at once; this waits until the model is installed and checked.
   */
  const download = async (modelId, timeoutMs = 1_800_000) => {
    await call('models.download', { modelId }, 60_000);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const status = (await call('models.getStatus', {}, 60_000)).find((m) => m.id === modelId);
      if (status?.installed) return { mb: Math.round(status.sizeBytes / 2 ** 20) };
      const last = downloads.get(modelId);
      if (last && (last.status === 'error' || last.status === 'paused')) throw new Error(`download ${last.status}: ${last.error ?? ''}`);
      await new Promise((r) => setTimeout(r, 3000));
    }
    throw new Error(`not installed within ${timeoutMs / 60_000} min`);
  };
  return { call, download, pid: () => proc.pid, stop: () => proc.kill('SIGTERM') };
}

/** Runs one step, timing it and sampling the engine's memory every half second. */
async function step(engine, name, run, limitSec) {
  let peak = rssMb(engine.pid()) ?? 0;
  const sampler = setInterval(() => {
    const mb = rssMb(engine.pid());
    if (mb && mb > peak) peak = mb;
  }, 500);
  const started = Date.now();
  const entry = { name };
  try {
    entry.detail = await run();
    entry.ok = true;
  } catch (err) {
    entry.ok = false;
    entry.error = String(err?.message ?? err).slice(0, 400);
  } finally {
    clearInterval(sampler);
  }
  entry.seconds = Math.round((Date.now() - started) / 100) / 10;
  entry.peakEngineMb = peak;
  if (limitSec) {
    entry.limitSec = limitSec;
    if (entry.seconds > limitSec) entry.ok = false;
  }
  report.steps.push(entry);
  const verdict = entry.ok ? 'PASS' : 'FAIL';
  log(`${verdict}: ${name}: ${entry.seconds} s${limitSec ? ` (app waits ${limitSec} s)` : ''}, engine ${peak} MB${entry.error ? ` — ${entry.error}` : ''}${entry.detail ? ` — ${JSON.stringify(entry.detail).slice(0, 200)}` : ''}`);
  return entry;
}

/** Synthetic postings across several fields, like one broad search returns. */
function syntheticJobs(count) {
  const roles = [
    ['DevOps Engineer', ['Kubernetes', 'Terraform', 'AWS', 'CI/CD', 'Linux', 'Prometheus']],
    ['Site Reliability Engineer', ['Go', 'Kubernetes', 'observability', 'incident response', 'GCP']],
    ['Cloud Engineer', ['Azure', 'networking', 'Terraform', 'PowerShell', 'security']],
    ['Backend Developer', ['Go', 'PostgreSQL', 'gRPC', 'Docker', 'REST APIs']],
    ['Frontend Developer', ['React', 'TypeScript', 'CSS', 'accessibility', 'Next.js']],
    ['Data Engineer', ['Python', 'Spark', 'Airflow', 'SQL', 'dbt']],
    ['Registered Nurse', ['patient care', 'medication administration', 'EHR', 'BLS certification']],
    ['Staff Accountant', ['general ledger', 'reconciliations', 'Excel', 'month-end close', 'GAAP']],
    ['Biology Instructor', ['teaching', 'laboratory', 'curriculum', 'assessment', 'Canvas']],
    ['Project Manager', ['stakeholders', 'Agile', 'budgets', 'risk management', 'Jira']],
  ];
  const companies = ['Northwind', 'Contoso', 'Fabrikam', 'Tailspin', 'Adatum', 'Litware', 'Proseware', 'Wingtip', 'Lucerne', 'Fourth Coffee'];
  const places = ['Remote', 'Austin, TX', 'Seattle, WA', 'Toronto, ON', 'Berlin, Germany', 'Kabul, Afghanistan'];
  return Array.from({ length: count }, (_, i) => {
    const [title, skills] = roles[i % roles.length];
    const company = `${companies[(i * 7) % companies.length]} ${['Labs', 'Group', 'Systems', 'Health', 'College'][i % 5]}`;
    const level = ['', 'Senior ', 'Junior ', 'Lead '][i % 4];
    const description = [
      `${company} is hiring a ${level}${title} to join a growing team.`,
      `You will work daily with ${skills.slice(0, 3).join(', ')} and help the team improve ${skills[3] ?? 'its processes'}.`,
      `Requirements: ${2 + (i % 6)}+ years of experience, strong communication, and knowledge of ${skills.join(', ')}.`,
      'We offer a competitive salary, health benefits, learning budget and flexible hours.',
    ].join('\n\n');
    return {
      id: `synthetic-${i}`,
      sourceId: 'synthetic',
      sourceName: 'Synthetic',
      canonicalUrl: `https://jobs.example.com/${i}`,
      applyUrl: `https://jobs.example.com/${i}/apply`,
      title: `${level}${title}`,
      company,
      location: places[i % places.length],
      remoteType: places[i % places.length] === 'Remote' ? 'remote' : 'on-site',
      descriptionMarkdown: description,
      requirements: skills,
      atsType: 'generic',
      contentHash: `synthetic-${i}`,
    };
  });
}

const appDataDir = fs.mkdtempSync(path.join(workDir, `ai-${process.arch}-`));
fs.mkdirSync(path.join(appDataDir, 'sources'), { recursive: true });
const CPU_ONLY = process.env.KAARJOO_AI_CPU_ONLY === '1';
// The note the engine itself leaves after a GPU failure: models then run on the CPU only.
if (CPU_ONLY) fs.writeFileSync(path.join(appDataDir, 'ai-gpu-failed.json'), JSON.stringify({ at: new Date().toISOString(), error: 'speed check: CPU only' }));
report.cpuOnly = CPU_ONLY;
const engine = startEngine(appDataDir);
try {
  await step(engine, 'engine starts', () => engine.call('system.ping', {}, 90_000));
  if (!CPU_ONLY) {
    const hw = await step(engine, 'hardware report', () => engine.call('models.detectHardware', {}, 60_000));
    report.hardware = hw.detail;
  }

  await step(engine, 'download bge-m3-q8 (job ranking)', () => engine.download('bge-m3-q8'));

  // Every résumé read by the rules first, as an upload is.
  const read = [];
  for (const resume of resumes) {
    const target = path.join(appDataDir, 'sources', path.basename(resume));
    fs.copyFileSync(resume, target);
    await step(engine, `read ${path.basename(resume)} (rules)`, async () => {
      const out = await engine.call('profile.parseAndExtract', { filePath: target, aiLater: true }, 600_000);
      read.push({ name: path.basename(resume), target, profile: out.profile, sourceFileId: out.sourceFileId });
      return { name: Boolean(out.profile?.contact?.fullName), experiences: out.profile?.experiences?.length ?? 0 };
    });
  }
  const profile = read[0]?.profile;

  if (profile) {
    await step(
      engine,
      `rank ${JOBS} jobs (CPU embeddings)`,
      async () => {
        const ranked = await engine.call('matching.rankAllJobs', { profile, jobs: syntheticJobs(JOBS) }, 900_000);
        return { ranked: ranked.length, top: ranked[0]?.overallScore ?? ranked[0]?.score ?? null };
      },
      LIMITS.rankSec
    );

    for (const modelId of MODELS) {
      const dl = await step(engine, `download ${modelId}`, () => engine.download(modelId));
      if (!dl.ok) continue;
      // The runtime uses the largest model installed; models are tried smallest first.
      await engine.call('models.unloadAll').catch(() => {});

      // One open answer drafted from the résumé, the kind a form fill asks for (a single AI call).
      await step(
        engine,
        `${modelId}: one AI answer`,
        async () => {
          const res = await engine.call(
            'documents.getScreeningAnswer',
            { question: 'Describe your experience with cloud infrastructure and automation.', profile },
            600_000
          );
          // The time is the AI's either way; when the résumé holds nothing to ground an answer in,
          // the AI declines and the rules answer instead.
          return {
            answeredBy: res.source === 'local-ai' ? 'local AI' : 'rules (the AI found nothing to ground it in)',
            words: String(res.answer ?? '').split(/\s+/).filter(Boolean).length,
          };
        },
        LIMITS.answerSec
      );

      // The AI reading, on each résumé the rules did not read fully (on the CPU only those).
      let measured = 0;
      for (const r of read) {
        const entry = await step(
          engine,
          `${modelId}: AI reading of ${r.name}`,
          async () => {
            const res = await engine.call('profile.refineWithAi', { filePath: r.target, sourceFileId: r.sourceFileId, profile: r.profile }, 1_800_000);
            return { aiRead: Boolean(res.ai), changed: res.changed };
          },
          LIMITS.refineSec
        );
        if (entry.detail?.aiRead) measured++;
      }
      if (measured === 0) report.problems.push(`${modelId}: none of the résumés needed the AI on this machine, so the AI reading was not timed`);
    }
  }
} finally {
  engine.stop();
}

fs.writeFileSync(path.join(workDir, 'ai-speed.json'), JSON.stringify(report, null, 2));
log('');
log(`Machine: ${report.cpu} (${report.cpuThreads} threads), ${report.ramGb} GB, ${report.system}`);
if (report.hardware) log(`App's hardware report: ${JSON.stringify(report.hardware)}`);
for (const p of report.problems.slice(0, 20)) log(p);
process.exit(report.steps.every((s) => s.ok) ? 0 : 1);
