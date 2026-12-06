import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { defaultPoliteClient, loadBundledDirectory, parseLenientJson, type PoliteHttpClient } from '@kaarjoo/adapters';

/**
 * Company logos for the job list (owner request, 2026-12-02: "show company icons in the list so
 * I can tell jobs apart faster").
 *
 * Only hosts the app already talks to for that job are asked: the job's own page (its JobPosting
 * data names the employer's logo on Ashby, Lever, Remote OK and many company sites), the
 * employer's Greenhouse board page, and the employer's own website for its icon. No third-party
 * logo or favicon service is used, so nothing about the user's search leaves for anyone else.
 * Every request goes through the polite client (robots.txt, per-host rate limit, size cap), and
 * the result (or "no logo") is kept on disk, so each company is looked up once.
 */

export interface LogoRequest {
  company: string;
  canonicalUrl?: string | null;
  applyUrl?: string | null;
  atsType?: string | null;
  /** A logo the job board's own feed gave (Himalayas, Remote OK, Remotive). */
  logoUrl?: string | null;
}

export interface LogoResult {
  company: string;
  /** A data: URL of the image, or null when the company has no logo we could find. */
  dataUrl: string | null;
  /** Still being looked up; ask again later. */
  pending?: boolean;
  /** A small icon (under 48 px): show it at its own size rather than stretched. */
  small?: boolean;
}

interface CacheEntry {
  file?: string;
  mime?: string;
  small?: boolean;
  at: number;
  /** A "no logo" answer given while a feed logo was on hand (otherwise a later feed logo is still tried). */
  withFeed?: boolean;
}

interface CacheIndex {
  version: 1;
  entries: Record<string, CacheEntry>;
}

const HIT_TTL_MS = 60 * 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PAGE_MAX_BYTES = 1_500_000;
const IMAGE_MAX_BYTES = 400_000;
const RESOLVE_CONCURRENCY = 6;
/** One batch answers within this time; companies still being looked up come back as pending. */
const BATCH_BUDGET_MS = 20_000;
const MAX_BATCH = 60;

/** Hosts that list many employers: their own icon or website link is never one employer's. */
const PLATFORM_HOST =
  /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|himalayas\.app|remoteok\.com|weworkremotely\.com|workingnomads\.com|jobicy\.com|ycombinator\.com|europa\.eu|remotive\.com|recruitee\.com|personio\.de|personio\.com|teamtailor\.com|bamboohr\.com|breezy\.hr|applytojob\.com|jazzhr\.com|pinpointhq\.com|rippling\.com|join\.com|myworkdayjobs\.com|workday\.com|reliefweb\.int|unjobs\.org|acbar\.org|jobs\.af|linkedin\.com|indeed\.com|glassdoor\.com|google\.com|facebook\.com|twitter\.com|x\.com|instagram\.com|youtube\.com|github\.com|wellfound\.com|angel\.co|crunchbase\.com)$/i;

const LEGAL_SUFFIX = /\b(incorporated|inc|llc|l\.l\.c|ltd|limited|gmbh|corp|corporation|co|plc|sa|s\.a|bv|b\.v|ag|pty|pte|oy|ab|srl|sas)\.?$/i;

/** One key per employer across sources: "Stripe, Inc." and "stripe" share a logo. */
export function companyKey(name: string): string {
  let n = (name || '').toLowerCase().trim();
  for (let i = 0; i < 2; i++) n = n.replace(/[\s,]+$/, '').replace(LEGAL_SUFFIX, '').trim();
  return n.replace(/[^\p{L}\p{N}]+/gu, '');
}

const decodeEntities = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

const unescapeJsonUrl = (s: string) => s.replace(/\\\//g, '/').replace(/\\u002[fF]/g, '/').replace(/\\u0026/g, '&');

function absolute(href: string | undefined | null, base: string): string | undefined {
  if (!href) return undefined;
  try {
    const u = new URL(decodeEntities(href.trim()), base);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

export const isPlatformUrl = (url: string): boolean => {
  try {
    return PLATFORM_HOST.test(new URL(url).hostname);
  } catch {
    return true;
  }
};

function firstString(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(firstString).find(Boolean);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return firstString(o.url ?? o.contentUrl ?? o['@id']);
  }
  return undefined;
}

/** The hiring organization (or the page's own organization) from the page's JSON-LD blocks. */
function organizationsFromJsonLd(html: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const rx = /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(rx)) {
    let data: unknown;
    try {
      data = parseLenientJson(m[1].trim());
    } catch {
      continue;
    }
    const stack: unknown[] = [data];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) {
        stack.push(...node);
        continue;
      }
      const o = node as Record<string, unknown>;
      if (o.hiringOrganization && typeof o.hiringOrganization === 'object') out.unshift(o.hiringOrganization as Record<string, unknown>);
      const type = String(o['@type'] ?? '');
      if (/^(Organization|Corporation|LocalBusiness|NGO)$/i.test(type)) out.push(o);
      if (o['@graph']) stack.push(o['@graph']);
    }
  }
  return out;
}

