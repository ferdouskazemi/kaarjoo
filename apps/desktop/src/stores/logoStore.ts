import { create } from 'zustand';
import { commands, type CompanyLogoRequestDto } from '../bindings.js';

/**
 * Company logos for the job list, fetched in small batches for the rows on screen. The engine
 * finds each logo on the job's own pages or the employer's site and keeps it on disk; this
 * store only remembers the answers for the session. A company the engine is still looking up
 * comes back "pending" and is asked for again a little later.
 */

export interface CompanyLogo {
  dataUrl: string;
  /** A small icon: drawn at its own size instead of stretched and blurry. */
  small: boolean;
}

export interface LogoJob {
  company: string;
  canonicalUrl?: string | null;
  applyUrl?: string | null;
  atsType?: string | null;
  companyLogoUrl?: string | null;
}

const BATCH_SIZE = 12;
const PARALLEL_BATCHES = 2;
const RETRY_PENDING_MS = 15_000;
const MAX_ATTEMPTS = 6;

export const logoKey = (company: string) => company.trim().toLowerCase();

interface LogoState {
  /** null: looked up, no logo. Missing: not asked yet or still being looked up. */
  logos: Record<string, CompanyLogo | null>;
  request: (jobs: LogoJob[]) => void;
}

const inFlight = new Set<string>();
const attempts = new Map<string, number>();
const waiting: CompanyLogoRequestDto[][] = [];
let running = 0;

export const useLogoStore = create<LogoState>((set, get) => {
  const pump = () => {
    while (running < PARALLEL_BATCHES && waiting.length > 0) {
      const batch = waiting.shift()!;
      running++;
      void runBatch(batch).finally(() => {
        running--;
        pump();
      });
    }
  };

  const runBatch = async (batch: CompanyLogoRequestDto[]) => {
    const retry: CompanyLogoRequestDto[] = [];
    const found: Record<string, CompanyLogo | null> = {};
    try {
      const res = await commands.jobsCompanyLogos(batch);
      if (res.status === 'error') throw new Error(res.error);
      const byKey = new Map(res.data.map((l) => [logoKey(l.company), l]));
      for (const item of batch) {
        const key = logoKey(item.company);
        const logo = byKey.get(key);
        if (!logo || logo.pending) {
          if ((attempts.get(key) ?? 0) < MAX_ATTEMPTS) retry.push(item);
          else found[key] = null;
        } else {
          found[key] = logo.dataUrl ? { dataUrl: logo.dataUrl, small: Boolean(logo.small) } : null;
        }
      }
    } catch {
      // Engine not ready or offline: initials stay; a later list render asks again.
      for (const item of batch) {
        const key = logoKey(item.company);
        if ((attempts.get(key) ?? 0) >= MAX_ATTEMPTS) found[key] = null;
      }
    } finally {
      for (const item of batch) inFlight.delete(logoKey(item.company));
    }
    if (Object.keys(found).length > 0) set((s) => ({ logos: { ...s.logos, ...found } }));
    if (retry.length > 0) setTimeout(() => get().request(retry.map(fromRequest)), RETRY_PENDING_MS);
  };

  return {
    logos: {},
    request: (jobs) => {
      const known = get().logos;
      const fresh: CompanyLogoRequestDto[] = [];
      const seen = new Set<string>();
      for (const job of jobs) {
        const key = logoKey(job.company || '');
        if (!key || seen.has(key) || key in known || inFlight.has(key)) continue;
        seen.add(key);
        inFlight.add(key);
        attempts.set(key, (attempts.get(key) ?? 0) + 1);
        fresh.push({
          company: job.company,
          canonicalUrl: job.canonicalUrl ?? null,
          applyUrl: job.applyUrl ?? null,
          atsType: job.atsType ?? null,
          logoUrl: job.companyLogoUrl ?? null,
        });
      }
      for (let i = 0; i < fresh.length; i += BATCH_SIZE) waiting.push(fresh.slice(i, i + BATCH_SIZE));
      pump();
    },
  };
});

const fromRequest = (r: CompanyLogoRequestDto): LogoJob => ({
  company: r.company,
  canonicalUrl: r.canonicalUrl,
  applyUrl: r.applyUrl,
  atsType: r.atsType,
  companyLogoUrl: r.logoUrl,
});

/** For tests: forget every answer and pending request. */
export function resetLogoStore(): void {
  inFlight.clear();
  attempts.clear();
  waiting.length = 0;
  running = 0;
  useLogoStore.setState({ logos: {} });
}
