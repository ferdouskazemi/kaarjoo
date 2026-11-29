import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  classifyRoleFamily,
  type CompanyBoard,
  type JobPosting,
  type JobStub,
  type RoleFamily,
  type SearchQuery,
  type SourceHealthStatus,
} from '@kaarjoo/shared';
import {
  defaultAdapterRegistry,
  defaultPoliteClient,
  detectAtsFromUrl,
  htmlToMarkdown,
  loadBundledDirectory,
  SEEDED_COMPANY_BOARDS,
  type DetectedAtsInfo,
  AssistJobAdapter,
} from '@kaarjoo/adapters';

export interface SourceSearchStatus {
  id: string;
  status: 'ok' | 'failed';
  error?: string;
}

export type HydratedJobStub = JobStub & {
  snippet?: string;
  descriptionMarkdown?: string;
  requirements?: string[];
  salary?: JobPosting['salary'];
  employmentType?: JobPosting['employmentType'];
  simHash?: string;
  contentHash?: string;
};

export interface SearchJobsWithStatusResult {
  jobs: HydratedJobStub[];
  sources: SourceSearchStatus[];
}

const DEFAULT_MAX_CONCURRENCY = 4;
const PER_SOURCE_TIMEOUT_MS = 15_000;
const PER_BOARD_CAP = 10;
const DEFAULT_TOTAL_CAP = 200;
const MAX_BOARDS_PER_SEARCH = 24;
const MAX_DETAIL_HYDRATE = 40;

const NGO_HUMANITARIAN_FAMILIES = new Set<RoleFamily>(['ngo_programme', 'health', 'finance', 'education']);
const TECH_FAMILIES = new Set<RoleFamily>(['frontend', 'backend', 'fullstack', 'devops', 'mobile', 'qa', 'engineering', 'data', 'design', 'product']);

function hasRichDescriptionInStub(stub: HydratedJobStub): boolean {
  const titleLen = (stub.title || '').trim().length;
  if (typeof stub.descriptionMarkdown === 'string' && stub.descriptionMarkdown.trim().length > titleLen + 5) {
    return true;
  }
  const extra = stub.extra || {};
  const candidateFields = [
    extra.cachedContent,
    extra.descriptionHtml,
    extra.bodyHtml,
    extra.cachedBody,
    extra.descriptionRaw,
    extra.cachedDescription,
    extra.rawDescription,
    (extra.cachedPosting as any)?.descriptionPlain,
    (extra.cachedPosting as any)?.description,
    stub.snippet,
  ];
  for (const field of candidateFields) {
    if (typeof field === 'string' && field.trim().length > titleLen + 5) {
      return true;
    }
  }
  return false;
}

async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  concurrency: number
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let nextIdx = 0;

  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, tasks.length)) }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= tasks.length) break;
      results[idx] = await tasks[idx]();
    }
  });

  await Promise.all(workers);
  return results;
}

function getCursorFilePath(): string {
  const baseDir = process.env.KAARJOO_APP_DATA_DIR?.trim() || os.tmpdir();
  return path.join(baseDir, 'kaarjoo-board-cursor.json');
}

export class JobSourcesManager {
  private customBoards: CompanyBoard[] = [];
  private memoryCursor = new Map<string, number>();

