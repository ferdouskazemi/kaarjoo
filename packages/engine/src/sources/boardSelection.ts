import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CompanyBoard, RoleFamily } from '@kaarjoo/shared';

/**
 * Family-aware company-board selection.
 *
 * The bundled directory has thousands of boards but its industry/tags metadata is coarse, so a
 * pure round-robin mostly lands on boards with nothing for the user's role. Instead we remember,
 * per role family, how many in-family postings each board returned on earlier searches:
 *
 *   1. exploit: boards that recently returned in-family postings fill up to half the slots;
 *   2. explore: boards never tried for this family fill the rest, those whose industry/name
 *      suggests the family first;
 *   3. boards tried without in-family postings go to the back, least recently tried first, so
 *      the rotation still reaches every board eventually.
 */

export interface BoardYieldEntry {
  /** Searches this board took part in for this family key. */
  runs: number;
  /** Exponential moving average of in-family postings per search (half-life one search). */
  score: number;
  /** Compatible postings (in-family or generic) the board returned last time. */
  lastTotal: number;
  lastRun: number;
}

interface YieldFile {
  version: 1;
  families: Record<string, Record<string, BoardYieldEntry>>;
}

export interface BoardObservation {
  boardKey: string;
  /** Postings the adapter returned after its title filter. */
  total: number;
  /** Postings whose title is in the query's own role family or shares a distinctive title word. */
  inFamily: number;
}

/** A board counts as productive while its moving score stays at or above this. */
export const PROVEN_SCORE = 0.5;
const ENTRY_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES_PER_FAMILY = 4000;

/** Industry / name hints for boards never tried for a family (cold start). */
const FAMILY_AFFINITY: Partial<Record<RoleFamily, RegExp>> = {
  frontend: /\b(design|creative|e-?commerce|marketplace|media|streaming|productivity|collaboration|web|consumer|saas|gaming)\b/i,
  design: /\b(design|creative|media|e-?commerce|marketplace|consumer|productivity|gaming)\b/i,
  mobile: /\b(consumer|mobile|media|streaming|gaming|e-?commerce|marketplace)\b/i,
  backend: /\b(infrastructure|cloud|fintech|financial technology|payments|data|platform|saas|enterprise)\b/i,
  fullstack: /\b(saas|e-?commerce|marketplace|productivity|platform|web|startup)\b/i,
  devops: /\b(cloud|infrastructure|devops|security|cybersecurity|telecom|networking|platform)\b/i,
  data: /\b(data|analytics|artificial intelligence|machine learning|ai)\b/i,
  qa: /\b(saas|enterprise|software|platform)\b/i,
  product: /\b(saas|productivity|collaboration|platform|marketplace|consumer)\b/i,
  engineering: /\b(software|platform|saas|infrastructure|developer)\b/i,
};

export function boardKeyOf(board: Pick<CompanyBoard, 'atsType' | 'boardSlug'>): string {
  return `${board.atsType}:${board.boardSlug}`.toLowerCase();
}

/** Families whose openings usually come with the asked-for one (a frontend search also wants fullstack roles). */
const RELATED_FAMILIES: Partial<Record<RoleFamily, RoleFamily[]>> = {
  frontend: ['fullstack', 'engineering'],
  backend: ['fullstack', 'engineering'],
  fullstack: ['frontend', 'backend', 'engineering'],
  mobile: ['engineering', 'frontend'],
  devops: ['engineering', 'backend'],
  qa: ['engineering'],
  data: ['engineering'],
  design: ['product'],
  product: ['design'],
  admin: ['customer_service', 'operations'],
  customer_service: ['admin', 'sales'],
  public_sector: ['ngo_programme', 'admin', 'legal'],
  ngo_programme: ['public_sector'],
  hospitality_retail: ['sales', 'customer_service'],
  trades: ['operations'],
  security: ['operations'],
  health: ['ngo_programme'],
};

/**
 * Cold-start ranking for a board never tried for these families. Directory boards carry the
 * role families of their open postings at build time (scripts/directory/build-directory.ts), so
 * the number of matching openings is used directly; boards without that data (custom or seeded
 * boards) fall back to name / industry hints. A board with recorded postings but none in these
 * families scores 0.
 */
export function boardAffinity(board: CompanyBoard, families: Iterable<RoleFamily>): number {
  const wanted = Array.from(families);
  if (board.roleFamilies && Object.keys(board.roleFamilies).length > 0) {
    let score = 0;
    for (const family of wanted) {
      score += board.roleFamilies[family] ?? 0;
      for (const related of RELATED_FAMILIES[family] ?? []) {
        if (!wanted.includes(related)) score += 0.25 * (board.roleFamilies[related] ?? 0);
      }
    }
    return score;
  }
  const meta = `${board.name} ${board.industry || ''} ${(board.tags || []).join(' ')}`;
  let score = 0;
  for (const family of wanted) {
    const rx = FAMILY_AFFINITY[family];
    if (rx && rx.test(meta)) score++;
  }
  return score;
}

