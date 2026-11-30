/**
 * How Kaarjoo can apply to a job, shown as a badge in the Jobs list and used to decide what
 * a batch run will attempt. Based on which form fillers exist in packages/ats and on the
 * per-source fillability audit (eval/scripts/audit-fillability.ts).
 */
export type ApplyMethod =
  /** A dedicated filler exists for this application form (Greenhouse, Lever, Ashby, Workable). */
  | 'auto'
  /** A real application form, filled by the generic filler; may need the user's help. */
  | 'best_effort'
  /** An aggregator listing; the engine follows its Apply link to the employer's form. */
  | 'company_site'
  /** Requires an account, email or assist-only site; the user applies themselves. */
  | 'manual';

export interface ApplyMethodInput {
  atsType?: string | null;
  sourceId?: string | null;
  applyUrl?: string | null;
}

const DEDICATED_FILLER_HOSTS = [
  /(^|\.)greenhouse\.io$/,
  /(^|\.)grnh\.se$/,
  /(^|\.)lever\.co$/,
  /(^|\.)ashbyhq\.com$/,
  /(^|\.)workable\.com$/,
];
const DEDICATED_FILLER_ATS = new Set(['greenhouse', 'lever', 'ashby', 'workable']);

const AGGREGATOR_SOURCES = new Set([
  'himalayas',
  'remoteok',
  'remotive',
  'workingnomads',
  'weworkremotely',
  'reliefweb',
  'unjobs',
  'acbar',
  'jobsaf',
]);

/** Sources where automation is not allowed or needs the user's own account. */
const MANUAL_SOURCES = new Set(['workday', 'linkedin', 'indeed', 'assist']);
const MANUAL_HOSTS = [/(^|\.)linkedin\.com$/, /(^|\.)indeed\.[a-z.]+$/, /(^|\.)myworkdayjobs\.com$/, /(^|\.)workday\.com$/];

function hostOf(url?: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function classifyApplyMethod(job: ApplyMethodInput): ApplyMethod {
  const ats = (job.atsType || '').toLowerCase();
  const source = (job.sourceId || '').toLowerCase();
  const url = (job.applyUrl || '').trim();
  const host = hostOf(url);

  if (/^mailto:/i.test(url)) return 'manual';
  if (MANUAL_SOURCES.has(ats) || MANUAL_SOURCES.has(source)) return 'manual';
  if (host && MANUAL_HOSTS.some((rx) => rx.test(host))) return 'manual';

  if (host && DEDICATED_FILLER_HOSTS.some((rx) => rx.test(host))) return 'auto';
  if (AGGREGATOR_SOURCES.has(ats) || AGGREGATOR_SOURCES.has(source)) return 'company_site';
  if (DEDICATED_FILLER_ATS.has(ats)) return 'auto';
  if (!host) return 'manual';
  return 'best_effort';
}

/** Methods a batch run attempts automatically; 'manual' jobs are left for the user. */
export function isBatchApplicable(method: ApplyMethod): boolean {
  return method !== 'manual';
}
