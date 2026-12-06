import { create } from 'zustand';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { commands } from '../bindings.js';
import { useApplicationStore } from './applicationStore.js';
import type { UserProfile } from '@kaarjoo/shared';

export type PipelineStepStatus = 'pending' | 'running' | 'done' | 'error';
export type DiscoveredJobItemStatus = 'pending' | 'tailoring' | 'filling' | 'done' | 'error';

export interface PipelineJobItem {
  id: string;
  title: string;
  company: string;
  location?: string;
  applyUrl: string;
  atsType: string;
  matchScore: number;
  matchedSkills: string[];
  itemStatus: DiscoveredJobItemStatus;
  /** Raw stop message from the engine; render via formatStopReason(), never directly. */
  errorText?: string;
  stopReason?: string;
}

/** A job a running search has found, shown before the search and scoring are over. */
export interface LiveJob {
  id: string;
  title: string;
  company: string;
  location?: string | null;
  remoteType?: string | null;
  canonicalUrl?: string | null;
  applyUrl?: string | null;
  atsType?: string | null;
  postedAt?: string | null;
  companyLogoUrl?: string | null;
  /** Set once the search's scoring is done. */
  matchScore?: number;
  /** When it appeared in the list (for the "just found" highlight). */
  arrivedAt: number;
}

export interface LiveProgress {
  phase: 'searching' | 'scoring' | 'done';
  sourcesDone: number;
  sourcesTotal: number;
  scored: number;
  scoreTotal: number;
}

interface SearchProgressEvent {
  source: string;
  status: 'ok' | 'partial' | 'failed';
  done: number;
  total: number;
  jobs: Array<Omit<LiveJob, 'arrivedAt' | 'matchScore'>>;
}

/** Time between two jobs appearing; faster while many are waiting. */
const REVEAL_MS = 110;
const MAX_LIVE_JOBS = 400;

let revealQueue: Array<Omit<LiveJob, 'arrivedAt'>> = [];
let revealTimer: ReturnType<typeof setInterval> | null = null;
const liveKeys = new Set<string>();
const liveKey = (j: { canonicalUrl?: string | null; id: string; company: string; title: string }) => [
  `${j.company}|${j.title}`.toLowerCase().replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim(),
  (j.canonicalUrl || j.id).toLowerCase(),
];

export interface PipelineState {
  isVisible: boolean;
  isRunning: boolean;
  isCancelled: boolean;
  status: 'idle' | 'discovering' | 'discovered' | 'applying' | 'completed' | 'cancelled' | 'error';
  steps: {
    discover: PipelineStepStatus;
    tailor: PipelineStepStatus;
    prefill: PipelineStepStatus;
  };
  discoveredJobs: PipelineJobItem[];
  /** Jobs the running (or last) search found, most recent first, revealed one by one. */
  liveJobs: LiveJob[];
  liveProgress: LiveProgress | null;
  currentItemIndex: number;
  totalItems: number;
  currentItemLabel: string;
  errorMessage: string | null;

