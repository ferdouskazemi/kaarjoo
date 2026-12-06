import type { JobPosting, UserProfile } from '@kaarjoo/shared';
import {
  CANONICAL_SKILLS_TAXONOMY,
  type CanonicalSkill,
} from '../ingestion/extractors/skills.js';

// Expanded canonical taxonomy with modern tech skills
export const EXTENDED_SKILLS_TAXONOMY: CanonicalSkill[] = [
  ...CANONICAL_SKILLS_TAXONOMY,
  { escoId: 'esco_vue', canonicalName: 'Vue.js', category: 'Frontend Frameworks', aliases: ['vue', 'vue.js', 'vuejs'] },
  { escoId: 'esco_nextjs', canonicalName: 'Next.js', category: 'Frontend Frameworks', aliases: ['next.js', 'nextjs', 'next'] },
  { escoId: 'esco_angular', canonicalName: 'Angular', category: 'Frontend Frameworks', aliases: ['angular', 'angularjs'] },
  { escoId: 'esco_tailwind', canonicalName: 'Tailwind CSS', category: 'Frontend Frameworks', aliases: ['tailwind', 'tailwindcss'] },
  { escoId: 'esco_java', canonicalName: 'Java', category: 'Programming Languages', aliases: ['java', 'جاوا'] },
  { escoId: 'esco_ruby', canonicalName: 'Ruby on Rails', category: 'Backend Frameworks', aliases: ['ruby', 'rails', 'ruby on rails'] },
  { escoId: 'esco_graphql', canonicalName: 'GraphQL', category: 'Distributed Systems', aliases: ['graphql'] },
  { escoId: 'esco_grpc', canonicalName: 'gRPC', category: 'Distributed Systems', aliases: ['grpc'] },
  { escoId: 'esco_mysql', canonicalName: 'MySQL', category: 'Databases', aliases: ['mysql'] },
  { escoId: 'esco_mongodb', canonicalName: 'MongoDB', category: 'Databases', aliases: ['mongodb', 'mongo'] },
  { escoId: 'esco_aws', canonicalName: 'AWS', category: 'Cloud Platforms', aliases: ['aws', 'amazon web services'] },
  { escoId: 'esco_gcp', canonicalName: 'GCP', category: 'Cloud Platforms', aliases: ['gcp', 'google cloud', 'google cloud platform'] },
  { escoId: 'esco_azure', canonicalName: 'Azure', category: 'Cloud Platforms', aliases: ['azure', 'microsoft azure'] },
  { escoId: 'esco_terraform', canonicalName: 'Terraform', category: 'DevOps & Tools', aliases: ['terraform'] },
  { escoId: 'esco_cicd', canonicalName: 'CI/CD', category: 'DevOps & Tools', aliases: ['ci/cd', 'ci cd', 'continuous integration', 'github actions'] },
  { escoId: 'esco_linux', canonicalName: 'Linux', category: 'DevOps & Tools', aliases: ['linux', 'لینوکس'] },
  { escoId: 'esco_distrib', canonicalName: 'Distributed Systems', category: 'Distributed Systems', aliases: ['distributed systems', 'سیستم‌های توزیع‌شده'] },
  { escoId: 'esco_designsys', canonicalName: 'Design Systems', category: 'Design & UI/UX', aliases: ['design system', 'design systems', 'سیستم طراحی'] },
  { escoId: 'esco_figma', canonicalName: 'Figma', category: 'Design & UI/UX', aliases: ['figma', 'فیگما'] },
  { escoId: 'esco_ml', canonicalName: 'Machine Learning', category: 'AI & Machine Learning', aliases: ['machine learning', 'ml', 'یادگیری ماشین'] },
  { escoId: 'esco_deeplearn', canonicalName: 'Deep Learning', category: 'AI & Machine Learning', aliases: ['deep learning', 'یادگیری عمیق'] },
  { escoId: 'esco_llm', canonicalName: 'LLMs', category: 'AI & Machine Learning', aliases: ['llm', 'llms', 'large language models'] },
];

/**
 * Extracts canonical skills mentioned in text.
 */
