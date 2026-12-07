// Runs the engine exactly as the built macOS app ships it: the app's own Node (this process, started
// as `arch -arm64|-x86_64 <App>/Contents/MacOS/node mac-engine-check.mjs <engine dir> <résumé>...`),
// the app's engine bundle and its node_modules. Checks that the engine answers, reads synthetic
// résumés, and that the local-AI library loads on this chip. Prints one JSON line; exits 1 on failure.
//
// Usage: node scripts/mac-engine-check.mjs <App>/Contents/Resources/engine <work dir> <résumé file>...
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [engineDir, workDir, ...resumes] = process.argv.slice(2);
if (!engineDir || !workDir || resumes.length === 0) {
  console.error('usage: mac-engine-check.mjs <engine dir> <work dir> <résumé>...');
  process.exit(2);
}

const result = { arch: process.arch, node: process.version, checks: {}, ok: true };
const fail = (name, err) => {
  result.ok = false;
  result.checks[name] = { ok: false, error: String(err?.message ?? err).slice(0, 600) };
};
const pass = (name, detail) => {
  result.checks[name] = { ok: true, ...detail };
};

/** On a Mac, children run on this process's chip (arch -x86_64 = Intel code through Rosetta). */
function spawnSameChip(args, options) {
  if (process.platform !== 'darwin') return spawn(process.execPath, args, options);
  return spawn('arch', [process.arch === 'x64' ? '-x86_64' : '-arm64', process.execPath, ...args], options);
}

/** The engine speaks JSON-RPC 2.0, one message per line, over stdio. */
function startEngine(appDataDir) {
  const proc = spawnSameChip([path.join(engineDir, 'bundle.mjs')], {
    env: {
      ...process.env,
      KAARJOO_APP_DATA_DIR: appDataDir,
      KAARJOO_MODELS_DIR: path.join(appDataDir, 'models'),
      KAARJOO_RESOURCES_DIR: path.dirname(engineDir),
      NODE_PATH: path.join(engineDir, 'node_modules'),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buffer = '';
  let stderr = '';
  let nextId = 1;
  const pending = new Map();
  proc.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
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
  proc.stderr.on('data', (d) => (stderr += d.toString('utf8')));
  proc.on('exit', (code, signal) => {
    for (const w of pending.values()) w.reject(new Error(`engine exited (${code ?? signal}): ${stderr.slice(-400)}`));
    pending.clear();
  });
  const call = (method, params = {}, timeoutMs = 60_000) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} timed out after ${timeoutMs / 1000}s; stderr: ${stderr.slice(-400)}`));
      }, timeoutMs);
      pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve(v)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  return { call, stop: () => proc.kill('SIGTERM') };
}

/**
 * Loads the shipped local-AI library in a child with the engine folder as its base, the way the
 * engine's CPU fallback does (getCpuOnlyLlama): the CPU-only library, or on Apple Silicon, which has
 * only the Metal one, that one. Never builds from source.
 */
function loadLlama() {
  const code = [
    "const { getLlama } = await import('node-llama-cpp');",
    "let llama; let library = 'cpu-only';",
    "try { llama = await getLlama({ gpu: false, build: 'never' }); }",
    "catch (err) { if (err?.constructor?.name !== 'NoBinaryFoundError') throw err; library = 'metal (no CPU-only build)'; llama = await getLlama({ gpu: 'auto', build: 'never' }); }",
    'console.log(JSON.stringify({ arch: process.arch, library, gpu: llama.gpu, cpuMathCores: llama.cpuMathCores ?? null }));',
    'await llama.dispose();',
  ].join('\n');
  return new Promise((resolve, reject) => {
    const child = spawnSameChip(['--input-type=module', '-e', code], { cwd: engineDir });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const timer = setTimeout(() => child.kill('SIGKILL'), 120_000);
    child.on('exit', (status) => {
      clearTimeout(timer);
      const last = out.trim().split('\n').pop() ?? '';
      if (status === 0 && last.startsWith('{')) resolve(JSON.parse(last));
      else reject(new Error(`exit ${status}: ${(err || out).slice(-600)}`));
    });
  });
}

const appDataDir = fs.mkdtempSync(path.join(workDir, `engine-${process.arch}-`));
const sourcesDir = path.join(appDataDir, 'sources');
fs.mkdirSync(sourcesDir, { recursive: true });
const engine = startEngine(appDataDir);
try {
  try {
    const ping = await engine.call('system.ping', {}, 90_000);
    if (ping?.status !== 'ok') throw new Error(`ping answered ${JSON.stringify(ping)}`);
    pass('engineStarts');
  } catch (err) {
    fail('engineStarts', err);
  }

  if (result.ok) {
    try {
      const specs = await engine.call('system.getHardwareSpecs');
      pass('hardware', { isAppleSilicon: specs.isAppleSilicon, memoryGb: specs.totalMemoryGb, cpu: specs.cpuModel });
    } catch (err) {
      fail('hardware', err);
    }

    try {
      const directory = await engine.call('directory.loadBundled');
      if (!Array.isArray(directory) || directory.length < 1000) throw new Error(`only ${directory?.length} companies`);
      pass('companyDirectory', { companies: directory.length });
    } catch (err) {
      fail('companyDirectory', err);
    }

    for (const resume of resumes) {
      const name = `reads ${path.basename(resume)}`;
      try {
        // The engine reads only files the app copied into its own folder, like a real upload.
        const target = path.join(sourcesDir, path.basename(resume));
        fs.copyFileSync(resume, target);
        const extracted = await engine.call('profile.parseAndExtract', { filePath: target, aiLater: true }, 120_000);
        const p = extracted?.profile;
        if (!p?.contact?.fullName) throw new Error('no name read');
        pass(name, { experiences: p.experiences?.length ?? 0, skills: p.skills?.length ?? 0 });
      } catch (err) {
        fail(name, err);
      }
    }
  }
} finally {
  engine.stop();
}

try {
  pass('localAiLibrary', await loadLlama());
} catch (err) {
  fail('localAiLibrary', err);
}

result.system = `${os.type()} ${os.release()}`;
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