interface IconLink {
  href: string;
  rel: string;
  size: number;
  svg: boolean;
}

function iconLinks(html: string, base: string): IconLink[] {
  const icons: IconLink[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = /\brel\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase() ?? '';
    if (!/\bicon\b|apple-touch-icon/.test(rel) || /mask-icon/.test(rel)) continue;
    const href = absolute(/\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1], base);
    if (!href) continue;
    const sizes = /\bsizes\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1] ?? '';
    const size = Math.max(0, ...sizes.split(/\s+/).map((s) => parseInt(s, 10) || 0));
    const svg = /\.svg(\?|$)/i.test(href) || /image\/svg/i.test(tag);
    icons.push({ href, rel, size: size || (rel.includes('apple-touch-icon') ? 180 : 0), svg });
  }
  // Big, square icons first: apple-touch-icon (180 px), sized PNGs, then SVG, then the rest.
  return icons.sort((a, b) => b.size + (b.svg ? 100 : 0) - (a.size + (a.svg ? 100 : 0)));
}

/**
 * What a page says about the employer's logo: `logo` is an image named as the employer's logo,
 * `website` its own site, `icons` the page's own icons (only meaningful on the employer's site).
 */
export function findLogoInPage(html: string, pageUrl: string): { logo?: string; website?: string; icons: string[] } {
  let logo: string | undefined;
  let website: string | undefined;
  for (const org of organizationsFromJsonLd(html)) {
    logo ??= absolute(firstString(org.logo) ?? firstString(org.image), pageUrl);
    const site = [firstString(org.sameAs), firstString(org.url)].map((u) => absolute(u, pageUrl)).find((u) => u && !isPlatformUrl(u));
    website ??= site;
  }
  // Ashby keeps the square logo and the website in its page data.
  logo ??= absolute(unescapeJsonUrl(/"logoSquareImageUrl"\s*:\s*"([^"]+)"/.exec(html)?.[1] ?? ''), pageUrl);
  const ashbySite = absolute(unescapeJsonUrl(/"publicWebsite"\s*:\s*"([^"]+)"/.exec(html)?.[1] ?? ''), pageUrl);
  if (!website && ashbySite && !isPlatformUrl(ashbySite)) website = ashbySite;
  // Greenhouse board pages: the logo the employer uploaded.
  logo ??= /https:\/\/[a-z0-9-]+\.cdn\.greenhouse\.io\/external_greenhouse_job_boards\/logos\/[^"'\s)<>]+/i.exec(html)?.[0];
  if (logo) logo = decodeEntities(unescapeJsonUrl(logo));
  // A preview image counts only when it is plainly a logo (We Work Remotely, Lever).
  if (!logo) {
    const og = /<meta[^>]+property\s*=\s*["']og:image["'][^>]*>/i.exec(html)?.[0];
    const content = og ? absolute(/\bcontent\s*=\s*["']([^"']+)["']/i.exec(og)?.[1], pageUrl) : undefined;
    if (content && /logo/i.test(content)) logo = content;
  }
  return { logo, website, icons: iconLinks(html, pageUrl).map((i) => i.href) };
}

/** Greenhouse job URLs carry the board in the path or in ?for=; the board page has the logo. */
export function greenhouseBoardPage(url: string): string | undefined {
  try {
    const u = new URL(url);
    if (!/(^|\.)greenhouse\.io$/i.test(u.hostname)) return undefined;
    const slug =
      u.searchParams.get('for') || /^\/v1\/boards\/([^/]+)/.exec(u.pathname)?.[1] || /^\/(?!embed\b|v1\b)([^/]+)/.exec(u.pathname)?.[1];
    return slug ? `https://job-boards.greenhouse.io/${encodeURIComponent(slug)}` : undefined;
  } catch {
    return undefined;
  }
}

interface SniffedImage {
  mime: string;
  width?: number;
}

/** The image type from its first bytes (never trusting the server's header) and its width when easy to read. */
export function sniffImage(b: Buffer): SniffedImage | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { mime: 'image/png', width: b.length >= 24 ? b.readUInt32BE(16) : undefined };
  if (b[0] === 0xff && b[1] === 0xd8) return { mime: 'image/jpeg' };
  if (b.toString('ascii', 0, 4) === 'GIF8') return { mime: 'image/gif', width: b.readUInt16LE(6) };
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp' };
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) {
    // ICO: the largest image in the directory (a width byte of 0 means 256).
    const count = b.readUInt16LE(4);
    let width = 0;
    for (let i = 0; i < count && 6 + i * 16 < b.length; i++) width = Math.max(width, b[6 + i * 16] || 256);
    return { mime: 'image/x-icon', width };
  }
  const head = b.toString('utf8', 0, Math.min(b.length, 1024)).trimStart().toLowerCase();
  if ((head.startsWith('<svg') || head.startsWith('<?xml')) && b.toString('utf8').toLowerCase().includes('<svg')) return { mime: 'image/svg+xml' };
  return null;
}

