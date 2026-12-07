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

  it('asks for 12 GB for Qwen3 4B, as measured', () => {
    expect(MODEL_MANIFEST.find((m) => m.id === 'qwen3-4b-instruct-q4')?.minRamGb).toBe(12);
  });
});
