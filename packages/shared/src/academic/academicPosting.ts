/**
 * What an academic job ad says, read by rules: faculty pool or opening, deadline, start term,
 * minimum qualifications, foreign degree evaluation, equivalency, the documents to send, pay,
 * online or on-site, and day/evening/weekend classes. Each item keeps the ad's own words; nothing
 * is guessed (an ad that says nothing about a point leaves it out). ADR 0002, Phase 1.
 */

import { classifyAcademicRole, type AcademicRole } from './facultyRole.js';
import { cleanJobText } from '../htmlText.js';

export type AcademicDocumentKind =
  | 'cv'
  | 'cover_letter'
  | 'teaching_philosophy'
  | 'research_statement'
  | 'diversity_statement'
  | 'transcripts'
  | 'references'
  | 'recommendation_letters'
  | 'equivalency_form'
  | 'foreign_evaluation'
  | 'teaching_evaluations'
  | 'syllabus'
  | 'teaching_demo'
  | 'writing_sample'
  | 'license';

export interface AcademicDocument {
  kind: AcademicDocumentKind;
  /** "required" when the ad says so; "optional" when it says optional/preferred; otherwise listed. */
  need: 'required' | 'optional' | 'listed';
  evidence: string;
}

export type PayUnit = 'lhe' | 'unit' | 'credit_hour' | 'course' | 'hour' | 'semester' | 'month' | 'year';

export interface AcademicPay {
  amount: number;
  max?: number;
  unit: PayUnit;
  evidence: string;
}

export interface AcademicDeadline {
  kind: 'closing' | 'first_review' | 'open_until_filled' | 'continuous';
  /** ISO date (YYYY-MM-DD) when the ad names one. */
  date?: string;
  evidence: string;
}

export interface MinimumQualifications {
  /** The degree the ad asks for at least. */
  level?: 'bachelors' | 'masters' | 'doctorate' | 'associate';
  /** The ad's own subject words after the degree ("biology", "any biological science"). */
  subjects: string[];
  /** "or the equivalent" / "equivalency" is accepted. */
  orEquivalent: boolean;
  evidence: string;
}

export interface AcademicPosting {
  role: AcademicRole;
  pool?: { expires?: string; evidence: string };
  deadline?: AcademicDeadline;
  startTerm?: string;
  minimumQualifications?: MinimumQualifications;
  /** Degrees from outside the US must be evaluated (often by a NACES member). */
  foreignDegree?: { evaluationRequired: boolean; naces: boolean; evidence: string };
  /** The college accepts an equivalency request for applicants without the exact degree. */
  equivalency?: { offered: boolean; evidence: string };
  documents: AcademicDocument[];
  pay?: AcademicPay;
  modality?: 'online' | 'hybrid' | 'on_site';
  schedule: Array<'day' | 'evening' | 'weekend'>;
}

