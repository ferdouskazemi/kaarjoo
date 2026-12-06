import type { AcademicPosting } from './academicPosting.js';

/**
 * Points off an academic posting's match score for the drive from home (owner, 2026-12-05: a
 * part-time pool 342 miles away ranked first and a post 4 miles away fourteenth).
 *
 * - A part-time, adjunct or pool post means the drive for every class: nothing off within an
 *   hour, then a point for every 6 minutes, at most 20.
 * - Any other post (full-time, tenure-track, postdoc) may be worth moving for: nothing off within
 *   90 minutes, then a point for every 30 minutes, at most 6.
 * - An online post loses nothing and a hybrid one half; an unknown home or place, nothing.
 *
 * `minutes` is the one-way drive at the user's usual speed (distanceFromHome).
 */
export function commutePenalty(posting: Pick<AcademicPosting, 'role' | 'modality'>, minutes: number | null | undefined, remote = false): number {
  if (minutes == null || !Number.isFinite(minutes) || minutes <= 0) return 0;
  const { role, modality } = posting;
  // "Adjunct Instructor (Online)" with nothing in the ad about campus: online.
  if (remote || modality === 'online' || (!modality && role.appointments.includes('online'))) return 0;
  const perClass = role.partTime || role.isPool || role.rank === 'adjunct' || role.appointments.includes('adjunct');
  const points = perClass ? Math.min(20, Math.max(0, (minutes - 60) / 6)) : Math.min(6, Math.max(0, (minutes - 90) / 30));
  return Math.round(modality === 'hybrid' ? points / 2 : points);
}
