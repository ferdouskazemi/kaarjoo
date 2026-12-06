import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { loadCollegeDirectory, parseAcademicProfile, type AcademicProfile, type CollegeDirectory, type HomePlace } from '@kaarjoo/shared';
import { useSettings } from '../queries/index.js';
import { commands } from '../bindings.js';

/** One academic engine request through the app (ADR 0002): JSON in, JSON out. */
export async function academicCall<T = unknown>(method: string, params: unknown): Promise<T> {
  const res = await commands.academicCall(method, JSON.stringify(params ?? {}));
  if (res.status === 'error') throw new Error(res.error);
  return JSON.parse(res.data) as T;
}

/**
 * Changes the stored academic profile from its latest saved version (read, change, write), so
 * two cards editing different parts never overwrite each other's changes.
 */
export async function updateAcademicProfile(change: (current: AcademicProfile) => AcademicProfile): Promise<AcademicProfile> {
  const res = await commands.settingsGetAll();
  const current = parseAcademicProfile(res.status === 'ok' ? (res.data as Record<string, string>)['academic.profile'] : null);
  const next = { ...change(current), updatedAt: new Date().toISOString() };
  await commands.settingsSet('academic.profile', JSON.stringify(next));
  return next;
}

/** The bundled US college directory (ADR 0002, Phase 5B), read once on first use. */
export function useCollegeDirectory() {
  return useQuery<CollegeDirectory>({ queryKey: ['collegeDirectory'], queryFn: loadCollegeDirectory, staleTime: Infinity, gcTime: Infinity });
}

export interface HomeSetting {
  zip: string;
  /** Usual driving speed, miles per hour. */
  speedMph: number;
}

export const DEFAULT_SPEED_MPH = 35;

/** The saved home for distances (`pref.academic.home`). */
export function parseHome(json?: string | null): HomeSetting | null {
  try {
    const v = JSON.parse(json ?? 'null') as Partial<HomeSetting> | null;
    if (!v || typeof v.zip !== 'string' || !/^\d{5}$/.test(v.zip)) return null;
    return { zip: v.zip, speedMph: typeof v.speedMph === 'number' && v.speedMph > 0 ? v.speedMph : DEFAULT_SPEED_MPH };
  } catch {
    return null;
  }
}

/** Home as a place on the map (from the ZIP and the directory), with the usual speed. */
export function useHomePlace(): (HomePlace & { speedMph: number }) | null {
  const { data: settings } = useSettings();
  const { data: directory } = useCollegeDirectory();
  return useMemo(() => {
    const home = parseHome(settings?.['pref.academic.home']);
    const place = home && directory ? directory.homeFromZip(home.zip) : null;
    return place && home ? { ...place, speedMph: home.speedMph } : null;
  }, [settings, directory]);
}
