import { describe, expect, it } from 'vitest';
import { recommendedModelId } from '../modelChoice.js';

// The models as the engine lists them (packages/engine/src/ai/modelManifest.json).
const models = [
  { id: 'qwen3-4b-instruct-q4', role: 'instruct', tier: 'lite', sizeBytes: 2_497_280_256, minRamGb: 12 },
  { id: 'qwen2.5-1.5b-instruct-q4', role: 'instruct', tier: 'lite', sizeBytes: 1_117_320_736, minRamGb: 4 },
  { id: 'qwen3-8b-instruct-q4', role: 'instruct', tier: 'standard', sizeBytes: 5_030_000_000, minRamGb: 16 },
  { id: 'qwen3-14b-instruct-q4', role: 'instruct', tier: 'pro', sizeBytes: 9_000_000_000, minRamGb: 32 },
  { id: 'bge-m3-q8', role: 'embedding', tier: 'lite', sizeBytes: 634_553_760, minRamGb: 4 },
];

describe('the model Settings recommends', () => {
  it('recommends only the small model on an 8 GB computer (the first Mac tester has 8 GB)', () => {
    expect(recommendedModelId(models, 8)).toBe('qwen2.5-1.5b-instruct-q4');
  });

  it('recommends the most capable model that fits larger computers', () => {
    expect(recommendedModelId(models, 12)).toBe('qwen3-4b-instruct-q4');
    expect(recommendedModelId(models, 16)).toBe('qwen3-8b-instruct-q4');
    expect(recommendedModelId(models, 64)).toBe('qwen3-14b-instruct-q4');
  });

  it('recommends nothing before the computer is known, and never the embedding model', () => {
    expect(recommendedModelId(models, undefined)).toBeUndefined();
    expect(recommendedModelId(models.filter((m) => m.role === 'embedding'), 64)).toBeUndefined();
  });
});
