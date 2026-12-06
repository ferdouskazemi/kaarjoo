import { describe, expect, it, vi } from 'vitest';
import type { JobPosting, UserProfile } from '@kaarjoo/shared';
import { MatchingService } from '../handler.js';
import type { LocalLlamaRuntime } from '../../ai/llamaRuntime.js';

const profile: UserProfile = {
  id: 'p_budget',
  version: 1,
  createdAt: '',
  updatedAt: '',
  contact: { fullName: 'Jane Doe', email: 'jane@example.com' },
  targetTitles: ['Frontend Engineer'],
  skills: [{ id: 's1', name: 'React' }, { id: 's2', name: 'TypeScript' }],
  experiences: [{ id: 'e1', title: 'Frontend Engineer', company: 'Example Corp', isCurrent: true, achievements: ['Built React apps'], skillsUsed: ['React'] }],
  education: [],
  languages: [],
  certifications: [],
  workAuthorization: [],
} as unknown as UserProfile;

const job = (id: string, title: string): JobPosting =>
  ({
    id,
    sourceId: 'x',
    sourceName: 'x',
    canonicalUrl: `https://example.test/${id}`,
    applyUrl: `https://example.test/${id}`,
    title,
    company: 'Acme',
    location: 'Remote',
    remoteType: 'remote',
    descriptionMarkdown: `${title} role`,
    requirements: [],
    atsType: 'generic',
    contentHash: id,
  }) as unknown as JobPosting;

/** A model runtime whose every embedding takes `ms` milliseconds. */
function slowRuntime(ms: number) {
  const embedText = vi.fn(async () => {
    await new Promise((r) => setTimeout(r, ms));
    return { vector: Float32Array.from([1, 0, 0]), modelId: 'fake' };
  });
  return { runtime: { isEmbeddingModelAvailable: () => true, isInstructModelAvailable: () => false, embedText } as unknown as LocalLlamaRuntime, embedText };
}

describe('MatchingService.rankAllJobsAsync time budget', () => {
  it('returns every job within the budget, refining the best rule-ranked jobs first', async () => {
    const jobs = [
      ...Array.from({ length: 30 }, (_, i) => job(`acct${i}`, 'Senior Accountant')),
      job('fe1', 'Frontend Engineer'),
      job('fe2', 'React Frontend Developer'),
    ];
    const { runtime, embedText } = slowRuntime(40);
    const t0 = Date.now();
    const ranked = await new MatchingService().rankAllJobsAsync(profile, jobs, undefined, { budgetMs: 300, runtime });
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(ranked).toHaveLength(jobs.length); // nothing is dropped when time runs out
    expect(ranked.slice(0, 2).map((r) => r.job.id).sort()).toEqual(['fe1', 'fe2']);
    // Only part of the list was refined, and the front-end jobs (ranked first by the rules) were among them.
    const refinedTitles = new Set(embedText.mock.calls.map((c) => String(c[0])));
    expect(refinedTitles.has('Frontend Engineer')).toBe(true);
    expect(embedText.mock.calls.length).toBeLessThan(jobs.length * 2);
  });

  it('asks the language model about the top jobs only', async () => {
    const jobs = Array.from({ length: 12 }, (_, i) => job(`j${i}`, 'Frontend Engineer'));
    const service = new MatchingService();
    const spy = vi.spyOn(service, 'scoreJobAsync');
    const runtime = { isEmbeddingModelAvailable: () => false, isInstructModelAvailable: () => true } as unknown as LocalLlamaRuntime;
    spy.mockImplementation(async (_p, j) => ({ ...service.scoreJob(profile, j), scoringMode: 'rule-fallback', embeddingMode: 'tfidf-fallback' }) as never);
    await service.rankAllJobsAsync(profile, jobs, undefined, { runtime, llmTop: 3 });
    const allowLlm = spy.mock.calls.map((c) => c[3]?.allowLlm);
    expect(allowLlm.filter(Boolean)).toHaveLength(3);
    expect(allowLlm).toHaveLength(12);
  });
});

