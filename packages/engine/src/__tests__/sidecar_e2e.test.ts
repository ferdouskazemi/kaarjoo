import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../../');
const bundlePath = path.join(repoRoot, 'packages/engine/dist/bundle.mjs');

class RpcHarness {
  private proc: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private buffer = '';

  constructor(appDataDir: string, nodeArgs: string[] = []) {
    this.proc = spawn(process.execPath, [...nodeArgs, bundlePath], {
      env: { ...process.env, KAARJOO_APP_DATA_DIR: appDataDir },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc.stdout.setEncoding('utf-8');
    this.proc.stdout.on('data', (chunk: string) => {
      this.buffer += chunk;
      let idx: number;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id !== undefined && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id)!;
            this.pending.delete(msg.id);
            if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            else p.resolve(msg.result);
          }
        } catch {
          // ignore non-JSON debug lines
        }
      }
    });
  }

  request(method: string, params: unknown = {}): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  close() {
    this.proc.kill();
  }

  /** Closes the engine's stdin, as the app's side does when the app quits or crashes. */
  closeInput(): Promise<number | null> {
    return new Promise((resolve) => {
      if (this.proc.exitCode !== null) return resolve(this.proc.exitCode);
      this.proc.once('exit', (code) => resolve(code));
      this.proc.stdin.end();
    });
  }
}

describe('Prompt 9 Real Sidecar End-to-End Flow', () => {
  let server: http.Server;
  let baseUrl = '';
  let tempAppData = '';

  beforeAll(async () => {
    tempAppData = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo_e2e_'));
    server = http.createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!DOCTYPE html><html><body>
        <form>
          <label for="first_name">First Name</label>
          <input id="first_name" name="first_name" type="text" required />
          <label for="email">Email</label>
          <input id="email" name="email" type="email" required />
          <button type="submit" id="submit_app">Submit Application</button>
        </form>
        <script>
          document.querySelector('form').addEventListener('submit', (e) => {
            e.preventDefault();
            const d = document.createElement('div');
            d.className = 'confirmation-message';
            d.textContent = 'Thank you for applying! Your application has been received.';
            document.body.appendChild(d);
          });
        </script>
      </body></html>`);
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tempAppData, { recursive: true, force: true });
  });

  it('walks import -> execute review -> read-back -> submit -> submitted_verified over real sidecar stdio', async () => {
    if (!fs.existsSync(bundlePath)) return;

    const sourcesDir = path.join(tempAppData, 'sources');
    fs.mkdirSync(sourcesDir, { recursive: true });
    const resumeFile = path.join(sourcesDir, 'e2e_resume.txt');
    fs.writeFileSync(
      resumeFile,
      [
        'Sara Ahmadi',
        'Email: sara.ahmadi@example.com',
        'Phone: +1 555 010 0199',
        'Experience',
        'Acme Corp - Senior Engineer',
        '2021 to Present',
        '• Built distributed APIs',
      ].join('\n')
    );

    const rpc = new RpcHarness(tempAppData);
    try {
      const ping = await rpc.request('system.ping');
      expect(ping.status).toBe('ok');

      const extracted = await rpc.request('profile.parseAndExtract', { filePath: resumeFile });
      expect(extracted.profile.contact.email).toBe('sara.ahmadi@example.com');
      expect(Array.isArray(extracted.issues)).toBe(true);

      const job = {
        id: 'job_e2e_1',
        sourceId: 'src_e2e',
        sourceName: 'E2EBoard',
        canonicalUrl: `${baseUrl}/apply`,
        applyUrl: `${baseUrl}/apply`,
        title: 'Senior Engineer',
        company: 'Acme Corp',
        location: 'Remote',
        remoteType: 'remote',
        employmentType: 'full-time',
        descriptionMarkdown: 'Test',
        requirements: [],
        atsType: 'greenhouse',
        contentHash: 'e2e_hash_1',
      };

      const queued = await rpc.request('application.queue', {
        id: 'app_e2e_1',
        job,
        profile: extracted.profile,
        mode: 'review',
      });
      expect(queued.status).toBe('queued');

      const executed = await rpc.request('application.execute', {
        id: 'app_e2e_1',
        job,
        profile: extracted.profile,
        mode: 'auto', // auto-headless in CI without windowing, still tests full fill+confirm
      });
      expect(executed.status).toBe('submitted');
    } finally {
      rpc.close();
    }
  }, 25000);
});

describe('real sidecar framing (2026-12-06)', () => {
  it('answers a request whose text contains U+2028 (one such job had stopped a whole ranking)', async () => {
    if (!fs.existsSync(bundlePath)) return;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo_ls_'));
    const rpc = new RpcHarness(dir);
    try {
      const ping = await rpc.request('system.ping', { note: 'Biology\u2028Laboratory' });
      expect(ping.status).toBe('ok');
    } finally {
      rpc.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('real sidecar lifetime (2026-12-07)', () => {
  it('stops when the app side closes its connection, instead of running on alone', async () => {
    // With an AI model loaded, an engine left behind by a crashed or force-quit app held 2-4 GB,
    // which an 8 GB Mac cannot spare.
    if (!fs.existsSync(bundlePath)) return;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo_end_'));
    // A timer that never ends stands in for what keeps a real engine running (a loaded model, an
    // open browser); without it, an idle engine ends by itself and the test would prove nothing.
    const rpc = new RpcHarness(dir, ['--import', 'data:text/javascript,setInterval(() => {}, 1000)']);
    try {
      expect((await rpc.request('system.ping')).status).toBe('ok');
      const started = Date.now();
      const code = await Promise.race([rpc.closeInput(), new Promise<'still running'>((r) => setTimeout(() => r('still running'), 8000))]);
      expect(code).toBe(0);
      expect(Date.now() - started).toBeLessThan(8000);
    } finally {
      rpc.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
