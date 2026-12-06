/**
 * What the search animation shows, built only from the engine's own events (owner, 2026-12-05:
 * "first show how many companies and universities are involved, then the results"). Nothing here
 * is invented: a source appears only when the search really asks it, a dot lights only for an
 * employer a source really returned, and the totals are the app's own lists.
 */

export type ScanSourceKind = 'academic' | 'university' | 'company' | 'board';
export type ScanSourceStatus = 'waiting' | 'ok' | 'partial' | 'failed';

export interface ScanSource {
  id: string;
  name: string;
  kind: ScanSourceKind;
  /** Colleges or employers it lists directly (UC Recruit: 10 campuses). */
  institutions?: number;
  status: ScanSourceStatus;
  /** Jobs it returned. */
  jobs: number;
}

/** The engine's `jobs.searchPlan` event. */
export interface SearchPlanPayload {
  sources: Array<{ id: string; name: string; kind: ScanSourceKind; institutions?: number }>;
  companyBoards: number;
}

/** A job as the engine's `jobs.searchProgress` event sends it. */
export interface ProgressJob {
  id: string;
  title?: string;
  company: string;
  location?: string | null;
  canonicalUrl?: string | null;
  applyUrl?: string | null;
}

/** The engine's `jobs.searchProgress` event: one source answered. */
export interface SearchProgressPayload {
  source: string;
  status: 'ok' | 'partial' | 'failed';
  done: number;
  total: number;
  jobs: ProgressJob[];
}

export interface ScanState {
  phase: 'planning' | 'asking' | 'scoring' | 'done';
  sources: ScanSource[];
  /** Company job boards in the bundled directory, when the plan said. */
  companyBoards?: number;
  sourcesDone: number;
  sourcesTotal: number;
  jobs: number;
  /** Distinct employers (lower-cased names) among the jobs returned. */
  employers: string[];
  scored: number;
  scoreTotal: number;
}

export type ScanEvent =
  | { type: 'plan'; plan: SearchPlanPayload }
  | { type: 'progress'; progress: SearchProgressPayload }
  | { type: 'rank'; done: number; total: number }
  | { type: 'finish' };

export const initialScan = (): ScanState => ({ phase: 'planning', sources: [], sourcesDone: 0, sourcesTotal: 0, jobs: 0, employers: [], scored: 0, scoreTotal: 0 });

/** The next state after one engine event. */
export function scanReducer(state: ScanState, event: ScanEvent): ScanState {
  switch (event.type) {
    case 'plan':
      return {
        ...state,
        phase: state.phase === 'planning' ? 'asking' : state.phase,
        companyBoards: event.plan.companyBoards,
        sourcesTotal: Math.max(state.sourcesTotal, event.plan.sources.length),
        // A source that answered before the plan arrived keeps its answer.
        sources: event.plan.sources.map((s) => state.sources.find((x) => x.id === s.id) ?? { ...s, status: 'waiting', jobs: 0 }),
      };
    case 'progress': {
      const p = event.progress;
      const known = state.sources.some((s) => s.id === p.source);
      const sources = known
        ? state.sources.map((s) => (s.id === p.source ? { ...s, status: p.status, jobs: s.jobs + p.jobs.length } : s))
        : [...state.sources, { id: p.source, name: p.source, kind: 'board' as const, status: p.status, jobs: p.jobs.length }];
      const employers = new Set(state.employers);
      for (const j of p.jobs) if (j.company) employers.add(j.company.trim().toLowerCase());
      return {
        ...state,
        phase: state.phase === 'planning' ? 'asking' : state.phase,
        sources,
        sourcesDone: Math.max(state.sourcesDone, p.done),
        sourcesTotal: Math.max(state.sourcesTotal, p.total),
        jobs: state.jobs + p.jobs.length,
        employers: [...employers],
      };
    }
    case 'rank':
      return { ...state, phase: 'scoring', scored: event.done, scoreTotal: event.total };
    case 'finish':
      return { ...state, phase: 'done' };
  }
}

/** Sources by kind, for the summary line ("6 academic boards, 2 university sites"). */
export function sourcesByKind(sources: ScanSource[]): Record<ScanSourceKind, number> {
  const out: Record<ScanSourceKind, number> = { academic: 0, university: 0, company: 0, board: 0 };
  for (const s of sources) out[s.kind]++;
  return out;
}
