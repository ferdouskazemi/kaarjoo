import { createHash } from 'node:crypto';
import type { AtsType, JobPosting, RemoteType } from '@kaarjoo/shared';
import {
  AssistJobAdapter,
  RobotsDisallowedError,
  computeJobHashes,
  defaultPoliteClient,
  htmlToMarkdown,
  leverApiHost,
  loadBundledDirectory,
  type PoliteHttpClient,
} from '@kaarjoo/adapters';

/**
 * One job added by pasting its link (OpenApply's capture idea, 2026-12-02). Greenhouse, Lever and
 * Ashby links are read from the board's public API; any other job page is read from its
 * schema.org JobPosting data. Sites whose robots.txt keeps apps out (LinkedIn, Indeed) are not
 * read: the user is told to paste the employer's own link instead.
 */

export class ImportUrlError extends Error {
  constructor(
    public readonly code: 'IMPORT_BAD_URL' | 'IMPORT_BLOCKED' | 'IMPORT_NOT_A_JOB' | 'IMPORT_UNREACHABLE',
    message: string
  ) {
    super(`${code}: ${message}`);
    this.name = 'ImportUrlError';
  }
}

const TRACKING = /^(utm_\w+|gh_src|lever-source|lever-origin|ref|source|src|trk|fbclid|gclid)$/i;

/** The link without tracking parameters ("utm_source", "gh_src" ...). */
export function cleanJobUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ImportUrlError('IMPORT_BAD_URL', 'not a web address');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ImportUrlError('IMPORT_BAD_URL', 'not a web address');
  for (const key of Array.from(url.searchParams.keys())) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.hash = '';
  return url;
}

export interface AtsJobRef {
  ats: 'greenhouse' | 'lever' | 'ashby';
  slug: string;
  jobId: string;
}

/** The board and posting a Greenhouse, Lever or Ashby link points to. */
export function atsJobRef(url: URL): AtsJobRef | null {
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  if (/(^|\.)greenhouse\.io$/.test(host)) {
    const slug = url.searchParams.get('for') || (parts[0] !== 'embed' ? parts[0] : undefined);
    const jobId = url.searchParams.get('token') || url.searchParams.get('gh_jid') || (parts[1] === 'jobs' ? parts[2] : undefined);
    return slug && jobId && /^\d+$/.test(jobId) ? { ats: 'greenhouse', slug, jobId } : null;
  }
  if (/^jobs(\.eu)?\.lever\.co$/.test(host) && parts.length >= 2) return { ats: 'lever', slug: parts[0], jobId: parts[1] };
  if (host === 'jobs.ashbyhq.com' && parts.length >= 2) return { ats: 'ashby', slug: parts[0], jobId: parts[1] };
  return null;
}

function atsFromHost(host: string): AtsType {
  if (/workable\.com$/.test(host)) return 'workable';
  if (/smartrecruiters\.com$/.test(host)) return 'smartrecruiters';
  if (/recruitee\.com$/.test(host)) return 'recruitee';
  if (/personio\.(de|com)$/.test(host)) return 'personio';
  if (/teamtailor\.com$/.test(host)) return 'teamtailor';
  if (/bamboohr\.com$/.test(host)) return 'bamboohr';
  if (/breezy\.hr$/.test(host)) return 'breezy';
  if (/myworkdayjobs\.com$/.test(host)) return 'workday';
  return 'generic';
}

const decodeHtml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

