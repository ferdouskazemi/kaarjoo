import { createHash } from 'node:crypto';
import { htmlToMarkdown, normalizePostingDate } from '@kaarjoo/adapters';

export function extractDescriptionMarkdownFromRaw(raw: any): string {
  const existing = typeof raw.descriptionMarkdown === 'string' ? raw.descriptionMarkdown.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (existing && existing.length > title.length) {
    return existing;
  }

  const extra = raw.extra && typeof raw.extra === 'object' ? raw.extra : {};
  const cachedPosting = extra.cachedPosting && typeof extra.cachedPosting === 'object' ? extra.cachedPosting : null;

  let leverText = '';
  if (cachedPosting) {
    const base =
      (typeof cachedPosting.descriptionPlain === 'string' && cachedPosting.descriptionPlain.trim()) ||
      (typeof cachedPosting.description === 'string' && cachedPosting.description.trim()) ||
      '';
    const listText = Array.isArray(cachedPosting.lists)
      ? cachedPosting.lists
          .map((l: any) => `${l?.text || ''}\n${l?.content || ''}`.trim())
          .filter(Boolean)
          .join('\n\n')
      : '';
    leverText = [base, listText].filter(Boolean).join('\n\n');
  }

  const rawCandidates: Array<unknown> = [
    extra.cachedContent,
    extra.descriptionHtml,
    extra.bodyHtml,
    extra.cachedBody,
    leverText,
    extra.descriptionRaw,
    extra.cachedDescription,
    extra.rawDescription,
    raw.snippet,
    existing,
  ];

  for (const candidate of rawCandidates) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    const looksHtml = /<[a-z][\s\S]*>/i.test(trimmed) || /&(?:lt|gt|amp|nbsp|quot);/i.test(trimmed);
    const md = looksHtml ? htmlToMarkdown(trimmed).trim() : trimmed;
    if (md && md.length > title.length) {
      return md;
    }
  }

  return existing || (typeof raw.snippet === 'string' ? raw.snippet.trim() : '') || title;
}

export function toJobPostingDto(raw: any) {
  const canonicalUrl = raw.canonicalUrl || raw.url || `https://kaarjoo.local/jobs/${raw.id}`;
  const descriptionMarkdown = extractDescriptionMarkdownFromRaw(raw);
  return {
    id: raw.id,
    sourceId: raw.sourceId || 'directory',
    sourceName: raw.sourceName || raw.company || 'Company Board',
    canonicalUrl,
    // Hacker News posts link to the employer's own page; the post itself stays the listing.
    applyUrl: raw.applyUrl || raw.extra?.employerApplyUrl || canonicalUrl,
    title: raw.title,
    company: raw.company,
    location: raw.location ?? null,
    remoteType: raw.remoteType || 'unknown',
    employmentType: raw.employmentType ?? null,
    salary: raw.salary ?? null,
    descriptionMarkdown,
    requirements: Array.isArray(raw.requirements) ? raw.requirements : [],
    postedAt: normalizePostingDate(raw.postedAt),
    expiresAt: normalizePostingDate(raw.expiresAt ?? raw.extra?.expiresAt),
    atsType: raw.atsType || raw.sourceId || 'generic',
    contentHash:
      raw.contentHash ||
      createHash('sha256').update(`${raw.company || ''}|${raw.title || ''}|${canonicalUrl}`).digest('hex'),
    simHash: raw.simHash ?? null,
    matchScore: raw.matchScore ?? null,
    // The employer's logo when the job board's own feed names one (only https images).
    companyLogoUrl: httpsUrl(raw.companyLogoUrl ?? raw.extra?.companyLogoUrl),
  };
}

function httpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}