const plain = (s: string) => s.replace(/[*_#>`|]/g, ' ').replace(/[ \t]+/g, ' ');

/** The sentence or line around position `i`. */
function around(text: string, i: number, len: number): string {
  const startNl = text.lastIndexOf('\n', i);
  const startDot = text.lastIndexOf('. ', i);
  const start = Math.max(startNl, startDot >= 0 ? startDot + 1 : -1, 0);
  const endNl = text.indexOf('\n', i + len);
  const endDot = text.indexOf('. ', i + len);
  const ends = [endNl, endDot >= 0 ? endDot + 1 : -1].filter((x) => x >= 0);
  const end = ends.length ? Math.min(...ends) : text.length;
  return text.slice(start, end).replace(/\s+/g, ' ').trim().slice(0, 240);
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** "March 15, 2027", "15 March 2027", "3/15/2027", "2027-03-15" as YYYY-MM-DD. */
export function parseUsDate(s: string): string | undefined {
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(s);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i.exec(s);
  if (m) return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})\b/i.exec(s);
  if (m) return `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return undefined;
}

const DATE_TEXT = String.raw`((?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}/\d{1,2}/\d{4}|\d{4}-\d{2}-\d{2})`;
const CLOSING = new RegExp(String.raw`\b(?:closing date|close date|closes?(?: on)?|deadline(?: to apply)?|application deadline|apply by|applications? (?:must be received|due) by|filing deadline|final filing date)\s*[:\-–]?\s*(?:is\s+)?(?:\w+day,?\s+)?` + DATE_TEXT, 'i');
const FIRST_REVIEW = new RegExp(String.raw`\b(?:first review|review of applications (?:will )?(?:begin|start)s?|initial screening|screening (?:will )?begins?|priority (?:deadline|consideration|screening date))(?: date)?\s*(?:on|date|:)?\s*(?:is\s+)?(?:\w+day,?\s+)?` + DATE_TEXT, 'i');
const UNTIL_FILLED = /\b(open until filled|until filled|until the position is filled|open until (?:the position is )?closed|until (?:a )?suitable candidate)\b/i;
const CONTINUOUS = /\b(open continuously|continuous(?:ly)? (?:open|recruitment|recruiting|basis)|accepted on an ongoing basis|ongoing recruitment|no closing date)\b/i;
const POOL_EXPIRES = new RegExp(String.raw`\b(?:pool|posting|applications?)\b[^.\n]{0,60}\b(?:will )?(?:expire|remain (?:active|open|on file)|be (?:kept|retained) (?:on file|active))[^.\n]{0,40}?(?:until|through|for)\s+(?:` + DATE_TEXT + String.raw`|(one|two|1|2|12|24) (?:years?|months?))`, 'i');
const START_TERM = /\b((?:spring|summer|fall|autumn|winter)\s+(?:semester\s+|quarter\s+|term\s+)?20\d{2}|20\d{2}[-–/]20?\d{2} academic year|academic year 20\d{2}[-–/]20?\d{2})\b/i;

const DEGREE_LEVEL: Array<[MinimumQualifications['level'], RegExp]> = [
  ['doctorate', /\b(ph\.?\s?d\.?|doctorate|doctoral degree|terminal degree|ed\.?d\.?|d\.?n\.?p)\b/i],
  ['masters', /\b(master'?s|m\.?a\.?|m\.?s\.?|m\.?sc\.?|mfa|msn|mba|m\.?ed\.?)\b/i],
  ['bachelors', /\b(bachelor'?s|b\.?a\.?|b\.?s\.?|b\.?sc\.?|bsn)\b/i],
  ['associate', /\b(associate'?s degree|associate degree|a\.?a\.?|a\.?s\.? degree)\b/i],
];
const MIN_QUAL_HEADER = /\b(minimum qualifications?|required qualifications?|minimum requirements?|qualifications required|education (?:and experience )?requirements?)\b/i;

function readMinimumQualifications(text: string): MinimumQualifications | undefined {
  const header = MIN_QUAL_HEADER.exec(text);
  const from = header ? header.index : -1;
  // Within the qualifications section, or the first sentence naming a master's/doctorate "in" a subject.
  const scope = from >= 0 ? text.slice(from, from + 1600) : text;
  const sentence = /[^.\n]*\b(?:master'?s|ph\.?\s?d|doctorate|bachelor'?s|terminal degree)\b[^.\n]*/i.exec(scope);
  if (!sentence) return undefined;
  const s = sentence[0];
  const level = DEGREE_LEVEL.find(([, rx]) => rx.test(s))?.[0];
  const subjects: string[] = [];
  const re = /\b(?:in|of)\s+((?:any\s+)?[a-z][a-z ,&/'-]{2,80}?)(?=\s+(?:or|and|from|with|by)\b|[.;:(]|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) && subjects.length < 6) {
    const subject = m[1].trim().replace(/,$/, '');
    if (!/^(the|a|an|which|this|that|education|experience|order|addition)\b/i.test(subject) && subject.length >= 3) subjects.push(subject);
  }
  const orEquivalent = /\b(or (?:the )?equivalent|equivalency)\b/i.test(scope.slice(0, 900));
  return { level, subjects, orEquivalent, evidence: s.replace(/\s+/g, ' ').trim().slice(0, 240) };
}

const FOREIGN = /\b(foreign (?:degrees?|transcripts?|coursework|institutions?|credentials?)|degrees? (?:earned|obtained|completed|from) (?:outside|out of) (?:of )?the (?:u\.?s\.?|united states)|non-?u\.?s\.? (?:degrees?|institutions?)|international (?:degrees?|transcripts?|credentials?))\b/i;
const NACES = /\b(naces|national association of credential evaluation services|credential evaluation|evaluation service|wes\b|world education services|educational credential evaluators|ece\b)\b/i;
const EQUIVALENCY = /\b(equivalency (?:form|request|application|petition|process|committee|supplemental)|request (?:for )?equivalency|claim(?:ing)? equivalency|possess(?:ing)? (?:the )?equivalent|equivalency to the minimum qualifications)\b/i;

const DOCS: Array<[AcademicDocumentKind, RegExp]> = [
  ['cv', /\b(curriculum vitae|\bcv\b|résumé|resume)\b/i],
  ['cover_letter', /\b(cover letter|letter of (?:interest|application|intent))\b/i],
  ['teaching_philosophy', /\b(teaching philosophy|statement of teaching|teaching statement|philosophy of teaching)\b/i],
  ['research_statement', /\b(research statement|statement of research|research (?:plan|agenda|interests) statement)\b/i],
  ['diversity_statement', /\b(diversity (?:statement|equity and inclusion statement)|statement (?:on|of) (?:contributions to )?diversity|dei statement|equity statement)\b/i],
  ['transcripts', /\b(transcripts?)\b/i],
  ['references', /\b(list of (?:professional )?references|references? list|names of (?:three|3|two|2) references|three references|professional references)\b/i],
  ['recommendation_letters', /\b(letters? of (?:recommendation|reference)|recommendation letters?|reference letters?)\b/i],
  ['equivalency_form', /\b(equivalency (?:form|request|application|petition|supplemental))\b/i],
  ['foreign_evaluation', /\b(foreign (?:transcript|degree|credential) evaluation|credential evaluation|evaluation (?:report )?(?:from|by) (?:a )?(?:naces|recognized|approved))\b/i],
  ['teaching_evaluations', /\b(teaching evaluations?|student evaluations?|evidence of teaching effectiveness)\b/i],
  ['syllabus', /\b(sample syllabus|syllabi|course syllabus)\b/i],
  ['teaching_demo', /\b(teaching demonstration|teaching demo|sample lesson|mock lesson)\b/i],
  ['writing_sample', /\b(writing sample|publications? sample|sample publications?)\b/i],
  ['license', /\b(licen[cs]e|certification) (?:as|in|required)|\b(rn license|board certification)\b/i],
];
const REQUIRED_NEAR = /\b(required|must (?:submit|include|attach|upload|provide)|please (?:submit|include|attach|upload)|applications? (?:must|should) include|submit the following|attach(?:ments)?|upload)\b/i;
const OPTIONAL_NEAR = /\b(optional|preferred|encouraged|may (?:be )?(?:submit|include|attach)|if available)\b/i;

function readDocuments(text: string): AcademicDocument[] {
  const out: Array<AcademicDocument & { at: number }> = [];
  for (const [kind, rx] of DOCS) {
    const m = rx.exec(text);
    if (!m) continue;
    const evidence = around(text, m.index, m[0].length);
    // Only document mentions in an application context ("submit", "attach", a list of materials).
    if (!/\b(submit|include|attach|upload|application|materials|required|provide|along with|following|optional|preferred|encouraged)\b/i.test(evidence) && !/^\s*[-•*]/.test(evidence)) continue;
    const need: AcademicDocument['need'] = OPTIONAL_NEAR.test(evidence) ? 'optional' : REQUIRED_NEAR.test(evidence) || /\brequired\b/i.test(evidence) ? 'required' : 'listed';
    out.push({ kind, need, evidence, at: m.index });
  }
  // In the order the ad lists them.
  return out.sort((a, b) => a.at - b.at).map(({ at: _at, ...doc }) => doc);
}

const PAY_UNITS: Array<[PayUnit, RegExp]> = [
  ['lhe', /\b(?:per |\/ ?)?(?:lecture hour equivalent|lhe|lecture hour)\b/i],
  ['credit_hour', /\b(?:per |\/ ?)(?:credit hour|credit|semester hour|sch)\b/i],
  ['unit', /\b(?:per |\/ ?)(?:unit|weekly (?:student )?contact hour)\b/i],
  ['course', /\b(?:per |\/ ?)(?:course|class|section)\b/i],
  ['hour', /\b(?:per |\/ ?)(?:hour|hr)\b|\bhourly\b/i],
  ['semester', /\b(?:per |\/ ?)(?:semester|term|quarter)\b/i],
  ['month', /\b(?:per |\/ ?)month|monthly\b/i],
  ['year', /\b(?:per |\/ ?)(?:year|annum)|annual(?:ly)?|\bsalary range\b/i],
];
const MONEY = /\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)(?:\s*(?:-|–|to)\s*\$?\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?))?/g;

function readPay(text: string): AcademicPay | undefined {
  let m: RegExpExecArray | null;
  MONEY.lastIndex = 0;
  while ((m = MONEY.exec(text))) {
    const after = text.slice(m.index, m.index + m[0].length + 60);
    const before = text.slice(Math.max(0, m.index - 80), m.index);
    const unit = PAY_UNITS.find(([, rx]) => rx.test(after))?.[0] ?? PAY_UNITS.find(([, rx]) => rx.test(before.slice(-40)))?.[0];
    if (!unit) continue;
    const amount = Number(m[1].replace(/,/g, ''));
    const max = m[2] ? Number(m[2].replace(/,/g, '')) : undefined;
    if (!(amount > 0)) continue;
    return { amount, max: max && max > amount ? max : undefined, unit, evidence: around(text, m.index, m[0].length) };
  }
  return undefined;
}

/** Everything the ad says, for the academic panel and the document checklist. */
export function readAcademicPosting(title: string, description: string, employer = ''): AcademicPosting {
  const text = plain(cleanJobText(description));
  const role = classifyAcademicRole(title, text, employer);
  const out: AcademicPosting = { role, documents: [], schedule: [] };

  if (role.isPool) {
    const e = POOL_EXPIRES.exec(text);
    const poolWords = /\b(pool|future (?:openings|assignments)|as needed)\b/i.exec(text);
    out.pool = {
      expires: e ? parseUsDate(e[1] ?? '') ?? (e[2] ? `${e[2]} ${/month/i.test(e[0]) ? 'months' : 'years'}` : undefined) : undefined,
      evidence: e ? around(text, e.index, e[0].length) : poolWords ? around(text, poolWords.index, poolWords[0].length) : title,
    };
  }

  const closing = CLOSING.exec(text);
  const review = FIRST_REVIEW.exec(text);
  const untilFilled = UNTIL_FILLED.exec(text);
  const continuous = CONTINUOUS.exec(text);
  if (closing) out.deadline = { kind: 'closing', date: parseUsDate(closing[1]), evidence: around(text, closing.index, closing[0].length) };
  else if (review) out.deadline = { kind: 'first_review', date: parseUsDate(review[1]), evidence: around(text, review.index, review[0].length) };
  else if (untilFilled) out.deadline = { kind: 'open_until_filled', evidence: around(text, untilFilled.index, untilFilled[0].length) };
  else if (continuous) out.deadline = { kind: 'continuous', evidence: around(text, continuous.index, continuous[0].length) };

  const term = START_TERM.exec(`${title}\n${text}`);
  if (term) out.startTerm = term[1].replace(/\s+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

  out.minimumQualifications = readMinimumQualifications(text);

  const foreign = FOREIGN.exec(text);
  if (foreign) {
    const evidence = around(text, foreign.index, foreign[0].length);
    const evaluationRequired = /\b(evaluat|must be (?:accompanied|translated)|equivalen)/i.test(evidence);
    out.foreignDegree = { evaluationRequired, naces: NACES.test(evidence) || NACES.test(text.slice(foreign.index, foreign.index + 400)), evidence };
  }

  const eq = EQUIVALENCY.exec(text);
  if (eq) out.equivalency = { offered: true, evidence: around(text, eq.index, eq[0].length) };

  out.documents = readDocuments(text);
  out.pay = readPay(text);

  const both = `${title} ${text}`;
  const onlineHit = /\b(fully online|online (?:courses?|classes?|instruction|teaching|only)|distance education|asynchronous|teach(?:ing)? online|taught (?:entirely |fully |completely )?online|100% online|remote teaching)\b/i.exec(both);
  const online = !!onlineHit;
  // "Candidates may be called upon to teach in a distance education mode": online sometimes, not an
  // online job (2026-12-05: such a post 306 miles away was ranked as if no drive were needed).
  const clearlyOnline = /\b(online|remote)\b/i.test(title) || /\b(fully online|100% online|online only|taught (?:entirely|fully|completely) online)\b/i.test(text);
  const maybeOnline = !!onlineHit && !clearlyOnline && /\b(may|might|could|possibly|occasionally|as needed|if needed)\b/i.test(around(both, onlineHit.index, onlineHit[0].length));
  const hybrid = /\b(hybrid|hy-?flex|blended (?:courses?|learning))\b/i.test(both);
  const onSite = /\b(on-?campus|in-?person|on-?site|face[- ]to[- ]face)\b/i.test(text);
  // "in-person and online classes": sections of both kinds.
  const mixed = maybeOnline || /\b(?:in-?person|on-?campus|face[- ]to[- ]face)\W+(?:and|or|&)\W+online\b|\bonline\W+(?:and|or|&)\W+(?:in-?person|on-?campus|face[- ]to[- ]face)\b/i.test(text);
  out.modality = hybrid || mixed ? 'hybrid' : online && !onSite ? 'online' : onSite && !online ? 'on_site' : online ? 'hybrid' : undefined;

  // "day, evening and weekend classes", "evening sections", "evenings and weekends".
  const when = new Set<string>();
  const list = /\b((?:(?:day(?:time)?|morning|afternoon|evening|night|weekend|saturday|sunday)\s*(?:,|and|or|\/|&)?\s*){1,5})\s+(?:classes|courses|sections|assignments|schedules?|programs?)\b/gi;
  let w: RegExpExecArray | null;
  while ((w = list.exec(text))) for (const word of w[1].toLowerCase().match(/[a-z]+/g) ?? []) when.add(word);
  for (const word of text.toLowerCase().match(/\b(evenings|weekends|nights)\b/g) ?? []) when.add(word);
  if ([...when].some((x) => /^(day|daytime|morning|afternoon)$/.test(x))) out.schedule.push('day');
  if ([...when].some((x) => /^(evening|evenings|night|nights)$/.test(x))) out.schedule.push('evening');
  if ([...when].some((x) => /^(weekend|weekends|saturday|sunday)$/.test(x))) out.schedule.push('weekend');

  return out;
}
