/**
 * Builds the bundled company directory from real, verified company job boards.
 *
 * Only account-free application systems are included: Greenhouse, Lever, Ashby and Workable
 * publish a keyless job-board API and an application form anyone can submit without signing up.
 * (Workday and similar systems that require an applicant account are left out.)
 *
 * Pipeline:
 *   1. Collect candidate boards from public sources:
 *      - well-known US employers (us-companies.ts), with slugs guessed from their names;
 *      - public GitHub job lists (SimplifyJobs, vanshb03, hiring-without-whiteboards), which link
 *        straight to employers' ATS boards;
 *      - the Common Crawl URL index for the four ATS hosts (keyless CDX API).
 *   2. Ask each ATS's own public API for the board. A board is kept only when the API answers
 *      with at least MIN_OPENINGS open postings.
 *   3. Derive per-board facts from those postings only: openings, share of US locations, share
 *      of remote postings and the role families of the open titles. Nothing is invented: no
 *      industry, headcount or headquarters is guessed.
 *   4. Keep every US employer (most postings located in the US) and fill at most ~10% with the
 *      largest non-US boards, then write directory.json.gz + manifest.json + docs/DIRECTORY.md.
 *
 * Usage:  pnpm directory:build [--cache <dir>] [--skip-cc] [--limit <n>] [--with-workable]
 *
 * Workable is opt-in (--with-workable): its widget API rate-limits after a few dozen requests
 * even at one request every 1.5 s, and large US employers rarely use it.
 * Verification results are cached in the cache dir, so an interrupted run resumes.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { classifyRoleFamily, type CompanyBoard, type DirectoryManifest } from '../../packages/shared/src/index.js';
import { US_COMPANY_CANDIDATES } from './us-companies.js';
import { isUsLocation, isRemoteLocation, nonUsCountry } from './locations.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(__dirname, '../..');
const OUT_DIR = join(REPO, 'packages/adapters/src/companies');

const USER_AGENT = 'KaarjooDirectoryBuilder/1.0 (open-source job search app; keyless public APIs only)';
const MIN_OPENINGS = 5;
const US_TARGET_SHARE = 0.9;
const PER_HOST_CONCURRENCY = 4;
const PER_HOST_MIN_INTERVAL_MS = 120;

export type DirAts = 'greenhouse' | 'lever' | 'ashby' | 'workable';
const ATS_LIST: DirAts[] = ['greenhouse', 'lever', 'ashby', 'workable'];

interface Candidate {
  ats: DirAts;
  slug: string;
  names: Set<string>;
  sources: Set<string>;
}

interface Posting {
  title: string;
  location: string;
  country?: string;
  remote?: boolean;
  url?: string;
}

interface VerifyResult {
  ok: boolean;
  status: number;
  name?: string;
  postings?: Posting[];
  error?: string;
  /** A Lever board on Lever's EU servers (jobs.eu.lever.co). */
  eu?: boolean;
}

// ---------------------------------------------------------------- args & cache

