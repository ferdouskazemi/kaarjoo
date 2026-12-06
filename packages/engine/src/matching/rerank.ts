import { commutePenalty, z, type JobPosting, type MatchResult, type UserPreferences, type UserProfile } from '@kaarjoo/shared';
import { rerankJobWithLlm } from '../ai/prompts.js';
import { defaultLlamaRuntime, type LocalLlamaRuntime } from '../ai/llamaRuntime.js';
import { evaluateHardFilters, type HardFilterResult } from './hardFilters.js';
import { defaultSemanticEmbedder } from './embeddings.js';
import { evaluateSkillCoverage, type SkillCoverageResult } from './skillCoverage.js';
import { academicFitFor, academicOverallScore, academicReason } from './academic.js';

export const RerankResultSchema = z.object({
  score: z.number().min(0).max(100),
  topReasons: z.array(z.string()).min(1).max(3),
  gaps: z.array(z.string()),
  redFlags: z.array(z.string()),
  whyNotHigher: z.string().optional(),
});
export type RerankResult = z.infer<typeof RerankResultSchema>;

export interface MatchWeights {
  hardFilter: number;
  semantic: number;
  skillCoverage: number;
  rerank: number;
}

export const DEFAULT_MATCH_WEIGHTS: MatchWeights = {
  hardFilter: 0.20,
  semantic: 0.30,
  skillCoverage: 0.30,
  rerank: 0.20,
};

/**
 * Deterministic rule-based fallback re-ranker used when no local GGUF instruct model is downloaded.
 */
export function evaluateRerank(
  profile: UserProfile,
  job: JobPosting,
  hardFilter: HardFilterResult,
  semantic: { overallSemanticScore: number; titleSimilarity: number; contentSimilarity: number },
  skillCoverage: SkillCoverageResult
): RerankResult {
  const topReasons: string[] = [];
  const gaps: string[] = [];
  const redFlags: string[] = [...hardFilter.redFlags];

  // 1. Synthesize primary match reason based on title and core domain
  if (semantic.titleSimilarity >= 60 && profile.targetTitles[0]) {
    topReasons.push(`Strong title and domain alignment with your background as "${profile.targetTitles[0]}"`);
  } else if (profile.experiences && profile.experiences.length > 0) {
    topReasons.push(`Relevant professional experience as "${profile.experiences[0].title}" at ${profile.experiences[0].company}`);
  }

  // 2. Synthesize skill coverage reason
  if (skillCoverage.matchedSkills.length >= 3) {
    const keySkills = skillCoverage.matchedSkills.slice(0, 3).join(', ');
    topReasons.push(`Covers key technical requirements: ${keySkills}`);
  } else if (skillCoverage.matchedSkills.length > 0) {
    topReasons.push(`Directly verified skills: ${skillCoverage.matchedSkills.join(', ')}`);
  }

  // 3. Synthesize transferable skills reason
  if (skillCoverage.transferableSkills.length > 0) {
    const t = skillCoverage.transferableSkills[0];
    topReasons.push(`Transferable expertise in ${t.category}: your ${t.candidateSkill} applies directly to ${t.jobSkill}`);
  } else if (job.remoteType === 'remote') {
    topReasons.push('100% remote opportunity compatible with your distributed work setup');
  }

  // No filler: every reason comes from the profile and the job (2026-12-05: a chemistry
  // instructor was told of her "record of shipping software" when fewer than two reasons were found).

  // Gaps from missing skills
  for (const missing of skillCoverage.missingSkills.slice(0, 4)) {
    gaps.push(`Missing explicit mention of ${missing} in resume`);
  }

  // Compute re-rank score
  let baseScore = Math.round(
    hardFilter.score * 0.2 +
    semantic.overallSemanticScore * 0.4 +
    skillCoverage.score * 0.4
  );

  if (redFlags.length > 0) {
    baseScore = Math.max(20, baseScore - redFlags.length * 15);
  }

  const score = Math.max(0, Math.min(100, baseScore));

  // "Why not higher?" explanation
  let whyNotHigher = 'This is an exceptional match across all dimensions.';
  if (score < 90) {
    if (gaps.length > 0) {
      whyNotHigher = `To achieve a higher score (90%+), consider tailoring your resume to emphasize experience with: ${skillCoverage.missingSkills.slice(0, 2).join(', ')}.`;
    } else if (semantic.titleSimilarity < 70) {
      whyNotHigher = `The job title differs slightly from your target title. Highlighting projects specifically focused on "${job.title}" can boost relevancy.`;
    }
  }

  return {
    score,
    topReasons: topReasons.slice(0, 3),
    gaps,
    redFlags,
    whyNotHigher,
  };
}

