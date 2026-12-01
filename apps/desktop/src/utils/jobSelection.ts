import { isBatchApplicable, type ApplyMethod } from '@kaarjoo/shared';

/** Same threshold the Rust discovery pipeline uses (DISCOVERY_MIN_SCORE). */
export const GOOD_MATCH_SCORE = 55;

/** Ids a batch can run on; manual-only jobs are left for the user. */
export function applicableJobIds(jobs: Array<{ id: string; method: ApplyMethod }>): string[] {
  return jobs.filter((j) => isBatchApplicable(j.method)).map((j) => j.id);
}