const args = process.argv.slice(2);
const argValue = (flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const CACHE_DIR = resolve(argValue('--cache') ?? join(tmpdir(), 'kaarjoo-directory-cache'));
const SKIP_CC = args.includes('--skip-cc');
const WITH_WORKABLE = args.includes('--with-workable');
const LIMIT = argValue('--limit') ? Number(argValue('--limit')) : Infinity;
/**
 * --extend: keep the current directory and add only the boards from EXTEND_LISTS it does not
 * have yet, verified the same way. Much faster than a full rebuild, and every board found before
 * (Common Crawl, GitHub lists) stays.
 */
const EXTEND = args.includes('--extend');
/**
 * --refresh-facts: check every board already in the directory again and recount its openings,
 * remote share and role families (after the role-family classifier learns new families), dropping
 * boards that no longer have MIN_OPENINGS open postings.
 */
const REFRESH = args.includes('--refresh-facts');
mkdirSync(CACHE_DIR, { recursive: true });

const VERIFY_CACHE_PATH = join(CACHE_DIR, 'verify-cache.json');
const verifyCache: Record<string, VerifyResult> = existsSync(VERIFY_CACHE_PATH) ? JSON.parse(readFileSync(VERIFY_CACHE_PATH, 'utf-8')) : {};
for (const [key, r] of Object.entries(verifyCache)) if (r.status === 429 || r.status >= 500) delete verifyCache[key];
let cacheDirty = 0;
function saveVerifyCache(force = false) {
  if (!force && cacheDirty < 50) return;
  writeFileSync(VERIFY_CACHE_PATH, JSON.stringify(verifyCache));
  cacheDirty = 0;
}

// ---------------------------------------------------------------- polite HTTP

/** Workable's widget API rate-limits quickly, so it gets one request at a time, 1.5 s apart. */
const HOST_LIMITS: Record<string, { concurrency: number; intervalMs: number }> = {
  'apply.workable.com': { concurrency: 1, intervalMs: 1500 },
};
const hostLimit = (host: string) =>
  HOST_LIMITS[host] ?? {
    concurrency: PER_HOST_CONCURRENCY,
    intervalMs: PER_HOST_MIN_INTERVAL_MS,
  };
const ATS_HOST: Record<DirAts, string> = {
  greenhouse: 'boards-api.greenhouse.io',
  lever: 'api.lever.co',
  ashby: 'api.ashbyhq.com',
  workable: 'apply.workable.com',
};

const hostState = new Map<string, { active: number; last: number; queue: (() => void)[] }>();
async function withHostSlot<T>(host: string, fn: () => Promise<T>): Promise<T> {
  let st = hostState.get(host);
  if (!st) hostState.set(host, (st = { active: 0, last: 0, queue: [] }));
  const state = st;
  const limit = hostLimit(host);
  while (state.active >= limit.concurrency) await new Promise<void>((r) => state.queue.push(r));
  state.active++;
  const wait = state.last + limit.intervalMs - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  state.last = Date.now();
  try {
    return await fn();
  } finally {
    state.active--;
    state.queue.shift()?.();
  }
}

async function getJson(url: string): Promise<{ status: number; body?: unknown }> {
  const host = new URL(url).host;
  for (let attempt = 0; ; attempt++) {
    // The slot is released before any back-off, so retries never hold a connection while waiting.
    const res = await withHostSlot(host, async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30_000);
      try {
        const r = await fetch(url, {
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
          signal: ctrl.signal,
        });
        if (r.status === 429 || r.status >= 500) return { status: r.status, retry: true };
        if (!r.ok) return { status: r.status };
        try {
          return { status: r.status, body: (await r.json()) as unknown };
        } catch {
          return { status: 0, retry: true };
        }
      } finally {
        clearTimeout(timer);
      }
    });
    if (!('retry' in res) || attempt >= 3) return { status: res.status, body: 'body' in res ? res.body : undefined };
    await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
  }
}

async function getText(url: string): Promise<string | null> {
  const cachePath = join(CACHE_DIR, 'src_' + createHash('sha1').update(url).digest('hex').slice(0, 16));
  if (existsSync(cachePath)) return readFileSync(cachePath, 'utf-8');
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      if (res.ok) {
        const text = await res.text();
        writeFileSync(cachePath, text);
        return text;
      }
      if (res.status === 404) return null;
    } catch {
      // retried below
    }
    await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
  }
  console.warn(`  ! could not download ${url}`);
  return null;
}

// ---------------------------------------------------------------- candidates

const BOARD_URL_PATTERNS: [DirAts, RegExp][] = [
  ['greenhouse', /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/gi],
  ['greenhouse', /boards-api\.greenhouse\.io\/v1\/boards\/([a-z0-9_-]+)/gi],
  ['lever', /jobs\.lever\.co\/([a-z0-9_.-]+)/gi],
  ['ashby', /jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/gi],
  ['workable', /apply\.workable\.com\/([a-z0-9_-]+)/gi],
];
const RESERVED_SLUGS = new Set([
  'embed',
  'api',
  'v1',
  'jobs',
  'job_board',
  'j',
  'search',
  'robots.txt',
  'favicon.ico',
  'sitemap.xml',
  'static',
  'assets',
]);

