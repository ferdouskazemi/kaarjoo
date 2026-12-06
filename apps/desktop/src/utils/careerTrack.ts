import { inferCareerTrack } from '@kaarjoo/shared';

export type CareerTrack = 'industry' | 'academic' | 'both';

/** The desired job titles saved in Preferences (`pref.desiredTitles`: a JSON list or comma-separated). */
export function desiredTitlesOf(settings?: Partial<Record<string, string>> | null): string[] {
  const raw = (settings?.['pref.desiredTitles'] ?? '').trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    try {
      const list = JSON.parse(raw) as unknown;
      if (Array.isArray(list)) return list.map((x) => String(x).trim()).filter(Boolean);
    } catch {
      // Not a list after all: read it as text.
    }
  }
  return raw
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * The track the app searches with: the one the person chose (`pref.careerTrack`), else the one
 * their desired titles point to (2026-12-05: with no choice, an adjunct biology instructor's
 * search asked only company job boards). The engine decides the same way for a search.
 */
export function effectiveCareerTrack(
  settings: Partial<Record<string, string>> | null | undefined,
  targetTitles: ReadonlyArray<string | null | undefined> = []
): { track: CareerTrack; chosen: boolean } {
  const saved = (settings?.['pref.careerTrack'] ?? '').replace(/"/g, '').trim();
  if (saved === 'industry' || saved === 'academic' || saved === 'both') return { track: saved, chosen: true };
  return { track: inferCareerTrack([...targetTitles, ...desiredTitlesOf(settings)]), chosen: false };
}