  startDiscoveryStage: (params: {
    profile: UserProfile;
    demoMode: boolean;
    onInvalidate: () => Promise<void>;
  }) => Promise<void>;
  startApplyStage: (params: {
    demoMode: boolean;
    lang: string;
    selectedJobIds?: string[];
    onInvalidate: () => Promise<void>;
    onNavigateQueue: () => void;
  }) => Promise<void>;
  cancelPipeline: () => void;
  dismissPipeline: () => void;
  removeJob: (jobId: string) => void;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWholeWord(text: string, term: string): boolean {
  if (!text || !term) return false;
  const rx = new RegExp(`(?:^|[^a-zA-Z0-9_\\u0600-\\u06FF])${escapeRegex(term)}(?:$|[^a-zA-Z0-9_\\u0600-\\u06FF])`, 'i');
  return rx.test(text);
}

const OFF_FAMILY_PATTERN =
  /\b(registered nurse|nurse|nursing|physician|doctor|medical|clinical|accountant|accounting|auditor|cpa|sales development|sdr|bdr|account executive|teacher|lecturer|programme officer|program officer)\b/i;

function matchesCvProfile(
  job: { title: string; descriptionMarkdown?: string; requirements?: string[]; matchScore?: number | null },
  profile: UserProfile
): { matched: boolean; matchedSkills: string[]; score: number } {
  const skills = (profile.skills || []).map((s) => s.name.trim()).filter(Boolean);
  const titles = (profile.targetTitles || []).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const titleLower = job.title.toLowerCase();
  const bodyLower = `${job.descriptionMarkdown || ''} ${(job.requirements || []).join(' ')}`.toLowerCase();

  // Exclude obvious off-family titles when profile targets engineering/tech
  const profileIsTech = titles.some((t) => /\b(engineer|developer|software|frontend|backend|fullstack|devops)\b/i.test(t));
  if (profileIsTech && OFF_FAMILY_PATTERN.test(titleLower)) {
    return { matched: false, matchedSkills: [], score: 15 };
  }

  const matchedSkills = skills.filter((s) => hasWholeWord(titleLower, s) || hasWholeWord(bodyLower, s));
  const titleMatch = titles.some((t) =>
    t
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .some((w) => hasWholeWord(titleLower, w))
  );

  const rawScore = typeof job.matchScore === 'number' ? Math.round(job.matchScore) : 0;
  const computedScore = rawScore > 0 ? rawScore : Math.min(96, matchedSkills.length * 16 + (titleMatch ? 42 : 0));
  const matched = computedScore >= 55 && (titleMatch || matchedSkills.length >= 2 || rawScore >= 55);
  return { matched, matchedSkills: matchedSkills.slice(0, 5), score: computedScore };
}

export const usePipelineStore = create<PipelineState>((set, get) => ({
  isVisible: false,
  isRunning: false,
  isCancelled: false,
  status: 'idle',
  steps: {
    discover: 'pending',
    tailor: 'pending',
    prefill: 'pending',
  },
  discoveredJobs: [],
  liveJobs: [],
  liveProgress: null,
  currentItemIndex: 0,
  totalItems: 0,
  currentItemLabel: '',
  errorMessage: null,

  cancelPipeline: () => {
    set({ isCancelled: true });
    void commands
      .pipelineCancel()
      .catch((err) => {
        console.warn('[pipelineStore] pipelineCancel failed:', err);
      })
      .finally(() => {
        set({ isRunning: false, status: 'cancelled' });
      });
  },

  dismissPipeline: () => {
    set({ isVisible: false, status: 'idle', discoveredJobs: [], errorMessage: null });
  },

  removeJob: (jobId: string) => {
    set((state) => ({
      discoveredJobs: state.discoveredJobs.filter((j) => j.id !== jobId),
    }));
  },

  startDiscoveryStage: async ({ profile, demoMode, onInvalidate }) => {
    // Single-flight guard: prevent duplicate runs & duplicate cards on double-click
    if (get().isRunning) return;
    stopReveal();
    revealQueue = [];
    liveKeys.clear();
    set({
      isVisible: true,
      isRunning: true,
      isCancelled: false,
      status: 'discovering',
      steps: { discover: 'running', tailor: 'pending', prefill: 'pending' },
      discoveredJobs: [],
      liveJobs: [],
      liveProgress: { phase: 'searching', sourcesDone: 0, sourcesTotal: 0, scored: 0, scoreTotal: 0 },
      currentItemIndex: 0,
      totalItems: 0,
      currentItemLabel: '',
      errorMessage: null,
    });

    // Found jobs appear as each job board answers, one by one (owner, 2026-12-02: "I don't want
    // to wait until all is done").
    const unlisteners: UnlistenFn[] = [];
    const reveal = () => {
      const batch = revealQueue.splice(0, revealQueue.length > 40 ? 4 : revealQueue.length > 12 ? 2 : 1);
      if (batch.length === 0) {
        stopReveal();
        return;
      }
      const now = Date.now();
      set((state) => ({
        liveJobs: [...batch.map((j) => ({ ...j, arrivedAt: now })).reverse(), ...state.liveJobs].slice(0, MAX_LIVE_JOBS),
      }));
    };
    const enqueue = (jobs: SearchProgressEvent['jobs']) => {
      for (const job of jobs) {
        const keys = liveKey(job);
        if (keys.some((k) => liveKeys.has(k))) continue;
        keys.forEach((k) => liveKeys.add(k));
        revealQueue.push(job);
      }
      if (!revealTimer && revealQueue.length > 0) revealTimer = setInterval(reveal, REVEAL_MS);
    };
    try {
      unlisteners.push(
        await listen<SearchProgressEvent>('engine:jobs:searchProgress', (ev) => {
          if (get().isCancelled || !ev.payload) return;
          enqueue(ev.payload.jobs ?? []);
          set((state) => ({
            liveProgress: {
              ...(state.liveProgress ?? { scored: 0, scoreTotal: 0 }),
              phase: 'searching',
              sourcesDone: ev.payload.done,
              sourcesTotal: ev.payload.total,
            },
          }));
        })
      );
      unlisteners.push(
        await listen<{ done: number; total: number }>('engine:matching:rankProgress', (ev) => {
          if (!ev.payload) return;
          set((state) => ({
            liveProgress: {
              ...(state.liveProgress ?? { sourcesDone: 0, sourcesTotal: 0 }),
              phase: 'scoring',
              scored: ev.payload.done,
              scoreTotal: ev.payload.total,
            },
          }));
        })
      );
    } catch {
      // Outside the app window (tests, a browser preview) there are no engine events.
    }
    const stopListening = () => unlisteners.splice(0).forEach((u) => u());

    try {
      const rawJobs: Array<{
        id: string;
        title: string;
        company: string;
        location?: string;
        applyUrl: string;
        atsType: string;
        descriptionMarkdown?: string;
        requirements?: string[];
        matchScore?: number | null;
      }> = [];

      if (!demoMode) {
        const discRes = await commands.pipelineStartDiscovery();
        stopListening();
        if (discRes.status === 'error') {
          throw new Error(discRes.error);
        }
        // Scores for the jobs already on screen; the jobs still waiting appear at once.
        const scoreByUrl = new Map(discRes.data.map((j) => [j.canonicalUrl.toLowerCase(), j.matchScore] as const));
        const scoreById = new Map(discRes.data.map((j) => [j.id, j.matchScore] as const));
        const pending = revealQueue.splice(0);
        stopReveal();
        const now = Date.now();
        set((state) => ({
          liveJobs: [...pending.map((j) => ({ ...j, arrivedAt: now })).reverse(), ...state.liveJobs]
            .slice(0, MAX_LIVE_JOBS)
            .map((j) => {
              const score = scoreByUrl.get((j.canonicalUrl || '').toLowerCase()) ?? scoreById.get(j.id);
              return typeof score === 'number' ? { ...j, matchScore: Math.round(score) } : j;
            }),
          liveProgress: state.liveProgress ? { ...state.liveProgress, phase: 'done' } : null,
        }));
        const seenIds = new Set<string>();
        const matchedItems: PipelineJobItem[] = [...discRes.data]
          .sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0))
          .filter((j) => {
            if (seenIds.has(j.id)) return false;
            seenIds.add(j.id);
            return true;
          })
          .map((j) => ({
          id: j.id,
          title: j.title,
          company: j.company,
          location: j.location ?? undefined,
          applyUrl: j.applyUrl,
          atsType: j.atsType,
          matchScore: typeof j.matchScore === 'number' ? Math.round(j.matchScore) : 0,
          matchedSkills: [],
          itemStatus: 'pending',
        }));

        // Reveal the best few one by one, then the rest at once; the full list lives on the Jobs page.
        const revealCount = Math.min(5, matchedItems.length);
        for (let i = 0; i < revealCount; i++) {
          if (get().isCancelled) return;
          set((state) => ({
            discoveredJobs: [...state.discoveredJobs, matchedItems[i]],
          }));
          await new Promise((r) => setTimeout(r, 150));
        }
        if (matchedItems.length > revealCount) {
          set((state) => ({ discoveredJobs: [...state.discoveredJobs, ...matchedItems.slice(revealCount)] }));
        }

        await onInvalidate();
        set({
          isRunning: false,
          status: 'discovered',
          steps: { discover: 'done', tailor: 'pending', prefill: 'pending' },
        });
        return;
      }

      if (demoMode) {
        await new Promise((r) => setTimeout(r, 900));
        rawJobs.push(
          {
            id: 'demo_job_stripe',
            title: 'Senior Frontend Engineer (React & TypeScript)',
            company: 'Stripe',
            location: 'Remote (Global)',
            applyUrl: 'https://boards.greenhouse.io/stripe/jobs/demo-1',
            atsType: 'greenhouse',
            descriptionMarkdown: 'React, TypeScript, Next.js, Tailwind CSS frontend architecture.',
            requirements: ['React', 'TypeScript', 'Next.js', 'Tailwind CSS'],
            matchScore: 92,
          },
          {
            id: 'demo_job_gitlab',
            title: 'Frontend Engineer, Plan',
            company: 'GitLab',
            location: 'Remote (EMEA)',
            applyUrl: 'https://job-boards.greenhouse.io/gitlab/jobs/demo-2',
            atsType: 'greenhouse',
            descriptionMarkdown: 'JavaScript, TypeScript, Git, CI/CD modern web applications.',
            requirements: ['JavaScript', 'TypeScript', 'Git', 'CI/CD'],
            matchScore: 86,
          }
        );
      }

      if (get().isCancelled) return;

      // Filter strictly to CV-matched jobs
      const matchedItems: PipelineJobItem[] = [];
      for (const job of rawJobs) {
        const res = matchesCvProfile(job, profile);
        if (res.matched) {
          matchedItems.push({
            id: job.id,
            title: job.title,
            company: job.company,
            location: job.location,
            applyUrl: job.applyUrl,
            atsType: job.atsType,
            matchScore: res.score,
            matchedSkills: res.matchedSkills,
            itemStatus: 'pending',
          });
        }
      }

      matchedItems.sort((a, b) => b.matchScore - a.matchScore);
      const topMatched = matchedItems.slice(0, 5);

      // Reveal each discovered job one-by-one for immersive visual feedback
      for (let i = 0; i < topMatched.length; i++) {
        if (get().isCancelled) return;
        set((state) => ({
          discoveredJobs: [...state.discoveredJobs, topMatched[i]],
        }));
        await new Promise((r) => setTimeout(r, 220));
      }

      await onInvalidate();
      set({
        isRunning: false,
        status: 'discovered',
        steps: { discover: 'done', tailor: 'pending', prefill: 'pending' },
      });
    } catch (err) {
      set({
        isRunning: false,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    } finally {
      stopListening();
    }
  },

  startApplyStage: async ({ demoMode, lang: _lang, selectedJobIds, onInvalidate, onNavigateQueue }) => {
    if (get().isRunning) return;
    const allJobs = get().discoveredJobs;
    const jobs =
      selectedJobIds && selectedJobIds.length > 0
        ? allJobs.filter((j) => selectedJobIds.includes(j.id))
        : allJobs;
    if (jobs.length === 0) return;

    set({
      isRunning: true,
      isCancelled: false,
      status: 'applying',
      steps: { discover: 'done', tailor: 'running', prefill: 'running' },
      totalItems: jobs.length,
      currentItemIndex: 0,
      errorMessage: null,
    });

    const appStore = useApplicationStore.getState();

    try {
      if (!demoMode) {
        const jobIds = jobs.map((j) => j.id);
        set((state) => ({
          discoveredJobs: state.discoveredJobs.map((j) => ({ ...j, itemStatus: 'tailoring' })),
        }));
        const prepRes = await commands.applicationsPrepare(jobIds);
        if (prepRes.status === 'error') {
          throw new Error(prepRes.error);
        }
        const appIds = prepRes.data.map((a) => a.id);
        set((state) => ({
          discoveredJobs: state.discoveredJobs.map((j) => ({ ...j, itemStatus: 'filling' })),
        }));
        const fillRes = await commands.applicationsFill(appIds);
        if (fillRes.status === 'error') {
          throw new Error(fillRes.error);
        }
        set((state) => ({
          discoveredJobs: state.discoveredJobs.map((j) => {
            const matchApp = fillRes.data.find((a) => a.jobId === j.id);
            if (matchApp?.status === 'ready_to_fill') {
              return {
                ...j,
                itemStatus: 'pending',
                errorText: undefined,
                stopReason: undefined,
              };
            }
            const ok = matchApp && (matchApp.status === 'needs_review' || matchApp.status === 'needs_user');
            return {
              ...j,
              itemStatus: ok ? 'done' : 'error',
              errorText: ok ? undefined : (matchApp?.stopMessage ?? undefined),
              stopReason: ok ? undefined : (matchApp?.stopReason ?? undefined),
            };
          }),
        }));
      } else {
        for (let i = 0; i < jobs.length; i++) {
          if (get().isCancelled) return;
          const job = jobs[i];

          set((state) => ({
            currentItemIndex: i + 1,
            currentItemLabel: `${job.title} — ${job.company}`,
            discoveredJobs: state.discoveredJobs.map((j) =>
              j.id === job.id ? { ...j, itemStatus: 'tailoring' } : j
            ),
          }));

          await new Promise((r) => setTimeout(r, 450));
          if (get().isCancelled) return;

          set((state) => ({
            discoveredJobs: state.discoveredJobs.map((j) =>
              j.id === job.id ? { ...j, itemStatus: 'filling' } : j
            ),
          }));

          const createdApp = appStore.queueJobApplication({
            job: {
              id: job.id,
              title: job.title,
              company: job.company,
              applyUrl: job.applyUrl,
              atsType: job.atsType as any,
            },
          });
          await appStore.executeApplication(createdApp.id);

          set((state) => ({
            discoveredJobs: state.discoveredJobs.map((j) =>
              j.id === job.id ? { ...j, itemStatus: 'done' } : j
            ),
          }));
        }
      }

      if (get().isCancelled) return;

      await onInvalidate();
      set({
        isRunning: false,
        status: 'completed',
        steps: { discover: 'done', tailor: 'done', prefill: 'done' },
      });
      onNavigateQueue();
    } catch (err) {
      set({
        isRunning: false,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },
}));

function stopReveal(): void {
  if (revealTimer) clearInterval(revealTimer);
  revealTimer = null;
}
