import type {
  TailoredResume,
  TruthfulnessCheckResult,
  UnsupportedClaim,
  UserProfile,
} from '@kaarjoo/shared';
import { calculateTotalExperienceYears } from '../matching/hardFilters.js';
import { extractSkillsFromText } from '../matching/skillCoverage.js';

function normalizeDigits(input: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  return input
    .replace(/[۰-۹]/g, (d) => String(persian.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(arabic.indexOf(d)));
}

/** Words that say the candidate took part, not that they led. */
const WEAK_ROLE = /\b(helped|assisted|supported|contributed|participated|took part|was involved|involved in|collaborated|worked with|aided)\b/i;
const STRONG_ROLE = /\b(led|lead|owned|spearheaded|directed|headed|managed|architected|drove|founded|oversaw|ran)\b/i;
/** Qualifiers that must survive a rewrite. */
const HEDGE = /\b(basic|basics of|familiar with|familiarity with|exposure to|some experience|introductory|beginner|learning|informally|part[- ]time|junior|intern(?:ship)?|no production use|academic|personal project)\b/i;

/** Percentages, "k"/"m"/"b" amounts and numbers of 100 or more: the figures a rewrite must not invent or move. */
function significantNumbers(text: string): string[] {
  const nums = normalizeDigits(text).match(/(?<![\w.])\d+(?:[.,]\d+)?(?:%|(?:k|m|b)\b)?/gi) || [];
  return nums.map((n) => n.toLowerCase()).filter((n) => /[%kmb]$/.test(n) || parseFloat(n) >= 100);
}

const wordSet = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));

/** The source bullet a rewritten one came from (most shared words, at least 40% of the shorter). */
function closestBullet(rewritten: string, sources: string[]): string | null {
  const a = wordSet(rewritten);
  let best: string | null = null;
  let bestScore = 0.4;
  for (const src of sources) {
    const b = wordSet(src);
    if (a.size === 0 || b.size === 0) continue;
    const shared = [...a].filter((w) => b.has(w)).length / Math.min(a.size, b.size);
    if (shared >= bestScore) {
      best = src;
      bestScore = shared;
    }
  }
  return best;
}

export class TruthfulnessGuard {
  /**
   * Builds verified ground truth facts from candidate profile.
   */
  public static buildGroundTruth(profile: UserProfile): {
    verifiedCompanies: Set<string>;
    verifiedTitles: Set<string>;
    verifiedDates: Set<string>;
    verifiedDegrees: Set<string>;
    verifiedInstitutions: Set<string>;
    verifiedSkills: Set<string>;
    verifiedYears: number;
    verifiedNumbers: Set<string>;
  } {
    const verifiedCompanies = new Set<string>();
    const verifiedTitles = new Set<string>();
    const verifiedDates = new Set<string>();
    const verifiedDegrees = new Set<string>();
    const verifiedInstitutions = new Set<string>();
    const verifiedSkills = new Set<string>();
    const verifiedNumbers = new Set<string>();

    for (const exp of profile.experiences || []) {
      if (exp.company) verifiedCompanies.add(exp.company.toLowerCase().trim());
      if (exp.title) verifiedTitles.add(exp.title.toLowerCase().trim());
      if (exp.startDate) verifiedDates.add(normalizeDigits(exp.startDate).toLowerCase().trim());
      if (exp.endDate) verifiedDates.add(normalizeDigits(exp.endDate).toLowerCase().trim());
      for (const sk of exp.skillsUsed || []) {
        verifiedSkills.add(sk.toLowerCase().trim());
      }
      // Extract numbers and percentages from original achievements and description
      const texts = [...(exp.achievements || []), exp.description || ''];
      for (const txt of texts) {
        const normTxt = normalizeDigits(txt);
        const nums = normTxt.match(/(?<![\w.])\d+(?:[.,]\d+)?(?:%|(?:k|m|b)\b)?/gi) || [];
        for (const n of nums) verifiedNumbers.add(n.toLowerCase());
      }
    }

    if (profile.summary) {
      const normSum = normalizeDigits(profile.summary);
      const nums = normSum.match(/(?<![\w.])\d+(?:[.,]\d+)?(?:%|(?:k|m|b)\b)?/gi) || [];
      for (const n of nums) verifiedNumbers.add(n.toLowerCase());
    }

    for (const edu of profile.education || []) {
      verifiedDegrees.add(edu.degree.toLowerCase().trim());
      verifiedInstitutions.add(edu.institution.toLowerCase().trim());
    }

    for (const s of profile.skills || []) {
      verifiedSkills.add(s.name.toLowerCase().trim());
    }

    for (const t of profile.targetTitles || []) {
      verifiedTitles.add(t.toLowerCase().trim());
    }

    const verifiedYears = calculateTotalExperienceYears(profile);

    return {
      verifiedCompanies,
      verifiedTitles,
      verifiedDates,
      verifiedDegrees,
      verifiedInstitutions,
      verifiedSkills,
      verifiedYears,
      verifiedNumbers,
    };
  }

