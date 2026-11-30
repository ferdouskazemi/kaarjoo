/**
 * Aggregator boards (Remote OK, Himalayas, ...) publish two kinds of links: their own listing page
 * and, sometimes, the employer's application form. Kaarjoo fills forms, so `applyUrl` should be the
 * employer's form whenever the source gives one; the listing is kept separately for "View posting".
 */

function hostKey(rawUrl: string): string | undefined {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return undefined;
  }
}

/** True when `rawUrl` points at the board itself (its host or a subdomain of it). */
export function isOnBoard(rawUrl: string, boardHost: string): boolean {
  const host = hostKey(rawUrl);
  const board = boardHost.toLowerCase().replace(/^www\./, '');
  return !!host && (host === board || host.endsWith(`.${board}`));
}

/**
 * Picks the apply URL: the first candidate that leaves the board (the employer's own page),
 * otherwise the board's listing. Values are returned unchanged (tracking parameters included),
 * because some boards' terms ask for their apply links to be used as given.
 */
export function preferEmployerApplyUrl(
  boardHost: string,
  candidates: Array<string | undefined | null>,
  listingUrl: string
): string {
  for (const candidate of candidates) {
    if (candidate && hostKey(candidate) && !isOnBoard(candidate, boardHost)) return candidate;
  }
  return listingUrl;
}
