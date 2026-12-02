import { create } from 'zustand';
import type { QueryClient } from '@tanstack/react-query';

/**
 * The local AI's second look at a résumé, which runs in the background after the rules' reading
 * is shown (owner, 2026-12-02: "show the result first, then scan it and improve it with AI").
 * Fed by the Rust core's "profile:aiRefining" / "profile:aiRefined" events and the engine's
 * progress notifications.
 */

export type ResumeAiPhase = 'idle' | 'scanning' | 'done' | 'failed';

interface ResumeAiState {
  phase: ResumeAiPhase;
  startedAt: number | null;
  step: { step: number; total: number } | null;
  /** Parts the AI improved: name, location, jobs, education, skills, titles. */
  changed: string[];
  dismiss: () => void;
}

export const useResumeAiStore = create<ResumeAiState>((set) => ({
  phase: 'idle',
  startedAt: null,
  step: null,
  changed: [],
  dismiss: () => set({ phase: 'idle', step: null, changed: [] }),
}));

let installed = false;

/** Starts listening once for the app's lifetime (AppShell calls it). */
export async function installResumeAiListeners(queryClient: QueryClient): Promise<void> {
  if (installed) return;
  installed = true;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    await listen('profile:aiRefining', () => {
      useResumeAiStore.setState({ phase: 'scanning', startedAt: Date.now(), step: null, changed: [] });
    });
    await listen<{ changed?: string[]; error?: string }>('profile:aiRefined', (ev) => {
      const changed = ev.payload?.changed ?? [];
      useResumeAiStore.setState({ phase: ev.payload?.error ? 'failed' : 'done', step: null, changed });
      if (changed.length > 0) void queryClient.invalidateQueries({ queryKey: ['profile'] });
    });
    await listen<{ stage?: string; page?: number; totalPages?: number }>('engine:profile:progress', (ev) => {
      if (useResumeAiStore.getState().phase !== 'scanning') return;
      if (ev.payload?.stage === 'llm' && ev.payload.page && ev.payload.totalPages) {
        useResumeAiStore.setState({ step: { step: ev.payload.page, total: ev.payload.totalPages } });
      }
    });
  } catch {
    installed = false; // Outside the app window (tests, a browser preview).
  }
}
