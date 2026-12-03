/**
 * Bilingual section heading dictionaries and segmentation patterns.
 */

export type SectionType =
  | 'contact'
  | 'summary'
  | 'experience'
  | 'education'
  | 'skills'
  | 'languages'
  | 'certifications'
  | 'projects'
  /** Parts of an academic CV the profile does not take its jobs or degrees from (publications,
   * presentations, grants, service, courses taught, references...): read by the academic reader. */
  | 'other'
  | 'unknown';

export interface SectionDefinition {
  type: SectionType;
  persianPatterns: RegExp[];
  englishPatterns: RegExp[];
}

export const SECTION_DEFINITIONS: SectionDefinition[] = [
  {
    type: 'contact',
    persianPatterns: [
      /اطلاعات\s*تماس/i,
      /راه[‌\s]*های\s*ارتباطی/i,
      /تماس\s*با\s*من/i,
      /مشخصات\s*فردی/i,
    ],
    englishPatterns: [
      /^contact(\s*info(rmation)?)?$/i,
      /^personal\s*(info|details)$/i,
      /^get\s*in\s*touch$/i,
    ],
  },
  {
    type: 'summary',
    persianPatterns: [
      /درباره[‌\s]*من/i,
      /خلاصه\s*(سوابق|حرفه[‌\s]*ای|رزومه)?/i,
      /پروفایل\s*(حرفه[‌\s]*ای)?/i,
      /معرفی/i,
    ],
    englishPatterns: [
      /^(professional\s*)?summary$/i,
      /^(career\s*)?objective$/i,
      /^about\s*me$/i,
      /^profile$/i,
      /^overview$/i,
    ],
  },
  {
    type: 'experience',
    persianPatterns: [
      /سوابق\s*(شغلی|کاری|حرفه[‌\s]*ای|تدریس)/i,
      /(تجربه|سابقه)\s*(تدریس|آموزشی\s*دانشگاهی)/i,
      /تجرب(ه|یات)\s*(کاری|شغلی)?/i,
      /سابقه\s*کار/i,
      /پیشینه\s*شغلی/i,
    ],
    englishPatterns: [
      /^(work|professional|employment)\s*experience$/i,
      /^experience$/i,
      // Academic CVs: teaching, research and clinical work are jobs too.
      /^(?:teaching|academic|research|clinical|industry|relevant|university|college|instructional|administrative|leadership)\s+(?:and\s+\w+\s+)?(?:experience|appointments?|positions?|employment)$/i,
      /^(?:academic\s+)?appointments$/i,
      /^(?:positions\s+held|employment)$/i,
      /^work\s*history$/i,
      /^employment\s*history$/i,
    ],
  },
  {
    type: 'education',
    persianPatterns: [
      /تحصیلات/i,
      /سوابق\s*تحصیلی/i,
      /آموزش/i,
      /مدارک\s*تحصیلی/i,
    ],
    englishPatterns: [
      /^education(al\s*background)?$/i,
      /^academic\s*(background|history|credentials)$/i,
    ],
  },
  {
    type: 'skills',
    persianPatterns: [
      /مهارت[‌\s]*ها/i,
      /توانمندی[‌\s]*ها/i,
      /مهارت[‌\s]*های\s*فنی/i,
      /تخصص[‌\s]*ها/i,
    ],
    englishPatterns: [
      /^skills(\s*(&|and)\s*expertise)?$/i,
      /^technical\s*skills$/i,
      /^core\s*competencies$/i,
      /^technologies$/i,
    ],
  },
  {
    type: 'languages',
    persianPatterns: [
      /زبان[‌\s]*ها/i,
      /تسلط\s*به\s*زبان/i,
      /زبان[‌\s]*های\s*خارجی/i,
    ],
    englishPatterns: [
      /^languages$/i,
      /^language\s*proficiency$/i,
    ],
  },
  {
    type: 'certifications',
    persianPatterns: [
      /گواهینامه[‌\s]*ها/i,
      /دوره[‌\s]*ها/i,
      /مدارک\s*(بین[‌\s]*المللی)?/i,
      /افتخارات\s*و\s*جوایز/i,
    ],
    englishPatterns: [
      /^certifications?(\s*(&|and)\s*licen[cs]es?)?$/i,
      /^licen[cs]es?(\s*(&|and)\s*certifications?)?$/i,
      /^(?:professional\s+)?(?:licensure|credentials|certifications?\s*(&|and)\s*training)$/i,
      /^certificates?$/i,
      /^courses$/i,
      /^awards(\s*(&|and)\s*honors)?$/i,
    ],
  },
  {
    type: 'projects',
    persianPatterns: [
      /پروژه[‌\s]*ها/i,
      /نمونه\s*کارها/i,
      /سوابق\s*پروژه/i,
    ],
    englishPatterns: [
      /^projects$/i,
      /^key\s*projects$/i,
      // "Achievements:" after the last job: its points are not that job's bullet points.
      /^(?:key\s+|notable\s+)?achievements:?$/i,
      /^portfolio$/i,
    ],
  },
];

/** Headings of academic CV parts that hold no jobs or degrees (read by the academic reader). */
const OTHER_PATTERNS: RegExp[] = [
  /^(?:selected\s+|peer[- ]reviewed\s+|recent\s+)?(?:publications?|books?|articles|journal articles|book chapters)(?:\s*(?:&|and)\s*(?:presentations?|conference papers))?$/i,
  /^(?:conference\s+|invited\s+|selected\s+)?(?:presentations?|talks|posters|conference papers|lectures)$/i,
  /^(?:grants?|fellowships?|funding|grants?\s*(?:&|and)\s*(?:fellowships?|awards))$/i,
  /^(?:research|teaching)\s+interests$/i,
  /^(?:university|professional|department(?:al)?|community)?\s*service$/i,
  /^(?:courses|classes)\s+taught$/i,
  /^(?:professional\s+)?(?:memberships?|affiliations?|associations?)$/i,
  /^(?:references|referees|professional references)$/i,
  /^(?:graduate|relevant|selected|undergraduate)?\s*coursework(?:\s+in\s+[\w ]+)?$/i,
  /^(?:graduate\s+coursework|coursework)\s+in\s+.+$/i,
  /^(?:dissertation|thesis)$/i,
];
const OTHER_PERSIAN: RegExp[] = [/^(?:مقالات|انتشارات|مقالات\s*و\s*انتشارات|کتاب[‌\s]*ها|دروس\s*تدریس[‌\s]*شده|معرف[‌\s]*ها|معرفین|کنفرانس[‌\s]*ها|عضویت[‌\s]*ها|علایق\s*پژوهشی|پایان[‌\s]*نامه)$/];

export function detectSectionType(heading: string): SectionType {
  // "Publications:" and "| Skills |" are headings too.
  const trimmed = heading.trim().replace(/^[|•·\s]+|[|•·:：\s]+$/g, '');
  if (!trimmed) return 'unknown';
  for (const p of [...OTHER_PATTERNS, ...OTHER_PERSIAN]) if (p.test(trimmed)) return 'other';
  // A heading is short: a line of text that merely mentions "آموزش" or "تجربه" is not one.
  const shortLine = trimmed.length <= 40 && trimmed.split(/\s+/).length <= 5;
  for (const def of SECTION_DEFINITIONS) {
    for (const pattern of def.persianPatterns) {
      if (shortLine && pattern.test(trimmed)) return def.type;
    }
    for (const pattern of def.englishPatterns) {
      if (pattern.test(trimmed)) return def.type;
    }
  }
  return 'unknown';
}
