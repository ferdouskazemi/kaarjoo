import {
  type JobPosting,
  type MatchResult,
  type UserPreferences,
  type UserProfile,
} from '@kaarjoo/shared';
import { rankJob, rankJobAsync, type MatchWeights, type RankContext, DEFAULT_MATCH_WEIGHTS } from './rerank.js';
import { skillRarity } from './skillCoverage.js';
import { defaultLlamaRuntime, withTimeout, type LocalLlamaRuntime } from '../ai/llamaRuntime.js';

export interface ScoredJobItem {
  job: JobPosting;
  match: MatchResult;
}

/**
 * Time the embedding model may spend refining a ranking. The app's ranking request allows 180 s
 * (2026-12-02); at ~0.4 s per new job this refines a whole 300-job search, where 35 s refined
 * about 85 and left the rest with the rule-only score.
 */
export const RANK_BUDGET_MS = 110_000;
/** How many of the best jobs the language model re-ranks. */
export const LLM_RERANK_TOP = 8;

export class MatchingService {
  private userWeights = new Map<string, MatchWeights>(); // profileId -> MatchWeights
  private feedbackHistory = new Map<string, 'relevant' | 'irrelevant'>(); // jobId_profileId -> feedback

  public getWeights(profileId?: string): MatchWeights {
    if (profileId && this.userWeights.has(profileId)) {
      return this.userWeights.get(profileId)!;
    }
    return { ...DEFAULT_MATCH_WEIGHTS };
  }

  public setWeights(profileId: string, weights: MatchWeights): void {
    this.userWeights.set(profileId, weights);
  }

  public scoreJob(profile: UserProfile, job: JobPosting, preferences?: UserPreferences, ctx: RankContext = {}): MatchResult {
    const weights = this.getWeights(profile.id);
    const result = rankJob(profile, job, preferences, weights, ctx);

    // Attach recorded feedback if present
    const key = `${job.id}_${profile.id}`;
    if (this.feedbackHistory.has(key)) {
      result.userFeedback = this.feedbackHistory.get(key);
    }

    return result;
  }

  public async scoreJobAsync(
    profile: UserProfile,
    job: JobPosting,
    preferences?: UserPreferences,
    options: { allowLlm?: boolean; llmNeedsGpu?: boolean; runtime?: LocalLlamaRuntime } & RankContext = {}
  ): Promise<MatchResult & { scoringMode: 'local-ai' | 'rule-fallback'; embeddingMode: 'neural' | 'tfidf-fallback' }> {
    const weights = this.getWeights(profile.id);
    const result = await rankJobAsync(profile, job, preferences, weights, options.runtime ?? defaultLlamaRuntime, {
      allowLlm: options.allowLlm,
      llmNeedsGpu: options.llmNeedsGpu,
      skillRarity: options.skillRarity,
      now: options.now,
      // The refining pass replaces the first scores: without this the installed app ranked
      // faculty jobs by industry titles again (2026-12-03).
      academicTrack: options.academicTrack,
      academicProfile: options.academicProfile,
      institutionOf: options.institutionOf,
      commuteMinutesOf: options.commuteMinutesOf,
    });

    const key = `${job.id}_${profile.id}`;
    if (this.feedbackHistory.has(key)) {
      result.userFeedback = this.feedbackHistory.get(key);
    }

    return result;
  }

