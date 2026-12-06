import { FormField, FormFieldOption, FilledFieldValue, ReviewChecklistItem, ExperienceItem, yearsOfExperience, degreeLevel, academicQuestionOf, academicAnswerKey } from '@kaarjoo/shared';

export { degreeLevel };
import { FormFillerContext } from './types.js';
import { matchOption } from './matcher.js';

export interface MappedFieldInfo {
  value: string | boolean;
  option?: FormFieldOption;
  confidence: number;
  source: 'profile' | 'answer_bank' | 'preferences' | 'eeo_default' | 'user' | 'ai';
  category: 'contact' | 'documents' | 'screening' | 'eeo' | 'custom';
  /** Other spellings tried when picking a dropdown option (e.g. "March" and "03"). */
  alternatives?: string[];
  /** Demographic question: only the decline / prefer-not-to-say option may be chosen. */
  eeo?: boolean;
  /** File fields: the name the employer sees (e.g. "Jane Doe - Resume.pdf"), not the stored name. */
  uploadName?: string;
  /** Dropdowns with a search box: what to type to get suggestions (e.g. just the city). */
  searchText?: string;
}

export interface FieldMappingResult {
  mappedValues: Map<string, MappedFieldInfo>;
  filledFields: FilledFieldValue[];
  reviewChecklist: ReviewChecklistItem[];
  missingRequiredFields: string[];
}

/** Saved-answer keys a canonical screening field reads, first match wins. */
export const ANSWER_KEYS: Record<string, string[]> = {
  work_authorization: ['work_authorization', 'work_auth'],
  visa_sponsorship: ['visa_sponsorship'],
  age_18: ['age_18'],
  how_heard: ['how_heard'],
  relocation: ['relocation'],
  onsite: ['onsite'],
  notice_period: ['notice_period'],
  salary: ['salary'],
  years_of_experience: ['years_of_experience', 'experience_years'],
  government_official: ['government_official'],
  government_relative: ['government_relative'],
  referral: ['referral'],
  pronouns: ['pronouns'],
  us_person: ['us_person'],
  security_clearance: ['security_clearance'],
  employee_relative: ['employee_relative'],
  travel: ['travel'],
};

/**
 * Résumé facts the applicant can correct in "Application answers". A value saved under one of
 * these keys is what forms receive instead of the value read from the résumé.
 */
export const CV_OVERRIDE_KEYS = ['current_company', 'current_title', 'education_school', 'education_degree', 'education_field', 'education_end_year'] as const;

const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

