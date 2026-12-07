import type { ModelStatusDto } from '../bindings.js';

const TIER_ORDER: Record<string, number> = { pro: 3, standard: 2, lite: 1 };

type ModelFacts = Pick<ModelStatusDto, 'id' | 'role' | 'tier' | 'sizeBytes' | 'minRamGb'>;

/**
 * The instruct model Settings recommends on a computer with `ramGb` of memory, the way the engine
 * picks among installed models (packages/engine/src/ai/modelManifest.ts, findInstalledModel):
 * among the models that fit the memory, the most capable with a usable GPU, the smallest without
 * one (`gpuBackend` "cpu").
 *
 * Before, every model of the hardware's tier was "recommended", so an 8 GB computer was offered
 * Qwen3 4B, which made the engine hold 5.5 GB (Qwen2.5 1.5B: 2.1 GB), and a computer without a
 * usable GPU got the 4B, which took 122 s for one answer where the 1.5B took 40 s (2026-12-07).
 */
export function recommendedModelId(models: ModelFacts[], ramGb: number | undefined, gpuBackend?: string): string | undefined {
  if (ramGb === undefined) return undefined;
  const fitting = models.filter((m) => m.role !== 'embedding' && (m.minRamGb ?? 0) <= ramGb);
  const sorted =
    gpuBackend === 'cpu'
      ? [...fitting].sort((a, b) => a.sizeBytes - b.sizeBytes)
      : [...fitting].sort((a, b) => (TIER_ORDER[b.tier] ?? 0) - (TIER_ORDER[a.tier] ?? 0) || b.sizeBytes - a.sizeBytes);
  return sorted[0]?.id;
}

/**
 * True for an instruct model that fits the memory but would be slow here: a computer without a
 * usable GPU runs the smallest model while one is installed, and a larger one takes minutes an answer.
 */
export function slowWithoutGpu(model: ModelFacts, models: ModelFacts[], ramGb: number | undefined, gpuBackend?: string): boolean {
  if (gpuBackend !== 'cpu' || ramGb === undefined || model.role === 'embedding' || (model.minRamGb ?? 0) > ramGb) return false;
  const recommended = recommendedModelId(models, ramGb, gpuBackend);
  return recommended !== undefined && model.id !== recommended;
}
