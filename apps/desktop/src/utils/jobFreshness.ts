/**
 * "New" jobs: the ones the latest search found for the first time. Kaarjoo stores when it first
 * saw each job (SQLite "YYYY-MM-DD HH:MM:SS", UTC); the latest search's finds are those first
 * seen within a short window before the newest first-seen time. When every job came from one
 * search there is nothing to compare against, so nothing is marked new.
 */

const WINDOW_MS = 30 * 60 * 1000;

export function parseFirstSeen(value?: string | null): number | null {
  if (!value) return null;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(value) ? `${value.replace(' ', 'T')}Z` : value;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/** The first-seen time from which a job counts as new, or null when nothing is new. */
export function newJobsCutoff(firstSeens: Array<string | null | undefined>): number | null {
  const times = firstSeens.map(parseFirstSeen).filter((t): t is number => t !== null);
  if (times.length === 0) return null;
  const newest = Math.max(...times);
  const cutoff = newest - WINDOW_MS;
  return times.some((t) => t < cutoff) ? cutoff : null;
}

export function isNewJob(firstSeen: string | null | undefined, cutoff: number | null): boolean {
  if (cutoff === null) return false;
  const t = parseFirstSeen(firstSeen);
  return t !== null && t >= cutoff;
}
