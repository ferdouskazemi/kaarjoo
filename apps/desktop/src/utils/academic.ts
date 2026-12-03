import { parseAcademicProfile, type AcademicProfile } from '@kaarjoo/shared';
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