  public getCompanyBoards(): CompanyBoard[] {
    let directoryBoards: CompanyBoard[] = [];
    try {
      directoryBoards = loadBundledDirectory();
    } catch {
      directoryBoards = [];
    }

    const seen = new Set<string>();
    const merged: CompanyBoard[] = [];
    for (const board of [...this.customBoards, ...SEEDED_COMPANY_BOARDS, ...directoryBoards]) {
      if (!board.active) continue;
      const key = `${board.atsType}:${board.boardSlug}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(board);
    }
    return merged;
  }

  public addCompanyBoard(board: CompanyBoard): void {
    const exists = this.customBoards.some(
      (b) => b.id === board.id || (b.atsType === board.atsType && b.boardSlug === board.boardSlug)
    );
    if (!exists) {
      this.customBoards.push(board);
    }
  }

  public async detectAts(url: string): Promise<DetectedAtsInfo | null> {
    return detectAtsFromUrl(url, defaultPoliteClient);
  }

  public async checkHealth(): Promise<SourceHealthStatus[]> {
    return defaultAdapterRegistry.checkHealth(defaultPoliteClient);
  }

  public async searchJobs(params: {
    query?: Partial<SearchQuery>;
    adapterId?: string;
    companySlug?: string;
  }): Promise<HydratedJobStub[]> {
    const res = await this.searchJobsWithStatus(params);
    return res.jobs;
  }

  private readCursor(cursorKey: string): number {
    if (this.memoryCursor.has(cursorKey)) {
      return this.memoryCursor.get(cursorKey)!;
    }
    try {
      const file = getCursorFilePath();
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, number>;
        if (typeof parsed[cursorKey] === 'number' && Number.isFinite(parsed[cursorKey])) {
          this.memoryCursor.set(cursorKey, parsed[cursorKey]);
          return parsed[cursorKey];
        }
      }
    } catch (err) {
      // Non-fatal: reset to 0 if the cursor file is unreadable or corrupt, while logging to sidecar stderr
      console.warn('[JobSourcesManager] Failed to read board cursor:', err instanceof Error ? err.message : String(err));
    }
    return 0;
  }

  private writeCursor(cursorKey: string, nextValue: number): void {
    this.memoryCursor.set(cursorKey, nextValue);
    try {
      const file = getCursorFilePath();
      let existing: Record<string, number> = {};
      if (fs.existsSync(file)) {
        existing = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, number>;
      }
      existing[cursorKey] = nextValue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(existing, null, 2), 'utf-8');
    } catch (err) {
      // Non-fatal: in-memory cursor still advances even if disk persistence fails
      console.warn('[JobSourcesManager] Failed to persist board cursor:', err instanceof Error ? err.message : String(err));
    }
  }

  public selectBoardsForQuery(query: SearchQuery): CompanyBoard[] {
    const allBoards = this.getCompanyBoards();
    const followedSet = new Set(this.customBoards.map((b) => `${b.atsType}:${b.boardSlug}`.toLowerCase()));

    const titleTerms = (query.titles && query.titles.length > 0 ? query.titles : query.keywords) || [];
    const families = new Set(titleTerms.map((t) => classifyRoleFamily(t)).filter((f) => f !== 'other'));
    const locs = (query.locations || []).map((l) => l.toLowerCase());
    const wantsAfghanistan = locs.some((loc) => /\b(afghanistan|kabul|herat|mazar|kandahar)\b/i.test(loc));
    const isNgoProfile = Array.from(families).some((f) => NGO_HUMANITARIAN_FAMILIES.has(f));
    const isTechProfile = Array.from(families).some((f) => TECH_FAMILIES.has(f));

    const eligible = allBoards.filter((board) => {
      const boardKey = `${board.atsType}:${board.boardSlug}`.toLowerCase();
      if (followedSet.has(boardKey)) return true;

      const meta = `${board.name} ${board.industry || ''} ${(board.tags || []).join(' ')} ${board.country || ''} ${board.headquarters || ''}`.toLowerCase();

      if (wantsAfghanistan || families.has('ngo_programme')) {
        const isHumanitarianBoard =
          /\b(afghan|kabul|ngo|humanitarian|relief|united nations|un |aid|development|charity|nonprofit|non-profit|health|medical|finance)\b/i.test(meta) ||
          board.country === 'AF';
        if (wantsAfghanistan && board.atsType !== 'reliefweb' && board.atsType !== 'unjobs') {
          return isHumanitarianBoard || board.remotePolicy === 'remote-first';
        }
        return isHumanitarianBoard;
      }

      if (isTechProfile) {
        const clearlyNonTech =
          /\b(hospital|nursing home|clinic only|k-12 school)\b/i.test(meta) &&
          !/\b(health\s*tech|software|platform|engineering)\b/i.test(meta);
        if (clearlyNonTech) return false;
      }

      if (query.remoteOnly) {
        return (
          board.remotePolicy === 'remote-first' ||
          /\b(remote|distributed|global|worldwide)\b/i.test(meta) ||
          SEEDED_COMPANY_BOARDS.some((s) => s.boardSlug === board.boardSlug)
        );
      }

      if (locs.length > 0 && !locs.some((l) => /\b(remote|anywhere|global|us|usa|united states)\b/i.test(l))) {
        const matchesBoardLoc = locs.some((l) => meta.includes(l));
        if (!matchesBoardLoc && board.remotePolicy !== 'remote-first' && !/\bremote\b/i.test(meta)) {
          return false;
        }
      }

      return true;
    });

    const pool = eligible.length > 0 ? eligible : allBoards.slice(0, MAX_BOARDS_PER_SEARCH);
    const followed = pool.filter((b) => followedSet.has(`${b.atsType}:${b.boardSlug}`.toLowerCase()));
    const rotatable = pool.filter((b) => !followedSet.has(`${b.atsType}:${b.boardSlug}`.toLowerCase()));

    const cursorKey = `${Array.from(families).sort().join(',') || 'all'}::${wantsAfghanistan ? 'af' : 'global'}::${query.remoteOnly ? 'remote' : 'any'}`;
    if (rotatable.length === 0) return followed;

    const take = Math.min(rotatable.length, MAX_BOARDS_PER_SEARCH);
    const start = this.readCursor(cursorKey) % rotatable.length;
    const selected: CompanyBoard[] = [...followed];
    for (let i = 0; i < take; i++) {
      selected.push(rotatable[(start + i) % rotatable.length]);
    }
    this.writeCursor(cursorKey, (start + take) % rotatable.length);
    return selected;
  }

  public async searchJobsWithStatus(params: {
    query?: Partial<SearchQuery>;
    adapterId?: string;
    companySlug?: string;
  }): Promise<SearchJobsWithStatusResult> {
    const query: SearchQuery = {
      limit: DEFAULT_TOTAL_CAP,
      ...params.query,
    };
    const totalCap = Math.min(query.limit ?? DEFAULT_TOTAL_CAP, DEFAULT_TOTAL_CAP);
    const results: HydratedJobStub[] = [];
    const sources: SourceSearchStatus[] = [];

    // If specific adapter requested
    if (params.adapterId) {
      const adapter = defaultAdapterRegistry.get(params.adapterId);
      if (adapter) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(new Error('Source search timeout (15s)')), PER_SOURCE_TIMEOUT_MS);
        try {
          for await (const stub of adapter.search(query, {
            httpClient: defaultPoliteClient,
            companySlug: params.companySlug,
            abortSignal: ctrl.signal,
          })) {
            results.push(stub);
            if (results.length >= totalCap) break;
          }
          sources.push({ id: params.adapterId, status: 'ok' });
        } catch (err) {
          sources.push({
            id: params.adapterId,
            status: 'failed',
            error: err instanceof Error ? err.message : String(err),
          });
        } finally {
          clearTimeout(timer);
        }
      }
      await this.hydrateTopCandidateDetails(results);
      return { jobs: results.slice(0, totalCap), sources };
    }

    const titleTerms = (query.titles && query.titles.length > 0 ? query.titles : query.keywords) || [];
    const families = new Set(titleTerms.map((t) => classifyRoleFamily(t)).filter((f) => f !== 'other'));
    const wantsAfghanistan = (query.locations || []).some((loc) =>
      /\b(afghanistan|kabul|herat|mazar|kandahar)\b/i.test(loc)
    );
    const isNgoOrHumanitarian =
      families.has('ngo_programme') ||
      (wantsAfghanistan && Array.from(families).some((f) => NGO_HUMANITARIAN_FAMILIES.has(f)));

    interface SourceTask {
      id: string;
      run: () => Promise<HydratedJobStub[]>;
    }
    const sourceTasks: SourceTask[] = [];

    const addAdapterTask = (sourceLabel: string, adapterId: string, q: SearchQuery, board?: CompanyBoard) => {
      const adapter = defaultAdapterRegistry.get(adapterId);
      if (!adapter) return;
      sourceTasks.push({
        id: sourceLabel,
        run: async () => {
          const ctrl = new AbortController();
          const timer = setTimeout(
            () => ctrl.abort(new Error(`Source ${sourceLabel} timed out after 15s`)),
            PER_SOURCE_TIMEOUT_MS
          );
          const collected: HydratedJobStub[] = [];
          try {
            for await (const stub of adapter.search(q, {
              httpClient: defaultPoliteClient,
              companySlug: board?.boardSlug,
              abortSignal: ctrl.signal,
            })) {
              if (board) {
                stub.company = board.name;
              }
              collected.push(stub);
              if (collected.length >= (q.limit ?? PER_BOARD_CAP)) break;
            }
            sources.push({ id: sourceLabel, status: 'ok' });
            return collected;
          } catch (err) {
            sources.push({
              id: sourceLabel,
              status: 'failed',
              error: err instanceof Error ? err.message : String(err),
            });
            return [];
          } finally {
            clearTimeout(timer);
          }
        },
      });
    };

    if (wantsAfghanistan) {
      addAdapterTask('acbar', 'acbar', { ...query, limit: 25 });
      addAdapterTask('jobsaf', 'jobsaf', { ...query, limit: 25 });
    }

    if (isNgoOrHumanitarian || wantsAfghanistan || families.has('ngo_programme')) {
      addAdapterTask('reliefweb', 'reliefweb', { ...query, limit: 25 });
      addAdapterTask('unjobs', 'unjobs', { ...query, limit: 25 });
    }

    if (!(wantsAfghanistan && isNgoOrHumanitarian)) {
      addAdapterTask('weworkremotely', 'weworkremotely', { ...query, limit: 30 });
    } else if (query.remoteOnly) {
      addAdapterTask('weworkremotely', 'weworkremotely', { ...query, limit: 20 });
    }

    // Remote-first aggregators: one rotation of company boards rarely holds many openings for a
    // given role at once, so remote searches also query the large remote job boards.
    if (query.remoteOnly && !isNgoOrHumanitarian) {
      for (const id of ['remotive', 'remoteok', 'himalayas', 'workingnomads']) {
        addAdapterTask(id, id, { ...query, limit: 30 });
      }
    }

    const selectedBoards = this.selectBoardsForQuery(query);
    for (const board of selectedBoards) {
      addAdapterTask(
        `${board.atsType}:${board.boardSlug}`,
        board.atsType,
        { ...query, company: board.boardSlug, limit: PER_BOARD_CAP },
        board
      );
    }

    const batches = await runWithConcurrency(
      sourceTasks.map((t) => t.run),
      DEFAULT_MAX_CONCURRENCY
    );

    const seenKeys = new Set<string>();
    for (const batch of batches) {
      for (const stub of batch) {
        const dedupKey = (stub.url || stub.id).toLowerCase();
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);
        results.push(stub);
        if (results.length >= totalCap) break;
      }
      if (results.length >= totalCap) break;
    }

    await this.hydrateTopCandidateDetails(results);

    return { jobs: results.slice(0, totalCap), sources };
  }

  private async hydrateTopCandidateDetails(stubs: HydratedJobStub[]): Promise<void> {
    const needDetail = stubs.filter((s) => !hasRichDescriptionInStub(s)).slice(0, MAX_DETAIL_HYDRATE);
    if (needDetail.length === 0) return;

    await runWithConcurrency(
      needDetail.map((stub) => async () => {
        try {
          const detail = await this.fetchDetail(stub);
          if (detail.descriptionMarkdown && detail.descriptionMarkdown.trim().length > (stub.title || '').length) {
            stub.descriptionMarkdown = detail.descriptionMarkdown;
            stub.requirements = detail.requirements;
            stub.salary = detail.salary ?? stub.salary;
            stub.employmentType = detail.employmentType ?? stub.employmentType;
            stub.simHash = detail.simHash ?? stub.simHash;
            stub.contentHash = detail.contentHash ?? stub.contentHash;
          }
        } catch (err) {
          // Non-fatal: retain stub metadata if individual job detail hydration fails
          console.warn(`[JobSourcesManager] fetchDetail failed for ${stub.id}:`, err instanceof Error ? err.message : String(err));
        }
      }),
      2
    );
  }

  public async fetchDetail(stub: JobStub): Promise<JobPosting> {
    const adapter = defaultAdapterRegistry.get(stub.atsType) || defaultAdapterRegistry.get(stub.sourceId);
    if (!adapter) {
      throw new Error(`No adapter found for job ${stub.id} (source: ${stub.sourceId}, ats: ${stub.atsType})`);
    }

    const detail = await adapter.fetchDetail(stub, {
      httpClient: defaultPoliteClient,
      companySlug: (stub.extra?.companySlug as string) || stub.company,
    });
    if ((!detail.descriptionMarkdown || detail.descriptionMarkdown.length <= (stub.title || '').length) && stub.extra) {
      const fallbackHtml =
        (stub.extra.cachedContent as string) ||
        (stub.extra.descriptionHtml as string) ||
        (stub.extra.bodyHtml as string) ||
        (stub.extra.cachedBody as string) ||
        (stub.extra.cachedDescription as string) ||
        (stub.extra.rawDescription as string) ||
        '';
      if (fallbackHtml) {
        detail.descriptionMarkdown = htmlToMarkdown(fallbackHtml);
      }
    }
    return detail;
  }

  public async importFromHtml(params: { html: string; url: string }): Promise<JobPosting> {
    const assist = new AssistJobAdapter();
    return assist.parseFromHtml(params.html, params.url);
  }
}

export const defaultJobSourcesManager = new JobSourcesManager();