export interface RankContext {
  /** Skill rarity across the jobs ranked together (skillRarity). */
  skillRarity?: Map<string, number>;
  now?: number;
  /** The academic career track is on (pref.careerTrack "academic" or "both"). */
  academicTrack?: boolean;
  /** The academic profile (teaching years, courses taught), when the user has one. */
  academicProfile?: import('@kaarjoo/shared').AcademicProfile | null;
  /** The institution a job's employer is in the US college list ("UCLA" is a university), when known. */
  institutionOf?: (job: JobPosting) => string | undefined;
  /** The one-way drive from the user's home to the job, in minutes, when both places are known. */
  commuteMinutesOf?: (job: JobPosting) => number | undefined;
}

/** An academic posting's score, less the points for a long drive from home (commutePenalty). */
function academicScore(
  academic: NonNullable<ReturnType<typeof academicFitFor>>,
  job: JobPosting,
  weightedSemantic: number,
  hardFilterScore: number,
  rerankScore: number,
  ctx: RankContext
): number {
  const base = academicOverallScore(academic, weightedSemantic, hardFilterScore, rerankScore);
  return base - commutePenalty(academic.posting, ctx.commuteMinutesOf?.(job), job.remoteType === 'remote');
}

const DAY_MS = 86_400_000;

/** The academic qualification reason first, when the job is academic. */
function withAcademicReason(reasons: string[], academic: ReturnType<typeof academicFitFor>): string[] {
  const r = academic ? academicReason(academic) : null;
  return r ? [r, ...reasons.filter((x) => x !== r)].slice(0, Math.max(3, reasons.length)) : reasons;
}

/**
 * A small nudge for how fresh a posting is (career-agent's freshness curve, gentler): +3 within
 * 3 days, +2 within a week, 0 up to three weeks, then -1 per week down to -8. No date, no nudge.
 */
export function freshnessAdjustment(postedAt: string | undefined | null, now: number = Date.now()): number {
  const t = postedAt ? Date.parse(postedAt) : NaN;
  if (!Number.isFinite(t)) return 0;
  const days = Math.max(0, (now - t) / DAY_MS);
  if (days <= 3) return 3;
  if (days <= 7) return 2;
  if (days <= 21) return 0;
  return -Math.min(8, Math.ceil((days - 21) / 7));
}

/**
 * Computes full calibrated match between profile and job posting.
 */
export function rankJob(
  profile: UserProfile,
  job: JobPosting,
  preferences?: UserPreferences,
  weights: MatchWeights = DEFAULT_MATCH_WEIGHTS,
  ctx: RankContext = {}
): MatchResult {
  const academic = academicFitFor(profile, job, ctx.academicTrack, ctx.academicProfile, ctx.institutionOf);
  const hardFilter = evaluateHardFilters(profile, job, preferences, { skipFamilyCheck: academic !== null });
  const semantic = defaultSemanticEmbedder.computeSemanticMatch(profile, job);
  const skillCoverage = evaluateSkillCoverage(profile, job, { rarity: ctx.skillRarity });
  const rerank = evaluateRerank(profile, job, hardFilter, semantic, skillCoverage);

  let overallScore = 0;
  if (!hardFilter.passed) {
    // Penalize gated failures heavily
    overallScore = Math.min(25, Math.round(hardFilter.score * 0.4));
  } else {
    const weightedSemantic = Math.max(
      semantic.overallSemanticScore,
      Math.round(semantic.titleSimilarity * 0.65 + semantic.contentSimilarity * 0.35)
    );
    overallScore =
      (academic
        ? academicScore(academic, job, weightedSemantic, hardFilter.score, rerank.score, ctx)
        : Math.round(
            hardFilter.score * weights.hardFilter +
              weightedSemantic * weights.semantic +
              skillCoverage.score * weights.skillCoverage +
              rerank.score * weights.rerank
          )) + freshnessAdjustment(job.postedAt, ctx.now);
  }

  overallScore = Math.max(0, Math.min(100, overallScore));

  return {
    jobId: job.id,
    profileId: profile.id,
    overallScore,
    breakdown: {
      hardFilterScore: hardFilter.score,
      semanticScore: semantic.overallSemanticScore,
      skillCoverageScore: skillCoverage.score,
      llmRerankScore: rerank.score,
    },
    topReasons: withAcademicReason(rerank.topReasons, academic),
    matchedSkills: skillCoverage.matchedSkills,
    missingSkills: skillCoverage.missingSkills,
    redFlags: hardFilter.redFlags,
  };
}

