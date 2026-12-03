import {
  academicKeywords,
  academicSearchTitles,
  academicTargets,
  classifyRoleFamily,
  relatedTitles,
  sharesTargetTitleWord,
  type CompanyBoard,
  type JobPosting,
  type JobStub,
  type RoleFamily,
  type SearchQuery,
  type SourceHealthStatus,
} from '@kaarjoo/shared';
import { atsJobRef, cleanJobUrl } from './importUrl.js';
import { euCountryCodes,
  academicWorkdaySitesFor,
  defaultAdapterRegistry,
  defaultPoliteClient,
  detectAtsFromUrl,
  htmlToMarkdown,
  loadBundledDirectory,
  SEEDED_COMPANY_BOARDS,
  type DetectedAtsInfo,
  AssistJobAdapter,
} from '@kaarjoo/adapters';
import { BoardYieldStore, boardKeyOf, rankBoardsByYield, type BoardObservation } from './boardSelection.js';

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

/** One source finished during a search (sent to the app so found jobs appear as they arrive). */
export interface SourceDoneEvent {
  source: string;
  status: 'ok' | 'failed';
  jobs: HydratedJobStub[];
  done: number;
  total: number;
}

export interface SearchJobsWithStatusResult {
  jobs: HydratedJobStub[];
  sources: SourceSearchStatus[];
}

const DEFAULT_MAX_CONCURRENCY = 6;
// 25 s: a board of several hundred jobs took 10-20 s on a busy computer (2026-12-02: 17 of 41 timed out).
const PER_SOURCE_TIMEOUT_MS = 25_000;
const PER_BOARD_CAP = 10;
/**
 * 300: with 200 the four remote job boards (read first) filled most of the list and the company
 * boards' results were cut off (owner's search, 2026-12-02). Sources now take turns, see below.
 */
const DEFAULT_TOTAL_CAP = 300;
/** The same role at the same company in many cities counts at most this often per search. */
const MAX_SAME_ROLE = 3;
/** Directory boards are ranked by their open postings in the query's role families, so more of them pay off. */
const MAX_BOARDS_PER_SEARCH = 40;
const MAX_DETAIL_HYDRATE = 50;
/** Per-aggregator cap for the remote job boards (Himalayas returns up to 3 x 20 role-specific jobs). */
const REMOTE_AGGREGATOR_CAP = 50;

const NGO_HUMANITARIAN_FAMILIES = new Set<RoleFamily>(['ngo_programme', 'health', 'finance', 'education']);
const TECH_FAMILIES = new Set<RoleFamily>(['frontend', 'backend', 'fullstack', 'devops', 'mobile', 'qa', 'engineering', 'data', 'design', 'product']);

const postedTime = (stub: { postedAt?: string }) => {
  const t = stub.postedAt ? Date.parse(stub.postedAt) : NaN;
  return Number.isFinite(t) ? t : -Infinity;
};

/**
 * Merges each source's results into one list: sources take turns (so a big remote job board can
 * no longer crowd out every company board), each source's newest postings come first, duplicate
 * URLs are dropped, and one company's same role in many cities counts at most MAX_SAME_ROLE times.
 */
/** Boards Kaarjoo reads straight from the employer (their copy of a job is preferred). */
const DIRECT_ATS = new Set(['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio', 'teamtailor', 'bamboohr', 'breezy', 'jazzhr', 'pinpoint', 'rippling', 'join']);

/**
 * One key per posting whatever link it came with: tracking parameters dropped, Greenhouse's
 * embed / board / job-board hosts and Lever's apply pages reduced to board + posting id
 * (AIHawk's posting_key idea, 2026-12-02).
 */
export function postingKey(rawUrl: string | undefined, fallback: string): string {
  if (!rawUrl) return fallback.toLowerCase();
  try {
    const url = cleanJobUrl(rawUrl);
    const ref = atsJobRef(url);
    if (ref) return `${ref.ats}:${ref.slug}:${ref.jobId}`.toLowerCase();
    const path = url.pathname.replace(/\/(apply|application)\/?$/i, '').replace(/\/+$/, '');
    return `${url.hostname.replace(/^www\./, '')}${path}${url.search}`.toLowerCase();
  } catch {
    return rawUrl.toLowerCase();
  }
}

