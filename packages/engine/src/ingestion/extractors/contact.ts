import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { ContactInfo } from '@kaarjoo/shared';
import { normalizeDigits } from '../normalizer.js';

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const LINKEDIN_REGEX = /https?:\/\/(www\.)?linkedin\.com\/in\/[a-zA-Z0-9_-]+/i;
const GITHUB_REGEX = /https?:\/\/(www\.)?github\.com\/[a-zA-Z0-9_-]+/i;

export interface RawTextPage {
  pageNumber: number;
  text: string;
}

export function extractContactInfo(pages: RawTextPage[]): ContactInfo | null {
  if (!pages.length) return null;

  const fullDocumentText = pages.map((p) => p.text).join('\n');
  const normalizedText = normalizeDigits(fullDocumentText);

  // 1. Extract Email
  const emailMatches = normalizedText.match(EMAIL_REGEX);
  const email = emailMatches ? emailMatches[0].toLowerCase() : '';

  if (!email) {
    // A valid profile requires at least an email or name
  }

  // 2. Extract Phone Number
  // Match potential phone number strings (digits with optional spaces, dashes, parentheses, plus)
  const phoneCandidates = normalizedText.match(/(?:\+?\d{1,4}[-.\s]?)?(?:\(?\d{2,4}\)?[-.\s]?)?\d{3,4}[-.\s]?\d{3,4}/g) || [];
  let detectedPhone: string | undefined;

  for (const candidate of phoneCandidates) {
    const cleaned = candidate.trim();
    if (cleaned.length < 8) continue;

    // Try parsing with country defaults
    const countries: Array<'AF' | 'IR' | 'US' | 'GB'> = ['AF', 'IR', 'US', 'GB'];
    for (const country of countries) {
      try {
        const parsed = parsePhoneNumberFromString(cleaned, country);
        if (parsed && parsed.isValid()) {
          detectedPhone = parsed.formatInternational();
          break;
        }
      } catch {
        // ignore
      }
    }
    if (!detectedPhone && cleaned.startsWith('+')) {
      try {
        const parsed = parsePhoneNumberFromString(cleaned);
        if (parsed && parsed.isPossible() && parsed.nationalNumber.length >= 7) {
          detectedPhone = parsed.formatInternational();
        }
      } catch {
        // ignore
      }
    }
    if (detectedPhone) break;
  }

  // 3. Extract Profile URLs
  const linkedinMatch = fullDocumentText.match(LINKEDIN_REGEX);
  const linkedinUrl = linkedinMatch ? linkedinMatch[0] : undefined;

  const githubMatch = fullDocumentText.match(GITHUB_REGEX);
  const githubUrl = githubMatch ? githubMatch[0] : undefined;

  // 4. Candidate Full Name from first page top lines
  const firstPageLines = pages[0].text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !EMAIL_REGEX.test(l) && !l.includes('http'));

  const candidateName = firstPageLines[0] || undefined;

  return {
    fullName: candidateName,
    email: email || undefined,
    phone: detectedPhone || undefined,
    location: extractLabelledLocation(fullDocumentText) ?? extractHeaderLocation(firstPageLines.slice(1, 6)),
    linkedinUrl,
    githubUrl,
  };
}

const LOCATION_LABEL = /^(?:location|address|city|based in|lives in|محل سکونت|محل زندگی|محل اقامت|آدرس|نشانی|شهر)\s*[:：]\s*(.*)$/i;

const COUNTRIES =
  /^(?:afghanistan|iran|pakistan|india|tajikistan|uzbekistan|turkmenistan|turkey|türkiye|united states(?: of america)?|usa|u\.s\.a?\.?|united kingdom|uk|england|scotland|ireland|germany|france|netherlands|belgium|luxembourg|switzerland|austria|italy|spain|portugal|poland|czechia|czech republic|sweden|norway|denmark|finland|estonia|canada|mexico|brazil|australia|new zealand|japan|china|south korea|singapore|malaysia|indonesia|philippines|united arab emirates|uae|qatar|saudi arabia|kuwait|oman|bahrain|jordan|egypt|kenya|nigeria|south africa|افغانستان|ایران)$/i;

/**
 * "Kandahar, Afghanistan" on its own in the header, right under the name (or as one part of
 * "Kabul, Afghanistan • +93 … • name@mail.com"): a place, when its last part names a country.
 */
export function extractHeaderLocation(headerLines: string[]): string | undefined {
  for (const line of headerLines) {
    for (const part of line.split(/\s*[|•·]\s*/)) {
      const value = part.trim().replace(/[.;]+$/, '');
      if (!value || value.length > 60 || /[\d@:]/.test(value)) continue;
      const pieces = value.split(/\s*[,،]\s*/).filter(Boolean);
      if (pieces.length < 2 || pieces.length > 3 || pieces.some((p) => p.split(/\s+/).length > 4)) continue;
      if (COUNTRIES.test(pieces[pieces.length - 1])) return value;
    }
  }
  return undefined;
}

/**
 * Where the applicant lives, when the résumé labels it ("Location: Kabul, Afghanistan",
 * "آدرس: تهران، ایران", also inside "Title | Email: … | Location: Dubai, UAE"), with the value
 * on the same line or the next one. Unlabelled places are left to the local AI, never guessed.
 */
export function extractLabelledLocation(text: string): string | undefined {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  for (let i = 0; i < lines.length; i++) {
    for (const part of lines[i].split(/\s*[|•·]\s*/)) {
      const m = LOCATION_LABEL.exec(part.trim());
      if (!m) continue;
      let value = m[1].trim();
      if (!value && i + 1 < lines.length && lines[i + 1].length <= 60 && !/[:@]/.test(lines[i + 1])) value = lines[i + 1];
      value = value.replace(/[.;,]+$/, '').trim();
      if (value && value.length <= 80 && !/@|https?:/i.test(value)) return value;
    }
  }
  return undefined;
}
