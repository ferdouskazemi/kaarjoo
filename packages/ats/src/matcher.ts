import { FormField, FormFieldOption } from '@kaarjoo/shared';

/**
 * Normalizes text for robust comparison (lowercased, stripped punctuation, normalized whitespace).
 */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PLACEHOLDER_OPTION = /^(select|select one|select an option|please select|choose|choose one|choose an option|none selected)$/;

/** Whether two normalized strings share `needle` as a whole word sequence ("no" is not in "now"). */
function containsWords(haystack: string, needle: string): boolean {
  return ` ${haystack} `.includes(` ${needle} `);
}

/**
 * Matches a target string against a list of options (select dropdown, radio group, combobox).
 * Never returns arbitrary text; only returns one of the valid available options, or null.
 */
export function matchOption(options: FormFieldOption[], target: string, isEeo: boolean = false): FormFieldOption | null {
  if (!options || options.length === 0) return null;

  const validOptions = options.filter((opt) => {
    const norm = normalizeText(opt.label);
    return norm.length > 0 && !PLACEHOLDER_OPTION.test(norm) && opt.value !== '';
  });
  if (validOptions.length === 0) return null;

  // EEO / demographic questions: only ever the decline / prefer-not-to-say option.
  if (isEeo) {
    const declinePatterns = [
      'decline',
      'prefer not to say',
      'prefer not to disclose',
      'prefer not to answer',
      'choose not to disclose',
      'do not wish',
      'don t wish',
      'not wish to',
      'not specified',
      'no answer',
    ];
    for (const pattern of declinePatterns) {
      const found = validOptions.find((opt) => normalizeText(opt.label).includes(pattern));
      if (found) return found;
    }
    return null;
  }

  const normalizedTarget = normalizeText(target);
  if (!normalizedTarget) return null;

  // 1. Exact match on normalized label, then on value
  for (const opt of validOptions) if (normalizeText(opt.label) === normalizedTarget) return opt;
  for (const opt of validOptions) if (normalizeText(opt.value) === normalizedTarget) return opt;

  // 2. Yes / No answers, also to options phrased as "Yes, I will require …" / "No, I do not …"
  const isTargetYes = /^(yes|y|true|بله|آره)$/i.test(normalizedTarget);
  const isTargetNo = /^(no|n|false|خیر|نه)$/i.test(normalizedTarget);
  if (isTargetYes || isTargetNo) {
    const want = isTargetYes ? /^(yes|y|true|بله)\b/i : /^(no|n|false|خیر)\b/i;
    const exact = validOptions.find((opt) => /^(yes|y|true|بله|no|n|false|خیر)$/i.test(normalizeText(opt.label)) && want.test(normalizeText(opt.label)));
    if (exact) return exact;
    const prefixed = validOptions.filter((opt) => want.test(normalizeText(opt.label)));
    return prefixed.length === 1 ? prefixed[0] : null;
  }

  // 2b. A number ("6" years) against ranges ("0-2", "3-5 years", "5+ years", "More than 10")
  if (/^\d+(\.\d+)?$/.test(normalizedTarget)) {
    const n = Number(normalizedTarget);
    const inRange = validOptions.filter((opt) => numberFitsOption(n, opt.label));
    if (inRange.length === 1) return inRange[0];
    if (inRange.length > 1) return null; // overlapping ranges ("3-5", "5-7"): the user decides
  }

  // 3. Whole-word containment, only for targets long enough to be meaningful
  if (normalizedTarget.length >= 3) {
    const contained = validOptions.filter((opt) => {
      const normLabel = normalizeText(opt.label);
      return containsWords(normLabel, normalizedTarget) || (normLabel.length >= 3 && containsWords(normalizedTarget, normLabel));
    });
    if (contained.length === 1) return contained[0];
  }

  // 4. Word overlap (Jaccard)
  const targetWords = new Set(normalizedTarget.split(' '));
  let bestScore = 0;
  let bestOpt: FormFieldOption | null = null;
  for (const opt of validOptions) {
    const labelWords = new Set(normalizeText(opt.label).split(' '));
    const intersection = [...targetWords].filter((w) => labelWords.has(w)).length;
    const union = new Set([...targetWords, ...labelWords]).size;
    const jaccard = union > 0 ? intersection / union : 0;
    if (jaccard > bestScore && jaccard >= 0.5) {
      bestScore = jaccard;
      bestOpt = opt;
    }
  }
  return bestOpt;
}

