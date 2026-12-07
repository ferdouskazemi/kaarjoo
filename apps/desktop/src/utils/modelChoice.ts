import type { ModelStatusDto } from '../bindings.js';

const TIER_ORDER: Record<string, number> = { pro: 3, standard: 2, lite: 1 };

type ModelFacts = Pick<ModelStatusDto, 'id' | 'role' | 'tier' | 'sizeBytes' | 'minRamGb'>;

/**
 * The instruct model Settings recommends on a computer with `ramGb` of memory: the most capable one
 * that fits (higher tier, then the larger file). Before, every model of the hardware's tier was
 * "recommended", so an 8 GB computer was offered Qwen3 4B, which made the engine hold 5.5 GB
 * (measured 2026-12-07; Qwen2.5 1.5B held 2.1 GB). The engine picks among installed models the same way.
 */
export function recommendedModelId(models: ModelFacts[], ramGb: number | undefined): string | undefined {
  if (ramGb === undefined) return undefined;
  return models
    .filter((m) => m.role !== 'embedding' && (m.minRamGb ?? 0) <= ramGb)
    .sort((a, b) => (TIER_ORDER[b.tier] ?? 0) - (TIER_ORDER[a.tier] ?? 0) || b.sizeBytes - a.sizeBytes)[0]?.id;
}
