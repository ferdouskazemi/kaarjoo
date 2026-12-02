import { matchesSearchTitleAndLocation, type JobPosting, type JobStub, type RemoteType, type SearchQuery } from '@kaarjoo/shared';
import { computeJobHashes } from '../dedup/index.js';
import { htmlToMarkdown } from '../extractors/markdown.js';
import type { AdapterContext, SourceAdapter } from '../types.js';
import { remoteSearchKeywords } from './remoteQuery.js';

/**
 * Hacker News "Ask HN: Who is hiring?" threads, through the public HN Search API by Algolia
 * (https://hn.algolia.com/api, keyless). Each top-level comment is one employer's post, usually
 * "Company | Role | Location | REMOTE | Salary" on its first line. Posts that do not follow that
 * shape (or that are candidates looking for work) are skipped rather than guessed.
 */

interface HnHit {
  objectID: string;
  title?: string;
  created_at?: string;
  comment_text?: string;
  parent_id?: number;
  story_id?: number;
}

const API = 'https://hn.algolia.com/api/v1';
const MAX_TERMS = 3;
/** The current and the previous month's thread. */
const MAX_THREADS = 2;
const THREAD_CACHE_MS = 6 * 60 * 60 * 1000;
let threadCache: { at: number; ids: string[] } | null = null;

export function clearHackerNewsCache(): void {
  threadCache = null;
}

const ROLE = /\b(engineers?|developers?|designers?|managers?|scientists?|analysts?|architects?|leads?|sre|devops|front[- ]?end|back[- ]?end|full[- ]?stack|programmers?|researchers?|recruiters?|marketers?|writers?|consultants?|specialists?|administrators?|ux|ui|qa|cto|vp)\b/i;
const NOT_LOCATION = /(\$|€|£|\b\d+\s*k\b|salar(y|ies)|equity|compensation|\bcomp\b|full[- ]?time|part[- ]?time|contract|intern|visa|https?:\/\/|www\.|@)/i;

const decode = (s: string) =>
  s
    .replace(/&#x2F;/gi, '/')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');

export interface HnJobPost {
  company: string;
  title: string;
  location: string;
  remoteType: RemoteType;
  applyUrl?: string;
}

/** Reads one "Who is hiring" comment; null when it is not an employer's post in the usual shape. */
export function parseHnJobPost(html: string): HnJobPost | null {
  const firstPara = decode(html.split(/<p>/i)[0] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!firstPara.includes('|')) return null;
  // Candidates' posts ("Location: … Remote: … Willing to relocate: …") are not jobs.
  if (/^(location|remote|willing to relocate|résumé|resume|technologies)\s*:/i.test(firstPara)) return null;
  const segs = firstPara.split('|').map((s) => s.trim()).filter(Boolean);
  if (segs.length < 2) return null;
  const company = segs[0].replace(/\(.*?\)/g, '').replace(/https?:\/\/\S+/g, '').trim();
  if (!company || company.length > 80 || (ROLE.test(company) && segs.slice(1).every((s) => !ROLE.test(s)))) return null;
  const titleIdx = segs.findIndex((s, i) => i > 0 && ROLE.test(s) && !NOT_LOCATION.test(s.replace(/\b(full[- ]?time|part[- ]?time|contract)\b/gi, '')));
  if (titleIdx < 0) return null;
  const title = segs[titleIdx].slice(0, 140);
  const location = segs
    .filter((s, i) => i > 0 && i !== titleIdx && !ROLE.test(s) && !NOT_LOCATION.test(s) && s.length <= 60)
    .join(', ')
    .slice(0, 120);
  const remoteType: RemoteType = /\bno remote\b|\bnot remote\b/i.test(firstPara)
    ? 'on-site'
    : /\bremote\b/i.test(firstPara)
      ? 'remote'
      : /\bhybrid\b/i.test(firstPara)
        ? 'hybrid'
        : 'on-site';
  let applyUrl: string | undefined;
  for (const m of html.matchAll(/href="([^"]+)"/gi)) {
    const href = decode(m[1]);
    try {
      const u = new URL(href);
      if (!/^https?:$/.test(u.protocol) || /(^|\.)ycombinator\.com$/i.test(u.hostname)) continue;
      applyUrl = u.toString();
      break;
    } catch {
      continue;
    }
  }
  return { company, title, location: location || (remoteType === 'remote' ? 'Remote' : ''), remoteType, applyUrl };
}

export class HackerNewsAdapter implements SourceAdapter {
  public readonly id = 'hackernews';
  public readonly name = 'Hacker News: Who is hiring';
  public readonly homepage = 'https://news.ycombinator.com';
  public readonly mode = 'link-only';
  public readonly termsReviewed = {
    date: '2026-12-02',
    notes:
      'HN Search API by Algolia (https://hn.algolia.com/api), public and keyless; hn.algolia.com has no robots.txt ' +
      'rules. Only the monthly "Ask HN: Who is hiring?" threads posted by the whoishiring account are read, searched ' +
      'server-side by the query terms. Each post links back to its Hacker News comment.',
  };
  public readonly rateLimit = {
    // The HN Search API allows 10,000 requests an hour per IP; one search makes at most 7.
    requestsPerMinute: 60,
    concurrency: 1,
  };
  public readonly needsBrowser = false;