/**
 * Full hybrid match pipeline: uses cached BGE-M3 neural embeddings + JSON-schema grammar LLM re-ranker
 * when local models are installed, falling back transparently to TF-IDF + rules when no model is loaded.
 */
export async function rankJobAsync(
  profile: UserProfile,
  job: JobPosting,
  preferences?: UserPreferences,
  weights: MatchWeights = DEFAULT_MATCH_WEIGHTS,
  runtime: LocalLlamaRuntime = defaultLlamaRuntime,
  options: {
    allowLlm?: boolean;
    /**
     * Skip the language model once the models run on the CPU. The GPU can fail during the ranking
     * itself (2026-12-06: out of video memory for the first embedding), and one CPU answer then
     * took longer than the whole ranking's time, so no job got its embedding score.
     */
    llmNeedsGpu?: boolean;
  } & RankContext = {}
): Promise<MatchResult & { scoringMode: 'local-ai' | 'rule-fallback'; embeddingMode: 'neural' | 'tfidf-fallback' }> {
  const academic = academicFitFor(profile, job, options.academicTrack, options.academicProfile, options.institutionOf);
  const hardFilter = evaluateHardFilters(profile, job, preferences, { skipFamilyCheck: academic !== null });
  const semantic = await defaultSemanticEmbedder.computeSemanticMatchAsync(profile, job, runtime);
  const skillCoverage = evaluateSkillCoverage(profile, job, { rarity: options.skillRarity });

  let rerank = evaluateRerank(profile, job, hardFilter, semantic, skillCoverage);
  let scoringMode: 'local-ai' | 'rule-fallback' = 'rule-fallback';

  const llmWanted = options.allowLlm !== false && runtime.isInstructModelAvailable();
  const llmOnCpu = llmWanted && options.llmNeedsGpu ? ((await runtime.usesCpuOnly?.().catch(() => true)) ?? false) : false;
  if (llmWanted && !llmOnCpu) {
    try {
      const llmRes = await rerankJobWithLlm(profile, job, hardFilter, semantic, skillCoverage, runtime);
      if (llmRes.usedLlm && llmRes.result) {
        rerank = llmRes.result;
        scoringMode = 'local-ai';
      }
    } catch {
      // Fallback safely to rule-based re-ranker
    }
  }

  let overallScore = 0;
  if (!hardFilter.passed) {
    overallScore = Math.min(25, Math.round(hardFilter.score * 0.4));
  } else {
    const weightedSemantic = Math.max(
      semantic.overallSemanticScore,
      Math.round(semantic.titleSimilarity * 0.65 + semantic.contentSimilarity * 0.35)
    );
    overallScore =
      (academic
        ? academicScore(academic, job, weightedSemantic, hardFilter.score, rerank.score, options)
        : Math.round(
            hardFilter.score * weights.hardFilter +
              weightedSemantic * weights.semantic +
              skillCoverage.score * weights.skillCoverage +
              rerank.score * weights.rerank
          )) + freshnessAdjustment(job.postedAt, options.now);
  }

  overallScore = Math.max(0, Math.min(100, overallScore));

  return {
    jobId: job.id,
    profileId: profile.id,
    overallScore,
    breakdown: {
      hardFilterScore: hardFilter.score,
      semanticScore: semantic.overallSemanticScore,
      skillCoverageScore: skillCoverage.score,
      llmRerankScore: rerank.score,
    },
    topReasons: withAcademicReason(rerank.topReasons, academic),
    matchedSkills: skillCoverage.matchedSkills,
    missingSkills: skillCoverage.missingSkills,
    redFlags: rerank.redFlags,
    scoringMode,
    embeddingMode: semantic.mode,
  };
}
