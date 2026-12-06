import { create } from 'zustand';
import { listen } from '@tauri-apps/api/event';
import { loadCollegeDirectory, type CollegeDirectory } from '@kaarjoo/shared';
import { initialScan, scanReducer, type ProgressJob, type ScanEvent, type ScanState, type SearchPlanPayload, type SearchProgressPayload } from '../utils/searchScan.js';

/**
 * The search as it happens and the last one after it ends, for the bar at the top of the Jobs page
 * (owner, 2026-12-05: "the animation always at the top; smaller once the results are out; one list
 * instead of two panels"). Fed by the engine's events from any search (the Jobs page's own or one
 * started from the profile), so it keeps going while the person is on another page. The last
 * search's summary and lit dots are kept on the device for the next start.
 */

/** An employer lit on the globe: its college (or US city) and when it lights. */
export interface ScanHit {
  key: string;
  lat: number;
  lon: number;
  at: number;
}

/** A job a source returned during this search, before it is scored and saved. */
export interface ScanArrival extends ProgressJob {
  arrivedAt: number;
  remoteType?: string | null;
  postedAt?: string | null;
  atsType?: string | null;
}

interface SearchScanStore {
  scan: ScanState;
  hits: ScanHit[];
  collegesFound: number;
  arrivals: ScanArrival[];
  running: boolean;
  startedAt?: number;
  finishedAt?: number;
  apply: (event: ScanEvent) => void;
  begin: () => void;
  finish: () => void;
  addJobs: (jobs: ScanArrival[]) => void;
}

const STORAGE_KEY = 'kaarjoo.lastSearchScan.v1';
/** Time between two employers lighting up, so a source's answer arrives as a wave. */
const STAGGER_MS = 90;
const MAX_ARRIVALS = 400;

type Saved = Pick<SearchScanStore, 'scan' | 'hits' | 'collegesFound' | 'finishedAt'>;

function loadSaved(): Partial<Saved> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (!raw) return {};
    const v = JSON.parse(raw) as Saved;
    if (!v?.scan || !Array.isArray(v.hits)) return {};
    // Lit at once on the next start (no ripples for an old search).
    return { scan: { ...v.scan, phase: 'done' }, hits: v.hits.map((h) => ({ ...h, at: 0 })), collegesFound: v.collegesFound ?? 0, finishedAt: v.finishedAt };
  } catch {
    return {};
  }
}

function save(s: Saved): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ scan: s.scan, hits: s.hits.map(({ key, lat, lon }) => ({ key, lat, lon, at: 0 })), collegesFound: s.collegesFound, finishedAt: s.finishedAt }));
  } catch {
    // Storage full or unavailable: the bar simply starts empty next time.
  }
}

let seen = new Set<string>();
let directory: CollegeDirectory | null = null;
let directoryLoading: Promise<CollegeDirectory | null> | null = null;
const pendingPlaces: ProgressJob[] = [];

/** Where a found job is on the map: its college in the list, else its US city. */
function placeOf(dir: CollegeDirectory, job: ProgressJob): { key: string; lat: number; lon: number; college: boolean } | null {
  const college = dir.forJob({ company: job.company, location: job.location, urls: [job.applyUrl, job.canonicalUrl] });
  if (college) return { key: `c:${college.id}`, lat: college.lat, lon: college.lon, college: true };
  const city = dir.placeOf(job.location);
  return city ? { key: `p:${city.lat.toFixed(2)},${city.lon.toFixed(2)}`, lat: city.lat, lon: city.lon, college: false } : null;
}

export const useSearchScanStore = create<SearchScanStore>((set, get) => ({
  scan: initialScan(),
  hits: [],
  collegesFound: 0,
  arrivals: [],
  running: false,
  ...loadSaved(),

  apply: (event) => set((s) => ({ scan: scanReducer(s.scan, event) })),

  begin: () => {
    seen = new Set();
    pendingPlaces.length = 0;
    set({ scan: initialScan(), hits: [], collegesFound: 0, arrivals: [], running: true, startedAt: Date.now(), finishedAt: undefined });
  },

  finish: () => {
    if (!get().running) return;
    set((s) => ({ scan: scanReducer(s.scan, { type: 'finish' }), running: false, finishedAt: Date.now() }));
    const s = get();
    save({ scan: s.scan, hits: s.hits, collegesFound: s.collegesFound, finishedAt: s.finishedAt });
  },

  addJobs: (jobs) => {
    if (!jobs.length) return;
    set((s) => {
      const have = new Set(s.arrivals.map((a) => a.id));
      const fresh = jobs.filter((j) => j.id && !have.has(j.id));
      return fresh.length ? { arrivals: [...s.arrivals, ...fresh].slice(-MAX_ARRIVALS) } : {};
    });
    lightUp(jobs);
  },
}));

