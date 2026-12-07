import { NoBinaryFoundError, type Llama } from 'node-llama-cpp';
import { describe, expect, it, vi } from 'vitest';
import { getCpuOnlyLlama } from '../llamaRuntime.js';

// 2026-12-07, first macOS CI run: Apple Silicon has only the Metal build of llama.cpp, so asking for
// a CPU-only library found none and local AI could not fall back to the CPU there.
describe('getCpuOnlyLlama', () => {
  const llama = { gpu: false } as unknown as Llama;

  it('uses the CPU-only library where the app carries one (Windows, Intel Macs)', async () => {
    const load = vi.fn(async () => llama);
    await expect(getCpuOnlyLlama(load)).resolves.toBe(llama);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith({ gpu: false, build: 'never' });
  });

  it('uses the Metal library on Apple Silicon, which has no CPU-only one', async () => {
    const metal = { gpu: 'metal' } as unknown as Llama;
    const load = vi.fn(async (options: { gpu: false | 'auto' }) => {
      if (options.gpu === false) throw new NoBinaryFoundError();
      return metal;
    });
    await expect(getCpuOnlyLlama(load)).resolves.toBe(metal);
    expect(load).toHaveBeenLastCalledWith({ gpu: 'auto', build: 'never' });
  });

  it('never builds llama.cpp from source, and passes other errors on', async () => {
    const load = vi.fn(async () => {
      throw new Error('The library could not be loaded');
    });
    await expect(getCpuOnlyLlama(load)).rejects.toThrow('could not be loaded');
    expect(load).toHaveBeenCalledTimes(1);
    for (const [options] of load.mock.calls as unknown as [{ build: string }][]) expect(options.build).toBe('never');
  });
});
