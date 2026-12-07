// Takes pictures of Kaarjoo's main screens in WebKit (the engine of Safari and of the macOS app's
// window) and in Chromium (the engine of WebView2, the Windows app's window), in English and
// Persian. The app has only been looked at in Chromium; comparing the two shows what the macOS
// window draws differently (2026-12-07). Runs the UI's dev server in browser mode, where there is no
// Rust core: the profile is the built-in sample, and screens that need saved data show their
// empty or error state.
//
// Usage: node scripts/webkit-screens.mjs [out dir]   (needs `playwright-core install webkit chromium`)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'eval', 'smoke-artifacts', 'webkit-screens'));
const PORT = 1431;
const require = createRequire(path.join(ROOT, 'packages', 'engine', 'package.json'));
const { webkit, chromium } = require('playwright-core');

const VIEWS = ['home', 'profile', 'preferences', 'jobs', 'queue', 'applications', 'answers', 'settings'];

function waitForPort(port, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect(port, '127.0.0.1');
      socket.once('connect', () => (socket.destroy(), resolve()));
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) reject(new Error(`dev server not up on ${port}`));
        else setTimeout(attempt, 500);
      });
    };
    attempt();
  });
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const server = spawn('pnpm', ['--filter', 'desktop', 'exec', 'vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: ROOT,
  stdio: 'ignore',
  shell: process.platform === 'win32',
});
const problems = [];
try {
  await waitForPort(PORT, 90_000);
  const wanted = (process.env.KAARJOO_SCREEN_ENGINES || 'webkit,chromium').split(',');
  for (const [engineName, engine] of [['webkit', webkit], ['chromium', chromium]].filter(([n]) => wanted.includes(n))) {
    // KAARJOO_SCREEN_CHANNEL=chrome uses the installed Chrome instead of Playwright's Chromium.
    const channel = engineName === 'chromium' ? process.env.KAARJOO_SCREEN_CHANNEL : undefined;
    const browser = await engine.launch(channel ? { channel } : {});
    for (const lang of ['en', 'fa']) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
      await context.addInitScript((l) => localStorage.setItem('kaarjoo_lang', l), lang);
      const page = await context.newPage();
      page.on('pageerror', (err) => problems.push(`${engineName}/${lang}: page error: ${err.message}`));
      await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1500);
      // The sample profile, so the profile and preference screens have content.
      await page.evaluate(async () => {
        const app = await import('/src/stores/appStore.ts');
        const profile = await import('/src/stores/profileStore.ts');
        app.useAppStore.getState().setDemoMode(true);
        profile.useProfileStore.getState().loadDemoProfile();
      });
      const dir = await page.evaluate(() => document.documentElement.dir);
      if (dir !== (lang === 'fa' ? 'rtl' : 'ltr')) problems.push(`${engineName}/${lang}: page direction is "${dir}"`);
      for (const view of VIEWS) {
        await page.evaluate(async (v) => {
          const app = await import('/src/stores/appStore.ts');
          app.useAppStore.getState().setCurrentView(v);
        }, view);
        await page.waitForTimeout(700);
        await page.screenshot({ path: path.join(OUT, `${lang}-${view}-${engineName}.png`) });
        // Content wider than the window means a horizontal scrollbar or clipped text.
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (overflow > 1) problems.push(`${engineName}/${lang}/${view}: page is ${overflow}px wider than the window`);
      }
      // The Clear Profile question, a dialog over the profile screen.
      await page.evaluate(async () => {
        const app = await import('/src/stores/appStore.ts');
        app.useAppStore.getState().setCurrentView('profile');
      });
      await page.waitForTimeout(500);
      const clear = page.locator('button[aria-haspopup="dialog"]').first();
      if (await clear.count()) {
        await clear.click();
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(OUT, `${lang}-clear-dialog-${engineName}.png`) });
      }
      await context.close();
    }
    await browser.close();
  }
} finally {
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
  else server.kill('SIGTERM');
}

fs.writeFileSync(path.join(OUT, 'problems.txt'), problems.length ? problems.join('\n') + '\n' : 'none\n');
console.log(`Screens in ${OUT}`);
console.log(problems.length ? `Problems:\n${problems.join('\n')}` : 'No layout problems found.');
