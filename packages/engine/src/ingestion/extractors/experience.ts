import * as chrono from 'chrono-node';
import { ExperienceItem } from '@kaarjoo/shared';
import { normalizeDigits } from '../normalizer.js';
import { joinWrappedLines } from './wrappedLines.js';

const JALALI_RANGE_REGEX =
  /(13[7-9]\d|14[0-1]\d)\s*(?:تا|-|–|—|به\s*مدت|to)\s*(13[7-9]\d|14[0-1]\d|تاکنون|اکنون|حال|present|current)/i;
const GREGORIAN_RANGE_REGEX =
  /(19[7-9]\d|20[0-3]\d)(?:[-/.](?:0?[1-9]|1[0-2]))?\s*(?:to|-|until|through|–|—)\s*(19[7-9]\d|20[0-3]\d|present|current|now)(?:[-/.](?:0?[1-9]|1[0-2]))?/i;

const ROLE_HINT_REGEX =
  /(?:^|[^a-zA-Z0-9_\u0600-\u06FF])(developer|engineer|designer|architect|manager|lead|director|analyst|consultant|specialist|intern|coordinator|administrator|programmer|scientist|frontend|front-end|backend|back-end|full[- ]?stack|devops|sre|qa|tester|accountant|auditor|bookkeeper|controller|treasurer|cpa|cashier|nurse|nursing|midwife|physician|doctor|pharmacist|clinician|officer|assistant|associate|representative|executive|supervisor|inspector|trainer|teacher|lecturer|professor|educator|counselor|researcher|fellow|advisor|adviser|technician|operator|کارشناس|مدیر|حسابدار|مالی|پرستار|پزشک|داکتر|مهندس|توسعه‌دهنده|برنامه‌نویس|طراح|تحلیلگر|پژوهشگر|محقق|مشاور|مسئول|دستیار|هماهنگ‌کننده|آموزگار|معلم|استاد|افسر)(?:$|[^a-zA-Z0-9_\u0600-\u06FF])/i;

// "Acme, Software Outsourcing Company • 2024": a header whose only date is one year.
const SINGLE_YEAR_HEADER = /^(.{2,80}?)\s*[•|·,–—-]\s*((?:19|20)\d{2})$/;

/** A line short enough to be a title or an employer, not a sentence or a "Tasks:" label. */
const nameLike = (text: string) => text.split(/\s+/).length <= 10 && !/[.!?:]$/.test(text.trim());

// "Software Outsourcing Company", "Design Agency": what the employer is, not where it is.
const ORG_DESCRIPTION_REGEX =
  /\b(?:company|agency|solutions|studio|startup|firm|outsourcing|consult(?:ing|ancy)|corporation|inc|ltd|llc|gmbh|group|services|enterprise|organi[sz]ation)\b|(?:شرکت|موسسه|مؤسسه|سازمان)/i;

/** Whether a "location" is really a description of the employer ("Software Outsourcing Company"). */
export function isEmployerDescription(text?: string | null): boolean {
  return Boolean(text && ORG_DESCRIPTION_REGEX.test(text));
}

/** The text after the employer's name as a location, unless it describes the employer. */
function placeFrom(parts: string[]): string | undefined {
  const place = parts.join(', ').trim();
  return place && !isEmployerDescription(place) ? place : undefined;
}

/**
 * The role in "Acted as a Freelancer to develop and design ..." or "Worked as an IT Officer at ...":
 * the job's own words, for a job whose header names no title.
 */
