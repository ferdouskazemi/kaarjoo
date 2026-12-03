import type { CredentialItem, ProfileIssue, UserProfile } from '@kaarjoo/shared';
import { credentialsFromLines } from './documents.js';
import { parseDocument, type ParsedDocument } from './parsers/index.js';
import { detectSectionType, type SectionType } from './sections.js';
import { extractContactInfo } from './extractors/contact.js';
import { extractExperiences, isDateLikeCandidate, isEmployerDescription } from './extractors/experience.js';
import { summaryFromHeader, tidyProfile } from './tidy.js';
import { extractEducation } from './extractors/education.js';
import { extractSkills } from './extractors/skills.js';
import { normalizeDigits } from './normalizer.js';
import { buildFieldProvenance, computeProfileIssues } from './provenance.js';
import { extractResumeWithLlm, type ResumeModelRuntime, type VerifiedResume } from '../ai/profileExtraction.js';
import { defaultLlamaRuntime, type LocalLlamaRuntime } from '../ai/llamaRuntime.js';

export type ProfileProgressStage = 'reading' | 'ocr' | 'sections' | 'facts' | 'llm';

export interface ProfileProgressEvent {
  stage: ProfileProgressStage;
  page?: number;
  totalPages?: number;
}

export interface ExtractionResult {
  document: ParsedDocument;
  profile: UserProfile;
  issues: ProfileIssue[];
  extractionMode: 'rule+llm' | 'rule-only';
  droppedUnverifiedCount: number;
  tokensPerSec?: number;
  /** The model's reading after the text check, before merging (for evaluation and debugging). */
  llmReading?: VerifiedResume;
  /** Certificates and licenses the résumé lists (stored by the app apart from the profile). */
  credentials?: Array<Omit<CredentialItem, 'id' | 'source'>>;
}

export interface ExtractProfileOptions {
  useLlm?: boolean;
  runtime?: LocalLlamaRuntime;
  sourceFileId?: string;
  onProgress?: (event: ProfileProgressEvent) => void;
}

/**
 * Extracts a structured UserProfile from raw document text using deterministic rules,
 * optionally augmented by a local LLM gap-filler constrained by JSON-schema grammar & evidence verification.
 */
export async function extractProfileFromParsedDocument(
  document: ParsedDocument,
  options: ExtractProfileOptions = {}
): Promise<ExtractionResult> {
  if (document.isScanned) {
    options.onProgress?.({ stage: 'ocr', page: 1, totalPages: document.pageCount });
  }
  options.onProgress?.({ stage: 'sections' });
  // 1. Segment raw text into sections
  const sectionTexts = segmentSections(document);
  const credentials = credentialsFromLines(sectionTexts.certifications);

  options.onProgress?.({ stage: 'facts' });
  // 2. Extract facts with deterministic rule-based extractors
  const contact = extractContactInfo(document.pages.map((p) => ({ pageNumber: p.pageNumber, text: p.text }))) || {};

  const expText = sectionTexts.experience.join('\n');
  const experiences = extractExperiences(expText);

  const eduText = sectionTexts.education.join('\n');
  const education = extractEducation(eduText);

  const skillsText = [
    ...sectionTexts.skills,
    ...sectionTexts.experience,
    ...sectionTexts.contact,
    ...sectionTexts.summary,
    ...sectionTexts.projects,
    ...sectionTexts.unknown,
  ].join('\n');
  const skills = extractSkills(skillsText, sectionTexts.skills);

  // No "Summary" heading: the paragraph under the name and headline is the summary.
  const summary = sectionTexts.summary.join(' ') || summaryFromHeader(sectionTexts.contact) || undefined;

  const targetTitles = computeTargetTitles({
    contactLines: sectionTexts.contact,
    summary,
    fullName: contact.fullName ?? undefined,
    experiences,
    education,
  });

  const profile: UserProfile = {
    id: `profile_${Date.now()}`,
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    contact,
    summary,
    experiences,
    education,
    skills,
    languages: [],
    // The résumé's "Certifications" / "Licenses" lines (2026-12-03: they were never read).
    certifications: credentials.map((c) => c.name),
    targetTitles,
    workAuthorization: [],
  };

  let extractionMode: 'rule+llm' | 'rule-only' = 'rule-only';
  let droppedUnverifiedCount = 0;
  let tokensPerSec: number | undefined;
  let llmReading: VerifiedResume | undefined;

  // 3. Local AI reading (when an instruct model is installed): the model decides which written
  // text is the job title, company, degree, field of study, location...; every value it returns
  // must appear in the résumé, or it is dropped (see ai/profileExtraction.ts).
  if (options.useLlm !== false) {
    const llm = await readWithAi(document, profile, sectionTexts, options);
    if (llm) {
      extractionMode = 'rule+llm';
      droppedUnverifiedCount = llm.droppedCount;
      tokensPerSec = llm.tokensPerSec;
      llmReading = llm;
      mergeLlmResume(profile, llm);
    }
  }
  tidyProfile(profile);

  const sourceFileId = options.sourceFileId || document.fileName;
  const method = document.isScanned ? 'ocr' : 'rule';
  profile.fieldProvenance = buildFieldProvenance(document, profile, sourceFileId, method);
  const issues = computeProfileIssues(profile, { ocrConfidence: document.ocrConfidence });
  profile.issues = issues;

  return {
    document,
    profile,
    issues,
    extractionMode,
    droppedUnverifiedCount,
    tokensPerSec,
    llmReading,
    credentials,
  };
}