/** Lights the employers of these jobs on the globe (once the college list is read). */
function lightUp(jobs: ProgressJob[]): void {
  if (!directory) {
    pendingPlaces.push(...jobs);
    directoryLoading ??= loadCollegeDirectory()
      .then((d) => (directory = d))
      .catch(() => null)
      .then((d) => {
        if (d && pendingPlaces.length) lightUp(pendingPlaces.splice(0));
        return d;
      });
    return;
  }
  const now = performance.now();
  const fresh: ScanHit[] = [];
  let colleges = 0;
  for (const job of jobs) {
    const place = placeOf(directory, job);
    if (!place || seen.has(place.key)) continue;
    seen.add(place.key);
    if (place.college) colleges++;
    fresh.push({ key: place.key, lat: place.lat, lon: place.lon, at: now + fresh.length * STAGGER_MS });
  }
  if (fresh.length || colleges) useSearchScanStore.setState((s) => ({ hits: [...s.hits, ...fresh], collegesFound: s.collegesFound + colleges }));
}

/** A new search's plan, or an answer with no search under way, starts a fresh one. */
function startIfNeeded(): void {
  const s = useSearchScanStore.getState();
  const previousDone = s.scan.phase === 'scoring' || s.scan.phase === 'done' || (s.scan.sourcesTotal > 0 && s.scan.sourcesDone >= s.scan.sourcesTotal);
  if (!s.running || previousDone) s.begin();
}

let listening = false;

/** Listens to the engine's search events once for the whole app (outside the app: no events). */
export function ensureSearchScanListening(): void {
  if (listening) return;
  listening = true;
  void (async () => {
    try {
      await listen<SearchPlanPayload>('engine:jobs:searchPlan', (e) => {
        if (!e.payload) return;
        startIfNeeded();
        useSearchScanStore.getState().apply({ type: 'plan', plan: e.payload });
      });
      await listen<SearchProgressPayload & { jobs: ScanArrival[] }>('engine:jobs:searchProgress', (e) => {
        if (!e.payload) return;
        const st = useSearchScanStore.getState();
        if (!st.running) st.begin();
        useSearchScanStore.getState().apply({ type: 'progress', progress: e.payload });
        const now = Date.now();
        useSearchScanStore.getState().addJobs((e.payload.jobs ?? []).map((j) => ({ ...j, arrivedAt: now })));
      });
      await listen<{ done: number; total: number }>('engine:matching:rankProgress', (e) => {
        if (!e.payload || !useSearchScanStore.getState().running) return;
        useSearchScanStore.getState().apply({ type: 'rank', done: e.payload.done, total: e.payload.total });
      });
    } catch {
      listening = false;
    }
  })();
}

/**
 * Forgets the last search (on screen and on the device), e.g. when the profile is cleared for a
 * fresh start: its summary described the earlier person's search. Keeps listening for new ones.
 */
export function forgetLastSearch(): void {
  seen = new Set();
  pendingPlaces.length = 0;
  useSearchScanStore.setState({ scan: initialScan(), hits: [], collegesFound: 0, arrivals: [], running: false, startedAt: undefined, finishedAt: undefined });
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
  } catch {
    // the device storage may be unavailable
  }
}

/** For tests: back to no search and not listening. */
export function resetSearchScanStore(): void {
  listening = false;
  seen = new Set();
  pendingPlaces.length = 0;
  useSearchScanStore.setState({ scan: initialScan(), hits: [], collegesFound: 0, arrivals: [], running: false, startedAt: undefined, finishedAt: undefined });
}