export function roleFromActedAs(line: string): string | null {
  const m =
    /^(?:acted|worked|working|served|serving|employed|engaged|hired)\s+as\s+(?:an?\s+|the\s+)?(.+?)(?=\s+(?:to|for|at|in|on|with|where|responsible|and|who|helping|supporting)\b|[,.;(]|$)/i.exec(
      line.trim()
    );
  const role = m?.[1]?.trim();
  if (!role || role.split(/\s+/).length > 4 || /^(?:part|member|one|key|team)\b/i.test(role)) return null;
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export function isDateLikeCandidate(text: string): boolean {
  const trimmed = normalizeDigits(text).trim();
  if (!trimmed) return true;
  if (JALALI_RANGE_REGEX.test(trimmed) || GREGORIAN_RANGE_REGEX.test(trimmed)) return true;
  if (/^[\d\s\-–—/.:تاکنون]+$/i.test(trimmed)) return true;
  if (/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}/i.test(trimmed)) return true;
  return false;
}

function parseDateSpan(line: string, normalizedLine: string) {
  const jalaliMatch = normalizedLine.match(JALALI_RANGE_REGEX);
  const gregMatch = normalizedLine.match(GREGORIAN_RANGE_REGEX);
  const parsedChronoDates = chrono.parse(line);
  const isDateLine = jalaliMatch !== null || gregMatch !== null || parsedChronoDates.length > 0;

  let startDate: string | undefined;
  let endDate: string | undefined;
  let isCurrent = false;

  if (jalaliMatch) {
    startDate = jalaliMatch[1];
    const endPart = jalaliMatch[2].toLowerCase();
    if (
      endPart.includes('تاکنون') ||
      endPart.includes('اکنون') ||
      endPart.includes('حال') ||
      endPart.includes('present') ||
      endPart.includes('current')
    ) {
      isCurrent = true;
    } else {
      endDate = endPart;
    }
  } else if (gregMatch) {
    startDate = gregMatch[1];
    const endPart = gregMatch[2].toLowerCase();
    if (endPart.includes('present') || endPart.includes('current') || endPart.includes('now')) {
      isCurrent = true;
    } else {
      endDate = endPart;
    }
  } else if (parsedChronoDates.length === 0 && SINGLE_YEAR_HEADER.test(normalizedLine)) {
    const m = SINGLE_YEAR_HEADER.exec(normalizedLine)!;
    if (nameLike(m[1])) return { isDateLine: true, startDate: m[2], endDate: undefined, isCurrent: false };
  } else if (parsedChronoDates.length > 0) {
    const first = parsedChronoDates[0];
    startDate = first.start.date().toISOString().slice(0, 7);
    if (first.end) {
      endDate = first.end.date().toISOString().slice(0, 7);
    } else if (/\b(present|current|now)\b|تاکنون|اکنون/i.test(line)) {
      isCurrent = true;
    }
  }

  return { isDateLine, startDate, endDate, isCurrent };
}

function stripDates(line: string): string {
  // Strip against normalized digits so Persian/Arabic numerals in dates (e.g. "۱۴۰۰ تا اکنون") are removed cleanly
  const normalized = normalizeDigits(line);
  const stripped = normalized
    .replace(/\([^)]*(?:19|20|13|14)\d{2}[^)]*\)/g, '')
    .replace(JALALI_RANGE_REGEX, '')
    .replace(GREGORIAN_RANGE_REGEX, '')
    .replace(/[\s•|·,–—-]+(?:19|20)\d{2}\s*$/, '')
    .replace(/^[-–—|•·,\s]+|[-–—|•·,\s]+$/g, '')
    .trim();
  if (!stripped || isDateLikeCandidate(stripped)) return '';
  // If no digits remain and original line had non-date text (like Persian text unchanged), preserve original punctuation/words minus date tail
  return line === normalized
    ? stripped
    : stripped;
}

function splitInlineTitleAndCompany(text: string): { title?: string; company?: string; location?: string } {
  const faCompanyMatch = text.match(/شرکت\s*[:：]\s*([^|—–\n]+)/);
  const faTitleMatch = text.match(/سمت\s*[:：]\s*([^|—–\n]+)/);
  if (faCompanyMatch || faTitleMatch) {
    return {
      company: faCompanyMatch?.[1]?.trim(),
      title: faTitleMatch?.[1]?.trim(),
    };
  }

  const atMatch = text.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
  if (atMatch) {
    return { title: atMatch[1].trim(), company: atMatch[2].trim() };
  }
  const sepMatch = text.match(/^(.+?)\s*(?:[|—–]|\s+-\s+)\s*(.+)$/);
  if (sepMatch) {
    const left = sepMatch[1].trim();
    const right = sepMatch[2].trim();
    if (ROLE_HINT_REGEX.test(right) && !ROLE_HINT_REGEX.test(left)) {
      return { company: left, title: right };
    }
    return { title: left, company: right };
  }
  return { title: text || undefined };
}