/** "Austin, TX, United States" -> { name: "Texas", code: "TX" } (US locations only). */
export function usStateFromLocation(location: string): { name: string; code: string } | null {
  for (const part of location.split(',').map((p) => p.trim())) {
    const code = part.toUpperCase();
    if (US_STATES[code]) return { name: US_STATES[code], code };
    const entry = Object.entries(US_STATES).find(([, name]) => name.toLowerCase() === part.toLowerCase());
    if (entry) return { name: entry[1], code: entry[0] };
  }
  return null;
}
const KNOWN_ANSWER_KEYS = new Set(Object.values(ANSWER_KEYS).flat().concat(['cover_letter']));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function normalizeQuestion(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Finds a saved free-form answer whose question matches this label (exact, contained or close wording). */
export function findAnswerBankMatch(label: string, answers: Record<string, string>): { value: string; confidence: number } | null {
  const normLabel = normalizeQuestion(label);
  if (!normLabel) return null;
  const entries = Object.entries(answers).filter(([q, a]) => a && !KNOWN_ANSWER_KEYS.has(q) && !q.startsWith('academic:'));

  for (const [qKey, aVal] of entries) {
    if (normalizeQuestion(qKey) === normLabel) return { value: aVal, confidence: 0.98 };
  }

  const labelTokens = new Set(normLabel.split(' ').filter((t) => t.length > 1));
  if (labelTokens.size === 0) return null;
  let bestScore = 0;
  let bestVal: string | null = null;
  for (const [qKey, aVal] of entries) {
    const normKey = normalizeQuestion(qKey);
    if (normKey.length >= 12 && (normLabel.includes(normKey) || normKey.includes(normLabel))) return { value: aVal, confidence: 0.88 };
    const keyTokens = new Set(normKey.split(' ').filter((t) => t.length > 1));
    if (keyTokens.size === 0) continue;
    let overlap = 0;
    for (const t of labelTokens) if (keyTokens.has(t)) overlap++;
    const union = new Set([...labelTokens, ...keyTokens]).size;
    const jaccard = union > 0 ? overlap / union : 0;
    if (jaccard > bestScore && jaccard >= 0.6) {
      bestScore = jaccard;
      bestVal = aVal;
    }
  }
  return bestVal ? { value: bestVal, confidence: Math.min(0.85, 0.6 + bestScore * 0.25) } : null;
}

/** "Jane Doe - Resume.pdf": a readable upload name built from the applicant's name. */
export function uploadFileName(fullName: string, kind: string, storedPath?: string): string | undefined {
  if (!storedPath) return undefined;
  const ext = (/\.[a-z0-9]{2,5}$/i.exec(storedPath)?.[0] ?? '.pdf').toLowerCase();
  const name = fullName
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${name ? `${name} - ` : ''}${kind}${ext}`;
}

/** "Austin, TX, United States" -> "United States"; "Kabul, Afghanistan" -> "Afghanistan". */
export function countryFromLocation(location: string): string {
  const parts = location
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  const last = parts[parts.length - 1];
  if (/^(us|usa|u\.s\.a?\.?|united states( of america)?)$/i.test(last) || /^[A-Z]{2}$/.test(last)) return 'United States';
  return parts.length > 1 ? last : '';
}

/** "2021-03", "03/2021" or "March 2021" -> { month: "March", monthNumber: "03", year: "2021" }. */
export function splitDate(value?: string | null): { month?: string; monthNumber?: string; year?: string } {
  if (!value) return {};
  const iso = /^(\d{4})-(\d{1,2})/.exec(value);
  const slash = /^(\d{1,2})\/(\d{4})/.exec(value);
  const named = /([A-Za-z]+)\s+(\d{4})/.exec(value);
  let month: number | undefined;
  let year: string | undefined;
  if (iso) [year, month] = [iso[1], Number(iso[2])];
  else if (slash) [month, year] = [Number(slash[1]), slash[2]];
  else if (named) {
    const idx = MONTHS.findIndex((m) => m.toLowerCase().startsWith(named[1].toLowerCase().slice(0, 3)));
    if (idx >= 0) month = idx + 1;
    year = named[2];
  } else if (/^\d{4}$/.test(value.trim())) year = value.trim();
  return {
    month: month ? MONTHS[month - 1] : undefined,
    monthNumber: month ? String(month).padStart(2, '0') : undefined,
    year,
  };
}

function answerFor(canonical: string, answers: Record<string, string>): string | undefined {
  for (const key of ANSWER_KEYS[canonical] ?? []) {
    const v = answers[key];
    if (v !== undefined && String(v).trim() !== '') return String(v).trim();
  }
  return undefined;
}

/**
 * "Have you previously worked for Coinbase?" is answered from the résumé: "Yes" only when the
 * company the form belongs to appears among the applicant's experiences.
 */
function previouslyEmployedAnswer(field: FormField, context: FormFillerContext): string | undefined {
  const asked = (context.company || '').trim().toLowerCase();
  const label = field.label.toLowerCase();
  // Only for questions about THIS employer ("…by Coinbase…", "…worked for us…"); never for
  // e.g. "Are you a current or former U.S. Government employee?".
  const aboutThisEmployer = (asked.length > 1 && label.includes(asked)) || /\b(us|our company|this company)\b/.test(label);
  if (!aboutThisEmployer) return undefined;
  const current = /\b(current|currently)\b/.test(label) && !/\b(former|previously|ever|before)\b/.test(label);
  const matches = context.profile.experiences.filter((e: ExperienceItem) => {
    const c = (e.company || '').toLowerCase();
    return c.length > 1 && asked.length > 1 && (c.includes(asked) || asked.includes(c));
  });
  if (current) return matches.some((e: ExperienceItem) => e.isCurrent) ? 'Yes' : 'No';
  return matches.length > 0 ? 'Yes' : 'No';
}

/**
 * Maps detected form fields to the applicant's profile, saved answers and EEO defaults.
 *
 * Safety rules:
 * - a question with options (radio group, select, dropdown) only ever gets one of ITS options;
 *   if the answer matches none, the question is left for the user;
 * - consents and acknowledgements are never ticked automatically;
 * - demographic (EEO) questions only ever get the decline / prefer-not-to-say option.
 */
export function mapFields(fields: FormField[], context: FormFillerContext): FieldMappingResult {
  const { profile, tailoredResumePath, coverLetterText, answers = {} } = context;
  const mappedValues = new Map<string, MappedFieldInfo>();
  const filledFields: FilledFieldValue[] = [];
  const reviewChecklist: ReviewChecklistItem[] = [];
  const missingRequiredFields: string[] = [];

  const fullName = (profile.contact.fullName || '').trim();
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || '';
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';
  const location = profile.contact.location || '';
  const currentExp = profile.experiences.find((e: ExperienceItem) => e.isCurrent) || profile.experiences[0];
  const education = profile.education?.[0] as
    | { institution?: string; degree?: string; fieldOfStudy?: string; field?: string; startDate?: string; endDate?: string }
    | undefined;
  const start = splitDate(currentExp?.startDate);
  const end = splitDate(currentExp?.endDate);

  for (const field of fields) {
    let value: string | boolean | undefined;
    let alternatives: string[] | undefined;
    let confidence = 0.95;
    let category: MappedFieldInfo['category'] = 'custom';
    let source: MappedFieldInfo['source'] = 'profile';
    let eeo = false;
    let uploadName: string | undefined;
    let searchText: string | undefined;
    const canonical = field.canonicalField;
    const override =
      canonical && (CV_OVERRIDE_KEYS as readonly string[]).includes(canonical) ? String(answers[canonical] ?? '').trim() : '';
    if (override) source = 'preferences';

    switch (canonical) {
      case 'first_name':
        value = firstName;
        category = 'contact';
        break;
      case 'last_name':
        value = lastName;
        category = 'contact';
        break;
      case 'full_name':
        value = fullName;
        category = 'contact';
        break;
      case 'preferred_name': {
        const preferred = String(answers['preferred_name'] ?? '').trim();
        value = preferred || firstName || undefined;
        source = preferred ? 'preferences' : 'profile';
        category = 'contact';
        break;
      }
      case 'email':
        value = profile.contact.email || '';
        category = 'contact';
        break;
      case 'phone':
        value = profile.contact.phone || '';
        category = 'contact';
        break;
      case 'location': {
        value = location;
        category = 'contact';
        // Place-search dropdowns (Google suggestions on Greenhouse) find "Austin", not the full line.
        const city = location.split(',')[0]?.trim();
        const st = usStateFromLocation(location);
        if (city && city !== location) {
          searchText = city;
          alternatives = [st ? `${city}, ${st.name}` : '', st ? `${city}, ${st.code}` : '', city].filter(Boolean);
        }
        break;
      }
      case 'country':
        value = countryFromLocation(location);
        category = 'contact';
        break;
      case 'state': {
        const st = countryFromLocation(location) === 'United States' ? usStateFromLocation(location) : null;
        value = st?.name;
        alternatives = st ? [st.code] : undefined;
        category = 'contact';
        break;
      }
      case 'linkedin':
        value = profile.contact.linkedinUrl || '';
        category = 'contact';
        break;
      case 'github':
        value = profile.contact.githubUrl || '';
        category = 'contact';
        break;
      case 'portfolio':
        value = profile.contact.portfolioUrl || '';
        category = 'contact';
        break;
      case 'resume': {
        // For a faculty post the academic CV (when written) is the résumé to send.
        const cv = context.academicDocuments?.cv;
        value = cv || tailoredResumePath || undefined;
        uploadName = uploadFileName(fullName, cv ? 'CV' : 'Resume', cv || tailoredResumePath);
        category = 'documents';
        break;
      }
      case 'teaching_philosophy':
      case 'research_statement':
      case 'diversity_statement':
      case 'equivalency_document':
      case 'references_document':
      case 'recommendation_letters':
      case 'other_document':
      case 'teaching_evaluations':
      case 'evaluation_document':
      case 'transcripts':
      case 'photo':
      case 'license_document':
      case 'certificate_document': {
        // Only a document Kaarjoo has: one the user finished in the app, or their own uploaded
        // transcript, evaluation, license, certificate or photo; otherwise left for the user.
        const path = context.academicDocuments?.[canonical];
        value = path || undefined;
        uploadName = path ? uploadFileName(fullName, canonical.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), path) : undefined;
        category = 'documents';
        break;
      }
      case 'cover_letter':
        if (field.type === 'file') {
          // "Cover letter" / "Additional attachments (cover letter, portfolio…)" upload fields.
          value = context.coverLetterPath || undefined;
          uploadName = uploadFileName(fullName, 'Cover Letter', context.coverLetterPath);
        } else {
          value = coverLetterText || answers['cover_letter'] || undefined;
          source = coverLetterText ? 'profile' : 'answer_bank';
        }
        category = 'documents';
        break;
      case 'current_company':
        value = override || currentExp?.company || undefined;
        category = 'contact';
        break;
      case 'current_title':
        value = override || currentExp?.title || undefined;
        category = 'contact';
        break;
      case 'experience_start_month':
        value = start.month;
        alternatives = start.monthNumber ? [start.monthNumber, String(Number(start.monthNumber))] : undefined;
        break;
      case 'experience_start_year':
        value = start.year;
        break;
      case 'experience_end_month':
        value = currentExp?.isCurrent ? undefined : end.month;
        alternatives = end.monthNumber ? [end.monthNumber, String(Number(end.monthNumber))] : undefined;
        break;
      case 'experience_end_year':
        value = currentExp?.isCurrent ? undefined : end.year;
        break;
      case 'experience_is_current':
        value = currentExp ? Boolean(currentExp.isCurrent) : undefined;
        break;
      case 'education_school':
        value = override || education?.institution || undefined;
        break;
      case 'education_degree': {
        if (override) {
          value = override;
          alternatives = degreeLevel(override)?.names;
          break;
        }
        // The highest degree on the résumé, in the spellings forms use ("Bachelor's Degree").
        const degrees = (profile.education ?? []) as Array<{ degree?: string }>;
        const best = degrees
          .map((d) => ({ raw: d.degree, lvl: degreeLevel(d.degree) }))
          .sort((a, b) => (b.lvl?.level ?? 0) - (a.lvl?.level ?? 0))[0];
        value = best?.raw || education?.degree || undefined;
        alternatives = best?.lvl?.names;
        break;
      }
      case 'education_field':
        value = override || education?.fieldOfStudy || education?.field || undefined;
        break;
      case 'education_end_year':
        value = override || splitDate(education?.endDate).year;
        break;
      case 'education_start_month':
      case 'education_end_month': {
        const d = splitDate(canonical === 'education_start_month' ? education?.startDate : education?.endDate);
        value = d.month;
        alternatives = d.monthNumber ? [d.monthNumber, String(Number(d.monthNumber))] : undefined;
        break;
      }
      case 'education_start_year':
        value = splitDate(education?.startDate).year;
        break;
      case 'previously_employed':
        value = previouslyEmployedAnswer(field, context);
        category = 'screening';
        confidence = 0.85;
        break;
      case 'consent':
        // The applicant ticks consents themselves in the review window.
        value = undefined;
        break;
      case 'eeo_gender':
      case 'eeo_race':
      case 'eeo_veteran':
      case 'eeo_disability':
      case 'eeo_other':
        category = 'eeo';
        source = 'eeo_default';
        confidence = 1.0;
        eeo = true;
        value = 'Decline to self-identify';
        break;
      default: {
        // A faculty-form question (ADR 0002, Phase 7): the user's own answer to it first, then the
        // answer from the academic check; never the total work years for "years of college teaching".
        const academicQ = academicQuestionOf(field.label);
        if (academicQ) {
          const own = findAnswerBankMatch(field.label, answers);
          const fromCheck = answers[academicAnswerKey(academicQ)];
          if (own || fromCheck || academicQ === 'teaching_years') {
            value = own?.value ?? fromCheck;
            confidence = own?.confidence ?? 0.8;
            category = 'screening';
            source = 'answer_bank';
            break;
          }
        }
        if (canonical && ANSWER_KEYS[canonical]) {
          value = answerFor(canonical, answers);
          category = 'screening';
          source = 'answer_bank';
          if (value === undefined && canonical === 'years_of_experience') {
            // Not saved: worked out from the dated jobs on the résumé (overlaps counted once).
            const computed = yearsOfExperience(profile.experiences);
            if (computed) {
              value = String(computed.years);
              source = 'profile';
              confidence = 0.85;
            }
          }
          break;
        }
        const match = findAnswerBankMatch(field.label, answers);
        if (match) {
          value = match.value;
          confidence = match.confidence;
          category = 'screening';
          source = 'answer_bank';
        }
        break;
      }
    }

    const mapping = resolveMapping(field, { value, alternatives, confidence, source, category, eeo, uploadName, searchText });
    if (mapping) {
      mappedValues.set(field.selector, mapping);
      const displayVal = mapping.option ? mapping.option.label : String(mapping.value);
      filledFields.push({
        fieldId: field.id,
        fieldName: field.name,
        label: field.label,
        value: mapping.value,
        displayValue: displayVal,
        confidence: mapping.confidence,
        canonicalField: field.canonicalField,
        isRequired: field.required,
      });
      reviewChecklist.push({
        id: field.id,
        label: field.label,
        value: displayVal,
        status: mapping.confidence >= 0.8 ? 'ok' : 'warning',
        category: mapping.category,
        selector: field.selector,
        intendedValue: displayVal,
        source: mapping.source,
        required: field.required,
        note: mapping.confidence < 0.8 ? 'Low confidence match - please verify' : undefined,
        fieldType: field.type,
        options: field.options,
        canonicalField: field.canonicalField,
      });
    } else if (field.required) {
      missingRequiredFields.push(field.label);
      reviewChecklist.push({
        id: field.id,
        label: field.label,
        value: '',
        status: 'empty_required',
        category,
        selector: field.selector,
        source: 'unknown',
        required: true,
        note: canonical === 'consent' ? 'Tick this yourself' : 'Required by employer',
        fieldType: field.type,
        options: field.options,
        canonicalField: field.canonicalField,
      });
    }
  }

  return { mappedValues, filledFields, reviewChecklist, missingRequiredFields };
}

/**
 * Turns a raw answer into a fill instruction for one field, or null when it must be left to the
 * user. Questions with options only accept one of their own options.
 */
export function resolveMapping(
  field: FormField,
  raw: {
    value: string | boolean | undefined;
    alternatives?: string[];
    confidence: number;
    source: MappedFieldInfo['source'];
    category: MappedFieldInfo['category'];
    eeo?: boolean;
    uploadName?: string;
    searchText?: string;
  }
): MappedFieldInfo | null {
  const { value, alternatives, confidence, source, category, eeo, uploadName, searchText } = raw;
  if (value === undefined || value === '') return null;
  const base = { confidence, source, category, alternatives, eeo: eeo || undefined, uploadName, searchText };

  // A single checkbox: tick for yes/true, leave unticked otherwise. Consents never reach here.
  if (field.type === 'checkbox' && !(field.options && field.options.length > 1)) {
    const yes = typeof value === 'boolean' ? value : /^(yes|y|true|1|بله)$/i.test(String(value).trim());
    return { ...base, value: yes };
  }

  const hasOptions = Boolean(field.options && field.options.length > 0);
  const choice = field.type === 'radio' || field.type === 'select' || field.type === 'combobox' || field.type === 'checkbox';
  if (choice && hasOptions) {
    let option = matchOption(field.options!, String(value), Boolean(eeo));
    for (const alt of alternatives ?? []) option = option ?? matchOption(field.options!, alt, Boolean(eeo));
    if (!option) return null;
    return { ...base, value: option.value, option };
  }
  if (eeo && field.type !== 'combobox') return null; // no decline option to pick
  if (typeof value === 'boolean') return null;
  // A dropdown whose options are not known yet: the value is typed and matched when filling.
  return { ...base, value };
}
