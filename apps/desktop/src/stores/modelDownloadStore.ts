import { create } from 'zustand';
import { commands, type ModelDownloadProgressDto } from '../bindings.js';

export type DownloadPhase = 'idle' | 'starting' | 'downloading' | 'verifying' | 'completed' | 'paused' | 'error';

interface ModelDownloadState {
  progress: Record<string, ModelDownloadProgressDto>;
  starting: Record<string, boolean>;
  /** Bumped when a download completes so views can refresh the installed list. */
  completedTick: number;
  /** Subscribes once to engine progress events and picks up downloads already running. */
  ensureListening: () => Promise<void>;
  start: (modelId: string) => Promise<string | null>;
  pause: (modelId: string) => Promise<string | null>;
}

let listening = false;

export const useModelDownloadStore = create<ModelDownloadState>((set, get) => ({
  progress: {},
  starting: {},
  completedTick: 0,

  ensureListening: async () => {
    if (listening) return;
    listening = true;
    try {
      const { listen } = await import('@tauri-apps/api/event');
      await listen<ModelDownloadProgressDto>('engine:models:downloadProgress', (ev) => {
        const p = ev.payload;
        set((s) => ({
          progress: { ...s.progress, [p.modelId]: p },
          starting: { ...s.starting, [p.modelId]: false },
          completedTick: p.status === 'completed' ? s.completedTick + 1 : s.completedTick,
        }));
      });
    } catch {
      listening = false; // Browser preview without Tauri: nothing to listen to.
    }
    const active = await commands.modelsActiveDownloads().catch(() => null);
    if (active && active.status === 'ok') {
      set((s) => ({
        progress: { ...s.progress, ...Object.fromEntries(active.data.map((p) => [p.modelId, p])) },
      }));
    }
  },

  start: async (modelId) => {
    await get().ensureListening();
    set((s) => ({ starting: { ...s.starting, [modelId]: true } }));
    const res = await commands.modelsDownload(modelId);
    if (res.status === 'error') {
      set((s) => ({ starting: { ...s.starting, [modelId]: false } }));
      return res.error;
    }
    return null;
  },

  pause: async (modelId) => {
    const res = await commands.modelsDownloadCancel(modelId);
    return res.status === 'error' ? res.error : null;
  },
}));

/** What a model row should show, combining live events with the saved partial size. */
export function downloadPhase(
  progress: ModelDownloadProgressDto | undefined,
  opts: { installed: boolean; starting: boolean; partialBytes: number }
): DownloadPhase {
  if (opts.installed) return 'completed';
  if (opts.starting && (!progress || progress.status === 'paused' || progress.status === 'error')) return 'starting';
  if (progress) {
    switch (progress.status) {
      case 'downloading':
        return 'downloading';
      case 'verifying':
        return 'verifying';
      case 'completed':
        return 'completed';
      case 'error':
        return 'error';
      case 'paused':
        return 'paused';
    }
  }
  return opts.partialBytes > 0 ? 'paused' : 'idle';
}

export function formatBytes(bytes: number, lang: string): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit >= 3 ? 2 : unit === 2 ? 1 : 0;
  return `${new Intl.NumberFormat(lang.startsWith('fa') ? 'fa-IR' : 'en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value)} ${units[unit]}`;
}

/** "about 3 min", "about 1 h 20 min"; null when unknown. */
export function formatEta(seconds: number | null | undefined, t: (k: string, o?: Record<string, unknown>) => string): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds < 60) return t('settings.download.etaSeconds', { n: Math.max(1, Math.round(seconds)) });
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t('settings.download.etaMinutes', { n: minutes });
  return t('settings.download.etaHours', { h: Math.floor(minutes / 60), m: minutes % 60 });
}