function resolveHeaderLines(pendingLines: string[]): { title?: string; company?: string; location?: string } {
  if (pendingLines.length === 0) return {};
  if (pendingLines.length === 1) {
    const only = pendingLines[0];
    if (only.includes(',') && !ROLE_HINT_REGEX.test(only)) {
      const parts = only.split(',').map((p) => p.trim()).filter(Boolean);
      return { company: parts[0], location: placeFrom(parts.slice(1)) };
    }
    return splitInlineTitleAndCompany(only);
  }

  const first = pendingLines[pendingLines.length - 2];
  const second = pendingLines[pendingLines.length - 1];
  // Check if either line contains inline separator (e.g. "Title | Company")
  if (/[|—–@]|\s+-\s+|\s+at\s+/i.test(second)) {
    return splitInlineTitleAndCompany(second);
  }
  if (ROLE_HINT_REGEX.test(first) && !ROLE_HINT_REGEX.test(second)) {
    return { title: first, company: second };
  }
  if (ROLE_HINT_REGEX.test(second) && !ROLE_HINT_REGEX.test(first)) {
    return { company: first, title: second };
  }
  return { title: first, company: second };
}

/**
 * Handles the common layout where the job title sits on its own line and the next line
 * carries "Company | City | 2021 - Present" (or "Company, City • 2021 - Present").
 * Without this, the company is read as the title and the city as the company.
 */