function boardName(ats: string, slug: string): string | undefined {
  try {
    return loadBundledDirectory().find((b) => b.atsType === ats && b.boardSlug.toLowerCase() === slug.toLowerCase())?.name;
  } catch {
    return undefined;
  }
}
const titleize = (slug: string) => slug.split(/[-_.]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const remoteOf = (text: string, workplace?: string): RemoteType =>
  /remote/i.test(workplace ?? '') || /\bremote\b/i.test(text) ? 'remote' : /hybrid/i.test(workplace ?? '') || /\bhybrid\b/i.test(text) ? 'hybrid' : 'on-site';

function posting(base: Omit<JobPosting, 'contentHash' | 'simHash' | 'requirements' | 'sourceName'> & { requirements?: string[] }): JobPosting {
  const hashes = computeJobHashes({
    url: base.canonicalUrl,
    company: base.company,
    title: base.title,
    location: base.location,
    descriptionMarkdown: base.descriptionMarkdown,
  });
  return {
    ...base,
    requirements: base.requirements ?? [],
    sourceName: 'Added by link',
    contentHash: hashes.urlHash,
    simHash: hashes.simHash,
  };
}

async function getJson<T>(http: PoliteHttpClient, url: string): Promise<{ status: number; body?: T }> {
  const res = await http.fetch(url, { rateLimitPerMinute: 30, maxRetries: 1 });
  if (res.status !== 200) return { status: res.status };
  return { status: 200, body: await res.json<T>() };
}

async function fromAts(ref: AtsJobRef, url: URL, http: PoliteHttpClient): Promise<JobPosting | null> {
  if (ref.ats === 'greenhouse') {
    const s = encodeURIComponent(ref.slug);
    const job = await getJson<{ title?: string; location?: { name?: string }; content?: string; absolute_url?: string; first_published?: string }>(
      http,
      `https://boards-api.greenhouse.io/v1/boards/${s}/jobs/${ref.jobId}`
    );
    if (!job.body?.title) return null;
    const board = await getJson<{ name?: string }>(http, `https://boards-api.greenhouse.io/v1/boards/${s}`).catch(() => ({ status: 0 }) as { status: number; body?: { name?: string } });
    const description = htmlToMarkdown(decodeHtml(job.body.content ?? ''));
    const link = job.body.absolute_url || url.toString();
    return posting({
      id: `gh_${ref.slug}_${ref.jobId}`,
      sourceId: 'greenhouse',
      canonicalUrl: link,
      applyUrl: link,
      title: job.body.title,
      company: board.body?.name || boardName('greenhouse', ref.slug) || titleize(ref.slug),
      location: job.body.location?.name,
      remoteType: remoteOf(`${job.body.location?.name ?? ''} ${job.body.title}`),
      descriptionMarkdown: description,
      postedAt: job.body.first_published,
      atsType: 'greenhouse',
    });
  }
  if (ref.ats === 'lever') {
    const host = leverApiHost(url.toString(), ref.slug);
    const job = await getJson<{
      text?: string;
      categories?: { location?: string; commitment?: string };
      description?: string;
      lists?: Array<{ text: string; content: string }>;
      additional?: string;
      hostedUrl?: string;
      applyUrl?: string;
      createdAt?: number;
      workplaceType?: string;
    }>(http, `https://${host}/v0/postings/${encodeURIComponent(ref.slug)}/${encodeURIComponent(ref.jobId)}`);
    if (!job.body?.text) return null;
    const html = `${job.body.description ?? ''}${(job.body.lists ?? []).map((l) => `<h3>${l.text}</h3><ul>${l.content}</ul>`).join('')}${job.body.additional ?? ''}`;
    return posting({
      id: `lever_${ref.slug}_${ref.jobId}`,
      sourceId: 'lever',
      canonicalUrl: job.body.hostedUrl || url.toString(),
      applyUrl: job.body.hostedUrl || url.toString(),
      title: job.body.text,
      company: boardName('lever', ref.slug) || titleize(ref.slug),
      location: job.body.categories?.location,
      remoteType: remoteOf(job.body.categories?.location ?? '', job.body.workplaceType),
      descriptionMarkdown: htmlToMarkdown(html),
      postedAt: job.body.createdAt ? new Date(job.body.createdAt).toISOString() : undefined,
      atsType: 'lever',
    });
  }
  const board = await getJson<{ jobs?: Array<{ id?: string; title?: string; location?: string; descriptionHtml?: string; jobUrl?: string; publishedAt?: string; isRemote?: boolean }> }>(
    http,
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(ref.slug)}`
  );
  const job = board.body?.jobs?.find((j) => j.id === ref.jobId);
  if (!job?.title) return null;
  return posting({
    id: `ashby_${ref.slug}_${ref.jobId}`,
    sourceId: 'ashby',
    canonicalUrl: job.jobUrl || url.toString(),
    applyUrl: job.jobUrl || url.toString(),
    title: job.title,
    company: boardName('ashby', ref.slug) || titleize(ref.slug),
    location: job.location,
    remoteType: job.isRemote ? 'remote' : remoteOf(job.location ?? ''),
    descriptionMarkdown: htmlToMarkdown(job.descriptionHtml ?? ''),
    postedAt: job.publishedAt,
    atsType: 'ashby',
  });
}

export async function importJobFromUrl(rawUrl: string, http: PoliteHttpClient = defaultPoliteClient): Promise<JobPosting> {
  const url = cleanJobUrl(rawUrl);
  try {
    const ref = atsJobRef(url);
    if (ref) {
      const fromApi = await fromAts(ref, url, http);
      if (fromApi) return fromApi;
    }
    const page = await http.fetchLimited(url.toString(), { maxBytes: 3_000_000, accept: 'text/html,application/xhtml+xml', timeoutMs: 15_000 });
    if (page.status === 404 || page.status === 410) throw new ImportUrlError('IMPORT_NOT_A_JOB', 'the page is gone');
    if (page.status !== 200) throw new ImportUrlError('IMPORT_UNREACHABLE', `the site answered ${page.status}`);
    const parsed = await new AssistJobAdapter().parseFromHtml(page.body.toString('utf8'), page.url);
    if (!parsed.title || parsed.title === 'Imported Job Opportunity') throw new ImportUrlError('IMPORT_NOT_A_JOB', 'no job posting found on the page');
    const host = new URL(page.url).hostname.toLowerCase();
    const atsType = atsFromHost(host);
    return {
      ...parsed,
      id: `import_${createHash('sha1').update(parsed.canonicalUrl).digest('hex').slice(0, 16)}`,
      sourceId: atsType === 'generic' ? 'import' : atsType,
      sourceName: 'Added by link',
      atsType,
      company: parsed.company && parsed.company !== 'Company' ? parsed.company : titleize(host.replace(/^(www|jobs|careers|apply)\./, '').split('.')[0]),
    };
  } catch (err) {
    if (err instanceof ImportUrlError) throw err;
    if (err instanceof RobotsDisallowedError || /Access forbidden \(403\)/.test(String(err))) {
      throw new ImportUrlError('IMPORT_BLOCKED', 'this site does not allow apps to read its pages');
    }
    throw new ImportUrlError('IMPORT_UNREACHABLE', err instanceof Error ? err.message : String(err));
  }
}