  private async threads(ctx: AdapterContext): Promise<string[]> {
    if (threadCache && Date.now() - threadCache.at < THREAD_CACHE_MS) return threadCache.ids;
    const res = await ctx.httpClient.fetch(`${API}/search_by_date?tags=story,author_whoishiring&hitsPerPage=8`, {
      rateLimitPerMinute: this.rateLimit.requestsPerMinute,
      concurrency: this.rateLimit.concurrency,
      signal: ctx.abortSignal,
    });
    const data = await res.json<{ hits?: HnHit[] }>();
    const ids = (data.hits ?? [])
      .filter((h) => /^ask hn: who is hiring\?/i.test(h.title ?? ''))
      .slice(0, MAX_THREADS)
      .map((h) => h.objectID);
    threadCache = { at: Date.now(), ids };
    return ids;
  }

  public async *search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub> {
    const limit = query.limit ?? 50;
    let threads: string[];
    try {
      threads = await this.threads(ctx);
    } catch (err) {
      ctx.logger?.error('HackerNewsAdapter: could not list the hiring threads:', err);
      return;
    }
    const terms = remoteSearchKeywords(query, MAX_TERMS);
    if (threads.length === 0 || terms.length === 0) return;
    const seen = new Set<string>();
    let count = 0;
    for (const term of terms) {
      for (const thread of threads) {
        if (count >= limit || ctx.abortSignal?.aborted) return;
        let hits: HnHit[] = [];
        try {
          const res = await ctx.httpClient.fetch(
            `${API}/search?tags=comment,story_${thread}&query=${encodeURIComponent(term)}&hitsPerPage=60`,
            { rateLimitPerMinute: this.rateLimit.requestsPerMinute, concurrency: this.rateLimit.concurrency, signal: ctx.abortSignal }
          );
          hits = (await res.json<{ hits?: HnHit[] }>()).hits ?? [];
        } catch (err) {
          ctx.logger?.error('HackerNewsAdapter search error:', err);
          continue;
        }
        for (const hit of hits) {
          if (count >= limit) break;
          // Top-level comments only: replies are questions and answers, not posts.
          if (seen.has(hit.objectID) || !hit.comment_text || (hit.parent_id && hit.story_id && hit.parent_id !== hit.story_id)) continue;
          seen.add(hit.objectID);
          const post = parseHnJobPost(hit.comment_text);
          if (!post) continue;
          // "Engineering Manager, Senior Backend, Senior Frontend": keep the role that was asked for.
          const roles = post.title.split(/\s*[,;/]\s*|\s+&\s+|\s+and\s+/).filter((r) => r.length >= 6);
          const role = roles.find((r) => matchesSearchTitleAndLocation(query, r, post.location, post.remoteType));
          if (!role && !matchesSearchTitleAndLocation(query, post.title, post.location, post.remoteType)) continue;
          if (role) post.title = role;
          if (query.remoteOnly && post.remoteType !== 'remote') continue;
          const itemUrl = `https://news.ycombinator.com/item?id=${hit.objectID}`;
          count++;
          yield {
            id: `hn_${hit.objectID}`,
            sourceId: this.id,
            url: itemUrl,
            title: post.title,
            company: post.company,
            location: post.location || undefined,
            remoteType: post.remoteType,
            postedAt: hit.created_at,
            atsType: 'hackernews',
            extra: {
              rawId: hit.objectID,
              cachedDescription: hit.comment_text,
              employerApplyUrl: post.applyUrl,
            },
          };
        }
      }
    }
  }

  public async fetchDetail(stub: JobStub): Promise<JobPosting> {
    const cached = stub.extra?.cachedDescription as string | undefined;
    const descriptionMarkdown = cached ? htmlToMarkdown(decode(cached)) : stub.title;
    const hashes = computeJobHashes({ url: stub.url, company: stub.company, title: stub.title, location: stub.location, descriptionMarkdown });
    return {
      id: stub.id,
      sourceId: this.id,
      sourceName: this.name,
      canonicalUrl: hashes.canonicalUrl,
      applyUrl: (stub.extra?.employerApplyUrl as string | undefined) || stub.url,
      title: stub.title,
      company: stub.company,
      location: stub.location,
      remoteType: stub.remoteType ?? 'on-site',
      descriptionMarkdown,
      requirements: [],
      postedAt: stub.postedAt,
      atsType: 'hackernews',
      contentHash: hashes.urlHash,
      simHash: hashes.simHash,
    };
  }
}