export function isValidTargetTitleCandidate(
  raw: string | null | undefined,
  excludedEntities: Set<string>
): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^[-–—|•·\s]+|[-–—|•·\s]+$/g, '');
  if (cleaned.length < 3 || cleaned.length > 75) return null;
  if (/@|https?:\/\/|linkedin\.com|github\.com/i.test(cleaned)) return null;
  if (/^(?:email|phone|location|address|ایمیل|تلفن|موبایل|لینکدین|موقعیت|آدرس)\s*[:：]/i.test(cleaned)) {
    return null;
  }
  if (isDateLikeCandidate(cleaned)) return null;
  // "Freelancer" (from "Acted as a Freelancer") is how the person worked, not a job to search for.
  if (/^(?:freelancer|freelance|self[- ]employed|contractor|volunteer)$/i.test(cleaned)) return null;
  // Reject strings containing Persian/Arabic digits or phone-like numbers
  if (/[\u06F0-\u06F9\u0660-\u0669]/.test(cleaned)) return null;
  if (/^\+?\d[\d\s()-]{4,}$/.test(normalizeDigits(cleaned))) return null;

  const norm = cleaned.toLowerCase().replace(/[\u200c\u200b\s]+/g, ' ').trim();
  if (excludedEntities.has(norm)) return null;
  return cleaned;
}

const TARGET_ROLE_HINT_RX =
  /(?:^|[^a-zA-Z0-9_؀-ۿ])(engineer|developer|designer|programmer|accountant|nurse|officer|manager|analyst|specialist|coordinator|director|researcher|architect|consultant|scientist|administrator|teacher|مهندس|توسعه|برنامه|حسابدار|پرستار|مدیر|کارشناس|طراح|تحلیلگر|مسئول)(?:$|[^a-zA-Z0-9_؀-ۿ])/i;
const EMPLOYMENT_PREFIX_RX = /^(?:part[- ]?time|full[- ]?time|freelance|contract(?:or)?|temporary|remote)\s*/i;

/**
 * Turns a raw title line into search-ready target titles. PDF text often glues an employment
 * type onto the title ("Part-timeFront-End Developer") and lists several roles on one line
 * ("Front-End Developer | UI & UX | WordPress Designer"); each role becomes its own candidate.
 */
