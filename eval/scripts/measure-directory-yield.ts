/**
 * Measures what a front-end job search finds with the bundled company directory (live network):
 *
 *   pnpm tsx eval/scripts/measure-directory-yield.ts [--runs 3]
 *
 * Runs the app's own search (JobSourcesManager) for a synthetic front-end profile several times
 * in a row, as the app would on repeated "Find new jobs" clicks, and counts the distinct postings
 * that are front-end roles and that Kaarjoo can fill (apply method "auto"). Read-only: it never
 * opens or submits an application. Results go to eval/directory-yield-report.json.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPORT_PATH = path.resolve(__dirname, '../directory-yield-report.json');
const RUNS = process.argv.includes('--runs') ? Number(process.argv[process.argv.indexOf('--runs') + 1]) || 3 : 3;

process.env.KAARJOO_APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-yield-'));

const PROFILE = {
  titles: ['Front-End Developer', 'Frontend Engineer', 'React Developer'],
  skills: ['React', 'TypeScript', 'JavaScript', 'CSS', 'Next.js'],
};

async function main() {
  const { defaultJobSourcesManager } = await import('../../packages/engine/src/sources/handler.js');
  const { classifyApplyMethod, classifyRoleFamily } = await import('../../packages/shared/src/index.js');
  const { loadBundledDirectory, loadBundledManifest } = await import('../../packages/adapters/src/index.js');

  const manifest = loadBundledManifest();
  const directory = loadBundledDirectory();
  const frontendOpeningsAtBuild = directory.reduce((n, b) => n + (b.roleFamilies?.frontend ?? 0), 0);

  const seen = new Map<
    string,
    {
      title: string;
      company: string;
      method: string;
      family: string;
      location: string;
      source: string;
    }
  >();
  const runs: Array<Record<string, number>> = [];
  for (const remoteOnly of [false, true]) {
    for (let run = 1; run <= RUNS; run++) {
      const t0 = Date.now();
      const res = await defaultJobSourcesManager.searchJobsWithStatus({
        query: { ...PROFILE, keywords: [], remoteOnly, limit: 200 } as never,
      });
      let fillableFrontend = 0;
      for (const job of res.jobs) {
        const method = classifyApplyMethod({
          atsType: job.atsType,
          sourceId: job.sourceId,
          applyUrl: job.url,
        });
        const family = classifyRoleFamily(job.title);
        if (method === 'auto' && (family === 'frontend' || family === 'fullstack')) fillableFrontend++;
        seen.set(job.url || job.id, {
          title: job.title,
          company: job.company,
          method,
          family,
          location: job.location ?? '',
          source: job.sourceId,
        });
      }
      const row = {
        remoteOnly: remoteOnly ? 1 : 0,
        run,
        seconds: Math.round((Date.now() - t0) / 1000),
        jobs: res.jobs.length,
        fillableFrontendThisRun: fillableFrontend,
        failedSources: res.sources.filter((s) => s.status === 'failed').length,
      };
      runs.push(row);
      console.log(row);
    }
  }

  const all = [...seen.values()];
  const isFrontend = (j: (typeof all)[number]) => j.family === 'frontend' || j.family === 'fullstack';
  const summary = {
    directoryBoards: manifest.companyCount,
    directoryFrontendOpeningsAtBuild: frontendOpeningsAtBuild,
    distinctJobs: all.length,
    distinctFrontend: all.filter(isFrontend).length,
    distinctFrontendFillable: all.filter((j) => isFrontend(j) && j.method === 'auto').length,
    distinctFrontendManualOnly: all.filter((j) => isFrontend(j) && j.method === 'manual').length,
    byMethod: all.reduce<Record<string, number>>((acc, j) => ((acc[j.method] = (acc[j.method] ?? 0) + 1), acc), {}),
  };
  console.log('\nSummary:', summary);
  const examples = all.filter((j) => isFrontend(j) && j.method === 'auto').slice(0, 25);
  fs.writeFileSync(
    REPORT_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        profile: PROFILE,
        runs,
        summary,
        examples,
      },
      null,
      2,
    ),
  );
  console.log(`Report: ${path.relative(process.cwd(), REPORT_PATH)}`);
  fs.rmSync(process.env.KAARJOO_APP_DATA_DIR!, {
    recursive: true,
    force: true,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
