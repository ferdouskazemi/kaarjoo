/**
 * Soft interface sounds (owner, 2026-12-06): a short pleasant chime when a résumé or documents
 * are read, quiet ticks while the search counters count, a very quiet sonar ping while the scan
 * runs, and a chime when a job is marked applied. Every sound is made here with the Web Audio
 * API: no audio files, nothing downloaded. Low volume; "Sounds" in Settings turns them off.
 */

const STORAGE_KEY = 'kaarjoo.sounds.v1';
/** Overall loudness (0-1): the sounds stay in the background. */
const MASTER_GAIN = 0.22;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let lastTick = 0;

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** The choice for this session when the device storage cannot be used. */
let sessionChoice: 'on' | 'off' | null = null;

export function soundsEnabled(): boolean {
  const saved = storage()?.getItem(STORAGE_KEY) ?? sessionChoice;
  return saved !== 'off';
}

export function setSoundsEnabled(on: boolean): void {
  sessionChoice = on ? 'on' : 'off';
  storage()?.setItem(STORAGE_KEY, sessionChoice);
  if (!on) stopScanSound();
}

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!soundsEnabled()) return null;
  const Ctor = typeof window !== 'undefined' ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
  if (!Ctor) return null;
  try {
    if (!ctx) {
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = MASTER_GAIN;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return master ? { ctx, out: master } : null;
  } catch {
    return null;
  }
}

/**
 * The browser lets sound start only after the person has clicked or typed once: the first
 * pointer or key press wakes the audio, so a sound after a long task (a search) still plays.
 */
export function unlockSoundOnFirstGesture(): void {
  if (typeof window === 'undefined') return;
  const wake = () => {
    audio();
    window.removeEventListener('pointerdown', wake);
    window.removeEventListener('keydown', wake);
  };
  window.addEventListener('pointerdown', wake, { once: true });
  window.addEventListener('keydown', wake, { once: true });
}

/** One soft bell-like note: a sine with a quiet overtone, fast attack, long gentle decay. */
function bell(freq: number, at: number, length: number, gain: number): void {
  const a = audio();
  if (!a) return;
  const t0 = a.ctx.currentTime + at;
  for (const [mult, level] of [
    [1, 1],
    [2, 0.18],
    [3, 0.05],
  ] as const) {
    const osc = a.ctx.createOscillator();
    const env = a.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * mult, t0);
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain * level, t0 + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + length / mult);
    osc.connect(env).connect(a.out);
    osc.start(t0);
    osc.stop(t0 + length / mult + 0.05);
  }
}

/** Upload read: a rising major arpeggio that rings out (about 2 s). */
export function playUploadSuccess(): void {
  bell(523.25, 0, 1.6, 0.5); // C5
  bell(659.25, 0.12, 1.6, 0.42); // E5
  bell(783.99, 0.24, 1.9, 0.38); // G5
  bell(1046.5, 0.38, 2.0, 0.22); // C6
}

/** A job marked applied: two bright notes, like a small "done" (about 1.5 s). */
export function playApplied(): void {
  bell(880, 0, 1.2, 0.42); // A5
  bell(1318.5, 0.14, 1.5, 0.34); // E6
}

/** One quiet tick of a counter; ticks closer than 70 ms apart are merged into one. */
export function playTick(): void {
  const a = audio();
  if (!a) return;
  const now = a.ctx.currentTime;
  if (now - lastTick < 0.07) return;
  lastTick = now;
  const osc = a.ctx.createOscillator();
  const env = a.ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(1650, now);
  env.gain.setValueAtTime(0.0001, now);
  env.gain.exponentialRampToValueAtTime(0.09, now + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
  osc.connect(env).connect(a.out);
  osc.start(now);
  osc.stop(now + 0.05);
}

let scanTimer: ReturnType<typeof setInterval> | null = null;

/** A very quiet sonar ping: a low note that slides down and fades, with a softer echo. */
function sonarPing(): void {
  const a = audio();
  if (!a) return;
  const t0 = a.ctx.currentTime;
  for (const [delay, level] of [
    [0, 0.07],
    [0.32, 0.025],
  ] as const) {
    const osc = a.ctx.createOscillator();
    const filter = a.ctx.createBiquadFilter();
    const env = a.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, t0 + delay);
    osc.frequency.exponentialRampToValueAtTime(520, t0 + delay + 0.9);
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    env.gain.setValueAtTime(0.0001, t0 + delay);
    env.gain.exponentialRampToValueAtTime(level, t0 + delay + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + 1.1);
    osc.connect(filter).connect(env).connect(a.out);
    osc.start(t0 + delay);
    osc.stop(t0 + delay + 1.2);
  }
}

/** The scan's sound while a search asks its sources: a very quiet ping every few seconds. */
export function startScanSound(periodMs = 2800): void {
  if (scanTimer || !soundsEnabled()) return;
  sonarPing();
  scanTimer = setInterval(sonarPing, periodMs);
}

export function stopScanSound(): void {
  if (scanTimer) clearInterval(scanTimer);
  scanTimer = null;
}

/** Statuses that show a job as applied (the tracker's "Applied" column). */
export const APPLIED_STATUSES = new Set(['applied', 'submitted', 'submitted_verified', 'submitted_unverified']);

/**
 * Whether an application became applied since the last list (`before`: id -> status). The first
 * list (`before` null) only sets the baseline, so opening the app plays nothing.
 */
export function becameApplied(before: ReadonlyMap<string, string> | null, now: ReadonlyArray<{ id: string; status: string }>): boolean {
  if (!before) return false;
  return now.some((a) => APPLIED_STATUSES.has(a.status) && !APPLIED_STATUSES.has(before.get(a.id) ?? ''));
}
