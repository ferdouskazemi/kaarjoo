import { describe, expect, it } from 'vitest';
import { MODEL_MANIFEST, pickInstalledModel } from '../modelManifest.js';

// 2026-12-07, measured on the CPU for the first Mac tester's 8 GB MacBook: with Qwen3 4B the engine
// held 5.5 GB (beside the system and the app's window); with Qwen2.5 1.5B, 2.1 GB, and it answered
// four times faster. Both are "lite", and the larger one used to win whenever both were installed.
const installed = (ids: string[]) => MODEL_MANIFEST.map((m) => ({ ...m, installed: ids.includes(m.id) }));

describe('the model the app runs on a computer', () => {
  it('uses the small model on an 8 GB computer even when the 4B one is installed too', () => {
    const all = installed(['qwen3-4b-instruct-q4', 'qwen2.5-1.5b-instruct-q4']);
    expect(pickInstalledModel(all, 'instruct', undefined, 8)?.id).toBe('qwen2.5-1.5b-instruct-q4');
  });

  it('uses the 4B model where it fits (12 GB and more)', () => {
    const all = installed(['qwen3-4b-instruct-q4', 'qwen2.5-1.5b-instruct-q4']);
    expect(pickInstalledModel(all, 'instruct', undefined, 12)?.id).toBe('qwen3-4b-instruct-q4');
    expect(pickInstalledModel(all, 'instruct', undefined, 32)?.id).toBe('qwen3-4b-instruct-q4');
  });

  it('still uses the only model installed when none fits, rather than none at all', () => {
    const all = installed(['qwen3-4b-instruct-q4']);
    expect(pickInstalledModel(all, 'instruct', undefined, 8)?.id).toBe('qwen3-4b-instruct-q4');
  });

  it('keeps a requested tier among the models that fit', () => {
    const all = installed(['qwen3-8b-instruct-q4', 'qwen2.5-1.5b-instruct-q4']);
    expect(pickInstalledModel(all, 'instruct', 'standard', 16)?.id).toBe('qwen3-8b-instruct-q4');
    expect(pickInstalledModel(all, 'instruct', 'standard', 8)?.id).toBe('qwen2.5-1.5b-instruct-q4');
  });

  // Owner decision 2026-12-07: a computer without a usable GPU always uses the small model. On
  // GitHub's Intel Mac (14 GB, CPU only) one answer took 40 s with the 1.5B and 122 s with the 4B.
  it('uses the small model on the CPU only, however much memory there is', () => {
    const all = installed(['qwen3-4b-instruct-q4', 'qwen2.5-1.5b-instruct-q4', 'qwen3-8b-instruct-q4']);
    expect(pickInstalledModel(all, 'instruct', undefined, 32, true)?.id).toBe('qwen2.5-1.5b-instruct-q4');
    expect(pickInstalledModel(all, 'instruct', undefined, 32, false)?.id).toBe('qwen3-8b-instruct-q4');
  });

  it('on the CPU only, uses the smallest model installed when the small one is not', () => {
    const all = installed(['qwen3-4b-instruct-q4', 'qwen3-8b-instruct-q4']);
    expect(pickInstalledModel(all, 'instruct', undefined, 32, true)?.id).toBe('qwen3-4b-instruct-q4');
  });

  it('decides a requested tier by size, not by the manifest order', () => {
    // The manifest lists Qwen3 4B before Qwen2.5 1.5B; both are "lite".
    const all = installed(['qwen3-4b-instruct-q4', 'qwen2.5-1.5b-instruct-q4']);
    expect(pickInstalledModel(all, 'instruct', 'lite', 16, false)?.id).toBe('qwen3-4b-instruct-q4');
    expect(pickInstalledModel(all, 'instruct', 'lite', 16, true)?.id).toBe('qwen2.5-1.5b-instruct-q4');
  });

  it('asks for 12 GB for Qwen3 4B, as measured', () => {
    expect(MODEL_MANIFEST.find((m) => m.id === 'qwen3-4b-instruct-q4')?.minRamGb).toBe(12);
  });
});