  /**
   * Verifies tailored resume against profile ground truth.
   * Catches hallucinated employers, titles, dates, degrees, skills, inflated years, or exaggerated metrics.
   */
  public static verifyTailoredResume(
    profile: UserProfile,
    tailored: TailoredResume
  ): TruthfulnessCheckResult {
    const groundTruth = this.buildGroundTruth(profile);
    const verifiedClaims: string[] = [];
    const unsupportedClaims: UnsupportedClaim[] = [];

    // 1. Check Employers, Titles, and Dates in Experiences
    for (const exp of tailored.experiences) {
      const compLower = (exp.company ?? '').toLowerCase().trim();
      // An empty employer is missing, not invented (2026-12-02: a job read without its title
      // failed the whole résumé at 70).
      if (compLower && !groundTruth.verifiedCompanies.has(compLower)) {
        unsupportedClaims.push({
          claim: exp.company,
          field: 'experience.company',
          severity: 'high',
          reason: `Hallucinated employer: "${exp.company}" is not present in your verified profile history.`,
        });
      } else {
        verifiedClaims.push(`Verified employer: ${exp.company}`);
      }

      const titleLower = (exp.title ?? '').toLowerCase().trim();
      if (titleLower && groundTruth.verifiedTitles.size > 0 && !groundTruth.verifiedTitles.has(titleLower)) {
        unsupportedClaims.push({
          claim: exp.title,
          field: 'experience.title',
          severity: 'high',
          reason: `Unverified role title: "${exp.title}" does not match your recorded profile roles.`,
        });
      }

      const normStart = normalizeDigits(exp.startDate || '').toLowerCase().trim();
      if (normStart && groundTruth.verifiedDates.size > 0 && !groundTruth.verifiedDates.has(normStart)) {
        unsupportedClaims.push({
          claim: `${exp.company} startDate=${exp.startDate}`,
          field: 'experience.startDate',
          severity: 'medium',
          reason: `Date tampering detected: start date "${exp.startDate}" differs from profile record.`,
        });
      }
    }

    // 2. Check Education & Degrees
    for (const edu of tailored.education) {
      const degLower = edu.degree.toLowerCase().trim();
      const instLower = edu.institution.toLowerCase().trim();

      if (!groundTruth.verifiedDegrees.has(degLower)) {
        unsupportedClaims.push({
          claim: edu.degree,
          field: 'education.degree',
          severity: 'high',
          reason: `Unsupported degree: "${edu.degree}" was not found in your verified education facts.`,
        });
      } else {
        verifiedClaims.push(`Verified degree: ${edu.degree}`);
      }

      if (!groundTruth.verifiedInstitutions.has(instLower)) {
        unsupportedClaims.push({
          claim: edu.institution,
          field: 'education.institution',
          severity: 'high',
          reason: `Unsupported institution: "${edu.institution}" is not in your profile history.`,
        });
      } else {
        verifiedClaims.push(`Verified institution: ${edu.institution}`);
      }
    }

    // 3. Check Skill Categories against verified skills
    for (const cat of tailored.skillCategories || []) {
      for (const sk of cat.skills || []) {
        if (!groundTruth.verifiedSkills.has(sk.toLowerCase().trim())) {
          unsupportedClaims.push({
            claim: sk,
            field: 'skills',
            severity: 'high',
            reason: `Hallucinated skill: "${sk}" is not present in your verified profile skills.`,
          });
        }
      }
    }

    // 4. Check for Experience Duration Inflation in Summary (English & Persian)
    const summaryNorm = normalizeDigits(tailored.summary).toLowerCase();
    const yearsEnMatch = summaryNorm.match(/(\d+)\+?\s*years?(?:\s*of)?\s*experience/i);
    const yearsFaMatch = summaryNorm.match(/(\d+)\+?\s*سال\s*(?:سابقه|تجربه)/i);
    const claimedYearsStr = yearsEnMatch?.[1] || yearsFaMatch?.[1];
    if (claimedYearsStr) {
      const claimedYears = parseInt(claimedYearsStr, 10);
      if (claimedYears > groundTruth.verifiedYears + 2) {
        unsupportedClaims.push({
          claim: `${claimedYears} years of experience`,
          field: 'summary',
          severity: 'high',
          reason: `Inflated experience duration: claimed ${claimedYears} years, but verified profile duration is ~${groundTruth.verifiedYears} years.`,
        });
      } else {
        verifiedClaims.push(`Verified experience duration claim: ~${claimedYears} years`);
      }
    }

    // 5. Check for Exaggerated Metrics / Percentages in Achievements (English & Persian digits)
    for (const exp of tailored.experiences) {
      for (const ach of exp.tailoredAchievements) {
        const achNorm = normalizeDigits(ach);
        const nums = achNorm.match(/(?<![\w.])\d+(?:[.,]\d+)?(?:%|(?:k|m|b)\b)?/gi) || [];
        for (const num of nums) {
          const nLower = num.toLowerCase();
          const numericVal = parseFloat(nLower);
          const isSignificantMetric =
            nLower.endsWith('%') ||
            nLower.endsWith('k') ||
            nLower.endsWith('m') ||
            nLower.endsWith('b') ||
            numericVal >= 100;
          if (isSignificantMetric && !groundTruth.verifiedNumbers.has(nLower)) {
            unsupportedClaims.push({
              claim: `Metric "${num}" in "${ach.slice(0, 50)}..."`,
              field: 'experience.achievement',
              severity: 'medium',
              reason: `Unverified metric: quantitative figure "${num}" was not found in the original source resume.`,
            });
          }
        }
      }
    }

    // 6. Each rewritten bullet against its own job (resume-matcher's per-line fact check,
    // OpenApply's ownership and hedge rules, 2026-12-02): a metric from another job, "helped"
    // upgraded to "led", a qualifier such as "basic" dropped, or a tool the résumé never shows.
    const candidateSkillIds = new Set(
      extractSkillsFromText(
        [
          ...(profile.skills || []).map((s) => s.name),
          profile.summary || '',
          ...(profile.experiences || []).flatMap((e) => [e.title || '', ...(e.achievements || []), ...(e.skillsUsed || []), e.description || '']),
        ].join('\n')
      ).map((s) => s.escoId)
    );
    for (const exp of tailored.experiences) {
      const company = (exp.company ?? '').toLowerCase().trim();
      const source = (profile.experiences || []).find((e) => (e.company ?? '').toLowerCase().trim() === company);
      const sourceBullets = [...(source?.achievements ?? []), ...(exp.originalAchievements ?? [])];
      const jobNumbers = new Set(significantNumbers([...sourceBullets, source?.description ?? ''].join(' ')));
      for (const ach of exp.tailoredAchievements) {
        if (sourceBullets.length > 0) {
          for (const num of significantNumbers(ach)) {
            if (groundTruth.verifiedNumbers.has(num) && !jobNumbers.has(num)) {
              unsupportedClaims.push({
                claim: `Metric "${num}" under ${exp.company}`,
                field: 'experience.achievement',
                severity: 'medium',
                reason: `Metric moved between jobs: "${num}" belongs to another job in your résumé, not ${exp.company}.`,
              });
            }
          }
        }
        const twin = closestBullet(ach, sourceBullets);
        if (twin) {
          if (WEAK_ROLE.test(twin) && STRONG_ROLE.test(ach) && !STRONG_ROLE.test(twin)) {
            unsupportedClaims.push({
              claim: ach.slice(0, 80),
              field: 'experience.achievement',
              severity: 'high',
              reason: `Ownership upgraded: your résumé says "${WEAK_ROLE.exec(twin)?.[0]}", the tailored line says "${STRONG_ROLE.exec(ach)?.[0]}".`,
            });
          }
          const hedge = HEDGE.exec(twin)?.[0];
          if (hedge && !ach.toLowerCase().includes(hedge.toLowerCase())) {
            unsupportedClaims.push({
              claim: ach.slice(0, 80),
              field: 'experience.achievement',
              severity: 'low',
              reason: `Qualifier removed: your résumé says "${hedge}" here; the tailored line drops it.`,
            });
          }
        }
        for (const skill of extractSkillsFromText(ach)) {
          if (!candidateSkillIds.has(skill.escoId) && !groundTruth.verifiedSkills.has(skill.canonicalName.toLowerCase())) {
            unsupportedClaims.push({
              claim: skill.canonicalName,
              field: 'experience.achievement',
              severity: 'high',
              reason: `Unverified tool in a bullet: "${skill.canonicalName}" appears nowhere in your résumé.`,
            });
          }
        }
      }
    }

    let score = 100;
    for (const uc of unsupportedClaims) {
      if (uc.severity === 'high') score -= 30;
      else if (uc.severity === 'medium') score -= 15;
      else score -= 5;
    }

    score = Math.max(0, score);
    // A dropped qualifier is a warning to read, not a false claim.
    const isTruthful = unsupportedClaims.every((uc) => uc.severity === 'low');

    return {
      isTruthful,
      score,
      verifiedClaims,
      unsupportedClaims,
    };
  }

