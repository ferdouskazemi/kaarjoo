export const US_API = 'api.lever.co';
export const EU_API = 'api.eu.lever.co';
/** Boards found on Lever's EU servers (the US API answers 404 "Document not found" for them). */
export const euBoards = new Set<string>();

/**
 * The Lever API host for a posting or board URL: boards hosted in the EU live on
 * jobs.eu.lever.co / api.eu.lever.co (81 of JobSync's 1,160 Lever boards, checked 2026-12-02).
 */
export function leverApiHost(url?: string | null, slug?: string | null): string {
  if (url && /(^|\/\/)(jobs|api)\.eu\.lever\.co\//i.test(url)) return EU_API;
  return slug && euBoards.has(slug.toLowerCase()) ? EU_API : US_API;
}
