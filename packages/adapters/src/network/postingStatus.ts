import type { PoliteHttpClient } from './client.js';
import { leverApiHost } from '../adapters/leverHost.js';

/**
 * Posting dates and "is this posting still open?", read from the employer's own job board.
 * Nothing is guessed: a date that cannot be read is no date, and a posting is only "open" when
 * the board itself lists it.
 */

/**
 * A board's posting date as an ISO-8601 UTC string, or null. Accepts ISO strings, epoch
 * milliseconds, and Workday's relative text ("Posted Today", "Posted 3 Days Ago", "Posted 30+
 * Days Ago" -> 30 days ago, the most recent it can be).
 */
export function normalizePostingDate(value: unknown, now: Date = new Date()): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const relative = /^posted\s+(today|yesterday|(\d+)\+?\s+days?\s+ago)$/i.exec(text);
  if (relative) {
    const days = /today/i.test(relative[1]) ? 0 : /yesterday/i.test(relative[1]) ? 1 : Number(relative[2]);
    return new Date(now.getTime() - days * 86_400_000).toISOString();
  }
  // Plain dates and timestamps only; free text such as "Recently" is not a date.
  if (!/^\d{4}-\d{2}-\d{2}/.test(text) && !/^[A-Za-z]{3},? \d{1,2} [A-Za-z]{3} \d{4}/.test(text)) return null;
  const d = new Date(text);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

export type PostingStatus = 'open' | 'closed' | 'unknown';

export interface PostingRef {
  id: string;
  atsType?: string;
  canonicalUrl?: string;
  applyUrl?: string;
  expiresAt?: string | null;
}

export interface PostingStatusResult {
  status: PostingStatus;
  /** How it was decided, for the log and the skip message. */
  reason: string;
}

const CHECK_TIMEOUT_MS = 12_000;

function idParts(id: string, prefix: string): { slug: string; rawId: string } | null {
  const m = new RegExp(`^${prefix}_(.+)_([^_]+)$`).exec(id);
  return m ? { slug: m[1], rawId: m[2] } : null;
}

/**
 * Asks the employer's board whether a posting is still listed. Greenhouse, Lever and Ashby are
 * checked through their public posting APIs; any other posting only counts as closed when its
 * page is gone (404/410) or its closing date has passed. Network trouble gives "unknown", so a
 * flaky connection never blocks an application.
 */
export async function checkPostingStatus(job: PostingRef, client: PoliteHttpClient, now: Date = new Date()): Promise<PostingStatusResult> {
  if (job.expiresAt) {
    const expiry = Date.parse(job.expiresAt);
    if (Number.isFinite(expiry) && expiry < now.getTime()) return { status: 'closed', reason: 'closing date passed' };
  }
  const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS);
  try {
    const ats = (job.atsType || '').toLowerCase();
    const gh = ats === 'greenhouse' ? idParts(job.id, 'gh') : null;
    if (gh) {
      const res = await client.fetch(
        `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(gh.slug)}/jobs/${encodeURIComponent(gh.rawId)}`,
        { signal, useCache: false, maxRetries: 1 }
      );
      if (res.status === 404 || res.status === 410) return { status: 'closed', reason: 'no longer on the Greenhouse board' };
      if (res.status === 200) {
        const data = await res.json<{ application_deadline?: string | null }>();
        const deadline = data.application_deadline ? Date.parse(data.application_deadline) : NaN;
        if (Number.isFinite(deadline) && deadline < now.getTime()) return { status: 'closed', reason: 'closing date passed' };
        return { status: 'open', reason: 'listed on the Greenhouse board' };
      }
      return { status: 'unknown', reason: `Greenhouse answered ${res.status}` };
    }
    const lever = ats === 'lever' ? idParts(job.id, 'lever') : null;
    if (lever) {
      const res = await client.fetch(
        `https://${leverApiHost(job.canonicalUrl || job.applyUrl, lever.slug)}/v0/postings/${encodeURIComponent(lever.slug)}/${encodeURIComponent(lever.rawId)}?mode=json`,
        { signal, useCache: false, maxRetries: 1 }
      );
      if (res.status === 404 || res.status === 410) return { status: 'closed', reason: 'no longer on the Lever board' };
      if (res.status === 200) return { status: 'open', reason: 'listed on the Lever board' };
      return { status: 'unknown', reason: `Lever answered ${res.status}` };
    }
    const ashby = ats === 'ashby' ? idParts(job.id, 'ashby') : null;
    if (ashby) {
      const res = await client.fetch(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(ashby.slug)}`, {
        signal,
        useCache: false,
        maxRetries: 1,
      });
      if (res.status === 404) return { status: 'closed', reason: 'the Ashby board is gone' };
      if (res.status !== 200) return { status: 'unknown', reason: `Ashby answered ${res.status}` };
      const data = await res.json<{ jobs?: Array<{ id?: string }> }>();
      if (!Array.isArray(data.jobs)) return { status: 'unknown', reason: 'unexpected Ashby answer' };
      return data.jobs.some((j) => j.id === ashby.rawId)
        ? { status: 'open', reason: 'listed on the Ashby board' }
        : { status: 'closed', reason: 'no longer on the Ashby board' };
    }
    const url = job.canonicalUrl || job.applyUrl;
    if (!url || !/^https?:\/\//i.test(url)) return { status: 'unknown', reason: 'no page to check' };
    const res = await client.fetch(url, { signal, useCache: false, maxRetries: 1 });
    if (res.status === 404 || res.status === 410) return { status: 'closed', reason: `the posting page answered ${res.status}` };
    // A page that loads may still say "position filled"; that is not proof either way.
    return { status: 'unknown', reason: `the posting page answered ${res.status}` };
  } catch (err) {
    return { status: 'unknown', reason: err instanceof Error ? err.message : String(err) };
  }
}