const candidates = new Map<string, Candidate>();
function addCandidate(ats: DirAts, rawSlug: string, source: string, name?: string) {
  if (ats === 'workable' && !WITH_WORKABLE) return;
  let slug: string;
  try {
    slug = decodeURIComponent(rawSlug)
      .toLowerCase()
      .replace(/[.)]+$/, '');
  } catch {
    return;
  }
  if (!slug || slug.length < 2 || RESERVED_SLUGS.has(slug) || !/^[a-z0-9][a-z0-9_.-]*$/.test(slug)) return;
  const key = `${ats}:${slug}`;
  let c = candidates.get(key);
  if (!c) candidates.set(key, (c = { ats, slug, names: new Set(), sources: new Set() }));
  c.sources.add(source);
  if (name) c.names.add(name.trim());
}

function extractBoardLinks(text: string, source: string, nameFor?: (url: string) => string | undefined, skip?: DirAts) {
  for (const [ats, rx] of BOARD_URL_PATTERNS) {
    if (ats === skip) continue;
    for (const m of text.matchAll(new RegExp(rx.source, 'gi'))) addCandidate(ats, m[1], source, nameFor?.(m[0]));
  }
}

export function slugGuesses(entry: string): { name: string; slugs: string[] } {
  const [name, hints] = entry.split('|');
  if (hints)
    return {
      name,
      slugs: hints
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };
  const words = name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const joined = words.join('');
  const hyphen = words.join('-');
  return { name, slugs: Array.from(new Set([joined, hyphen])) };
}

const GITHUB_LISTS = [
  'https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json',
  'https://raw.githubusercontent.com/SimplifyJobs/Summer2026-Internships/dev/.github/scripts/listings.json',
  'https://raw.githubusercontent.com/SimplifyJobs/Summer2025-Internships/dev/.github/scripts/listings.json',
  'https://raw.githubusercontent.com/vanshb03/Summer2026-Internships/dev/.github/scripts/listings.json',
  'https://raw.githubusercontent.com/vanshb03/New-Grad-2026/dev/.github/scripts/listings.json',
  'https://raw.githubusercontent.com/poteto/hiring-without-whiteboards/main/README.md',
];
const CC_HOSTS = ['boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.lever.co', 'jobs.ashbyhq.com', 'apply.workable.com'];

/** MIT-licensed public board lists read by --extend (both checked on 2026-12-02). */
const EXTEND_LISTS: Array<{ source: string; ats: DirAts; url: string; format: 'jobsync' | 'csv' }> = [
  ...(['greenhouse', 'lever', 'ashby'] as DirAts[]).map((ats) => ({
    source: 'jobsync',
    ats,
    url: `https://raw.githubusercontent.com/Gsync/jobsync/main/src/lib/scraper/${ats}/companies.json`,
    format: 'jobsync' as const,
  })),
  ...(['greenhouse', 'lever', 'ashby'] as DirAts[]).map((ats) => ({
    source: 'ats-scrapers',
    ats,
    url: `https://raw.githubusercontent.com/kalil0321/ats-scrapers/HEAD/ats-companies/${ats}.csv`,
    format: 'csv' as const,
  })),
];

/** Rows of a simple CSV file (quoted cells may hold commas and doubled quotes). */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') {
        cells.push(cur);
        cur = '';
      } else cur += ch;
    }
    cells.push(cur);
    rows.push(cells);
  }
  return rows;
}

async function collectExtendCandidates(): Promise<Record<string, number>> {
  const perSource: Record<string, number> = {};
  for (const list of EXTEND_LISTS) {
    const before = candidates.size;
    const text = await getText(list.url);
    if (!text) {
      console.warn(`  ! ${list.url} unavailable`);
      continue;
    }
    if (list.format === 'jobsync') {
      try {
        for (const b of JSON.parse(text) as { name?: string; token?: string }[]) if (b.token) addCandidate(list.ats, b.token, list.source, b.name);
      } catch {
        console.warn(`  ! ${list.url} is not valid JSON`);
      }
    } else {
      const [header = [], ...rows] = csvRows(text);
      const iName = header.indexOf('name');
      const iSlug = header.indexOf('slug');
      if (iSlug < 0) continue;
      for (const r of rows) if (r[iSlug]) addCandidate(list.ats, r[iSlug], list.source, iName >= 0 ? r[iName] || undefined : undefined);
    }
    perSource[list.source] = (perSource[list.source] ?? 0) + candidates.size - before;
  }
  return perSource;
}

