import type { AdapterMode, JobPosting, JobStub, SearchQuery } from '@kaarjoo/shared';
import type { PoliteHttpClient } from './network/client.js';

export interface AdapterLogger {
  info: (msg: string, ...args: unknown[]) => void;
  warn: (msg: string, ...args: unknown[]) => void;
  error: (msg: string, ...args: unknown[]) => void;
}

export interface AdapterContext {
  httpClient: PoliteHttpClient;
  companySlug?: string;
  /** How many openings the board had when the directory was built (a size hint). */
  expectedJobs?: number;
  abortSignal?: AbortSignal;
  logger?: AdapterLogger;
}

export interface SourceAdapter {
  id: string;
  name: string;
  homepage: string;
  mode: AdapterMode;
  termsReviewed: {
    date: string;
    notes: string;
  };
  rateLimit: {
    requestsPerMinute: number;
    concurrency: number;
  };
  needsBrowser: boolean;
  applyAdapter?: string;
  /**
   * How long one search may take, when the default (25 s) is too short: a source that must read
   * several pages one after another at its polite rate (2026-12-05: CSU took 9 s per page).
   */
  searchTimeoutMs?: number;
  /** Colleges or employers the source lists directly, when it is a fixed set (UC Recruit: its 10 campuses). */
  institutions?: number;

  search(query: SearchQuery, ctx: AdapterContext): AsyncIterable<JobStub>;
  fetchDetail(stub: JobStub, ctx: AdapterContext): Promise<JobPosting>;
}