  /**
   * Verifies freeform generated text (such as a cover letter or screening answer)
   * against profile ground truth for inflated years or fabricated metrics.
   */
  public static verifyTextClaims(profile: UserProfile, text: string): TruthfulnessCheckResult {
    const groundTruth = this.buildGroundTruth(profile);
    const normText = normalizeDigits(text).toLowerCase();
    const verifiedClaims: string[] = [];
    const unsupportedClaims: UnsupportedClaim[] = [];

    const yearsEnMatch = normText.match(/(\d+)\+?\s*[-\s]?years?(?:\s*of)?\s*(?:experience|\w+\s+experience)?/i);
    const yearsFaMatch = normText.match(/(\d+)\+?\s*سال\s*(?:سابقه|تجربه)/i);
    const claimedYearsStr = yearsEnMatch?.[1] || yearsFaMatch?.[1];
    if (claimedYearsStr) {
      const claimedYears = parseInt(claimedYearsStr, 10);
      if (claimedYears > groundTruth.verifiedYears + 2) {
        unsupportedClaims.push({
          claim: `${claimedYears} years of experience`,
          field: 'text.years',
          severity: 'high',
          reason: `Inflated experience duration: claimed ${claimedYears} years vs verified ${groundTruth.verifiedYears} years.`,
        });
      }
    }

    const nums = normText.match(/(?:\b\d+(?:[\.,]\d+)?%|\b\d+(?:[\.,]\d+)?(?:k|m|b)\b)/gi) || [];
    for (const num of nums) {
      const nLower = num.toLowerCase();
      if (!groundTruth.verifiedNumbers.has(nLower)) {
        unsupportedClaims.push({
          claim: `Unverified metric "${num}"`,
          field: 'text.metric',
          severity: 'medium',
          reason: `Quantitative claim "${num}" does not appear in verified profile achievements.`,
        });
      }
    }

    let score = 100;
    for (const uc of unsupportedClaims) {
      score -= uc.severity === 'high' ? 30 : 15;
    }
    score = Math.max(0, score);

    return {
      isTruthful: unsupportedClaims.length === 0,
      score,
      verifiedClaims,
      unsupportedClaims,
    };
  }
}