  /**
   * Scores every job with the fast rules first, then lets the local models refine the best
   * candidates, best first, until the time budget runs out (the app's ranking request times out
   * after 60 s). Measured on 2026-12-01 (eval/scripts/measure-ranking-models.ts): bge-m3 takes
   * ~0.4 s per job, so refining 200 jobs would take ~80 s and the whole ranking would be lost.
   * The language model re-ranks only the top few.
   */
  public async rankAllJobsAsync(
    profile: UserProfile,
    jobs: JobPosting[],
    preferences?: UserPreferences,
    options: {
      budgetMs?: number;
      llmTop?: number;
      runtime?: LocalLlamaRuntime;
      onProgress?: (done: number, total: number) => void;
      /** Faculty postings judged by discipline and degree (pref.careerTrack academic or both). */
      academicTrack?: boolean;
      academicProfile?: import('@kaarjoo/shared').AcademicProfile | null;
      institutionOf?: (job: JobPosting) => string | undefined;
      /** The drive from home to a job in minutes (a long one lowers part-time academic posts). */
      commuteMinutesOf?: (job: JobPosting) => number | undefined;
    } = {}
  ): Promise<ScoredJobItem[]> {
    const runtime = options.runtime ?? defaultLlamaRuntime;
    const budgetMs = options.budgetMs ?? RANK_BUDGET_MS;
    // On the CPU one instruct-model call takes 5-30 s (more while it loads), longer than the
    // whole time limit (2026-12-01: ranking timed out at 60 s and slowed résumé reading);
    // embeddings and rules still rank every job.
    const cpuOnly = options.llmTop === undefined && (await runtime.usesCpuOnly?.().catch(() => true));
    const llmTop = cpuOnly ? 0 : (options.llmTop ?? LLM_RERANK_TOP);
    const deadline = Date.now() + budgetMs;

    // A skill most of these jobs ask for (Git, SQL) counts less than a distinctive one.
    const ctx: RankContext = {
      skillRarity: skillRarity(jobs),
      academicTrack: options.academicTrack,
      academicProfile: options.academicProfile,
      institutionOf: options.institutionOf,
      commuteMinutesOf: options.commuteMinutesOf,
    };
    const scored: ScoredJobItem[] = jobs.map((job) => ({ job, match: this.scoreJob(profile, job, preferences, ctx) }));
    scored.sort((a, b) => b.match.overallScore - a.match.overallScore);
    const report = (done: number) => {
      try {
        options.onProgress?.(done, scored.length);
      } catch {
        // Progress is informational only.
      }
    };

    if (runtime.isEmbeddingModelAvailable() || runtime.isInstructModelAvailable()) {
      report(0);
      for (let i = 0; i < scored.length && Date.now() < deadline; i++) {
        if (i > 0 && i % 10 === 0) report(i);
        try {
          // A model call that never answers (a GPU driver that hangs, 2026-12-05: over ten
          // minutes) must not hold the ranking: it waits at most until the budget ends.
          scored[i].match = await withTimeout(
            this.scoreJobAsync(profile, scored[i].job, preferences, {
              allowLlm: i < llmTop,
              // The default top-few re-ranking stops if the GPU fails mid-ranking (see rankJobAsync).
              llmNeedsGpu: options.llmTop === undefined,
              runtime,
              ...ctx,
            }),
            Math.max(1_000, deadline - Date.now()),
            'A local model did not answer within the ranking time'
          );
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('A local model did not answer')) {
            runtime.markHung?.(err.message);
            break; // the rest keep their rule-based scores
          }
          // Keep the rule-based score for this job.
        }
      }
      scored.sort((a, b) => b.match.overallScore - a.match.overallScore);
    }
    report(scored.length);
    return scored;
  }

  public rankAllJobs(
    profile: UserProfile,
    jobs: JobPosting[],
    preferences?: UserPreferences
  ): ScoredJobItem[] {
    const ctx: RankContext = { skillRarity: skillRarity(jobs) };
    const scored = jobs.map((job) => ({
      job,
      match: this.scoreJob(profile, job, preferences, ctx),
    }));

    // Sort descending by overall match score
    scored.sort((a, b) => b.match.overallScore - a.match.overallScore);
    return scored;
  }

  public recordFeedback(jobId: string, profileId: string, feedback: 'relevant' | 'irrelevant'): {
    success: boolean;
    feedback: string;
    adjustedWeights: MatchWeights;
  } {
    const key = `${jobId}_${profileId}`;
    this.feedbackHistory.set(key, feedback);

    // Adaptive per-user weight tuning:
    // If user marks match as good, boost semantic + skill coverage slightly.
    // If bad, boost hard filters stricter gating.
    const currentWeights = this.getWeights(profileId);
    if (feedback === 'relevant') {
      currentWeights.skillCoverage = Math.min(0.40, currentWeights.skillCoverage + 0.02);
      currentWeights.semantic = Math.min(0.35, currentWeights.semantic + 0.01);
    } else {
      currentWeights.hardFilter = Math.min(0.35, currentWeights.hardFilter + 0.03);
    }

    this.userWeights.set(profileId, currentWeights);

    return {
      success: true,
      feedback,
      adjustedWeights: currentWeights,
    };
  }
}

export const defaultMatchingService = new MatchingService();
