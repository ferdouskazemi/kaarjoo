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

/**
 * Aggregators whose listing links to the employer's form (followed by packages/ats applyLink).
 * Not yet sampled live by the fillability audit; reclassify if it shows otherwise.
 */
// Inside Higher Ed's job page links to the institution's own application (ADR 0002).
const AGGREGATOR_SOURCES = new Set(['reliefweb', 'unjobs', 'acbar', 'jobsaf', 'hackernews', 'eures', 'insidehighered']);

/**
 * Sources where automation is not allowed, needs the user's own account, or never reached an
 * application form in the live audit (eval/scripts/audit-fillability.ts, 2026-11-30):
 * Himalayas (Cloudflare check), Remote OK and Working Nomads (no form), We Work Remotely (sign-in).
 */
const MANUAL_SOURCES = new Set([
  'workday',
  'linkedin',
  // A job the person pasted (2026-12-06): applied to where they found it.
  'pasted',
  'indeed',
  'assist',
  'himalayas',
  'remoteok',
  'remotive',
  'workingnomads',
  'weworkremotely',
  // Its terms ask that every apply button goes to the Jobicy job URL.
  'jobicy',
  // Academic boards with their own application accounts (ADR 0002).
  'academicjobsonline',
  'mathjobs',
  'econjobmarket',
  // University portals with their own applicant accounts (ADR 0002, Phase 5).
  'ucrecruit',
  'csucareers',
  'academicworkday',
  // Feeds only: its pages sit behind bot detection, so the person opens the posting (2026-12-05).
  'higheredjobs',
  // Universities' own career sites with their own applicant accounts (2026-12-05).
  'academicoracle',
]);
const MANUAL_HOSTS = [/(^|\.)ycombinator\.com$/, /(^|\.)linkedin\.com$/, /(^|\.)indeed\.[a-z.]+$/, /(^|\.)myworkdayjobs\.com$/, /(^|\.)workday\.com$/];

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
  if (host && MANUAL_HOSTS.some((rx) => rx.test(host))) return 'manual';
  // A known form host wins over the board it was found on (e.g. Remote OK linking to Greenhouse).
  if (host && DEDICATED_FILLER_HOSTS.some((rx) => rx.test(host))) return 'auto';
  if (MANUAL_SOURCES.has(ats) || MANUAL_SOURCES.has(source)) return 'manual';
  if (AGGREGATOR_SOURCES.has(ats) || AGGREGATOR_SOURCES.has(source)) return 'company_site';
  if (DEDICATED_FILLER_ATS.has(ats)) return 'auto';
  if (!host) return 'manual';
  return 'best_effort';
}

/** Methods a batch run attempts automatically; 'manual' jobs are left for the user. */
export function isBatchApplicable(method: ApplyMethod): boolean {
  return method !== 'manual';
}
