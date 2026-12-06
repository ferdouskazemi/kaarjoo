/**
 * Measures job ranking speed and quality with and without the local models (manual run):
 *
 *   pnpm tsx eval/scripts/measure-ranking-models.ts [--jobs 80]
 *
 * Ranks a fixed mix of synthetic postings (eval/fixtures/jobweb) for a synthetic front-end
 * profile, once with rules only and once with whatever models KAARJOO_MODELS_DIR provides, and
 * reports time, precision of the top 10 and how high unrelated jobs score. Read-only.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argValue = (flag: string) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined);
const JOBS = Number(argValue('--jobs')) || 80;
process.env.KAARJOO_APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-rank-'));

async function main() {
  const { JOB_WEB } = await import('../fixtures/jobweb/postings.js');
  const { SYNTHETIC_PROFILE } = await import('./synthetic-applicant.js');
  const { rankJobAsync } = await import('../../packages/engine/src/matching/rerank.js');
  const { defaultLlamaRuntime } = await import('../../packages/engine/src/ai/llamaRuntime.js');

  const frontend = JOB_WEB.filter((p) => p.family === 'frontend').slice(0, Math.round(JOBS * 0.25));
  const others = JOB_WEB.filter((p) => p.family !== 'frontend' && !p.trap).slice(0, JOBS - frontend.length);
  const jobs = [...frontend, ...others].map((p) => ({
    id: p.id,
    sourceId: p.ats,
    sourceName: p.ats,
    canonicalUrl: `https://example.test/${p.id}`,
    applyUrl: `https://example.test/${p.id}`,
    title: p.title,
    company: p.company,
    location: p.remote ? 'Remote' : `${p.city}, ${p.country}`,
    remoteType: p.remote ? 'remote' : 'on-site',
    descriptionMarkdown: p.descriptionHtml.replace(/<[^>]+>/g, ' '),
    requirements: [],
    atsType: p.ats,
    contentHash: p.id,
    family: p.family,
  }));
  const profile = {
    ...SYNTHETIC_PROFILE,
    version: 1,
    createdAt: '',
    updatedAt: '',
    summary: 'Frontend engineer building React and TypeScript web applications.',
    experiences: SYNTHETIC_PROFILE.experiences.map((e) => ({ ...e, id: 'e1', achievements: ['Built React and TypeScript interfaces'], skillsUsed: ['React', 'TypeScript'] })),
    skills: [{ name: 'React' }, { name: 'TypeScript' }, { name: 'JavaScript' }, { name: 'CSS' }, { name: 'Next.js' }],
    languages: [],
    certifications: [],
    workAuthorization: [],
  };

  const noModels = {
    isInstructModelAvailable: () => false,
    isEmbeddingModelAvailable: () => false,
  } as unknown as typeof defaultLlamaRuntime;

  const { MatchingService } = await import('../../packages/engine/src/matching/handler.js');
  const run = async (label: string, runtime: typeof defaultLlamaRuntime) => {
    const t0 = Date.now();
    // The app's own ranking path (rules first, models refine the best within the time budget).
    const ranked = await new MatchingService().rankAllJobsAsync(profile as never, jobs as never, undefined, { runtime });
    const scored = ranked.map((r) => ({
      family: (r.job as unknown as { family: string }).family,
      score: r.match.overallScore,
      mode: `${(r.match as { embeddingMode?: string }).embeddingMode ?? 'rules'}/${(r.match as { scoringMode?: string }).scoringMode ?? 'rules'}`,
    }));
    const seconds = (Date.now() - t0) / 1000;
    scored.sort((a, b) => b.score - a.score);
    const top10 = scored.slice(0, 10).filter((s) => s.family === 'frontend').length;
    const unrelated = scored.filter((s) => s.family !== 'frontend').map((s) => s.score);
    const related = scored.filter((s) => s.family === 'frontend').map((s) => s.score);
    const avg = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) / Math.max(1, a.length));
    console.log(
      `${label.padEnd(12)} ${jobs.length} jobs in ${seconds.toFixed(1)}s (${(seconds / jobs.length).toFixed(2)}s/job)  ` +
        `top-10 front-end: ${top10}/10  avg score front-end ${avg(related)} vs unrelated ${avg(unrelated)}  ` +
        `front-end >= 55: ${related.filter((s) => s >= 55).length}/${related.length}  unrelated >= 55: ${unrelated.filter((s) => s >= 55).length}/${unrelated.length}  mode ${scored[0]?.mode}`
    );
  };

  await run('rules only', noModels);
  console.log(`models: embedding ${defaultLlamaRuntime.isEmbeddingModelAvailable()}, instruct ${defaultLlamaRuntime.isInstructModelAvailable()}`);
  await run('with models', defaultLlamaRuntime);
  await defaultLlamaRuntime.unloadAll();
  try {
    fs.rmSync(process.env.KAARJOO_APP_DATA_DIR!, { recursive: true, force: true });
  } catch {
    // the embedding cache database may still be open; the temp folder is left behind
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
