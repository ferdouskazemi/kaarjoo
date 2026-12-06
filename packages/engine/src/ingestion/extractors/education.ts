import { EducationItem } from '@kaarjoo/shared';
import { normalizeDigits } from '../normalizer.js';

/**
 * Degree names as résumés write them, longest first, so "Bachelor of Science" wins over
 * "Bachelor" and "کارشناسی ارشد" over "کارشناسی". The matched text itself is kept as the degree
 * (forms and tailored résumés show it), never a level code such as "bachelor".
 */
const DEGREE_PHRASES: RegExp[] = [
  /\b(?:doctor of philosophy|ph\.?\s?d\.?|doctorate)\b/i,
  /\b(?:master of (?:science|arts|engineering|business administration|fine arts|education|laws)|master'?s(?: degree)?|m\.?\s?sc\.?|m\.?\s?eng\.?|mba|m\.?\s?a\.?|m\.?\s?s\.?)(?=[\s,.:;(|–—-]|$)/i,
  /\b(?:bachelor of (?:science|arts|engineering|business administration|fine arts|education|laws|technology)|bachelor'?s(?: degree)?|b\.?\s?sc\.?|b\.?\s?eng\.?|b\.?\s?tech\.?|b\.?\s?a\.?|b\.?\s?s\.?)(?=[\s,.:;(|–—-]|$)/i,
  /\b(?:associate(?:'s)? degree|associate of (?:science|arts))\b/i,
  /\b(?:high school diploma|high school)\b/i,
  /(?:دکتر[یا]|کارشناسی\s*ارشد|فوق\s*لیسانس|کارشناسی|لیسانس|فوق\s*دیپلم|کاردانی|دیپلم)/,
];

const INSTITUTION = /دانشگاه|دانشکده|university|college|institute|school of|academy|polytechnic|موسسه|مؤسسه|مکتب|آموزشگاه/i;

const JALALI_RANGE_REGEX = /(13[7-9]\d|14[0-1]\d)\s*(?:تا|-|–|to)\s*(13[7-9]\d|14[0-1]\d|تاکنون|اکنون|حال|present|current)/i;
const GREGORIAN_RANGE_REGEX = /(19[7-9]\d|20[0-3]\d)\s*(?:to|-|–|—)\s*(19[7-9]\d|20[0-3]\d|present|current|now)/i;

function findDegree(text: string): RegExpExecArray | null {
  for (const rx of DEGREE_PHRASES) {
    const m = rx.exec(text);
    if (m) return m;
  }
  return null;
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
// "2018 Jan", "Jan 2018", "2018" and ranges of them at the end of a line ("Kabul University, Kabul 2018 Jan").
// "2018 Jan – 2022 Dec", "Jan 2018 - Dec 2022", "09/2018 – 06/2022" (the owner's résumé read no dates).
const MONTH_YEAR = `(?:(?:19|20)\\d{2}\\s+${MONTH}|${MONTH}\\s+(?:19|20)\\d{2}|\\d{1,2}/(?:19|20)\\d{2})`;
const MONTH_RANGE_REGEX = new RegExp(`(${MONTH_YEAR})\\s*(?:-|–|—|to)\\s*(${MONTH_YEAR}|present|current)`, 'i');
const TRAILING_DATES = new RegExp(`(?:[\\s,(]+(?:(?:19|20)\\d{2}(?:\\s+${MONTH})?|${MONTH}\\s+(?:19|20)\\d{2}|present|current)(?:\\s*[-–—]|\\s+to)?)+\\)?\\s*$`, 'i');

const stripDates = (text: string) =>
  normalizeDigits(text)
    .replace(JALALI_RANGE_REGEX, ' ')
    .replace(GREGORIAN_RANGE_REGEX, ' ')
    .replace(TRAILING_DATES, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Degree and field of study from a part of a line: "Bachelor of Science in Computer Engineering",
 * "MSc, Software Engineering", "کارشناسی مهندسی نرم‌افزار", "کارشناسی ارشد in مهندسی کامپیوتر".
 */
export function splitDegreeAndField(part: string): { degree?: string; fieldOfStudy?: string } {
  const text = stripDates(part).replace(/^[\s,.:;|–—-]+|[\s,.:;|–—-]+$/g, '');
  const m = findDegree(text);
  if (!m) return {};
  const before = text.slice(0, m.index).trim();
  let degree = m[0].trim().replace(/[.,]$/, '');
  let rest = text.slice(m.index + m[0].length).trim();
  // "Bachelor of Science (Honours) in X": keep the bracket with the degree.
  const bracket = /^\([^)]*\)/.exec(rest);
  if (bracket) {
    degree = `${degree} ${bracket[0]}`;
    rest = rest.slice(bracket[0].length).trim();
  }
  // "Ph.D., Analytical Chemistry": the degree's own last dot and the comma are not the field.
  rest = rest.replace(/^[.,،:;–—\s-]+/, '').replace(/^(?:in|of|در|،|,|:|-|–|—)\s+/i, '').replace(/^[,،:–—-]\s*/, '').trim();
  const fieldOfStudy = rest || (before && !INSTITUTION.test(before) ? before : '');
  return { degree, fieldOfStudy: fieldOfStudy || undefined };
}

/**
 * "Ph.D. in Chemistry, Example University, Tehran, 2014" or "Example University, M.S. in Biology":
 * degree and school in one comma-separated part (2026-12-05: the whole line was read as the school,
 * with no degree). Returns null when the part is not both.
 */
function splitCombined(part: string): { degreeText: string; institutionText: string } | null {
  const segs = part.split(/\s*,\s*/).filter(Boolean);
  const d = segs.findIndex((s) => findDegree(s));
  const i = segs.findIndex((s, k) => k !== d && INSTITUTION.test(s) && !findDegree(s));
  if (d < 0 || i < 0) return null;
  if (d < i) return { degreeText: segs.slice(d, i).join(', '), institutionText: segs.slice(i).join(', ') };
  return { degreeText: segs.slice(d).join(', '), institutionText: segs.slice(i, d).join(', ') };
}

export function extractEducation(sectionText: string): EducationItem[] {
  if (!sectionText.trim()) return [];

  const lines = sectionText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items: EducationItem[] = [];
  let current: Partial<EducationItem> | null = null;

  const push = () => {
    if (current && (current.institution || current.degree)) {
      items.push({
        id: `edu_${Date.now()}_${items.length}`,
        institution: current.institution || '',
        degree: current.degree || '',
        fieldOfStudy: current.fieldOfStudy,
        startDate: current.startDate,
        endDate: current.endDate,
      });
    }
    current = null;
  };

  for (const line of lines) {
    // A note about a degree already listed ("Credential evaluation: ... (U.S. equivalency: Doctor of
    // Philosophy in Chemistry)") is not another degree (2026-12-05: it was read as a fourth one).
    if (/^(?:foreign\s+)?(?:credential|degree)\s+evaluation\b|\bu\.?\s?s\.?\s+equivalen(?:cy|t)\b/i.test(line)) continue;
    const normalizedLine = normalizeDigits(line);
    const jalali = normalizedLine.match(JALALI_RANGE_REGEX);
    const greg = normalizedLine.match(GREGORIAN_RANGE_REGEX);
    const monthRange = jalali || greg ? null : normalizedLine.match(MONTH_RANGE_REGEX);
    const startDate = jalali?.[1] ?? greg?.[1] ?? monthRange?.[1];
    const endDate = jalali?.[2] ?? greg?.[2] ?? monthRange?.[2];
    // A single year closing the line ("University of Example | 2014") is when the degree was earned.
    const year = startDate ? undefined : /(?:^|[\s,(|])((?:19|20)\d{2})\)?\.?$/.exec(normalizedLine)?.[1];

    const parts = line.split(/\s+[-–—|]\s+|\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
    let institutionPart = parts.find((p) => INSTITUTION.test(p) && !findDegree(p)) ?? parts.find((p) => INSTITUTION.test(p));
    let degreePart = parts.find((p) => p !== institutionPart && findDegree(p)) ?? (institutionPart ? undefined : parts.find((p) => findDegree(p)));
    if (institutionPart && !degreePart && findDegree(institutionPart)) {
      const combined = splitCombined(institutionPart);
      if (combined) {
        degreePart = combined.degreeText;
        institutionPart = combined.institutionText;
      }
    }
    const { degree, fieldOfStudy } = degreePart ? splitDegreeAndField(degreePart) : {};
    const institution = institutionPart ? stripDates(institutionPart) : undefined;

    if (degree || institution) {
      // A school on one line and its degree on the next (either order) are one entry.
      const cur = current as Partial<EducationItem> | null;
      const completes =
        cur &&
        ((institution && !degree && !cur.institution && cur.degree) || (degree && !institution && !cur.degree && cur.institution));
      if (!completes) {
        push();
        current = {};
      }
      const item = current as Partial<EducationItem>;
      if (institution) item.institution = institution;
      if (degree) item.degree = degree;
      if (fieldOfStudy) item.fieldOfStudy = fieldOfStudy;
      if (startDate) {
        item.startDate = startDate;
        item.endDate = endDate;
      } else if (year) item.endDate ??= year;
    } else if (startDate && current) {
      (current as Partial<EducationItem>).startDate = startDate;
      (current as Partial<EducationItem>).endDate = endDate;
    } else if (year && current && !(current as Partial<EducationItem>).endDate && /^[\s(]*(?:19|20)\d{2}[\s).]*$/.test(normalizedLine)) {
      (current as Partial<EducationItem>).endDate = year;
    }
  }
  push();
  return items;
}