function defaultYieldFilePath(): string {
  const baseDir = process.env.KAARJOO_APP_DATA_DIR?.trim() || os.tmpdir();
  return path.join(baseDir, 'kaarjoo-board-yield.json');
}

export class BoardYieldStore {
  private data: YieldFile | null = null;
  private loadedFrom: string | null = null;

  constructor(private readonly filePath: () => string = defaultYieldFilePath) {}

  private load(): YieldFile {
    const file = this.filePath();
    // Re-read when the app-data directory changes (tests, profile wipe).
    if (this.data && this.loadedFrom === file) return this.data;
    let parsed: YieldFile = { version: 1, families: {} };
    try {
      if (fs.existsSync(file)) {
        const raw = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<YieldFile>;
        if (raw && raw.version === 1 && raw.families && typeof raw.families === 'object') {
          parsed = { version: 1, families: raw.families };
        }
      }
    } catch (err) {
      // Non-fatal: a corrupt yield file only costs the learned bias; start fresh.
      console.warn('[BoardYieldStore] Failed to read board yield file:', err instanceof Error ? err.message : String(err));
    }
    this.data = parsed;
    this.loadedFrom = file;
    return parsed;
  }

  public get(familyKey: string, boardKey: string): BoardYieldEntry | undefined {
    return this.load().families[familyKey]?.[boardKey];
  }

  public entries(familyKey: string): Record<string, BoardYieldEntry> {
    return this.load().families[familyKey] ?? {};
  }

  public record(familyKey: string, observations: BoardObservation[], now = Date.now()): void {
    if (observations.length === 0) return;
    const data = this.load();
    const bucket = (data.families[familyKey] ??= {});
    for (const obs of observations) {
      const prev = bucket[obs.boardKey];
      bucket[obs.boardKey] = {
        runs: (prev?.runs ?? 0) + 1,
        score: (prev?.score ?? 0) * 0.5 + obs.inFamily * 0.5,
        lastTotal: obs.total,
        lastRun: now,
      };
    }
    this.prune(bucket, now);
    this.persist(data);
  }

  private prune(bucket: Record<string, BoardYieldEntry>, now: number): void {
    for (const [key, entry] of Object.entries(bucket)) {
      if (now - entry.lastRun > ENTRY_MAX_AGE_MS) delete bucket[key];
    }
    const keys = Object.keys(bucket);
    if (keys.length > MAX_ENTRIES_PER_FAMILY) {
      keys
        .sort((a, b) => bucket[a].lastRun - bucket[b].lastRun)
        .slice(0, keys.length - MAX_ENTRIES_PER_FAMILY)
        .forEach((k) => delete bucket[k]);
    }
  }

  private persist(data: YieldFile): void {
    const file = this.filePath();
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      // Write-then-rename so a crash never leaves a truncated file behind.
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
      fs.renameSync(tmp, file);
    } catch (err) {
      // Non-fatal: the in-memory copy still biases this session.
      console.warn('[BoardYieldStore] Failed to persist board yield file:', err instanceof Error ? err.message : String(err));
    }
  }
}

/**
 * Picks up to `max` boards from `pool` (already filtered for eligibility) for one search.
 */
export function rankBoardsByYield(
  pool: CompanyBoard[],
  opts: {
    familyKey: string;
    families: RoleFamily[];
    store: BoardYieldStore;
    max: number;
  }
): CompanyBoard[] {
  const { familyKey, families, store, max } = opts;
  if (pool.length <= max) return pool.slice();
  const entries = store.entries(familyKey);

  const proven: Array<{ board: CompanyBoard; entry: BoardYieldEntry }> = [];
  const untried: Array<{ board: CompanyBoard; affinity: number; idx: number }> = [];
  const tried: Array<{
    board: CompanyBoard;
    entry: BoardYieldEntry;
    idx: number;
  }> = [];

  pool.forEach((board, idx) => {
    const entry = entries[boardKeyOf(board)];
    if (!entry) untried.push({ board, affinity: boardAffinity(board, families), idx });
    else if (entry.score >= PROVEN_SCORE) proven.push({ board, entry });
    else tried.push({ board, entry, idx });
  });

  proven.sort((a, b) => b.entry.score - a.entry.score || b.entry.lastRun - a.entry.lastRun);
  untried.sort((a, b) => b.affinity - a.affinity || a.idx - b.idx);
  tried.sort((a, b) => a.entry.lastRun - b.entry.lastRun || a.idx - b.idx);

  const exploitSlots = Math.ceil(max / 2);
  const selected = proven.slice(0, exploitSlots).map((p) => p.board);
  for (const candidate of [...untried.map((u) => u.board), ...proven.slice(exploitSlots).map((p) => p.board), ...tried.map((t) => t.board)]) {
    if (selected.length >= max) break;
    selected.push(candidate);
  }
  return selected;
}