/** Whether a number falls in an option such as "3-5 years", "5+", "10 or more", "Less than 1 year" or "6". */
export function numberFitsOption(n: number, label: string): boolean {
  const t = label.toLowerCase().replace(/,/g, '').trim();
  let m = /(\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?)/.exec(t);
  if (m) return n >= Number(m[1]) && n <= Number(m[2]);
  m = /(\d+(?:\.\d+)?)\s*(?:\+|or more|and (?:above|up|over)|plus)/.exec(t);
  if (m) return n >= Number(m[1]);
  m = /(?:more than|over|greater than|above)\s*(\d+(?:\.\d+)?)/.exec(t);
  if (m) return n > Number(m[1]);
  m = /(?:at least|minimum of)\s*(\d+(?:\.\d+)?)/.exec(t);
  if (m) return n >= Number(m[1]);
  m = /(?:less than|under|fewer than|below)\s*(\d+(?:\.\d+)?)/.exec(t);
  if (m) return n < Number(m[1]);
  m = /^(\d+(?:\.\d+)?)(?:\s*(?:years?|yrs?))?$/.exec(t);
  if (m) return n === Number(m[1]);
  return false;
}

const QUESTION_START =
  /^(are|do|did|does|will|would|have|has|had|is|can|could|should|were|was|please (confirm|indicate|select|describe|explain|tell)|how|what|why|when|where|which|tell us|describe|list)\b/;

/** Whether a label reads as a question to answer rather than a data field ("First name"). */
export function isQuestionLabel(label: string): boolean {
  const t = (label || '').trim();
  return /\?\s*$/.test(t) || QUESTION_START.test(normalizeText(t)) || t.length > 80;
}

/** Canonical fields that hold the applicant's own data; a question never receives one of these. */
export const CONTACT_CANONICAL_FIELDS = new Set([
  'first_name',
  'last_name',
  'full_name',
  'email',
  'phone',
  'location',
  'country',
  'current_company',
  'current_title',
]);

/** Canonical screening questions whose answers come from the user's saved answers. */
export const SCREENING_CANONICAL_FIELDS = new Set([
  'work_authorization',
  'visa_sponsorship',
  'age_18',
  'how_heard',
  'relocation',
  'onsite',
  'notice_period',
  'salary',
  'years_of_experience',
  'government_official',
  'government_relative',
  'referral',
  'pronouns',
  'us_person',
  'security_clearance',
  'employee_relative',
  'travel',
]);

/**
 * Identifies the canonical field for a detected form field. The label decides; name/id/
 * placeholder are only used when the label is missing or generic (Ashby ids are UUIDs). Every
 * pattern matches whole words, so "remotely" is not "tel" and "capacity" is not "city".
 */