function loadExistingDirectory(): CompanyBoard[] {
  return JSON.parse(gunzipSync(readFileSync(join(OUT_DIR, 'directory.json.gz'))).toString('utf-8')) as CompanyBoard[];
}

async function collectCandidates(): Promise<Record<string, number>> {
  if (EXTEND) return collectExtendCandidates();
  if (REFRESH) {
    for (const b of loadExistingDirectory()) addCandidate(b.atsType as DirAts, b.boardSlug, 'existing', b.name);
    return { existing: candidates.size };
  }
  const perSource: Record<string, number> = {};
  const count = (source: string, before: number) => (perSource[source] = candidates.size - before);

  let before = candidates.size;
  for (const entry of US_COMPANY_CANDIDATES) {
    const { name, slugs } = slugGuesses(entry);
    // Workable is rate-limited and rarely used by large US employers: only boards seen in the
    // public lists below are checked there, not slugs guessed from names.
    for (const slug of slugs) for (const ats of ATS_LIST) if (ats !== 'workable') addCandidate(ats, slug, 'us-companies', name);
  }
  count('us-companies', before);

  before = candidates.size;
  for (const url of GITHUB_LISTS) {
    const text = await getText(url);
    if (!text) continue;
    const names = new Map<string, string>();
    if (url.endsWith('.json')) {
      try {
        for (const l of JSON.parse(text) as {
          url?: string;
          company_name?: string;
        }[]) {
          if (l.url && l.company_name) names.set(l.url, l.company_name);
        }
      } catch {
        console.warn(`  ! ${url} is not valid JSON`);
      }
      for (const [link, name] of names) extractBoardLinks(link, 'github-lists', () => name);
    } else {
      extractBoardLinks(text, 'github-lists');
    }
  }
  count('github-lists', before);

  if (!SKIP_CC) {
    before = candidates.size;
    const collinfo = await getText('https://index.commoncrawl.org/collinfo.json');
    const index = collinfo ? (JSON.parse(collinfo) as { id: string }[])[0]?.id : undefined;
    if (index) {
      for (const host of CC_HOSTS) {
        const pagesText = await getText(`https://index.commoncrawl.org/${index}-index?url=${host}/*&output=json&showNumPages=true`);
        let pages = 0;
        try {
          pages = pagesText ? (JSON.parse(pagesText) as { pages: number }).pages : 0;
        } catch {
          console.warn(`  ! Common Crawl page count for ${host} unavailable`);
        }
        for (let p = 0; p < pages; p++) {
          const text = await getText(`https://index.commoncrawl.org/${index}-index?url=${host}/*&output=json&fl=url&page=${p}`);
          // Workable rate-limits its API hard (see HOST_LIMITS); its thousands of crawled boards are
          // skipped and only Workable boards named in the public lists are checked.
          if (text) extractBoardLinks(text, 'common-crawl', undefined, 'workable');
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    }
    count('common-crawl', before);
  }
  // Files dropped into <cache>/extra/ (e.g. a Common Crawl download made separately) are read too.
  const extraDir = join(CACHE_DIR, 'extra');
  if (existsSync(extraDir)) {
    before = candidates.size;
    for (const f of readdirSync(extraDir))
      extractBoardLinks(readFileSync(join(extraDir, f), 'utf-8'), 'common-crawl', undefined, 'workable');
    perSource['common-crawl'] = (perSource['common-crawl'] ?? 0) + candidates.size - before;
  }
  return perSource;
}

// ---------------------------------------------------------------- verification

const str = (v: unknown) => (typeof v === 'string' ? v : '');

async function verifyBoard(ats: DirAts, slug: string): Promise<VerifyResult> {
  const key = `${ats}:${slug}`;
  if (verifyCache[key]) return verifyCache[key];
  let result: VerifyResult;
  try {
    result = await fetchBoard(ats, slug);
  } catch (err) {
    result = {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  // Network errors, rate limits and server errors are not cached so a rerun retries them.
  if (result.status !== 0 && result.status !== 429 && result.status < 500) {
    verifyCache[key] = result;
    cacheDirty++;
    saveVerifyCache();
  }
  return result;
}

async function fetchBoard(ats: DirAts, slug: string): Promise<VerifyResult> {
  const s = encodeURIComponent(slug);
  if (ats === 'greenhouse') {
    const jobs = await getJson(`https://boards-api.greenhouse.io/v1/boards/${s}/jobs`);
    if (!jobs.body) return { ok: false, status: jobs.status };
    const list = ((jobs.body as { jobs?: unknown[] }).jobs ?? []) as Record<string, unknown>[];
    let name: string | undefined;
    if (list.length >= MIN_OPENINGS) {
      const meta = await getJson(`https://boards-api.greenhouse.io/v1/boards/${s}`);
      name = str((meta.body as Record<string, unknown> | undefined)?.name) || undefined;
    }
    return {
      ok: true,
      status: jobs.status,
      name,
      postings: list.map((j) => ({
        title: str(j.title),
        location: str((j.location as Record<string, unknown> | undefined)?.name),
        url: str(j.absolute_url),
      })),
    };
  }
  if (ats === 'lever') {
    let res = await getJson(`https://api.lever.co/v0/postings/${s}?mode=json`);
    let eu = false;
    // Boards hosted in the EU answer 404 on the US servers.
    if (res.status === 404) {
      const euRes = await getJson(`https://api.eu.lever.co/v0/postings/${s}?mode=json`);
      if (Array.isArray(euRes.body)) {
        res = euRes;
        eu = true;
      }
    }
    if (!Array.isArray(res.body)) return { ok: false, status: res.status };
    return {
      ok: true,
      status: res.status,
      eu: eu || undefined,
      postings: (res.body as Record<string, unknown>[]).map((j) => {
        const cat = (j.categories ?? {}) as Record<string, unknown>;
        const all = Array.isArray(cat.allLocations) ? (cat.allLocations as string[]).join('; ') : '';
        return {
          title: str(j.text),
          location: all || str(cat.location),
          country: str(j.country) || undefined,
          remote: str(j.workplaceType) === 'remote' || undefined,
          url: str(j.hostedUrl),
        };
      }),
    };
  }
  if (ats === 'ashby') {
    const res = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${s}`);
    if (!res.body) return { ok: false, status: res.status };
    const list = ((res.body as { jobs?: unknown[] }).jobs ?? []) as Record<string, unknown>[];
    return {
      ok: true,
      status: res.status,
      postings: list.map((j) => {
        const addr = ((j.address as Record<string, unknown> | undefined)?.postalAddress ?? {}) as Record<string, unknown>;
        const secondary = Array.isArray(j.secondaryLocations)
          ? (j.secondaryLocations as Record<string, unknown>[]).map((l) => str(l.location)).join('; ')
          : '';
        return {
          title: str(j.title),
          location: [str(j.location), secondary].filter(Boolean).join('; '),
          country: str(addr.addressCountry) || undefined,
          remote: j.isRemote === true || str(j.workplaceType).toLowerCase() === 'remote' || undefined,
          url: str(j.jobUrl),
        };
      }),
    };
  }
  const res = await getJson(`https://apply.workable.com/api/v1/widget/accounts/${s}`);
  if (!res.body) return { ok: false, status: res.status };
  const body = res.body as Record<string, unknown>;
  const list = (Array.isArray(body.jobs) ? body.jobs : []) as Record<string, unknown>[];
  return {
    ok: true,
    status: res.status,
    name: str(body.name) || undefined,
    postings: list.map((j) => ({
      title: str(j.title),
      location: [str(j.city), str(j.state), str(j.country)].filter(Boolean).join(', '),
      country: str(j.country) || undefined,
      remote: j.telecommuting === true || undefined,
      url: str(j.url),
    })),
  };
}

// ---------------------------------------------------------------- board facts

export interface BoardFacts {
  openings: number;
  usShare: number | null;
  remoteShare: number;
  topCountry: string;
  roleFamilies: Record<string, number>;
}

export function boardFacts(postings: Posting[]): BoardFacts {
  let us = 0;
  let located = 0;
  let remote = 0;
  const countries: Record<string, number> = {};
  const roleFamilies: Record<string, number> = {};
  for (const p of postings) {
    const loc = `${p.location} ${p.country ?? ''}`.trim();
    const isRemote = p.remote === true || isRemoteLocation(loc) || /\bremote\b/i.test(p.title);
    if (isRemote) remote++;
    if (isUsLocation(loc, p.country)) {
      us++;
      located++;
    } else {
      const other = nonUsCountry(loc, p.country);
      if (other) {
        located++;
        countries[other] = (countries[other] ?? 0) + 1;
      }
    }
    const fam = classifyRoleFamily(p.title);
    roleFamilies[fam] = (roleFamilies[fam] ?? 0) + 1;
  }
  const topOther = Object.entries(countries).sort((a, b) => b[1] - a[1])[0]?.[0];
  const usShare = located > 0 ? us / located : null;
  return {
    openings: postings.length,
    usShare,
    remoteShare: postings.length ? remote / postings.length : 0,
    topCountry: usShare !== null && usShare >= 0.5 ? 'US' : (topOther ?? 'XX'),
    roleFamilies,
  };
}

function titleize(slug: string): string {
  return slug
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

const BOARD_URL: Record<DirAts, (slug: string) => string> = {
  greenhouse: (s) => `https://boards.greenhouse.io/${s}`,
  lever: (s) => `https://jobs.lever.co/${s}`,
  ashby: (s) => `https://jobs.ashbyhq.com/${s}`,
  workable: (s) => `https://apply.workable.com/${s}`,
};

function employerDomain(postings: Posting[]): string {
  const counts: Record<string, number> = {};
  for (const p of postings) {
    try {
      const host = new URL(p.url ?? '').hostname.replace(/^www\./, '');
      if (!/greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com/.test(host)) counts[host] = (counts[host] ?? 0) + 1;
    } catch {
      // posting without a URL
    }
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

// ---------------------------------------------------------------- main

async function main() {
  const startedAt = new Date();
  console.log(`Cache: ${CACHE_DIR}`);
  console.log('1/4 Collecting candidate boards…');
  const perSource = await collectCandidates();
  console.log(`  ${candidates.size} candidates`, perSource);
  const existing = EXTEND ? loadExistingDirectory() : [];
  if (EXTEND) {
    const have = new Set(existing.map((b) => `${b.atsType}:${b.boardSlug}`.toLowerCase()));
    for (const [key, c] of candidates) if (have.has(`${c.ats}:${c.slug}`)) candidates.delete(key);
    console.log(`  ${candidates.size} not in the current directory (${existing.length} boards)`);
  }

  console.log('2/4 Verifying boards against the ATS APIs…');
  const list = Array.from(candidates.values()).slice(0, LIMIT);
  let done = 0;
  const statusCounts: Record<string, number> = {};
  const verified: { c: Candidate; r: VerifyResult }[] = [];
  // One worker pool per ATS, so a slow host (Workable) never holds up the others.
  const pools = ATS_LIST.map(async (ats) => {
    const queue = list.filter((c) => c.ats === ats);
    let next = 0;
    const worker = async () => {
      while (next < queue.length) {
        const c = queue[next++];
        const r = await verifyBoard(c.ats, c.slug);
        const bucket = r.ok ? ((r.postings?.length ?? 0) >= MIN_OPENINGS ? 'kept' : 'too-few-openings') : `http-${r.status}`;
        statusCounts[bucket] = (statusCounts[bucket] ?? 0) + 1;
        if (bucket === 'kept') verified.push({ c, r });
        if (++done % 250 === 0) console.log(`  ${done}/${list.length}`, statusCounts);
      }
    };
    await Promise.all(Array.from({ length: hostLimit(ATS_HOST[ats]).concurrency }, worker));
  });
  await Promise.all(pools);
  saveVerifyCache(true);
  console.log('  verification:', statusCounts);

  console.log('3/4 Deriving facts and selecting boards…');
  const verifiedAt = startedAt.toISOString();
  const boards: (CompanyBoard & { _sources: string[] })[] = verified.map(({ c, r }) => {
    const postings = r.postings ?? [];
    const facts = boardFacts(postings);
    const name = r.name || Array.from(c.names)[0] || titleize(c.slug);
    return {
      id: `board_${c.ats}_${c.slug}`,
      name,
      domain: employerDomain(postings),
      atsType: c.ats,
      boardSlug: c.slug,
      boardUrl: c.ats === 'lever' && r.eu ? `https://jobs.eu.lever.co/${c.slug}` : BOARD_URL[c.ats](c.slug),
      country: facts.topCountry,
      active: true,
      lastSyncedAt: verifiedAt,
      jobCount: facts.openings,
      tags: ['verified-board', 'direct-ats', 'no-account-apply'],
      remotePolicy: facts.remoteShare >= 0.6 ? 'remote-first' : facts.remoteShare >= 0.15 ? 'flexible' : 'on-site',
      usShare: facts.usShare === null ? undefined : Math.round(facts.usShare * 100) / 100,
      remoteShare: Math.round(facts.remoteShare * 100) / 100,
      roleFamilies: facts.roleFamilies,
      verifiedAt,
      _sources: Array.from(c.sources),
    };
  });

  // One board per employer: the same company found on two systems keeps the bigger board.
  const byEmployer = new Map<string, (typeof boards)[number]>();
  for (const b of boards) {
    const key = b.name.toLowerCase().replace(/[^a-z0-9]/g, '') || b.id;
    const prev = byEmployer.get(key);
    if (!prev || b.jobCount > prev.jobCount) byEmployer.set(key, b);
  }
  const unique = Array.from(byEmployer.values()).sort((a, b) => b.jobCount - a.jobCount || a.id.localeCompare(b.id));
  const byJobs = (a: { jobCount: number; id: string }, b: { jobCount: number; id: string }) => b.jobCount - a.jobCount || a.id.localeCompare(b.id);
  let selected: (typeof boards)[number][];
  if (REFRESH) {
    // Same boards, fresh facts: every board that still answers with enough openings stays.
    selected = [...boards].sort(byJobs);
    console.log(`  ${selected.length} boards still open (of ${candidates.size})`);
  } else if (EXTEND) {
    // New employers only. US boards and remote-friendly boards anywhere are kept (remote seekers
    // outside the US apply to them); other non-US boards stay capped as in a full build.
    const known = new Set(existing.map((b) => b.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
    const fresh = unique.filter((b) => !known.has(b.name.toLowerCase().replace(/[^a-z0-9]/g, '') || b.id));
    const newUs = fresh.filter((b) => b.country === 'US');
    const remoteFriendly = fresh.filter((b) => b.country !== 'US' && (b.remoteShare ?? 0) >= 0.15);
    const onsiteCap = Math.floor((newUs.length * (1 - US_TARGET_SHARE)) / US_TARGET_SHARE);
    const onsite = fresh.filter((b) => b.country !== 'US' && (b.remoteShare ?? 0) < 0.15).slice(0, onsiteCap);
    console.log(`  ${fresh.length} new employers → ${newUs.length} US + ${remoteFriendly.length} remote-friendly non-US + ${onsite.length} other non-US added`);
    selected = [...existing.map((b) => ({ ...b, _sources: ['existing'] })), ...newUs, ...remoteFriendly, ...onsite].sort(byJobs);
  } else {
    const us = unique.filter((b) => b.country === 'US');
    const nonUsCap = Math.floor((us.length * (1 - US_TARGET_SHARE)) / US_TARGET_SHARE);
    const nonUs = unique.filter((b) => b.country !== 'US').slice(0, nonUsCap);
    selected = [...us, ...nonUs].sort(byJobs);
    console.log(`  ${unique.length} verified employers → ${us.length} US + ${nonUs.length} non-US kept`);
  }
  const us = selected.filter((b) => b.country === 'US');

  console.log('4/4 Writing directory…');
  const directory: CompanyBoard[] = selected.map(({ _sources, ...b }) => b);
  const gz = gzipSync(Buffer.from(JSON.stringify(directory)), { level: 9 });
  const sha256 = createHash('sha256').update(gz).digest('hex');
  const tally = (pick: (b: CompanyBoard) => string) =>
    directory.reduce<Record<string, number>>((acc, b) => ((acc[pick(b)] = (acc[pick(b)] ?? 0) + 1), acc), {});
  const manifest: DirectoryManifest = {
    version: verifiedAt.slice(0, 10).replace(/-/g, '.'),
    generatedAt: verifiedAt,
    companyCount: directory.length,
    sha256,
    sources: [
      'Well-known US employers (scripts/directory/us-companies.ts), slugs verified on the ATS APIs',
      'Public GitHub job lists: SimplifyJobs, vanshb03, poteto/hiring-without-whiteboards',
      'Common Crawl URL index (keyless CDX API) for Greenhouse, Lever, Ashby and Workable hosts',
      'Verified live against the keyless public APIs of Greenhouse, Lever (US and EU servers), Ashby and Workable',
      ...(EXTEND || REFRESH ? ['MIT-licensed public board lists Gsync/jobsync and kalil0321/ats-scrapers (added with --extend)'] : []),
    ],
    stats: {
      byAts: tally((b) => b.atsType),
      byCountry: tally((b) => b.country),
      byIndustry: {},
      remoteFirstCount: directory.filter((b) => b.remotePolicy === 'remote-first').length,
    },
  };
  writeFileSync(join(OUT_DIR, 'directory.json.gz'), gz);
  writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  const sourceKept = selected.reduce<Record<string, number>>((acc, b) => {
    for (const s of b._sources) acc[s] = (acc[s] ?? 0) + 1;
    return acc;
  }, {});
  const totalOpenings = directory.reduce((n, b) => n + b.jobCount, 0);
  const famTotals = directory.reduce<Record<string, number>>((acc, b) => {
    for (const [f, n] of Object.entries((b as { roleFamilies?: Record<string, number> }).roleFamilies ?? {})) acc[f] = (acc[f] ?? 0) + n;
    return acc;
  }, {});
  writeDoc({
    manifest,
    perSource,
    statusCounts,
    sourceKept,
    totalOpenings,
    famTotals,
    top: directory.slice(0, 40),
    usCount: us.length,
  });
  console.log(`Done: ${directory.length} boards, ${totalOpenings} open postings, sha256 ${sha256.slice(0, 12)}…`);
}

function writeDoc(d: {
  manifest: DirectoryManifest;
  perSource: Record<string, number>;
  statusCounts: Record<string, number>;
  sourceKept: Record<string, number>;
  totalOpenings: number;
  famTotals: Record<string, number>;
  top: CompanyBoard[];
  usCount: number;
}) {
  const m = d.manifest;
  const rows = (o: Record<string, number>) =>
    Object.entries(o)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `| ${k} | ${v.toLocaleString('en-US')} |`)
      .join('\n');
  const doc = `# Company directory

Generated by \`pnpm directory:build\` (scripts/directory/build-directory.ts) on ${m.generatedAt}.
Every board below answered the ATS's own public API with at least ${MIN_OPENINGS} open postings on that date.
Only account-free application systems are included (Greenhouse, Lever, Ashby${WITH_WORKABLE ? ', Workable' : ''}); systems
that require an applicant account, such as Workday, are excluded.

- **Boards:** ${m.companyCount.toLocaleString('en-US')} (${d.usCount.toLocaleString('en-US')} US employers, ${Math.round((d.usCount / m.companyCount) * 100)}%)
- **Open postings at build time:** ${d.totalOpenings.toLocaleString('en-US')}
- **SHA-256 of directory.json.gz:** \`${m.sha256}\`

A board counts as US when at least half of its located postings are in the United States. Remote
policy, US share and role families are derived from the open postings on the build date only; no
industry, headcount or headquarters is guessed.

## By application system

| ATS | Boards |
| :-- | --: |
${rows(m.stats.byAts)}

## By country (from posting locations)

| Country | Boards |
| :-- | --: |
${rows(m.stats.byCountry)}

## Open postings by role family

| Role family | Postings |
| :-- | --: |
${rows(d.famTotals)}

## Candidates and verification

| Candidate source | New candidates | Boards kept |
| :-- | --: | --: |
${Object.keys(d.perSource)
  .map((s) => `| ${s} | ${d.perSource[s].toLocaleString('en-US')} | ${(d.sourceKept[s] ?? 0).toLocaleString('en-US')} |`)
  .join('\n')}

| Verification result | Candidates |
| :-- | --: |
${rows(d.statusCounts)}

## Largest boards

| Company | ATS | Open postings | Country |
| :-- | :-- | --: | :-- |
${d.top.map((b) => `| ${b.name} | ${b.atsType} | ${b.jobCount} | ${b.country} |`).join('\n')}
`;
  writeFileSync(join(REPO, 'docs/DIRECTORY.md'), doc);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    saveVerifyCache(true);
    console.error(err);
    process.exit(1);
  });
}
