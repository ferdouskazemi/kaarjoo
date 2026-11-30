import { create } from 'zustand';
import { commands } from '../bindings.js';

export type BatchPhase = 'idle' | 'preparing' | 'filling' | 'stopped';

export interface BatchJobRef {
  id: string;
  title: string;
  company: string;
}

interface BatchState {
  phase: BatchPhase;
  jobs: BatchJobRef[];
  /** Application ids created for this batch, in the order they will be filled. */
  appIds: string[];
  /** Applications the user skipped with "Skip" (stored as 'saved' in the DB). */
  skippedByUser: string[];
  error: string | null;
  minimized: boolean;

  /** Tailor documents for every job, then open the first review window; the rest queue. */
  start: (jobs: BatchJobRef[]) => Promise<void>;
  /** Stop opening further windows; the current window stays as it is. */
  stop: () => Promise<void>;
  markSkipped: (appId: string) => void;
  setMinimized: (minimized: boolean) => void;
  dismiss: () => void;
}

export const useBatchStore = create<BatchState>((set, get) => ({
  phase: 'idle',
  jobs: [],
  appIds: [],
  skippedByUser: [],
  error: null,
  minimized: false,

  start: async (jobs) => {
    if (jobs.length === 0 || get().phase === 'preparing') return;
    set({ phase: 'preparing', jobs, appIds: [], skippedByUser: [], error: null, minimized: false });
    try {
      const prepared = await commands.applicationsPrepare(jobs.map((j) => j.id));
      if (prepared.status === 'error') throw new Error(prepared.error);
      // Keep the user's chosen order (best match first) for the fill queue.
      const byJob = new Map(prepared.data.map((a) => [a.jobId, a.id]));
      const appIds = jobs.map((j) => byJob.get(j.id)).filter((id): id is string => Boolean(id));
      if (get().phase === 'stopped') {
        set({ appIds });
        return;
      }
      set({ appIds, phase: 'filling' });
      if (appIds.length === 0) return;
      // Resolves once the first window has been filled; the Rust queue opens the rest one by one.
      const filled = await commands.applicationsFill(appIds);
      if (filled.status === 'error') throw new Error(filled.error);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  stop: async () => {
    set({ phase: 'stopped' });
    const res = await commands.pipelineCancel();
    if (res.status === 'error') set({ error: res.error });
  },

  markSkipped: (appId) => set((s) => ({ skippedByUser: [...new Set([...s.skippedByUser, appId])] })),
  setMinimized: (minimized) => set({ minimized }),
  dismiss: () => set({ phase: 'idle', jobs: [], appIds: [], skippedByUser: [], error: null, minimized: false }),
}));

export type BatchItemState =
  | 'waiting'
  | 'tailoring'
  | 'filling'
  | 'ready'
  | 'sent'
  | 'skipped'
  | 'skipped_by_user'
  | 'removed';

/** Maps an application's DB status to what the batch panel shows. */
export function batchItemState(
  status: string | undefined,
  opts: { phase: BatchPhase; skippedByUser: boolean }
): BatchItemState {
  if (!status) return opts.phase === 'preparing' ? 'tailoring' : 'waiting';
  if (opts.skippedByUser && status === 'saved') return 'skipped_by_user';
  switch (status) {
    case 'filling':
    case 'submitting':
      return 'filling';
    case 'needs_review':
      return 'ready';
    case 'submitted_verified':
    case 'submitted_unverified':
    case 'applied':
    case 'interview':
    case 'offer':
      return 'sent';
    case 'failed':
    case 'needs_user':
      return 'skipped';
    case 'withdrawn':
    case 'cancelled':
    case 'rejected':
      return 'removed';
    default:
      return opts.phase === 'preparing' ? 'tailoring' : 'waiting';
  }
}

/** True when nothing in the batch can still change without the user acting. */
export function isBatchSettled(states: BatchItemState[]): boolean {
  return states.length > 0 && states.every((s) => s !== 'waiting' && s !== 'tailoring' && s !== 'filling');
}