export function identifyCanonicalField(field: FormField): string | undefined {
  const label = normalizeText(field.label || '');
  const genericLabel = !label || /^field \d+$/.test(label) || /^field k\d+$/.test(label);
  const hint = normalizeText(
    `${field.name || ''} ${field.id || ''} ${field.placeholder || ''}`
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_\-[\]]+/g, ' ')
      .replace(/\b[0-9a-f]{6,}\b/gi, ' ')
  );
  const text = genericLabel ? hint : label;
  const section = normalizeText(field.section || '');
  const has = (rx: RegExp) => rx.test(text);
  const question = !genericLabel && isQuestionLabel(field.label);

  // Files
  if (field.type === 'file') {
    // Labels are often just "Attach" (Greenhouse: ids resume / cover_letter), so ids count too.
    const fileHint = `${text} ${normalizeText(`${field.id || ''} ${field.name || ''}`.replace(/[_-]+/g, ' '))}`;
    // Academic documents (ADR 0002, Phase 7): each its own kind, so a "Transcripts" field never
    // receives the résumé (it did before: every other upload field was taken for the résumé).
    if (/\b(teaching (philosophy|statement)|statement of teaching|philosophy of teaching)\b/.test(fileHint)) return 'teaching_philosophy';
    if (/\b(research (statement|plan|agenda)|statement of research)\b/.test(fileHint)) return 'research_statement';
    if (/\b(diversity|equity|inclusion|dei)\b/.test(fileHint) && /\b(statement|essay)\b/.test(fileHint)) return 'diversity_statement';
    if (/\bequivalen(cy|t)\b/.test(fileHint)) return 'equivalency_document';
    if (/\b(credential|degree|foreign|transcript) evaluation\b|\bnaces\b|\bevaluation report\b/.test(fileHint)) return 'evaluation_document';
    if (/\btranscripts?\b/.test(fileHint)) return 'transcripts';
    // A letter someone wrote (uploaded by the user) is not the list of referees (written in the app).
    if (/\b(letters? of (recommendation|reference)|recommendation letters?|reference letters?)\b/.test(fileHint) && !/\blist of\b/.test(fileHint)) return 'recommendation_letters';
    if (/\b(list of references|references|referees|recommendation)\b/.test(fileHint)) return 'references_document';
    // The user's own uploaded photo, license or certificate (2026-12-03), each its own kind.
    if (/\b(photo(graph)?|picture|headshot|portrait)\b/.test(fileHint)) return 'photo';
    if (/\blicen[cs]e\b/.test(fileHint)) return 'license_document';
    if (/\bcertificat\w*\b/.test(fileHint)) return 'certificate_document';
    // Student evaluations of teaching: the applicant's own summary, uploaded in the app (2026-12-05).
    if (/\b((student|course|teaching) evaluations?|evaluations? of (teaching|instruction)|student ratings)\b/.test(fileHint)) return 'teaching_evaluations';
    if (/\b(syllabus|syllabi|writing sample|teaching portfolio)\b/.test(fileHint)) return 'other_document';
    if (/\b(cover ?letter|letter|motivation)\b/.test(fileHint)) return 'cover_letter';
    // "Additional attachments (cover letter, portfolio…)": the cover letter is the document to add.
    if (/\b(additional|other|supporting|optional) (attachments?|documents?|files?)\b|^attachments?$/.test(text)) return 'cover_letter';
    return 'resume';
  }

  // Consents and acknowledgements are never answered automatically.
  if (has(/\b(acknowledge|acknowledgement|acknowledgment|i have read|i ve read|confirm receipt|consent|i agree|agree to|i understand|i certify|certify that|privacy (notice|policy)|arbitration|terms (and|&) conditions)\b/)) {
    return 'consent';
  }

  // Voluntary self-identification (EEO): answered with "decline" only.
  if (has(/\b(sexual orientation|transgender|lgbtq?)\b/)) return 'eeo_other';
  if (has(/\b(gender|sex)\b/) && !has(/\bpronouns?\b/)) return 'eeo_gender';
  if (has(/\b(race|ethnicity|ethnic|hispanic|latino|latina|latinx)\b/)) return 'eeo_race';
  if (has(/\b(veteran|military service|protected veteran)\b/)) return 'eeo_veteran';
  if (has(/\b(disability|disabled|handicap)\b/)) return 'eeo_disability';
  if (has(/\bpronouns?\b/)) return 'pronouns';

  // Screening questions
  if (has(/\b(sponsor|sponsorship|h ?1 ?b|visa status)\b/)) return 'visa_sponsorship';
  if (has(/\b(authori[sz]ed to work|work authori[sz]ation|right to work|eligible to work|legally (able|permitted) to work)\b/)) {
    return 'work_authorization';
  }
  if (has(/\b(at least|over|older than) (18|eighteen)\b|\b(18|eighteen) years (of age|old)\b|\blegal (working )?age\b/)) return 'age_18';
  if (has(/\b(previously|ever|formerly|before)\b.*\b(employed|worked|work for|been (an? )?(employee|contractor|intern))\b|\b(former|past|previous) (employee|intern|contractor)\b|\bcurrent employee of\b/)) {
    return 'previously_employed';
  }
  if (has(/\bhow did you (hear|find|learn|come across)\b|\bwhere did you (hear|find|see|learn)\b|\b(referral )?source\b.*\b(job|role|position|application)\b|\bhow did you find (out|us)\b/)) {
    return 'how_heard';
  }
  if (has(/\bgovernment official\b|\bpublic official\b|\bpolitically exposed\b/)) {
    return has(/\b(relative|family|spouse|child|parent|related)\b/) ? 'government_relative' : 'government_official';
  }
  if (has(/\b(friends?|relatives?|related|family members?)\b.*\b(employees?|work(s|ing)? (here|at))\b/)) return 'employee_relative';
  if (has(/\b(security )?clearance\b/) && !has(/\b(what|which) level\b/)) return 'security_clearance';
  if (has(/\b(us|u s) (citizen|person|national)\b|\bpermanent resident\b|\bgreen card\b|\bexport control(s|led)?\b|\bitar\b|\bear\b/)) return 'us_person';
  if (has(/\b(referred|referral)\b/)) return 'referral';
  if (has(/\brelocat/)) return 'relocation';
  if (has(/\b(willing|able|open|available|comfortable|prepared) to travel\b|\btravel up to\b|\btravel requirements?\b|\bamount of travel\b|\btravel (for work|for business|as needed|as required)\b/)) {
    return 'travel';
  }
  if (has(/\b(in (the )?office|on ?site|in person|hybrid|commut(e|ing))\b/) && question) return 'onsite';
  if (has(/\b(salary|compensation|pay expectations?|desired pay|expected pay|pay range|rate expectations?)\b/)) return 'salary';
  if (has(/\byears of (professional |relevant |related |industry )?experience\b|\bhow many years\b|\b(number|total) of years\b/)) return 'years_of_experience';
  const employmentSection = /\b(employment|experience|work history|career)\b/.test(section);
  const dateField = has(/\b(month|year)\b/) && has(/\b(start|end|from|to)\b/);
  if (!dateField && has(/\b(notice period|how soon can you start|earliest (possible )?start date|when (can|could) you start|available to start|availability to start|start date)\b/)) {
    return 'notice_period';
  }

  // Profile links (can be asked as a question: "What is your LinkedIn profile?")
  if (has(/\blinked ?in\b/)) return 'linkedin';
  if (has(/\bgit ?hub\b/)) return 'github';
  if (has(/\b(portfolio|personal (site|website|page)|website|blog)\b/) && !question) return 'portfolio';

  if (has(/\bhighest (level of )?(education|degree)\b|\b(education|degree) level\b|\blevel of education\b/)) return 'education_degree';
  // The current employer / title, also when asked as a question ("Where have you most recently worked?")
  if (has(/\bwhere (have|did|do) you (most recently |currently |last )?work(ed)?\b|\b(who|what) is your (current|most recent) (employer|company)\b|\bcurrent (or most recent )?(company|employer)\b/)) {
    return 'current_company';
  }
  if (has(/\bwhat is your (current|most recent) (job )?(title|role|position)\b/)) return 'current_title';
  // Where the applicant lives, also when asked as a question ("Which US state do you reside in?")
  if (has(/^(state|province|state province|state region|state of residence)$|\bwhich (us |u s )?state\b|\bstate (do|of) (you )?resid/)) return 'state';
  // "Preferred name" / "Nickname" (not "Preferred last name", which is the last name)
  if (has(/\bpreferred (first )?name\b|\bnick ?name\b|\bname (you|do you) (go by|prefer)\b|\bprefer(red)? to be called\b/) && !has(/\blegal\b/)) {
    return 'preferred_name';
  }
  if (question) return undefined;

  // Names
  if (has(/\b(first|given) (and|&) (last|family) name\b|\bfull (legal )?name\b|\blegal (full )?name\b|^name$|^your name$|\b(applicant|candidate) name\b/)) {
    return 'full_name';
  }
  if (has(/\bmiddle (name|initial)\b/)) return 'middle_name';
  if (has(/\b(first|given) name\b|^fname$|\bforename\b/)) return 'first_name';
  if (has(/\b(last|family) name\b|\bsurname\b|^lname$/)) return 'last_name';

  // Contact
  if (has(/\be ?mail\b/)) return 'email';
  if (has(/\b(phone|mobile|telephone|cell)( number)?\b/)) return 'phone';
  if (has(/^country( of residence)?$|^country region$|^what country\b/)) return 'country';
  if (has(/^(city|location|current location|city of residence|location city|location \(city\))$|\bwhere are you (located|based)\b/) || /^location city$/.test(text)) {
    return 'location';
  }


  // Greenhouse's employment and education blocks use stable ids (company-name-0, title-0, school--0,
  // start-date-month-0 for a job, start-month--0 for a degree).
  const rawId = `${field.id || ''} ${field.name || ''}`.toLowerCase();
  const eduDate = /(^|\s)(start|end)-(month|year)--\d+\b/.exec(rawId);
  if (eduDate) return `education_${eduDate[2]}_${eduDate[3]}`;
  const jobDate = /(^|\s)(start|end)-date-(month|year)-\d+\b/.exec(rawId);
  if (jobDate) return `experience_${jobDate[2]}_${jobDate[3]}`;
  if (/(^|\s)company-name-\d+\b/.test(rawId)) return 'current_company';
  if (/(^|\s)title-\d+\b/.test(rawId)) return 'current_title';

  // Employment and education (Greenhouse / Lever "Employment" and "Education" blocks)
  if (dateField && (employmentSection || has(/^(start|end) date (month|year)$/))) {
    const end = has(/\b(end|to)\b/);
    return `experience_${end ? 'end' : 'start'}_${has(/\bmonth\b/) ? 'month' : 'year'}`;
  }
  if (has(/^current (role|position|job)$|\bi currently work here\b/)) return 'experience_is_current';
  if (has(/\b(current|most recent) (company|employer)\b|\bcurrent or most recent employer\b|\bcurrent employer\b/) || (employmentSection && has(/^(company|company name|employer)$/))) {
    return 'current_company';
  }
  if (has(/\b(current|most recent) (job )?title\b|\bcurrent position\b/) || (employmentSection && has(/^(title|job title|position)$/))) {
    return 'current_title';
  }
  if (has(/^(school|university|college|institution|school name|university name)$|\bschool or university\b|\buniversity or school\b/)) return 'education_school';
  if (has(/^degree$|\bdegree (type|level)\b|\bhighest degree\b/)) return 'education_degree';
  if (has(/^(discipline|major|field of study|area of study)$/)) return 'education_field';
  if (has(/\bgraduation (year|date)\b/)) return 'education_end_year';

  // Cover letter text
  if (field.type === 'textarea' && has(/\b(cover letter|additional information|note to (the )?hiring)\b/)) return 'cover_letter';

  return undefined;
}
