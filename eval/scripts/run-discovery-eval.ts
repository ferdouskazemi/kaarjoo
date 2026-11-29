/**
 * Discovery eval: résumé file -> real ingestion -> the same search query the Rust core
 * builds -> engine jobs.search -> matching.rankAllJobs -> discovery threshold.
 *
 * Runs against the simulated job web in eval/fixtures/jobweb (no network), with all
 * profiles executed sequentially in ONE process so caches, cursors and the shared
 * JobSourcesManager behave as they do in the long-lived sidecar.
 *
 *   pnpm tsx eval/scripts/run-discovery-eval.ts
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import type { JobPosting, SearchQuery, UserProfile } from '../../packages/shared/src/index.js';
import { installJobWebFetch } from '../fixtures/jobweb/mockFetch.js';
import { FIXTURE_BOARDS, JOB_WEB } from '../fixtures/jobweb/postings.js';
import { DISCOVERY_RESUMES, type DiscoveryResumeSpec } from '../fixtures/discovery-resumes/specs.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RESUME_DIR = path.resolve(__dirname, '../fixtures/discovery-resumes');

/** Must equal DISCOVERY_MIN_SCORE in apps/desktop/src-tauri/src/commands.rs. */
const DISCOVERY_MIN_SCORE = 55;
const MIN_RESULTS = 5;
const MIN_TOP10_FAMILY = 0.8;
const MIN_COMPANIES = 5;
const MAX_OVERLAP = 0.2;
/** Remote job boards queried for remote searches (packages/engine/src/sources/handler.ts). */
const REMOTE_BOARDS = new Set(['himalayas', 'remotive', 'remoteok', 'workingnomads']);
/** A remote front-end profile must get most of its results from the remote job boards. */
const MIN_REMOTE_BOARD_SHARE = 0.5;

// Isolate the board-rotation cursor file from the developer's real app data.
const APP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-discovery-eval-'));
process.env.KAARJOO_APP_DATA_DIR = APP_DATA;

interface ScenarioResult {
  spec: DiscoveryResumeSpec;
  extractedTitles: string[];
  extractedSkills: number;
  query: SearchQuery;
  fetched: number;
  results: JobPosting[];
  scores: Map<string, number>;
  top10Family: number;
  companies: number;
  remoteBoardShare: number;
  failedSources: string[];
}