export function splitTargetTitleCandidates(raw?: string | null): string[] {
  if (!raw) return [];
  const segments = raw
    .split(/\s*[|•·]\s*/)
    .map((seg) =>
      seg
        .replace(/\b(part[- ]?time|full[- ]?time|freelance)(?=[A-Z])/gi, '$1 ')
        .replace(EMPLOYMENT_PREFIX_RX, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);
  if (segments.length <= 1) return segments;
  const roles = segments.filter((seg) => TARGET_ROLE_HINT_RX.test(seg));
  return roles.length > 0 ? roles : segments.slice(0, 1);
}

function computeTargetTitles(args: {
  contactLines: string[];
  summary?: string;
  fullName?: string;
  experiences: Array<{ title?: string | null; company?: string | null }>;
  education: Array<{ institution?: string | null }>;
}): string[] {
  const excluded = new Set<string>();
  const addExcluded = (val?: string | null) => {
    if (!val) return;
    excluded.add(val.toLowerCase().replace(/[\u200c\u200b\s]+/g, ' ').trim());
  };
  addExcluded(args.fullName);
  for (const exp of args.experiences) addExcluded(exp.company);
  for (const edu of args.education) addExcluded(edu.institution);

  const candidates: string[] = [];
  const pushOne = (raw?: string | null) => {
    const valid = isValidTargetTitleCandidate(raw, excluded);
    if (!valid) return;
    const norm = valid.toLowerCase();
    if (!candidates.some((c) => c.toLowerCase() === norm)) {
      candidates.push(valid);
    }
  };
  const pushCandidate = (raw?: string | null) => {
    for (const title of splitTargetTitleCandidates(raw)) pushOne(title);
  };

  // 1. Most recent experience title(s)
  if (args.experiences.length > 0) {
    pushCandidate(args.experiences[0].title);
  }

  // 2. Headline lines in contact header (right under name, e.g. "مهندس هوش مصنوعی | AI & Machine Learning Engineer")
  const headlineRoleRx =
    /(?:^|[^a-zA-Z0-9_\u0600-\u06FF])(engineer|developer|designer|accountant|nurse|officer|manager|analyst|specialist|coordinator|director|researcher|architect|consultant|lead|مهندس|حسابدار|پرستار|مدیر|کارشناس|طراح|تحلیلگر)(?:$|[^a-zA-Z0-9_\u0600-\u06FF])/i;
  // Six lines: name, place, contacts and a "Resume" label can come before the headline
  // (owner's résumé: the headline was the fifth line and was missed).
  for (const line of args.contactLines.slice(0, 6)) {
    if (line.includes('@') || /^http/i.test(line)) continue;
    for (const part of line.split(/[|—]/)) {
      const trimmed = part.trim();
      if (
        trimmed &&
        trimmed.split(/\s+/).length <= 8 &&
        !trimmed.includes('،') &&
        !/^(?:تهران|کابل|هرات|kabul|tehran|iran|afghanistan)/i.test(trimmed) &&
        headlineRoleRx.test(trimmed)
      ) {
        pushCandidate(trimmed);
      }
    }
  }

  // 3. Summary headline if short sentence/title at start
  if (args.summary && candidates.length === 0) {
    const firstClause = args.summary.split(/[.\n]/)[0]?.trim();
    if (firstClause && firstClause.length <= 60 && headlineRoleRx.test(firstClause)) {
      pushCandidate(firstClause);
    }
  }

  return candidates.slice(0, 4);
}

/** The résumé's lines grouped under the section headings the rules recognise. */
export function segmentSections(document: ParsedDocument): Record<SectionType, string[]> {
  const sectionTexts: Record<SectionType, string[]> = {
    contact: [],
    summary: [],
    experience: [],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    projects: [],
    other: [],
    unknown: [],
  };
  let currentSection: SectionType = 'contact';
  for (const line of document.rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const detected = detectSectionType(trimmed);
    if (detected !== 'unknown') {
      currentSection = detected;
      continue;
    }
    sectionTexts[currentSection].push(trimmed);
  }
  return sectionTexts;
}

/** Whether the local AI would add anything to this reading (an instruct model, and on the CPU a part the rules left incomplete). */
export async function aiWouldHelp(profile: UserProfile, runtime: LocalLlamaRuntime = defaultLlamaRuntime): Promise<boolean> {
  const rt = runtime as unknown as ResumeModelRuntime;
  if (!rt.isInstructModelAvailable()) return false;
  const cpuOnly = (await rt.usesCpuOnly?.().catch(() => false)) ?? false;
  if (!cpuOnly) return true;
  const need = sectionsNeedingAi(profile);
  return need.header || need.jobs || need.education;
}

/** The model's reading of the parts that need it (null without a model or when it fails). */
async function readWithAi(
  document: ParsedDocument,
  profile: UserProfile,
  sectionTexts: Record<SectionType, string[]>,
  options: ExtractProfileOptions
): Promise<Awaited<ReturnType<typeof extractResumeWithLlm>> | null> {
  const runtime = (options.runtime ?? defaultLlamaRuntime) as unknown as ResumeModelRuntime;
  if (!runtime.isInstructModelAvailable()) return null;
  options.onProgress?.({ stage: 'llm' });
  try {
    // On the CPU each question takes 30-60 s: ask only about parts the rules could not read
    // completely (34 golden résumés: 17 questions instead of 102, 94.5% of fields right
    // instead of 95.4%). With a working GPU every part is asked about.
    const cpuOnly = (await runtime.usesCpuOnly?.().catch(() => false)) ?? false;
    const need = cpuOnly ? sectionsNeedingAi(profile) : { header: true, jobs: true, education: true };
    if (!need.header && !need.jobs && !need.education) return null;
    return await extractResumeWithLlm(
      {
        rawText: document.rawText,
        header: need.header ? [...sectionTexts.contact, ...sectionTexts.summary].join('\n') : '',
        experience: need.jobs ? sectionTexts.experience.join('\n') : '',
        education: need.education ? sectionTexts.education.join('\n') : '',
        skipHeader: !need.header,
        jobsWithoutBullets: cpuOnly,
      },
      runtime,
      (step, total) => options.onProgress?.({ stage: 'llm', page: step, totalPages: total })
    );
  } catch (err) {
    // The rules' reading stands; the failure is logged, not hidden.
    console.warn(`[profile] Local AI reading failed; using the rules only: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export interface AiRefinement {
  profile: UserProfile;
  /** Which parts the AI changed ("jobs", "education", "name", "location", "skills"). */
  changed: string[];
  ai: VerifiedResume | null;
}

/**
 * The second step of reading a résumé (owner, 2026-12-02: "show the result first, then let the
 * AI scan and improve it"): the model reads the parts the rules left incomplete and its verified
 * answers are merged into `profile`, which may already hold the user's own edits (the merge only
 * fills blanks and replaces values that read like sentences).
 */
export async function refineProfileWithAi(
  document: ParsedDocument,
  profile: UserProfile,
  options: ExtractProfileOptions = {}
): Promise<AiRefinement> {
  const ai = await readWithAi(document, profile, segmentSections(document), options);
  if (!ai) return { profile, changed: [], ai: null };
  return applyAiReading(profile, ai);
}

/** Merges an AI reading into a profile and says which parts changed. */
export function applyAiReading(profile: UserProfile, ai: VerifiedResume): AiRefinement {
  const merged: UserProfile = JSON.parse(JSON.stringify(profile));
  mergeLlmResume(merged, ai);
  tidyProfile(merged);
  // Values only: the merge may list a job's fields in another order or write a missing end date
  // as null, which is no change to show (the installed app said "AI improved your jobs" for that).
  const canon = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>)
            .filter(([, x]) => x !== null && x !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([k, x]) => [k, canon(x)])
        )
      : v;
  const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
  const changed: string[] = [];
  if (!same(profile.contact?.fullName, merged.contact?.fullName)) changed.push('name');
  if (!same(profile.contact?.location, merged.contact?.location)) changed.push('location');
  if (!same(profile.experiences, merged.experiences)) changed.push('jobs');
  if (!same(profile.education, merged.education)) changed.push('education');
  if (!same(profile.skills, merged.skills)) changed.push('skills');
  if (!same(profile.targetTitles, merged.targetTitles)) changed.push('titles');
  return { profile: merged, changed, ai };
}

export async function processAndExtractProfile(
  filePath: string,
  options: ExtractProfileOptions = {}
): Promise<ExtractionResult> {
  options.onProgress?.({ stage: 'reading' });
  const document = await parseDocument(filePath);
  return extractProfileFromParsedDocument(document, options);
}

const words = (t: string | null | undefined) =>
  new Set(
    (t ?? '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1)
  );

/** Share of the shorter text's words found in the other: a job the rules read as just "QA"
 * still matches the model's "QA Automation Lead, Oasis FinTech". */
function overlap(a: string, b: string): number {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  return [...A].filter((w) => B.has(w)).length / Math.min(A.size, B.size);
}

/** The unused item that best matches `key` (at least 60% of the shorter one's words), if any. */
function bestMatch<T>(key: string, items: T[], keyOf: (x: T) => string, used: Set<number>): number {
  let best = -1;
  let bestScore = 0.6 - 1e-9;
  items.forEach((it, i) => {
    if (used.has(i)) return;
    const s = overlap(key, keyOf(it));
    if (s >= bestScore) {
      best = i;
      bestScore = s;
    }
  });
  return best;
}

/**
 * Which parts of the résumé still need the model after the rules: the header when the name or
 * location is missing, jobs when one lacks a title, employer or start date (or none was found),
 * degrees when one lacks a school, degree or date. On the CPU each part takes 30-60 s, so a
 * part the rules read completely is not asked about.
 */
/**
 * A "title" or "employer" that reads like a sentence was picked from the wrong line (a table
 * résumé gave the employer "Built API contract tests and CI regression gates.").
 */
export function looksLikeName(v?: string | null): boolean {
  return Boolean(v) && v!.trim().split(/\s+/).length <= 6 && !/[.!?]$/.test(v!.trim());
}

/** A longer title ("Part-time Front-End Developer | UI & UX") but not a sentence about the work. */
export function looksLikeTitle(v?: string | null): boolean {
  const t = (v ?? '').trim();
  return (
    Boolean(t) &&
    t.split(/\s+/).length <= 10 &&
    !/[.!?]$/.test(t) &&
    !/^(acted|worked|working|responsible|implemented|developed|designed|built|managed|led|created|helped|assisted|served|supported|delivered|collaborated)\b/i.test(t)
  );
}

export function sectionsNeedingAi(profile: UserProfile): { header: boolean; jobs: boolean; education: boolean } {
  return {
    header: !profile.contact.fullName || !profile.contact.location,
    jobs:
      profile.experiences.length === 0 ||
      profile.experiences.some((j) => !(looksLikeName(j.title) && looksLikeName(j.company) && j.startDate)),
    education:
      profile.education.length === 0 ||
      profile.education.some((d) => !(d.institution && d.degree && (d.endDate || d.startDate))),
  };
}

export type MergePolicy = 'model-first' | 'rules-first';

/**
 * Combines the rules' reading with the model's (already checked against the résumé text).
 * Email, phone and links always stay with the rules (exact patterns); skills are combined.
 *
 * - "rules-first" (default): the rules' values stand; the model fills what they left empty and
 *   replaces a job the rules read incompletely (no title, employer or start date). Jobs the
 *   rules missed are added; degrees only when the rules found none. Measured on the 34 golden
 *   résumés with Qwen3 4B: 91.4% of fields right with the rules alone, 94.8%+ with this.
 * - "model-first": the model's jobs and degrees replace the rules' (measured worse; kept to
 *   compare, see eval/scripts/measure-profile-extraction.ts --policy).
 */
export function mergeLlmResume(profile: UserProfile, llm: VerifiedResume, policy: MergePolicy = 'rules-first'): void {
  if (policy === 'model-first') {
    mergeModelFirst(profile, llm);
  } else {
    if (llm.fullName && !profile.contact.fullName) profile.contact.fullName = llm.fullName;
    if (llm.location && !profile.contact.location) profile.contact.location = llm.location;

    // Jobs
    const jobKey = (j: { title?: string | null; company?: string | null }) => `${j.title ?? ''} ${j.company ?? ''}`;
    // Complete = a plausible title and employer and a start date; a sentence in either field is
    // a misread line that the model's reading replaces.
    const jobComplete = (j: { title?: string | null; company?: string | null; startDate?: string | null }) =>
      Boolean(looksLikeName(j.title) && looksLikeName(j.company) && j.startDate);
    const usedJobs = new Set<number>();
    profile.experiences = profile.experiences.map((rule) => {
      const i = bestMatch(jobKey(rule), llm.experiences, jobKey, usedJobs);
      if (i < 0) return rule;
      usedJobs.add(i);
      const ai = llm.experiences[i];
      // "Software Outsourcing Company" is in the résumé but describes the employer, not a place.
      const aiPlace = ai.location && !isEmployerDescription(ai.location) ? ai.location : null;
      // The rules read this job's dates and saw no "present": the model may not make it current
      // (owner's résumé: a freelance job dated "• 2024" became a current job).
      const datedByRules = Boolean(rule.startDate) && !rule.isCurrent && !rule.endDate;
      if (!jobComplete(rule) && jobComplete(ai)) {
        const aiCurrent = ai.isCurrent && !datedByRules;
        return {
          ...rule,
          title: ai.title,
          company: ai.company,
          location: aiPlace || rule.location || null,
          startDate: ai.startDate,
          endDate: aiCurrent ? null : ai.endDate || null,
          isCurrent: aiCurrent,
          achievements: ai.achievements.length > 0 ? ai.achievements : rule.achievements,
        };
      }
      const endDate = rule.endDate || (ai.isCurrent && !datedByRules ? null : ai.endDate || null);
      // A plausible name wins over a misread sentence, whichever reading it came from.
      // The model may fill an empty field only with something that reads like a title or a name:
      // it once filled a missing title with "Acted as a Freelancer to develop and design ...".
      const pick = (r?: string | null, a?: string | null) =>
        looksLikeName(r) ? r! : looksLikeName(a) ? a! : r || (looksLikeTitle(a) ? a! : null);
      return {
        ...rule,
        title: pick(rule.title, ai.title),
        company: pick(rule.company, ai.company),
        location: rule.location || aiPlace || null,
        startDate: rule.startDate || ai.startDate || null,
        endDate,
        isCurrent: rule.isCurrent || (!endDate && ai.isCurrent && !datedByRules),
        achievements: rule.achievements?.length ? rule.achievements : ai.achievements,
      };
    });
    llm.experiences.forEach((ai, i) => {
      if (usedJobs.has(i) || !jobComplete(ai)) return;
      profile.experiences.push({
        id: `exp_${profile.experiences.length + 1}`,
        title: ai.title,
        company: ai.company,
        location: ai.location && !isEmployerDescription(ai.location) ? ai.location : null,
        startDate: ai.startDate,
        endDate: ai.isCurrent ? null : ai.endDate || null,
        isCurrent: ai.isCurrent,
        achievements: ai.achievements,
        skillsUsed: [],
      });
    });

    // Education
    const eduKey = (d: { institution?: string; degree?: string }) => `${d.institution ?? ''} ${d.degree ?? ''}`;
    const usedEdu = new Set<number>();
    profile.education = profile.education.map((rule) => {
      const i = bestMatch(eduKey(rule), llm.education, eduKey, usedEdu);
      if (i < 0) return rule;
      usedEdu.add(i);
      const ai = llm.education[i];
      // Field by field: the rules' degree text was more accurate than the model's (94% vs 74%).
      return {
        ...rule,
        institution: rule.institution || ai.institution,
        degree: rule.degree || ai.degree,
        fieldOfStudy: rule.fieldOfStudy || ai.fieldOfStudy || undefined,
        startDate: rule.startDate || ai.startDate || undefined,
        endDate: rule.endDate || ai.endDate || undefined,
      };
    });
    // Degrees the rules missed are added only when they found none: otherwise an unmatched
    // model entry was mostly the same degree spelled differently (4 duplicates in 34 résumés).
    const rulesFoundEducation = profile.education.length > 0;
    llm.education.forEach((ai, i) => {
      if (rulesFoundEducation || usedEdu.has(i) || !(ai.institution && ai.degree)) return;
      profile.education.push({
        id: `edu_${profile.education.length + 1}`,
        institution: ai.institution,
        degree: ai.degree,
        fieldOfStudy: ai.fieldOfStudy || undefined,
        startDate: ai.startDate || undefined,
        endDate: ai.endDate || undefined,
      });
    });
  }

  const known = new Set(profile.skills.map((sk) => sk.name.toLowerCase()));
  for (const name of llm.skills) {
    if (known.has(name.toLowerCase())) continue;
    known.add(name.toLowerCase());
    profile.skills.push({ id: `skill_${profile.skills.length + 1}`, name });
  }
  if (llm.certifications.length > 0 && profile.certifications.length === 0) profile.certifications = llm.certifications;
  if (llm.headline && !profile.targetTitles.some((t) => t.toLowerCase() === llm.headline.toLowerCase())) {
    profile.targetTitles = [llm.headline, ...profile.targetTitles].slice(0, 4);
  }
}

function mergeModelFirst(profile: UserProfile, llm: VerifiedResume): void {
  if (llm.fullName) profile.contact.fullName = llm.fullName;
  if (llm.location) profile.contact.location = llm.location;
  if (llm.experiences.length > 0) {
    const ruleJobs = profile.experiences;
    profile.experiences = llm.experiences.map((e, i) => {
      const rule = ruleJobs.find(
        (r) =>
          (r.company && e.company && r.company.toLowerCase().includes(e.company.toLowerCase())) ||
          (r.title && e.title && r.title.toLowerCase().includes(e.title.toLowerCase()))
      );
      return {
        id: `exp_${i + 1}`,
        title: e.title || rule?.title || null,
        company: e.company || rule?.company || null,
        location: e.location || rule?.location || null,
        startDate: e.startDate || rule?.startDate || null,
        endDate: e.isCurrent ? null : e.endDate || rule?.endDate || null,
        isCurrent: e.isCurrent || (!e.endDate && Boolean(rule?.isCurrent)),
        achievements: e.achievements.length > 0 ? e.achievements : (rule?.achievements ?? []),
        skillsUsed: rule?.skillsUsed ?? [],
      };
    });
  }
  if (llm.education.length > 0) {
    profile.education = llm.education.map((d, i) => ({
      id: `edu_${i + 1}`,
      institution: d.institution,
      degree: d.degree,
      fieldOfStudy: d.fieldOfStudy || undefined,
      startDate: d.startDate || undefined,
      endDate: d.endDate || undefined,
    }));
  }
}
