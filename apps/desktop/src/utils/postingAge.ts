/**
 * Posting age, from the date the employer's board gives. A posting without a date is never
 * treated as new: it is left out of "posted within" filters and sorted last.
 */

/** Older than this, a posting is labelled "Old posting" (it may already be filled). */
export const OLD_POSTING_DAYS = 60;

export type PostedWithin = 'any' | '7' | '30' | '90';

const DAY_MS = 86_400_000;

export function postingAgeDays(postedAt: string | undefined | null, now: number = Date.now()): number | null {
  if (!postedAt) return null;
  const t = Date.parse(postedAt);
  return Number.isFinite(t) ? Math.max(0, (now - t) / DAY_MS) : null;
}

export function isPostedWithin(postedAt: string | undefined | null, within: PostedWithin, now: number = Date.now()): boolean {
  if (within === 'any') return true;
  const age = postingAgeDays(postedAt, now);
  return age !== null && age <= Number(within);
}

export function isOldPosting(postedAt: string | undefined | null, now: number = Date.now()): boolean {
  const age = postingAgeDays(postedAt, now);
  return age !== null && age > OLD_POSTING_DAYS;
}

/** Newest first; postings without a date go last, in their original order. */
export function compareNewestFirst(a: string | undefined | null, b: string | undefined | null): number {
  const ta = a ? Date.parse(a) : NaN;
  const tb = b ? Date.parse(b) : NaN;
  const va = Number.isFinite(ta) ? ta : -Infinity;
  const vb = Number.isFinite(tb) ? tb : -Infinity;
  return vb === va ? 0 : vb > va ? 1 : -1;
}