export function extractSkillsFromText(text: string): CanonicalSkill[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const matched: CanonicalSkill[] = [];
  const seenIds = new Set<string>();

  for (const skill of EXTENDED_SKILLS_TAXONOMY) {
    for (const alias of skill.aliases) {
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:^|[^a-zA-Z0-9_\u0600-\u06FF])${escaped}(?:$|[^a-zA-Z0-9_\u0600-\u06FF])`, 'i');
      if (regex.test(lower)) {
        // Guard ambiguous English verbs like "react quickly" / "react to" when lowercase
        if (alias === 'react') {
          const isTechReact = /\bReact(?:\.js|JS)?\b|\breact\.js\b|\breactjs\b/.test(text);
          const isVerbUsage = /\breact\s+(?:quickly|fast|slowly|calmly|appropriately|well|to|against)\b/i.test(text);
          if (isVerbUsage && !isTechReact) continue;
        }
        if (!seenIds.has(skill.escoId)) {
          seenIds.add(skill.escoId);
          matched.push(skill);
        }
        break;
      }
    }
  }

  return matched;
}

export interface SkillCoverageResult {
  score: number; // 0-100
  /** Matched job skills, most important first. */
  matchedSkills: string[];
  transferableSkills: Array<{ jobSkill: string; candidateSkill: string; category: string }>;
  /** Job skills the résumé lacks, required ones first. */
  missingSkills: string[];
  totalRequiredCount: number;
  /** A job ad too short to judge the skills (title only or a few lines): the score is pulled to neutral. */
  lowConfidence?: boolean;
}

export interface SkillCoverageContext {
  /** Per-skill weight 0.5-1 from how rare the skill is across the jobs being ranked (skillRarity). */
  rarity?: Map<string, number>;
}

// Letters and digits that may not touch a skill name ("go" in "Chicago", "react" in "reactive").
const WORD_CHARS = `a-zA-Z0-9_${String.fromCharCode(0x0600)}-${String.fromCharCode(0x06ff)}`;
const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Each skill's aliases compiled once (they were rebuilt for every job before). */
const COMPILED = EXTENDED_SKILLS_TAXONOMY.map((skill) => ({
  skill,
  rxs: skill.aliases.map((alias) => ({ alias, rx: new RegExp(`(?:^|[^${WORD_CHARS}])(${escapeRx(alias)})(?=$|[^${WORD_CHARS}])`, 'gi') })),
}));

const isVerbReact = (text: string) =>
  /\breact\s+(?:quickly|fast|slowly|calmly|appropriately|well|to|against)\b/i.test(text) && !/\bReact(?:\.js|JS)?\b|\breact\.js\b|\breactjs\b/.test(text);

/** Weight of a job ad line: required 3, unmarked 2, nice-to-have 1. */
type LineWeight = 1 | 2 | 3;

const REQUIRED_HEADING =
  /\b(requirements?|required|qualifications?|must[- ]haves?|what you('|’)?ll need|what you need|what we('|’)?re looking for|what you bring|you have|you bring|about you|who you are|your skills|your experience|minimum)\b/i;
const PREFERRED_HEADING = /\b(nice[- ]to[- ]haves?|bonus|preferred|pluses?|good to have|ideally|desirable|extra credit|a plus|not required|optional)\b/i;
const OTHER_HEADING = /\b(benefits|perks|what we offer|about us|about the company|who we are|compensation|salary|our values|equal opportunity|how to apply|the role|responsibilities|what you('|’)?ll do)\b/i;

function isHeading(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/^#{1,6}\s/.test(t)) return true;
  if (/^\*\*[^*]{2,80}\*\*:?$/.test(t) || /^__[^_]{2,80}__:?$/.test(t)) return true;
  return t.length <= 80 && /:$/.test(t) && t.split(/\s+/).length <= 8 && !/^[-*•]/.test(t);
}

/**
 * The skills a job asks for, each with how much it matters: in the title or a requirements
 * section 3, elsewhere 2, only under "nice to have" / "bonus" 1 (JobApplyAI-style weights).
 */
export function jobSkillWeights(job: Pick<JobPosting, 'title' | 'descriptionMarkdown' | 'requirements'>): Map<string, { skill: CanonicalSkill; weight: number }> {
  const out = new Map<string, { skill: CanonicalSkill; weight: number }>();
  const add = (skill: CanonicalSkill, weight: number) => {
    const prev = out.get(skill.escoId);
    if (!prev || weight > prev.weight) out.set(skill.escoId, { skill, weight });
  };
  const description = job.descriptionMarkdown || '';
  const verbReact = isVerbReact(`${job.title}\n${description}`);
  const scan = (text: string, weightAt: (index: number) => number) => {
    for (const { skill, rxs } of COMPILED) {
      for (const { alias, rx } of rxs) {
        if (alias === 'react' && verbReact) continue;
        rx.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = rx.exec(text))) {
          add(skill, weightAt(m.index));
          if (m[0].length === 0) rx.lastIndex++;
        }
      }
    }
  };
  scan(job.title || '', () => 3);
  scan((job.requirements || []).join('\n'), () => 3);

  // Weight per line of the description, from the section it sits in.
  const lines = description.split(/\r?\n/);
  const starts: number[] = [];
  const weights: LineWeight[] = [];
  let offset = 0;
  let section: LineWeight = 2;
  for (const line of lines) {
    if (isHeading(line)) {
      section = PREFERRED_HEADING.test(line) ? 1 : REQUIRED_HEADING.test(line) ? 3 : OTHER_HEADING.test(line) ? 2 : section;
    }
    starts.push(offset);
    // A single line can say it: "Bonus: experience with GraphQL".
    weights.push(PREFERRED_HEADING.test(line) && !isHeading(line) ? 1 : section);
    offset += line.length + 1;
  }
  scan(description, (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return weights[lo] ?? 2;
  });
  return out;
}

/**
 * How rare each skill is across the jobs being ranked, as a weight from 0.5 (in nearly every job,
 * e.g. Git) to 1 (in few), so a match on a distinctive skill counts more (JobSync's IDF idea).
 * Empty for fewer than 20 jobs, where rarity means little.
 */
export function skillRarity(jobs: Array<Pick<JobPosting, 'title' | 'descriptionMarkdown' | 'requirements'>>): Map<string, number> {
  const rarity = new Map<string, number>();
  if (jobs.length < 20) return rarity;
  const df = new Map<string, number>();
  for (const job of jobs) for (const id of jobSkillWeights(job).keys()) df.set(id, (df.get(id) ?? 0) + 1);
  const n = jobs.length;
  for (const [id, count] of df) {
    const idf = Math.log((n + 1) / (count + 1)) / Math.log(n + 1);
    rarity.set(id, 0.5 + 0.5 * Math.max(0, Math.min(1, idf)));
  }
  return rarity;
}

/** Credit for a skill only in the résumé's skills list, not shown in any job or summary. */
const LIST_ONLY_CREDIT = 0.8;
const NEUTRAL = 60;

/**
 * Evaluates skill coverage between user profile and job posting: each job skill counts by its
 * weight (required > unmarked > nice-to-have, and rarer skills more), a skill the résumé shows in
 * work counts fully and one only listed counts 0.8, a related skill half.
 */
export function evaluateSkillCoverage(profile: UserProfile, job: JobPosting, ctx: SkillCoverageContext = {}): SkillCoverageResult {
  // 1. The candidate's skills: shown in work (jobs, summary) or only listed.
  const shown = new Map<string, CanonicalSkill>();
  const listed = new Map<string, CanonicalSkill>();
  for (const s of profile.skills || []) {
    const matched = EXTENDED_SKILLS_TAXONOMY.find((t) => t.escoId === s.escoId || t.canonicalName.toLowerCase() === s.name.toLowerCase());
    if (matched) listed.set(matched.escoId, matched);
    else for (const f of extractSkillsFromText(s.name)) listed.set(f.escoId, f);
  }
  const workText = [
    profile.summary || '',
    ...(profile.experiences?.flatMap((e) => [e.title || '', ...e.achievements, ...(e.skillsUsed || [])]) || []),
  ].join('\n');
  for (const s of extractSkillsFromText(workText)) shown.set(s.escoId, s);
  const candidate = new Map<string, CanonicalSkill>([...listed, ...shown]);

  // 2. The job's skills with their weights.
  const jobSkills = Array.from(jobSkillWeights(job).values()).sort((a, b) => b.weight - a.weight);
  const words = (job.descriptionMarkdown || '').split(/\s+/).filter(Boolean).length;
  // Short ads with a structured requirements list are not thin.
  const thinAd = words < 80 && (job.requirements?.length ?? 0) === 0;

  if (jobSkills.length === 0) {
    // Nothing to compare: neutral, and lower when the ad is too short to say anything.
    return { score: thinAd ? 55 : 75, matchedSkills: [], transferableSkills: [], missingSkills: [], totalRequiredCount: 0, lowConfidence: thinAd || undefined };
  }

  const byCategory = new Map<string, CanonicalSkill[]>();
  for (const s of candidate.values()) byCategory.set(s.category, [...(byCategory.get(s.category) || []), s]);

  const matchedSkills: string[] = [];
  const transferableSkills: SkillCoverageResult['transferableSkills'] = [];
  const missingSkills: string[] = [];
  let earned = 0;
  let possible = 0;
  for (const { skill, weight } of jobSkills) {
    const w = weight * (ctx.rarity?.get(skill.escoId) ?? 1);
    possible += w;
    if (candidate.has(skill.escoId)) {
      matchedSkills.push(skill.canonicalName);
      earned += w * (shown.has(skill.escoId) ? 1 : LIST_ONLY_CREDIT);
      continue;
    }
    const related = byCategory.get(skill.category)?.[0];
    if (related) {
      transferableSkills.push({ jobSkill: skill.canonicalName, candidateSkill: related.canonicalName, category: skill.category });
      earned += w * 0.5;
    } else {
      missingSkills.push(skill.canonicalName);
    }
  }

  let score = possible > 0 ? (earned / possible) * 100 : 100;
  // One or two skills found say little: pull the score towards neutral (ai-job-search-agent's guard).
  const lowConfidence = jobSkills.length < 3 || thinAd;
  if (jobSkills.length < 3) score = NEUTRAL + (score - NEUTRAL) * (jobSkills.length / 3);
  if (thinAd) score = NEUTRAL + (score - NEUTRAL) * 0.6;

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    matchedSkills,
    transferableSkills,
    missingSkills,
    totalRequiredCount: jobSkills.length,
    lowConfidence: lowConfidence || undefined,
  };
}