export type PageFetcher = Pick<PoliteHttpClient, 'fetchLimited'>;

export class CompanyLogoService {
  private index: CacheIndex | null = null;
  private indexFile: string | null = null;
  private inflight = new Map<string, Promise<void>>();
  private queue: Array<() => void> = [];
  private running = 0;
  private domains: Map<string, string> | null = null;

  constructor(
    private readonly http: PageFetcher = defaultPoliteClient,
    private readonly baseDir: () => string = () => path.join(process.env.KAARJOO_APP_DATA_DIR?.trim() || os.tmpdir(), 'logos'),
    private readonly now: () => number = Date.now
  ) {}

  public async logos(items: LogoRequest[], budgetMs = BATCH_BUDGET_MS): Promise<LogoResult[]> {
    const batch = items.slice(0, MAX_BATCH);
    const byKey = new Map<string, LogoRequest>();
    for (const item of batch) {
      const key = companyKey(item.company);
      if (key && !byKey.has(key)) byKey.set(key, item);
    }
    const waits: Promise<void>[] = [];
    for (const [key, item] of byKey) {
      const entry = this.cached(key);
      // Jobs saved before their board's feed logo was kept had none; a later search brings it.
      if (entry && (entry.file || entry.withFeed || !item.logoUrl)) continue;
      waits.push(this.lookUp(key, item));
    }
    if (waits.length > 0) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([Promise.allSettled(waits), new Promise((r) => (timer = setTimeout(r, budgetMs)))]);
      clearTimeout(timer);
    }
    return batch.map((item) => {
      const key = companyKey(item.company);
      const entry = key ? this.cached(key) : undefined;
      if (!entry || this.inflight.has(key)) return { company: item.company, dataUrl: null, pending: Boolean(key) };
      return { company: item.company, dataUrl: this.dataUrl(entry), small: entry.small || undefined };
    });
  }

  private lookUp(key: string, item: LogoRequest): Promise<void> {
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const p = this.limit(async () => {
      try {
        const found = await this.resolve(item);
        this.store(key, found, Boolean(item.logoUrl));
      } catch {
        this.store(key, null, Boolean(item.logoUrl));
      }
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  private limit(task: () => Promise<void>): Promise<void> {
    return new Promise((resolve) => {
      const run = () => {
        this.running++;
        task().finally(() => {
          this.running--;
          resolve();
          this.queue.shift()?.();
        });
      };
      if (this.running < RESOLVE_CONCURRENCY) run();
      else this.queue.push(run);
    });
  }

  private async resolve(item: LogoRequest): Promise<{ bytes: Buffer; mime: string; small: boolean } | null> {
    const tried = new Set<string>();
    const tryImage = async (url?: string) => {
      if (!url || tried.has(url)) return null;
      tried.add(url);
      try {
        const res = await this.http.fetchLimited(url, { maxBytes: IMAGE_MAX_BYTES, accept: 'image/*', timeoutMs: 8000, rateLimitPerMinute: 60 });
        if (res.status !== 200 || res.truncated || res.body.length < 64) return null;
        const sniffed = sniffImage(res.body);
        if (!sniffed) return null;
        return { bytes: res.body, mime: sniffed.mime, small: typeof sniffed.width === 'number' && sniffed.width > 0 && sniffed.width < 48 };
      } catch {
        return null;
      }
    };
    const readPage = async (url: string) => {
      try {
        const res = await this.http.fetchLimited(url, { maxBytes: PAGE_MAX_BYTES, accept: 'text/html,application/xhtml+xml', timeoutMs: 8000, rateLimitPerMinute: 60 });
        if (res.status !== 200 || !/html|xml/.test(res.contentType || 'text/html')) return null;
        return { html: res.body.toString('utf8'), url: res.url };
      } catch {
        return null;
      }
    };

    const fromFeed = await tryImage(absolute(item.logoUrl, 'https://example.invalid/'));
    if (fromFeed) return fromFeed;

    const pages: string[] = [];
    for (const u of [item.canonicalUrl, item.applyUrl]) {
      const abs = absolute(u, 'https://example.invalid/');
      if (!abs) continue;
      const page = greenhouseBoardPage(abs) ?? abs;
      if (!pages.includes(page)) pages.push(page);
    }
    const websites: string[] = [];
    let ownSiteIcons: string[] = [];
    for (const pageUrl of pages.slice(0, 2)) {
      const page = await readPage(pageUrl);
      if (!page) continue;
      const found = findLogoInPage(page.html, page.url);
      const logo = await tryImage(found.logo);
      if (logo) return logo;
      if (found.website) websites.push(found.website);
      // The page redirected to the employer's own careers site (Stripe's Greenhouse board does).
      if (!isPlatformUrl(page.url) && ownSiteIcons.length === 0) ownSiteIcons = [...found.icons, new URL('/favicon.ico', page.url).toString()];
    }
    for (const icon of ownSiteIcons) {
      const img = await tryImage(icon);
      if (img) return img;
    }

    const domain = this.directoryDomain(item);
    if (domain) websites.push(`https://${domain}/`);
    for (const site of Array.from(new Set(websites)).slice(0, 2)) {
      const page = await readPage(site);
      const origin = page ? page.url : site;
      const found = page ? findLogoInPage(page.html, page.url) : { icons: [] as string[] };
      for (const icon of [...found.icons, new URL('/favicon.ico', origin).toString()]) {
        const img = await tryImage(icon);
        if (img) return img;
      }
    }
    return null;
  }

  /** The employer's website from the bundled company directory (by board, then by name). */
  private directoryDomain(item: LogoRequest): string | undefined {
    if (!this.domains) {
      this.domains = new Map();
      try {
        for (const board of loadBundledDirectory()) {
          const domain = board.domain?.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
          if (!domain || isPlatformUrl(`https://${domain}`)) continue;
          this.domains.set(`${board.atsType}:${board.boardSlug}`.toLowerCase(), domain);
          const key = companyKey(board.name);
          if (key && !this.domains.has(key)) this.domains.set(key, domain);
        }
      } catch {
        // No directory (tests, a broken install): logos still come from the job pages.
      }
    }
    for (const u of [item.canonicalUrl, item.applyUrl]) {
      const slug = u ? /(?:greenhouse\.io\/(?:embed\/job_app\?for=)?|lever\.co\/|ashbyhq\.com\/)([^/?&#]+)/i.exec(u)?.[1] : undefined;
      const ats = u ? /greenhouse|lever|ashby/i.exec(u)?.[0]?.toLowerCase() : undefined;
      const hit = slug && ats ? this.domains.get(`${ats}:${slug}`.toLowerCase()) : undefined;
      if (hit) return hit;
    }
    return this.domains.get(companyKey(item.company));
  }

  // ---- disk cache -------------------------------------------------------------------------

  private load(): CacheIndex {
    const dir = this.baseDir();
    const file = path.join(dir, 'index.json');
    if (this.index && this.indexFile === file) return this.index;
    let parsed: CacheIndex = { version: 1, entries: {} };
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<CacheIndex>;
      if (raw?.version === 1 && raw.entries && typeof raw.entries === 'object') parsed = { version: 1, entries: raw.entries };
    } catch {
      // Missing or unreadable: start empty (logos are looked up again).
    }
    this.index = parsed;
    this.indexFile = file;
    return parsed;
  }

  private cached(key: string): CacheEntry | undefined {
    const entry = this.load().entries[key];
    if (!entry) return undefined;
    const age = this.now() - entry.at;
    if (age > (entry.file ? HIT_TTL_MS : MISS_TTL_MS)) return undefined;
    if (entry.file && !fs.existsSync(path.join(this.baseDir(), entry.file))) return undefined;
    return entry;
  }

  private dataUrl(entry: CacheEntry): string | null {
    if (!entry.file || !entry.mime) return null;
    try {
      return `data:${entry.mime};base64,${fs.readFileSync(path.join(this.baseDir(), entry.file)).toString('base64')}`;
    } catch {
      return null;
    }
  }

  private store(key: string, found: { bytes: Buffer; mime: string; small: boolean } | null, withFeed = false): void {
    const index = this.load();
    const dir = this.baseDir();
    const entry: CacheEntry = { at: this.now(), withFeed: (!found && withFeed) || undefined };
    try {
      fs.mkdirSync(dir, { recursive: true });
      if (found) {
        const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/x-icon': 'ico', 'image/svg+xml': 'svg' }[found.mime] ?? 'img';
        const file = `${createHash('sha1').update(key).digest('hex')}.${ext}`;
        fs.writeFileSync(path.join(dir, file), found.bytes);
        Object.assign(entry, { file, mime: found.mime, small: found.small || undefined });
      }
      index.entries[key] = entry;
      const tmp = path.join(dir, `index.json.${process.pid}.tmp`);
      fs.writeFileSync(tmp, JSON.stringify(index), 'utf-8');
      fs.renameSync(tmp, path.join(dir, 'index.json'));
    } catch {
      // Non-fatal: the logo stays in memory for this session only.
      index.entries[key] = entry;
    }
  }
}

export const defaultCompanyLogoService = new CompanyLogoService();