describe('rescaleNeuralSimilarity', () => {
  it('maps bge-m3 similarity so unrelated texts score low and close ones high', async () => {
    const { rescaleNeuralSimilarity } = await import('../embeddings.js');
    expect(rescaleNeuralSimilarity(0.5)).toBeLessThan(20); // typical unrelated pair
    expect(rescaleNeuralSimilarity(0.81)).toBeGreaterThan(85); // close paraphrase
    expect(rescaleNeuralSimilarity(0.2)).toBe(0);
    expect(rescaleNeuralSimilarity(0.95)).toBe(100);
  });
});

describe('ranking on a CPU-only computer', () => {
  it('does not ask the instruct model, which would take longer than the whole time limit', async () => {
    // Regression for 2026-12-01: ranking timed out at 60 s and slowed résumé reading.
    const jobs = Array.from({ length: 5 }, (_, i) => job(`c${i}`, 'Frontend Engineer'));
    const service = new MatchingService();
    const spy = vi.spyOn(service, 'scoreJobAsync');
    spy.mockImplementation(async (_p, j) => ({ ...service.scoreJob(profile, j), scoringMode: 'rule-fallback', embeddingMode: 'tfidf-fallback' }) as never);
    const runtime = { isEmbeddingModelAvailable: () => true, isInstructModelAvailable: () => true, usesCpuOnly: async () => true } as unknown as LocalLlamaRuntime;
    await service.rankAllJobsAsync(profile, jobs, undefined, { runtime });
    expect(spy.mock.calls.map((c) => c[3]?.allowLlm)).toEqual([false, false, false, false, false]);
  });
});

describe('a local model that never answers (a GPU driver that hangs)', () => {
  it('still returns the ranking within the budget, with rule scores, and sets the models aside', async () => {
    // 2026-12-05: with a hanging GPU the ranking waited over ten minutes (the app gives up at 3).
    const markHung = vi.fn();
    const runtime = {
      isEmbeddingModelAvailable: () => true,
      isInstructModelAvailable: () => false,
      usesCpuOnly: async () => true,
      embedText: () => new Promise(() => {}), // never answers
      markHung,
    } as unknown as LocalLlamaRuntime;
    // Titles no earlier test embedded (the embedding cache would answer instead of the model).
    const jobs = Array.from({ length: 12 }, (_, i) => job(`hang${i}`, i % 2 ? `Frontend Engineer, team ${i}` : `Senior Accountant, office ${i}`));
    const t0 = Date.now();
    const ranked = await new MatchingService().rankAllJobsAsync(profile, jobs, undefined, { budgetMs: 1500, runtime });
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(ranked).toHaveLength(jobs.length);
    expect(ranked[0].job.title).toMatch(/^Frontend Engineer/); // the rule-based order stands
    expect(markHung).toHaveBeenCalledTimes(1);
  });
});

describe('a GPU that fails during the ranking itself', () => {
  it('stops asking the language model once the models run on the CPU', async () => {
    // 2026-12-06: the GPU ran out of memory for the first embedding, the models moved to the CPU,
    // and the first language-model answer then took longer than the whole ranking's time.
    let onCpu = false;
    const generateStructured = vi.fn(async () => ({ score: 90, topReasons: [], redFlags: [] }));
    const runtime = {
      isEmbeddingModelAvailable: () => true,
      isInstructModelAvailable: () => true,
      usesCpuOnly: async () => onCpu,
      embedText: vi.fn(async () => {
        onCpu = true; // the GPU failed while loading the embedding model
        return { vector: Float32Array.from([0, 1, 0]), modelId: 'fake' };
      }),
      generateStructured,
    } as unknown as LocalLlamaRuntime;
    const jobs = Array.from({ length: 4 }, (_, i) => job(`gpufail${i}`, `Frontend Engineer, squad ${i}`));
    const ranked = await new MatchingService().rankAllJobsAsync(profile, jobs, undefined, { budgetMs: 5_000, runtime });
    expect(ranked).toHaveLength(4);
    expect(generateStructured).not.toHaveBeenCalled();
  });
});
