/**
 * How old are the postings a front-end search finds? (live network, read-only)
 *
 *   pnpm tsx eval/scripts/measure-posting-age.ts
 *
 * Runs the app's own search (JobSourcesManager) once for a synthetic front-end profile and
 * groups the results by the date each board reports. Greenhouse only reports when a posting was
 * last updated, not when it was first posted, so its dates can look newer than the posting is.
 * Never opens or submits an application.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.KAARJOO_APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-age-'));

const BUCKETS: Array<[string, number]> = [
  ['0-7 days', 7],
  ['8-30 days', 30],
  ['31-90 days', 90],
  ['91-365 days', 365],
  ['over a year', Infinity],
];

async function main() {
  const { defaultJobSourcesManager } = await import('../../packages/engine/src/sources/handler.js');
  const t0 = Date.now();
  const res = await defaultJobSourcesManager.searchJobsWithStatus({
    query: { titles: ['Front-End Developer', 'Frontend Engineer', 'React Developer'], keywords: [], limit: 200 } as never,
  });
  const now = Date.now();
  const bySource = new Map<string, { total: number; undated: number; buckets: number[] }>();
  const overall = { total: 0, undated: 0, buckets: BUCKETS.map(() => 0) };
  const companies = new Set<string>();
  for (const job of res.jobs) {
    companies.add(job.company);
    const key = String(job.atsType || job.sourceId);
    const row = bySource.get(key) ?? { total: 0, undated: 0, buckets: BUCKETS.map(() => 0) };
    row.total++;
    overall.total++;
    const at = job.postedAt ? Date.parse(job.postedAt) : NaN;
    if (!Number.isFinite(at)) {
      row.undated++;
      overall.undated++;
    } else {
      const days = (now - at) / 86_400_000;
      const i = BUCKETS.findIndex(([, max]) => days <= max);
      row.buckets[i]++;
      overall.buckets[i]++;
    }
    bySource.set(key, row);
  }
  const ok = res.sources.filter((s) => s.status === 'ok').length;
  console.log(`search took ${Math.round((Date.now() - t0) / 1000)} s; ${res.jobs.length} postings from ${companies.size} companies; ${ok}/${res.sources.length} sources answered`);
  const header = ['source', 'total', 'no date', ...BUCKETS.map(([label]) => label)];
  console.log(header.join(' | '));
  for (const [key, row] of [...bySource.entries()].sort((a, b) => b[1].total - a[1].total)) {
    console.log([key, row.total, row.undated, ...row.buckets].join(' | '));
  }
  console.log(['ALL', overall.total, overall.undated, ...overall.buckets].join(' | '));
  fs.rmSync(process.env.KAARJOO_APP_DATA_DIR!, { recursive: true, force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
