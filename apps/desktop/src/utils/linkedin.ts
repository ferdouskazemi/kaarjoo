/**
 * LinkedIn's job search, opened in the person's own browser with their titles and place (owner,
 * 2026-12-06: "I wish LinkedIn could be added"). LinkedIn's robots.txt forbids apps to read it,
 * so Kaarjoo never fetches LinkedIn: the person searches there and pastes a job they like
 * ("Add a job" > "Paste the text"). Only the search terms they would type go into the link.
 */
export interface LinkedInSearchInput {
  titles: ReadonlyArray<string>;
  location?: string | null;
  /** "remote" in Preferences: LinkedIn's Remote filter. */
  remote?: boolean;
}

const MAX_TITLES = 3;

export function linkedinJobSearchUrl({ titles, location, remote }: LinkedInSearchInput): string | null {
  const terms = Array.from(new Set(titles.map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean))).slice(0, MAX_TITLES);
  if (terms.length === 0) return null;
  // LinkedIn reads OR between quoted phrases as "any of these titles".
  const keywords = terms.length === 1 ? terms[0] : terms.map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ');
  const params = new URLSearchParams({ keywords });
  const place = (location ?? '').split(/[;\n]/)[0].trim();
  if (place && !/^remote$/i.test(place)) params.set('location', place);
  if (remote) params.set('f_WT', '2');
  return `https://www.linkedin.com/jobs/search/?${params.toString()}`;
}
