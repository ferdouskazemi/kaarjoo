import { createHash } from 'node:crypto';
import {
  cleanJobText,
  cleanPastedJobText,
  PASTED_JOB_MIN_CHARS,
  type EmploymentType,
  type JobPosting,
  type RemoteType,
} from '@kaarjoo/shared';
import { computeJobHashes } from '@kaarjoo/adapters';
import { cleanJobUrl, ImportUrlError } from './importUrl.js';

/** What the person pasted and checked (owner, 2026-12-06: "add LinkedIn"). */
export interface PastedJobInput {
  text: string;
  title: string;
  company: string;
  location?: string | null;
  /** Where the posting is (a LinkedIn link, say). Kept for the person to open; never fetched. */
  url?: string | null;
}

/** A pasted job without a usable link: an address of its own that the app never opens. */
const PASTED_SCHEME = 'kaarjoo://pasted/';

/** "https://www.linkedin.com/jobs/view/4012345678/?trk=…" and "…/jobs/search/?currentJobId=…" -> the job's own page. */
function canonicalPostingUrl(raw: string): string {
  const url = cleanJobUrl(raw);
  if (/(^|\.)linkedin\.com$/i.test(url.hostname)) {
    const id = /\/jobs\/view\/(?:[^/]*?-)?(\d{6,})/.exec(url.pathname)?.[1] ?? url.searchParams.get('currentJobId');
    if (id && /^\d{6,}$/.test(id)) return `https://www.linkedin.com/jobs/view/${id}/`;
  }
  return url.toString();
}

function remoteTypeOf(location: string, head: string): RemoteType {
  const text = `${location} ${head}`;
  if (/\bhybrid\b/i.test(text)) return 'hybrid';
  if (/\b(remote|work from home|anywhere)\b/i.test(text)) return 'remote';
  return 'on-site';
}

function employmentTypeOf(head: string): EmploymentType | undefined {
  if (/\bpart[\s-]?time\b/i.test(head)) return 'part-time';
  if (/\bintern(ship)?\b/i.test(head)) return 'internship';
  if (/\b(contract|contractor|freelance)\b/i.test(head)) return 'contract';
  if (/\btemporary\b/i.test(head)) return 'temporary';
  if (/\bfull[\s-]?time\b/i.test(head)) return 'full-time';
  return undefined;
}

/**
 * A job from text the person pasted (a LinkedIn posting, a PDF, an e-mail): saved, scored and
 * tracked like any other, applied to where it was found. Nothing is read from the web.
 */
export function jobFromPastedText(input: PastedJobInput): JobPosting {
  const description = cleanPastedJobText(cleanJobText(input.text));
  if (description.length < PASTED_JOB_MIN_CHARS) throw new ImportUrlError('IMPORT_NOT_A_JOB', 'the pasted text is too short to be a job description');
  const title = input.title.replace(/\s+/g, ' ').trim().slice(0, 200);
  const company = input.company.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!title || !company) throw new ImportUrlError('IMPORT_NOT_A_JOB', 'a job needs a title and a company');
  const location = (input.location ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || undefined;

  const link = input.url?.trim() ? canonicalPostingUrl(input.url) : null;
  const digest = createHash('sha1')
    .update(link ?? `${title}\n${company}\n${description}`)
    .digest('hex')
    .slice(0, 16);
  const postingUrl = link ?? `${PASTED_SCHEME}${digest}`;
  const fromLinkedIn = link ? /(^|\.)linkedin\.com$/i.test(new URL(link).hostname) : false;
  const head = description.slice(0, 1500);
  const hashes = computeJobHashes({ url: postingUrl, company, title, location, descriptionMarkdown: description });

  return {
    id: `pasted_${digest}`,
    sourceId: fromLinkedIn ? 'linkedin' : 'pasted',
    sourceName: fromLinkedIn ? 'LinkedIn (pasted)' : 'Added by pasting',
    canonicalUrl: postingUrl,
    applyUrl: postingUrl,
    title,
    company,
    location,
    remoteType: remoteTypeOf(location ?? '', head),
    employmentType: employmentTypeOf(head),
    descriptionMarkdown: description,
    requirements: [],
    atsType: 'generic',
    contentHash: hashes.urlHash,
    simHash: hashes.simHash,
  };
}
