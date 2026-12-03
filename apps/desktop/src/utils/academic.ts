import { commands } from '../bindings.js';

/** One academic engine request through the app (ADR 0002): JSON in, JSON out. */
export async function academicCall<T = unknown>(method: string, params: unknown): Promise<T> {
  const res = await commands.academicCall(method, JSON.stringify(params ?? {}));
  if (res.status === 'error') throw new Error(res.error);
  return JSON.parse(res.data) as T;
}