function titleLineAboveCompanyDateLine(
  pendingLines: string[],
  cleanedDateLine: string
): { title: string; company?: string; location?: string } | null {
  const above = pendingLines[pendingLines.length - 1];
  if (!above || !cleanedDateLine) return null;
  if (isDateLikeCandidate(above) || /[.!?:]$/.test(above) || above.split(/\s+/).length > 10) return null;
  if (ROLE_HINT_REGEX.test(cleanedDateLine)) return null;

  const parts = cleanedDateLine
    .split(/\s*[|•·]\s*|\s+[—–-]\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const hasSeparator = parts.length >= 2;
  if (!ROLE_HINT_REGEX.test(above) && !hasSeparator) return null;

  if (parts.length === 1 && parts[0].includes(',')) {
    const [company, ...loc] = parts[0].split(',').map((p) => p.trim()).filter(Boolean);
    return { title: above, company, location: placeFrom(loc) };
  }
  return { title: above, company: parts[0], location: placeFrom(parts.slice(1)) };
}

export function extractExperiences(sectionText: string): ExperienceItem[] {
  if (!sectionText.trim()) return [];

  // A bullet point or a list of tools that wraps onto the next line is one line again.
  const lines = joinWrappedLines(sectionText.split(/\r?\n/));
  const experiences: ExperienceItem[] = [];

  let currentItem: Partial<ExperienceItem> | null = null;
  let currentBullets: string[] = [];
  // "Technologies: React, Next.js, Figma" under a job: the tools that job used.
  let currentSkills: string[] = [];
  let skillsLineOpen = false;
  let pendingLines: string[] = [];
  // Lines read since the current job's header line: the line right after a company header is
  // its title even without a word such as "Developer" ("Develop and Create Website use HubSpot CMS").
  let linesSinceHeader = 0;

  const flushCurrent = () => {
    if (currentItem && (currentItem.title || currentItem.company)) {
      const safeTitle =
        currentItem.title && !isDateLikeCandidate(currentItem.title)
          ? currentItem.title
          : null;
      experiences.push({
        id: `exp_${Date.now()}_${experiences.length}`,
        title: safeTitle,
        company: currentItem.company ?? null,
        location: currentItem.location ?? null,
        startDate: currentItem.startDate ?? null,
        endDate: currentItem.endDate ?? null,
        isCurrent: currentItem.isCurrent ?? false,
        achievements: currentBullets,
        skillsUsed: Array.from(new Set(currentSkills)),
      });
    }
    currentItem = null;
    currentBullets = [];
    currentSkills = [];
    skillsLineOpen = false;
    pendingLines = [];
  };

  const addSkills = (list: string) => {
    for (const item of list.split(/[,;|•]/)) {
      const skill = item.replace(/\.$/, '').trim();
      if (skill && skill.length <= 40 && skill.split(/\s+/).length <= 4) currentSkills.push(skill);
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const sinceHeader = linesSinceHeader;
    linesSinceHeader++;
    const skillsLine = /^(technologies|technology|tech stack|stack|tools|tools used|tools & technologies|environment|skills used|تکنولوژی‌ها|فناوری‌ها|ابزارها)\s*[:：]\s*(.*)$/i.exec(line);
    if (currentItem && skillsLine) {
      addSkills(skillsLine[2]);
      // A long list wraps onto the next line ("…, Plaid," / "QuickBooks,").
      skillsLineOpen = /,\s*$/.test(skillsLine[2]);
      continue;
    }
    if (currentItem && skillsLineOpen && !/^[-*•·]/.test(line) && line.split(/\s+/).length <= 12 && !parseDateSpan(line, normalizeDigits(line)).isDateLine) {
      addSkills(line);
      skillsLineOpen = /,\s*$/.test(line);
      continue;
    }
    skillsLineOpen = false;
    const normalizedLine = normalizeDigits(line);
    const isBullet = /^[-*•·–—]\s*/.test(line) || /^\d+[.)]\s*/.test(line);
    const { isDateLine, startDate, endDate, isCurrent } = parseDateSpan(line, normalizedLine);

    if (isDateLine && !isBullet) {
      const cleaned = stripDates(line);
      const titleAbove = titleLineAboveCompanyDateLine(pendingLines, cleaned);
      const header = titleAbove
        ? titleAbove
        : cleaned
        ? splitInlineTitleAndCompany(cleaned)
        : resolveHeaderLines(pendingLines);
      pendingLines = [];

      if (titleAbove) {
        flushCurrent();
        currentItem = { ...titleAbove, startDate, endDate, isCurrent };
        linesSinceHeader = 0;
        continue;
      }

      // Two-line company-first header:
      // e.g. "INOLITIX, CA, United States • 2022 – Present"
      // followed by "Part-time Front-End Developer • UI & UX WordPress Designer (Aug 2022 – Current)"
      if (
        currentItem &&
        currentItem.company &&
        !currentItem.title &&
        cleaned &&
        (ROLE_HINT_REGEX.test(cleaned) || (sinceHeader === 0 && nameLike(cleaned)))
      ) {
        currentItem.title = cleaned;
        currentItem.startDate = startDate ?? currentItem.startDate;
        currentItem.endDate = endDate ?? currentItem.endDate;
        currentItem.isCurrent = isCurrent || currentItem.isCurrent;
        continue;
      }

      flushCurrent();
      linesSinceHeader = 0;

      const looksLikeCompanyLocationHeader =
        Boolean(cleaned) &&
        cleaned.includes(',') &&
        !ROLE_HINT_REGEX.test(cleaned);

      if (looksLikeCompanyLocationHeader) {
        const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
        currentItem = {
          company: parts[0],
          location: placeFrom(parts.slice(1)),
          startDate,
          endDate,
          isCurrent,
        };
      } else {
        currentItem = {
          title: header.title,
          company: header.company,
          location: header.location,
          startDate,
          endDate,
          isCurrent,
        };
      }
    } else if (isBullet && currentItem) {
      const cleanBullet = line.replace(/^[-*•·–—\d.)]+\s*/, '').trim();
      if (cleanBullet) {
        currentBullets.push(cleanBullet);
      }
    } else if (currentItem && !currentItem.title && !isBullet && sinceHeader <= 2 && roleFromActedAs(line)) {
      // "Acme , Software Outsourcing Company • 2024" / "Acted as a Freelancer to ...".
      currentItem.title = roleFromActedAs(line);
    } else if (currentItem && !currentItem.title && !isBullet && !isDateLikeCandidate(line) && nameLike(line)) {
      if (ROLE_HINT_REGEX.test(line) || currentItem.company !== line) {
        currentItem.title = line;
      }
    } else if (currentItem && !currentItem.company && !isBullet && !isDateLikeCandidate(line) && nameLike(line)) {
      currentItem.company = line;
    } else if (!isBullet) {
      pendingLines.push(line);
      if (pendingLines.length > 2) pendingLines.shift();
    }
  }

  flushCurrent();
  return experiences;
}
