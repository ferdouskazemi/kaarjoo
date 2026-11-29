import type { ProfileIssue, UserProfile } from '@kaarjoo/shared';
import { parseDocument, type ParsedDocument } from './parsers/index.js';
import { detectSectionType, type SectionType } from './sections.js';
import { extractContactInfo } from './extractors/contact.js';
import { extractExperiences, isDateLikeCandidate } from './extractors/experience.js';
import { extractEducation } from './extractors/education.js';
import { extractSkills } from './extractors/skills.js';
import { normalizeDigits } from './normalizer.js';
import { buildFieldProvenance, computeProfileIssues } from './provenance.js';
import { extractProfileGapsWithLlm } from '../ai/prompts.js';
import type { LocalLlamaRuntime } from '../ai/llamaRuntime.js';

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
  const lines = document.rawText.split(/\r?\n/);
  const sectionTexts: Record<SectionType, string[]> = {
    contact: [],
    summary: [],
    experience: [],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    projects: [],
    unknown: [],
  };

  let currentSection: SectionType = 'contact';

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const detected = detectSectionType(trimmed);
    if (detected !== 'unknown') {
      currentSection = detected;
      continue;
    }

    sectionTexts[currentSection].push(trimmed);
  }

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
    ...sectionTexts.unknown,
  ].join('\n');
  const skills = extractSkills(skillsText, sectionTexts.skills);

  const summary = sectionTexts.summary.join(' ') || undefined;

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
    certifications: [],
    targetTitles,
    workAuthorization: [],
  };

  let extractionMode: 'rule+llm' | 'rule-only' = 'rule-only';
  let droppedUnverifiedCount = 0;
  let tokensPerSec: number | undefined;

  // 3. Optional Local LLM gap-fill (only verified evidence spans survive!)
  if (options.useLlm !== false) {
    options.onProgress?.({ stage: 'llm' });
    try {
      const llmRes = await extractProfileGapsWithLlm(document.rawText, profile, options.runtime);
      if (llmRes.usedLlm) {
        extractionMode = 'rule+llm';
        droppedUnverifiedCount = llmRes.droppedCount;
        tokensPerSec = llmRes.tokensPerSec;

        const gaps = llmRes.verifiedGaps;
        if (gaps.fullName && !profile.contact.fullName) {
          profile.contact.fullName = gaps.fullName.value;
        }
        if (gaps.email && !profile.contact.email) {
          profile.contact.email = gaps.email.value;
        }
        if (gaps.phone && !profile.contact.phone) {
          profile.contact.phone = gaps.phone.value;
        }
        if (gaps.skills) {
          const existingSkillNames = new Set(profile.skills.map((s) => s.name.toLowerCase()));
          for (const sk of gaps.skills) {
            if (!existingSkillNames.has(sk.name.toLowerCase())) {
              existingSkillNames.add(sk.name.toLowerCase());
              profile.skills.push({
                id: `skill_llm_${profile.skills.length + 1}`,
                name: sk.name,
                provenance: {
                  status: 'needs_review',
                  confidence: 0.9,
                  sourceFileId: document.fileName,
                  page: 1,
                  textSpan: sk.evidenceSpan,
                },
              });
            }
          }
        }
        if (gaps.experiences && profile.experiences.length === 0) {
          for (const exp of gaps.experiences) {
            profile.experiences.push({
              id: `exp_llm_${profile.experiences.length + 1}`,
              title: exp.title,
              company: exp.company,
              startDate: exp.startDate || null,
              endDate: exp.endDate,
              isCurrent: !exp.endDate || /present|current|اکنون/i.test(exp.endDate),
              achievements: [],
              skillsUsed: [],
            });
          }
        }
        if (gaps.education && profile.education.length === 0) {
          for (const edu of gaps.education) {
            profile.education.push({
              id: `edu_llm_${profile.education.length + 1}`,
              institution: edu.institution,
              degree: edu.degree,
            });
          }
        }
      }
    } catch {
      // Safe fallback to rule-only extraction if LLM fails or is unloaded
    }
  }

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
  for (const line of args.contactLines.slice(0, 4)) {
    if (line.includes('@') || /^http/i.test(line)) continue;
    for (const part of line.split(/[|—]/)) {
      const trimmed = part.trim();
      if (
        trimmed &&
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

export async function processAndExtractProfile(
  filePath: string,
  options: ExtractProfileOptions = {}
): Promise<ExtractionResult> {
  options.onProgress?.({ stage: 'reading' });
  const document = await parseDocument(filePath);
  return extractProfileFromParsedDocument(document, options);
}