/** Mirrors commands.rs::enrich_search_query + pipeline_start_discovery. */
function buildRustQuery(profile: UserProfile, prefs: DiscoveryResumeSpec['prefs']): SearchQuery {
  const titles: string[] = [];
  for (const t of profile.targetTitles ?? []) {
    const trimmed = t.trim();
    if (trimmed && !titles.some((x) => x.toLowerCase() === trimmed.toLowerCase())) titles.push(trimmed);
  }
  if (titles.length === 0) {
    const first = profile.experiences?.[0]?.title?.trim();
    if (first) titles.push(first);
  }
  const skills = (profile.skills ?? []).map((s) => s.name.trim()).filter(Boolean);

  const locations: string[] = [];
  for (const part of prefs.locations.split(/[,;\n]/)) {
    const trimmed = part.trim();
    if (trimmed && !locations.some((x) => x.toLowerCase() === trimmed.toLowerCase())) locations.push(trimmed);
  }
  if (locations.length === 0 && profile.contact?.location?.trim()) locations.push(profile.contact.location.trim());

  const hasPhysicalLoc = locations.some((l) => l.toLowerCase() !== 'remote');
  const remoteOnly = prefs.remote === 'remote' && !hasPhysicalLoc;

  return { keywords: [], titles, skills, locations, remoteOnly, limit: 200 } as SearchQuery;
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

async function main() {
  const stats = installJobWebFetch();

  const { processAndExtractProfile } = await import('../../packages/engine/src/ingestion/pipeline.js');
  const { defaultJobSourcesManager } = await import('../../packages/engine/src/sources/handler.js');
  const { toJobPostingDto } = await import('../../packages/engine/src/sources/dto.js');
  const { defaultMatchingService } = await import('../../packages/engine/src/matching/handler.js');
  const { classifyRoleFamily, isRoleFamilyCompatible } = await import('../../packages/shared/src/index.js');

  // The fixture companies act as boards the user follows; directory boards still rotate in.
  for (const b of FIXTURE_BOARDS) {
    defaultJobSourcesManager.addCompanyBoard({
      id: `fixture_${b.ats}_${b.slug}`,
      name: b.name,
      domain: `${b.slug}.example.com`,
      atsType: b.ats as never,
      boardSlug: b.slug,
      boardUrl: `https://example.com/${b.slug}`,
      industry: b.industry,
      country: b.locations[0][1] || 'Global',
      active: true,
      jobCount: 20,
      remotePolicy: b.remotePolicy,
    } as never);
  }

  const trapIds = new Map(JOB_WEB.filter((p) => p.trap).map((p) => [p.title, p.trap!]));
  const t0 = performance.now();
  const failures: string[] = [];
  const results: ScenarioResult[] = [];

  /** A result is in-family only when its title has a known family compatible with the ground truth. */
  const inFamily = (spec: DiscoveryResumeSpec, jobTitle: string) =>
    classifyRoleFamily(jobTitle) !== 'other' && isRoleFamilyCompatible(spec.truthTitles, jobTitle).compatible;

  for (const spec of DISCOVERY_RESUMES) {
    const filePath = path.join(RESUME_DIR, spec.file);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing fixture ${spec.file}; run eval/scripts/generate-discovery-resumes.ts`);
    }

    const extraction = await processAndExtractProfile(filePath, { useLlm: false });
    const profile: UserProfile = { ...extraction.profile, id: `eval_${spec.label}` };
    const query = buildRustQuery(profile, spec.prefs);

    const search = await defaultJobSourcesManager.searchJobsWithStatus({ query });
    const jobs = search.jobs.map(toJobPostingDto) as JobPosting[];
    const ranked = await defaultMatchingService.rankAllJobsAsync(profile, jobs);
    const scores = new Map(ranked.map((r) => [r.job.id, r.match.overallScore]));
    const kept = ranked.filter((r) => r.match.overallScore >= DISCOVERY_MIN_SCORE).map((r) => r.job);

    const top10 = kept.slice(0, 10);
    const top10Family = top10.length ? top10.filter((j) => inFamily(spec, j.title)).length / top10.length : 0;
    const companies = new Set(kept.map((j) => j.company)).size;
    const failedSources = search.sources.filter((s) => s.status === 'failed').map((s) => `${s.id}: ${s.error}`);
    const fromRemoteBoards = kept.filter((j) => REMOTE_BOARDS.has(j.sourceId));
    const remoteBoardShare = kept.length ? fromRemoteBoards.length / kept.length : 0;

    const r: ScenarioResult = {
      spec,
      extractedTitles: profile.targetTitles ?? [],
      extractedSkills: profile.skills?.length ?? 0,
      query,
      fetched: jobs.length,
      results: kept,
      scores,
      top10Family,
      companies,
      remoteBoardShare,
      failedSources,
    };
    results.push(r);

    const tag = `[${spec.label}]`;
    if (kept.length < MIN_RESULTS) failures.push(`${tag} ${kept.length} results >= ${DISCOVERY_MIN_SCORE} (need ${MIN_RESULTS}); fetched ${jobs.length}`);
    if (top10Family < MIN_TOP10_FAMILY) {
      const off = top10.filter((j) => !inFamily(spec, j.title)).map((j) => `"${j.title}" (${Math.round(scores.get(j.id) ?? 0)})`);
      failures.push(`${tag} top-10 role-family ${pct(top10Family)} < ${pct(MIN_TOP10_FAMILY)}; off-family: ${off.join(', ')}`);
    }
    if (companies < MIN_COMPANIES) failures.push(`${tag} ${companies} distinct companies (need ${MIN_COMPANIES})`);
    // Supply: remote front-end searches must be fed mainly by the role-filtered remote job boards.
    if (query.remoteOnly && spec.label.startsWith('frontend')) {
      if (remoteBoardShare < MIN_REMOTE_BOARD_SHARE) {
        failures.push(`${tag} only ${pct(remoteBoardShare)} of results come from remote job boards (need ${pct(MIN_REMOTE_BOARD_SHARE)})`);
      }
      for (const board of ['himalayas', 'remoteok', 'workingnomads']) {
        if (!fromRemoteBoards.some((j) => j.sourceId === board)) failures.push(`${tag} no results from ${board}`);
      }
    }
    for (const j of kept) {
      if ((j.descriptionMarkdown ?? '').trim().length < j.title.length * 3) {
        failures.push(`${tag} "${j.title}" from ${j.sourceId} has no real description (${(j.descriptionMarkdown ?? '').length} chars)`);
      }
      const trap = trapIds.get(j.title);
      if (trap && spec.forbiddenTraps?.includes(trap)) {
        failures.push(`${tag} received trap posting "${j.title}" (${j.company}) with score ${Math.round(scores.get(j.id) ?? 0)}`);
      }
    }
    // Any off-family job that clears the threshold without sharing the title is a ranking bug.
    for (const j of kept) {
      if (!inFamily(spec, j.title)) {
        failures.push(`${tag} off-family "${j.title}" (${j.company}) scored ${Math.round(scores.get(j.id) ?? 0)} >= ${DISCOVERY_MIN_SCORE}`);
      }
    }
  }

  // Politeness: Remotive's robots.txt disallows /api/*, and Himalayas' disallows "/jobs*&page=".
  const robotsViolations = stats.urls.filter((u) => {
    const url = new URL(u);
    if (url.pathname === '/robots.txt') return false;
    if (url.hostname === 'remotive.com') return true;
    return url.hostname === 'himalayas.app' && url.searchParams.has('page');
  });
  if (robotsViolations.length) failures.push(`requests disallowed by robots.txt: ${robotsViolations.slice(0, 5).join(', ')}`);

  // Cross-profile overlap: share of the smaller result set found in the other one.
  // Profiles in the same role family (e.g. the two frontend résumés) are expected to overlap.
  let maxOverlap = 0;
  const overlapOf = new Map<string, number>();
  for (let i = 0; i < results.length; i++) {
    for (let k = i + 1; k < results.length; k++) {
      const a = results[i];
      const b = results[k];
      const sameFamily = a.spec.truthTitles.some((t) => isRoleFamilyCompatible(b.spec.truthTitles, t, true).compatible);
      if (sameFamily) continue;
      const idsB = new Set(b.results.map((j) => j.id));
      const shared = a.results.filter((j) => idsB.has(j.id));
      const denom = Math.min(a.results.length, b.results.length);
      const overlap = denom ? shared.length / denom : 0;
      maxOverlap = Math.max(maxOverlap, overlap);
      overlapOf.set(a.spec.label, Math.max(overlapOf.get(a.spec.label) ?? 0, overlap));
      overlapOf.set(b.spec.label, Math.max(overlapOf.get(b.spec.label) ?? 0, overlap));
      if (overlap >= MAX_OVERLAP) {
        failures.push(`overlap ${a.spec.label} / ${b.spec.label} = ${pct(overlap)} (${shared.map((j) => j.title).join(', ')})`);
      }
    }
  }

  // Bleed: nothing a previous profile received may show up for a later profile unless it is in the later profile's family.
  for (let k = 1; k < results.length; k++) {
    const b = results[k];
    const earlier = new Set(results.slice(0, k).flatMap((r) => r.results.map((j) => j.id)));
    const bled = b.results.filter((j) => earlier.has(j.id) && !inFamily(b.spec, j.title));
    if (bled.length) failures.push(`[${b.spec.label}] carried over from earlier profiles: ${bled.map((j) => j.title).join(', ')}`);
  }

  // Report
  console.log('\nDiscovery eval (simulated job web: %d postings, %d fixture boards)\n', JOB_WEB.length, FIXTURE_BOARDS.length);
  console.log('| profile | file | extracted titles | skills | fetched | results | top-10 family | companies | remote boards | max overlap |');
  console.log('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    console.log(
      `| ${r.spec.label} | ${r.spec.file} | ${r.extractedTitles.join('; ') || '(none)'} | ${r.extractedSkills} | ${r.fetched} | ${r.results.length} | ${pct(r.top10Family)} | ${r.companies} | ${pct(r.remoteBoardShare)} | ${pct(overlapOf.get(r.spec.label) ?? 0)} |`
    );
  }
  for (const r of results) {
    if (r.failedSources.length) console.log(`  ${r.spec.label} failed sources: ${r.failedSources.slice(0, 5).join('; ')}`);
  }
  console.log(`\nfetch calls: ${stats.requests}; elapsed ${Math.round(performance.now() - t0)} ms`);

  fs.rmSync(APP_DATA, { recursive: true, force: true });

  if (failures.length) {
    console.error(`\n❌ DISCOVERY EVAL FAILED (${failures.length} problems):\n - ${failures.join('\n - ')}`);
    process.exit(1);
  }
  console.log(`\n✅ DISCOVERY EVAL PASSED for all ${results.length} profiles (max cross-family overlap ${pct(maxOverlap)})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
