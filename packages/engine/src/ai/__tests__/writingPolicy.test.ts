import { describe, expect, it } from 'vitest';
import { canWriteWithModel } from '../writingPolicy.js';

describe('canWriteWithModel', () => {
  it('writes cover letters with the model only when it runs on a GPU', async () => {
    expect(await canWriteWithModel({ isInstructModelAvailable: () => true, usesCpuOnly: async () => false })).toBe(true);
    // Regression for 2026-12-01: on the CPU the letter took longer than tailoring's time limit.
    expect(await canWriteWithModel({ isInstructModelAvailable: () => true, usesCpuOnly: async () => true })).toBe(false);
    expect(await canWriteWithModel({ isInstructModelAvailable: () => false, usesCpuOnly: async () => false })).toBe(false);
    expect(await canWriteWithModel({ isInstructModelAvailable: () => true, usesCpuOnly: async () => Promise.reject(new Error('x')) })).toBe(false);
  });
});
