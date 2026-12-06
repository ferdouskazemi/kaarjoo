import { classifyRoleFamily, type RoleFamily, type SearchQuery } from '@kaarjoo/shared';

/**
 * Helpers that turn a Kaarjoo search query into the server-side filters the remote job
 * boards document (Himalayas `q`, Remotive `category` / `search`). Filtering on the server
 * means a remote search pulls the postings for the target role instead of the latest N
 * postings across every role.
 */

/** English search phrases per role family; also cover profiles whose titles are Persian. */
const FAMILY_SEARCH_TERMS: Partial<Record<RoleFamily, string[]>> = {
  frontend: ['frontend developer', 'frontend engineer'],
  backend: ['backend engineer', 'backend developer'],
  fullstack: ['full stack developer', 'full stack engineer'],
  mobile: ['mobile developer', 'ios android developer'],
  devops: ['devops engineer', 'site reliability engineer'],
  qa: ['qa engineer', 'test automation engineer'],
  engineering: ['software engineer'],
  data: ['data scientist', 'machine learning engineer'],
  design: ['product designer', 'ux designer'],
  product: ['product manager', 'product owner'],
  marketing: ['marketing manager'],
  sales: ['account executive'],
  finance: ['accountant'],
  hr: ['recruiter'],
  legal: ['legal counsel'],
  operations: ['operations manager'],
  education: ['teacher'],
  health: ['nurse'],
  admin: ['administrative assistant', 'virtual assistant'],
  customer_service: ['customer support', 'customer service representative'],
  public_sector: ['policy officer', 'public sector'],
  hospitality_retail: ['retail associate'],
  trades: ['technician'],
  security: ['security officer'],
  ngo_programme: ['program officer'],
};

/**
 * Remotive category slugs, taken from https://remotive.com/api/remote-jobs/categories
 * (checked 2026-11-29).
 */
const REMOTIVE_CATEGORY: Partial<Record<RoleFamily, string>> = {
  frontend: 'software-development',
  backend: 'software-development',
  fullstack: 'software-development',
  mobile: 'software-development',
  engineering: 'software-development',
  devops: 'devops',
  qa: 'qa',
  data: 'data',
  design: 'design',
  product: 'product',
  marketing: 'marketing',
  sales: 'sales',
  finance: 'finance',
  hr: 'human-resources',
  legal: 'legal',
  operations: 'operations',
  education: 'education',
  health: 'medical',
};

export function queryTitleTerms(query: SearchQuery): string[] {
  const terms = query.titles && query.titles.length > 0 ? query.titles : query.keywords;
  return (terms || []).map((t) => t.trim()).filter(Boolean);
}

export function queryRoleFamilies(query: SearchQuery): RoleFamily[] {
  const out: RoleFamily[] = [];
  for (const term of queryTitleTerms(query)) {
    const family = classifyRoleFamily(term);
    if (family !== 'other' && !out.includes(family)) out.push(family);
  }
  return out;
}

/**
 * Up to `max` distinct free-text searches: the query's own titles first (only those written
 * in Latin script, since the remote boards index English postings), then English phrases for
 * each role family so Persian-titled profiles still get role-specific searches.
 */
export function remoteSearchTerms(query: SearchQuery, max: number): string[] {
  const out: string[] = [];
  const push = (term: string | undefined) => {
    const cleaned = (term || '').replace(/\s+/g, ' ').trim();
    if (!cleaned || out.length >= max) return;
    if (!/^[\x20-\x7E]+$/.test(cleaned)) return;
    if (out.some((t) => t.toLowerCase() === cleaned.toLowerCase())) return;
    out.push(cleaned);
  };
  const titles = queryTitleTerms(query);
  // Keep one slot for the family phrase when there are several titles.
  const titleSlots = Math.max(1, max - 1);
  for (const title of titles) {
    if (out.length >= titleSlots) break;
    push(title);
  }
  const families = queryRoleFamilies(query);
  // First phrase of every family, then the alternates.
  for (const family of families) push(FAMILY_SEARCH_TERMS[family]?.[0]);
  for (const family of families) for (const term of FAMILY_SEARCH_TERMS[family]?.slice(1) ?? []) push(term);
  for (const title of titles) push(title);
  return out;
}

/** The Remotive category for the query's first mapped role family, if any. */
export function remotiveCategoryFor(query: SearchQuery): string | undefined {
  for (const family of queryRoleFamilies(query)) {
    const slug = REMOTIVE_CATEGORY[family];
    if (slug) return slug;
  }
  return undefined;
}

const GENERIC_TITLE_WORDS = new Set(['senior', 'junior', 'lead', 'staff', 'principal', 'developer', 'engineer', 'designer', 'manager', 'specialist', 'remote', 'sr', 'jr', 'mid', 'level']);

/**
 * One keyword per search term for boards that search by keyword (Jobicy tags, the Hacker News
 * search): "Senior React developer" -> "react", "Front-End Developer" -> "frontend".
 */
export function remoteSearchKeywords(query: SearchQuery, max: number): string[] {
  const out: string[] = [];
  for (const term of remoteSearchTerms(query, max + 2)) {
    const words = term
      .toLowerCase()
      .replace(/\bfront[- ]end\b/g, 'frontend')
      .replace(/\bback[- ]end\b/g, 'backend')
      .replace(/[^a-z0-9+#. -]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    const keyword = words.find((w) => !GENERIC_TITLE_WORDS.has(w)) ?? words[0];
    if (keyword && !out.includes(keyword)) out.push(keyword);
    if (out.length >= max) break;
  }
  return out;
}