const norm = (s?: string) => (s ?? '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const companyNorm = (s: string) => norm(s).replace(/\b(inc|llc|ltd|gmbh|corp|corporation|co|plc|limited)\b/g, '').replace(/\s+/g, ' ').trim();

/**
 * Merges each source's results into one list: sources take turns (so a big remote job board can
 * no longer crowd out every company board), each source's newest postings come first, the same
 * posting is kept once (by its posting key, or by company + title + location across sources,
 * preferring the copy from the employer's own board), and one company's same role in many
 * cities counts at most MAX_SAME_ROLE times.
 */
export function interleaveSourceResults<
  T extends { id: string; url?: string; title: string; company: string; postedAt?: string; location?: string; atsType?: string }
>(batches: T[][], cap: number): T[] {
  const queues = batches.map((batch) => [...batch].sort((a, b) => postedTime(b) - postedTime(a)));
  const seen = new Set<string>();
  const sameJob = new Map<string, number>();
  const perRole = new Map<string, number>();
  const out: T[] = [];
  let progressed = true;
  while (out.length < cap && progressed) {
    progressed = false;
    for (const queue of queues) {
      while (queue.length > 0) {
        const stub = queue.shift()!;
        const key = postingKey(stub.url, stub.id);
        if (seen.has(key)) continue;
        // The same job listed by an aggregator and by the employer's board.
        // Without a location two listings cannot be told apart from two cities: kept apart.
        const jobKey = norm(stub.location) ? `${companyNorm(stub.company)}|${norm(stub.title)}|${norm(stub.location)}` : '';
        const twin = jobKey ? sameJob.get(jobKey) : undefined;
        if (twin !== undefined) {
          seen.add(key);
          if (DIRECT_ATS.has(stub.atsType ?? '') && !DIRECT_ATS.has(out[twin].atsType ?? '')) out[twin] = stub;
          continue;
        }
        // "Lead Engineer (Vietnam)" and "Lead Engineer (Thailand)" are one role.
        const role = `${companyNorm(stub.company)}|${norm(stub.title)}`;
        if ((perRole.get(role) ?? 0) >= MAX_SAME_ROLE) continue;
        seen.add(key);
        if (jobKey) sameJob.set(jobKey, out.length);
        perRole.set(role, (perRole.get(role) ?? 0) + 1);
        out.push(stub);
        progressed = true;
        break;
      }
      if (out.length >= cap) break;
    }
  }
  return out;
}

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


/** Academic job boards (ADR 0002), asked only on the academic career track. */
export const ACADEMIC_BOARD_IDS = ['insidehighered', 'academicjobsonline', 'mathjobs', 'econjobmarket', 'ucrecruit', 'csucareers'];
/** Every academic source (boards, plus one task per university Workday site). */
export const ACADEMIC_SOURCE_IDS = new Set([...ACADEMIC_BOARD_IDS, 'academicworkday']);
const ACADEMIC_SOURCE_CAP = 40;

/** The academic boards' query: subjects and titles planned from the degrees ("degree | field"). */
export function academicSearchQuery(query: SearchQuery): SearchQuery {
  const degrees = (query.degrees ?? []).map((d) => {
    const [degree, fieldOfStudy] = d.split('|').map((x) => x.trim());
    return { degree, fieldOfStudy };
  });
  // Job titles name the trade for career-technical subjects ("Welding Inspector" for Welding).
  const targets = academicTargets(degrees, (query.titles ?? []).map((title) => ({ title })));
  const titles = academicSearchTitles(targets, 12);
  const keywords = academicKeywords(targets, 4);
  return { ...query, titles: titles.length > 0 ? titles : query.titles, keywords: keywords.length > 0 ? keywords : query.keywords };
}

export class JobSourcesManager {
  private customBoards: CompanyBoard[] = [];
  private readonly boardYield: BoardYieldStore;

  constructor(boardYield: BoardYieldStore = new BoardYieldStore()) {
    this.boardYield = boardYield;
  }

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
          board.remotePolicy === 'flexible' ||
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
    const followed = pool.filter((b) => followedSet.has(boardKeyOf(b)));
    const rotatable = pool.filter((b) => !followedSet.has(boardKeyOf(b)));
    if (rotatable.length === 0) return followed;

    const picked = rankBoardsByYield(rotatable, {
      familyKey: this.yieldKeyFor(query),
      families: Array.from(families),
      store: this.boardYield,
      max: MAX_BOARDS_PER_SEARCH,
    });
    return [...followed, ...picked];
  }

  /** Yield memory is kept per role-family set and region, e.g. "frontend::global". */
  private yieldKeyFor(query: SearchQuery): string {
    const titleTerms = (query.titles && query.titles.length > 0 ? query.titles : query.keywords) || [];
    const families = Array.from(new Set(titleTerms.map((t) => classifyRoleFamily(t)).filter((f) => f !== 'other'))).sort();
    const wantsAfghanistan = (query.locations || []).some((loc) => /\b(afghanistan|kabul|herat|mazar|kandahar)\b/i.test(loc));
    return `${families.join(',') || 'all'}::${wantsAfghanistan ? 'af' : 'global'}`;
  }

  public async searchJobsWithStatus(params: {
    query?: Partial<SearchQuery>;
    adapterId?: string;
    companySlug?: string;
    /** Called as each source finishes, with what it found. */
    onSourceDone?: (event: SourceDoneEvent) => void;
  }): Promise<SearchJobsWithStatusResult> {
    const query: SearchQuery = {
      limit: DEFAULT_TOTAL_CAP,
      ...params.query,
    };
    // Other ways employers write the same job (same role family only), and English titles for a
    // Persian/Dari one.
    if (query.titles && query.titles.length > 0) query.titles = [...query.titles, ...relatedTitles(query.titles, 4)];
    // Academic jobs (ADR 0002): on the academic track the academic boards are asked for the
    // subjects planned from the profile's degrees ("Microbiology Instructor", "Biology Lecturer");
    // "academic" alone leaves the company boards and remote aggregators out.
    const track = query.careerTrack ?? 'industry';
    const academicQuery = track === 'academic' || track === 'both' ? academicSearchQuery(query) : null;
    const academicOnly = track === 'academic';
    const totalCap = Math.min(query.limit ?? DEFAULT_TOTAL_CAP, DEFAULT_TOTAL_CAP);
    const results: HydratedJobStub[] = [];
    const sources: SourceSearchStatus[] = [];

    // If specific adapter requested
    if (params.adapterId) {
      const adapter = defaultAdapterRegistry.get(params.adapterId);
      if (adapter) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(new Error(`Source search timeout (${PER_SOURCE_TIMEOUT_MS / 1000}s)`)), PER_SOURCE_TIMEOUT_MS);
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

    const queryFamilies = new Set<RoleFamily>(families);
    const isInFamily = (title: string) =>
      queryFamilies.has(classifyRoleFamily(title)) || sharesTargetTitleWord(titleTerms, title);
    const boardObservations: BoardObservation[] = [];

    const addAdapterTask = (sourceLabel: string, adapterId: string, q: SearchQuery, board?: CompanyBoard) => {
      if (academicOnly && !ACADEMIC_SOURCE_IDS.has(adapterId)) return;
      const adapter = defaultAdapterRegistry.get(adapterId);
      if (!adapter) return;
      sourceTasks.push({
        id: sourceLabel,
        run: async () => {
          const ctrl = new AbortController();
          const timer = setTimeout(
            () => ctrl.abort(new Error(`Source ${sourceLabel} timed out after ${PER_SOURCE_TIMEOUT_MS / 1000}s`)),
            PER_SOURCE_TIMEOUT_MS
          );
          const collected: HydratedJobStub[] = [];
          // A company board lists its matches in its own order, often oldest first: read up to
          // three times its share and keep the newest (owner, 2026-12-02: "are these live?").
          const keep = q.limit ?? PER_BOARD_CAP;
          const gather = board ? keep * 3 : keep;
          try {
            for await (const stub of adapter.search(board ? { ...q, limit: gather } : q, {
              httpClient: defaultPoliteClient,
              companySlug: board?.boardSlug,
              expectedJobs: board?.jobCount,
              abortSignal: ctrl.signal,
            })) {
              if (board) {
                stub.company = board.name;
              }
              collected.push(stub);
              if (collected.length >= gather) break;
            }
            sources.push({ id: sourceLabel, status: 'ok' });
            return board ? [...collected].sort((a, b) => postedTime(b) - postedTime(a)).slice(0, keep) : collected;
          } catch (err) {
            sources.push({
              id: sourceLabel,
              status: 'failed',
              error: err instanceof Error ? err.message : String(err),
            });
            return [];
          } finally {
            clearTimeout(timer);
            if (board) {
              boardObservations.push({
                boardKey: boardKeyOf(board),
                total: collected.length,
                inFamily: collected.filter((s) => isInFamily(s.title)).length,
              });
            }
          }
        },
      });
    };

    if (academicQuery) {
      for (const id of ACADEMIC_BOARD_IDS) addAdapterTask(id, id, { ...academicQuery, limit: ACADEMIC_SOURCE_CAP });
      // University Workday sites whose robots.txt allows them, in the states the search names.
      for (const site of academicWorkdaySitesFor(academicQuery)) {
        addAdapterTask(`academicworkday:${site.tenant}/${site.site}`, 'academicworkday', { ...academicQuery, company: `${site.tenant}/${site.site}`, limit: 15 });
      }
    }

    if (wantsAfghanistan) {
      addAdapterTask('acbar', 'acbar', { ...query, limit: 25 });
      addAdapterTask('jobsaf', 'jobsaf', { ...query, limit: 25 });
    }

    // ReliefWeb and UN Jobs list UN, NGO and government roles in health, education, finance,
    // admin, logistics and more: every non-tech search asks them, not only Afghan ones
    // (owner, 2026-12-02: "not only tech jobs; government, medicine, any job").
    const nonTechSearch = families.size > 0 && Array.from(families).every((f) => !TECH_FAMILIES.has(f));
    if (isNgoOrHumanitarian || wantsAfghanistan || families.has('ngo_programme') || nonTechSearch) {
      addAdapterTask('reliefweb', 'reliefweb', { ...query, limit: 25 });
      addAdapterTask('unjobs', 'unjobs', { ...query, limit: 25 });
    }
    // EURES, the EU's public employment service: every occupation and public-sector jobs, for
    // searches in a European country.
    const euCountries = euCountryCodes(query.locations ?? []);
    if (euCountries.length > 0) {
      addAdapterTask('eures', 'eures', { ...query, limit: 30, locations: euCountries });
    }

    if (!(wantsAfghanistan && isNgoOrHumanitarian)) {
      addAdapterTask('weworkremotely', 'weworkremotely', { ...query, limit: 30 });
    } else if (query.remoteOnly) {
      addAdapterTask('weworkremotely', 'weworkremotely', { ...query, limit: 20 });
    }

    // Remote-first aggregators: one rotation of company boards rarely holds many openings for a
    // given role at once, so remote searches also query the large remote job boards. Himalayas and
    // Remotive filter server-side by the query's titles / role category (see remoteQuery.ts).
    if (query.remoteOnly && !isNgoOrHumanitarian) {
      for (const id of ['himalayas', 'remotive', 'remoteok', 'workingnomads', 'jobicy']) {
        addAdapterTask(id, id, { ...query, limit: REMOTE_AGGREGATOR_CAP });
      }
    }

    // Hacker News "Who is hiring" posts are almost all tech roles, remote or not.
    if (Array.from(families).some((f) => TECH_FAMILIES.has(f)) && !isNgoOrHumanitarian) {
      addAdapterTask('hackernews', 'hackernews', { ...query, limit: 40 });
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

    let finished = 0;
    const batches = await runWithConcurrency(
      sourceTasks.map((t) => async () => {
        const found = await t.run();
        finished++;
        try {
          params.onSourceDone?.({
            source: t.id,
            status: sources.find((s) => s.id === t.id)?.status === 'failed' ? 'failed' : 'ok',
            jobs: found,
            done: finished,
            total: sourceTasks.length,
          });
        } catch {
          // A progress listener never breaks the search.
        }
        return found;
      }),
      DEFAULT_MAX_CONCURRENCY
    );
    if (families.size > 0) {
      this.boardYield.record(this.yieldKeyFor(query), boardObservations);
    }

    results.push(...interleaveSourceResults(batches, totalCap));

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
