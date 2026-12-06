import { isBatchApplicable, type ApplyMethod } from '@kaarjoo/shared';

/** Same threshold the Rust discovery pipeline uses (DISCOVERY_MIN_SCORE). */
export const GOOD_MATCH_SCORE = 55;

/** Ids a batch can run on; manual-only jobs are left for the user. */
export function applicableJobIds(jobs: Array<{ id: string; method: ApplyMethod }>): string[] {
  return jobs.filter((j) => isBatchApplicable(j.method)).map((j) => j.id);
}

export interface RoleGroup<T> {
  /** The posting shown and applied to. */
  lead: T;
  /** The same role at the same company in other cities. */
  others: T[];
}

/**
 * Companies often post one role once per city (e.g. "Founding Engineer" in 10 cities). Applying
 * to every copy looks like spam to the employer, so the list shows one row per company + role:
 * the best match (remote first on a tie), with the other cities available on request.
 */
export function groupSameRole<T extends { id: string; title: string; company: string; matchScore?: number; remoteType?: string }>(
  jobs: T[]
): RoleGroup<T>[] {
  const key = (j: T) =>
    `${j.company}|${j.title}`
      .toLowerCase()
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/[^\p{L}\p{N}|]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const byKey = new Map<string, T[]>();
  for (const j of jobs) {
    const k = key(j);
    const list = byKey.get(k);
    if (list) list.push(j);
    else byKey.set(k, [j]);
  }
  const rank = (j: T) => (j.matchScore ?? -1) * 10 + (j.remoteType === 'remote' ? 1 : 0);
  return Array.from(byKey.values()).map((list) => {
    const sorted = [...list].sort((a, b) => rank(b) - rank(a));
    return { lead: sorted[0], others: sorted.slice(1) };
  });
}
