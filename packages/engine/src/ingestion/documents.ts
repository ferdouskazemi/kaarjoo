import { jalaliMonthIndex, type Coursework, type CredentialItem, type DocumentFacts, type DocumentKind, type Publication } from '@kaarjoo/shared';
import { normalizeDigits } from './normalizer.js';
import { detectSectionType } from './sections.js';

/**
 * Documents other than the résumé (owner, 2026-12-03): what kind a file is (résumé,
 * certificate, license, transcript, credential evaluation, photo, other), and what a
 * certificate, a license or a transcript says. Rules only, on the text the parsers (and OCR for
 * scans and photos) produce; nothing is guessed: a field the text does not show stays empty.
 */

const CERT_WORDS = /\b(?:certif(?:y|ies|icate|ied|ication)|this is to certify|has (?:successfully )?completed|awarded to|presented to|in recognition of|diploma)\b|گواهی|گواهینامه|بدینوسیله|مدرک/gi;
const LICENSE_WORDS = /\b(?:licen[cs]e(?:d)?|license (?:no|number|#)|registered nurse|board of (?:registered )?nursing|permit|registration (?:no|number))\b|پروانه|مجوز/gi;
const TRANSCRIPT_WORDS = /\b(?:transcript|academic record|grade report|record of courses)\b|ریز\s*نمرات|کارنامه/gi;
const EVALUATION_WORDS = /\b(?:credential evaluation|course[- ]by[- ]course|document[- ]by[- ]document|u\.?\s?s\.? equivalen\w*|equivalency (?:report|statement)|naces|evaluation report)\b/gi;
// An employment or work-experience letter: its title, or a letter that verifies a job.
const EMPLOYMENT_STRONG = /\b(?:employment verification|verification of employment|certificate of (?:employment|service|(?:teaching |work )?experience)|(?:work |teaching |employment )?experience (?:certificate|letter)|this letter (?:verifies|confirms|is to (?:verify|confirm)))(?![a-z])|گواهی\s*(?:سابقه|اشتغال)|سابقه\s*(?:کار|تدریس|خدمت)/gi;
const EMPLOYMENT_WEAK = /\b(?:(?:has been|was|is currently|is) employed|employed (?:by|as|at|with)|worked (?:at|for|as)|served as|dates? of employment|to whom it may concern|at (?:the employee's|his|her|their) request)(?![a-z])|اشتغال\s*داشته|به\s*درخواست/gi;
const RECOMMEND_STRONG = /\b(?:letters? of (?:recommendation|reference)|recommendation letter|reference letter|(?:pleasure|privilege|honou?r) to (?:recommend|write (?:in support|on behalf))|(?:i|we) (?:am pleased to |strongly |highly |enthusiastically |wholeheartedly |warmly )?recommend|recommend (?:him|her|them|dr|mr|ms|mrs|prof)(?![a-z]))|توصیه\s*‌?\s*نامه|معرفی\s*‌?\s*نامه/gi;
const RECOMMEND_WEAK = /\b(?:dear (?:members of the )?(?:search|hiring|selection|screening) committee|search committee|without (?:reservation|hesitation)|to whom it may concern)(?![a-z])/gi;
const AWARD_STRONG = /\b(?:letter of (?:appreciation|commendation)|certificate of (?:appreciation|recognition|excellence|merit|honou?r|commendation)|(?:outstanding|distinguished|excellence in|best)\s[\w\s]{0,40}?(?:award|prize|medal)|[\w-]+(?:\s[\w-]+){0,3}\sof the year)(?![a-z])|تقدیر\s*‌?\s*نامه|لوح\s*(?:تقدیر|سپاس)|سپاس\s*‌?\s*نامه/gi;
const AWARD_WEAK = /\b(?:appreciation|in recognition of|honou?red|prize|award(?:ed)? (?:for|the))(?![a-z])|قدردانی|تقدیر|برگزیده/gi;
const TEACHING_EVAL_WORDS = /\b(?:student evaluations?(?: of (?:instruction|teaching))?|evaluations? of (?:instruction|teaching)|course evaluations?|teaching evaluations?|student ratings(?: of instruction)?)(?![a-z])|ارزشیابی\s*(?:دانشجویان|تدریس|استاد|کیفیت\s*تدریس)/gi;
const PUBLICATION_SIGNS: Array<[RegExp, number]> = [
  [/\bdoi\s*:|doi\.org\//i, 3],
  [/^\s*abstract\b/im, 2],
  [/^\s*key\s*words?\s*[:：]/im, 2],
  [/^\s*(?:\d+\.?\s*)?references\s*$/im, 2],
  [/\bcorresponding author\b/i, 2],
  [/\bvol\.?\s*\d+|\bpp\.\s*\d+/i, 1],
  [/^\s*(?:\d+\.?\s*)?introduction\s*$/im, 1],
];
// A statement is known by its title, on one of its first lines.
const STATEMENT_TITLES: Array<[DocumentKind, RegExp]> = [
  ['teaching_statement', /^(?:statement of )?teaching (?:philosophy|statement)\b|^(?:my )?philosophy of teaching\b|^statement of teaching\b|^فلسفه\s*(?:تدریس|آموزش)/im],
  ['research_statement', /^(?:statement of )?research (?:statement|plan|agenda)\b|^statement of research\b|^research interests statement\b|^برنامه\s*پژوهشی/im],
  ['diversity_statement', /^diversity statement\b|^statement (?:on|of) (?:diversity|equity|inclusion|dei)\b|^(?:diversity|equity|inclusion|dei)\b[^\n]{0,60}\bstatement\b/im],
];

const COURSE_LINE =
  /^([A-Z]{2,5}(?:\s?[A-Z]{1,3})?)\s*-?\s*(\d{2,4}[A-Z]{0,2})\s+(.{3,90}?)\s+(\d{1,2}(?:\.\d{1,2})?)\s+([A-F][+-]?|P|CR|S|NC|IP|W|\d{1,3}(?:\.\d{1,2})?)\s*$/;
const COURSE_LINE_GRADE_FIRST =
  /^([A-Z]{2,5}(?:\s?[A-Z]{1,3})?)\s*-?\s*(\d{2,4}[A-Z]{0,2})\s+(.{3,90}?)\s+([A-F][+-]?|P|CR|S)\s+(\d{1,2}(?:\.\d{1,2})?)\s*$/;

const count = (re: RegExp, text: string) => new Set((text.match(re) ?? []).map((m) => m.toLowerCase())).size;

/** The kind of an uploaded file, from its text (and, for images, how much text there is). */
export function classifyDocument(text: string, opts: { isImage?: boolean } = {}): DocumentKind {
  const t = normalizeDigits(text || '');
  const letters = (t.match(/\p{L}/gu) ?? []).length;
  // A photo of a person has little or no text for OCR to find.
  if (opts.isImage && letters < 40) return 'photo';
  const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const headings = new Set(lines.map((l) => detectSectionType(l)).filter((s) => ['experience', 'education', 'skills', 'summary'].includes(s)));
  const courseLines = lines.filter((l) => COURSE_LINE.test(l) || COURSE_LINE_GRADE_FIRST.test(l)).length;
  const head = lines.slice(0, 6).join('\n');
  const statement = STATEMENT_TITLES.find(([, re]) => re.test(head))?.[0];
  const ratingLines = lines.filter((l) => /\s[1-5]\.\d{1,2}\s*$/.test(l)).length;
  // Ties go to the earlier kind: the résumé first (as before), then the more specific kinds.
  const score: Partial<Record<DocumentKind, number>> = {
    resume: headings.size * 2 + (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t) ? 1 : 0) + (t.length > 1200 ? 1 : 0),
    teaching_statement: statement === 'teaching_statement' ? 10 : 0,
    research_statement: statement === 'research_statement' ? 10 : 0,
    diversity_statement: statement === 'diversity_statement' ? 10 : 0,
    employment: Math.min(10, count(EMPLOYMENT_STRONG, t) * 4 + count(EMPLOYMENT_WEAK, t)),
    recommendation: Math.min(10, count(RECOMMEND_STRONG, t) * 4 + count(RECOMMEND_WEAK, t)),
    teaching_evaluation: Math.min(10, count(TEACHING_EVAL_WORDS, t) * 5 + (ratingLines >= 2 ? 3 : 0)),
    award: Math.min(10, count(AWARD_STRONG, t) * 4 + count(AWARD_WEAK, t)),
    publication: Math.min(12, PUBLICATION_SIGNS.reduce((sum, [re, w]) => sum + (re.test(t) ? w : 0), 0)),
    evaluation: Math.min(8, count(EVALUATION_WORDS, t) * 3),
    transcript: Math.min(6, count(TRANSCRIPT_WORDS, t) * 4) + (/\bGPA\b|معدل|cumulative average/i.test(t) ? 2 : 0) + (courseLines >= 4 ? 4 : courseLines >= 2 ? 2 : 0),
    license: Math.min(6, count(LICENSE_WORDS, t) * 2) + (/\blicen[cs]e\s*(?:no|number|#)/i.test(t) ? 2 : 0),
    certificate: Math.min(6, count(CERT_WORDS, t) * 2) + (t.length < 2500 ? 1 : 0),
  };
  const others = Object.entries(score).filter(([k]) => k !== 'resume').map(([, v]) => v ?? 0);
  // A résumé mentions certificates, awards and jobs too: with its own headings it stays a résumé.
  if (headings.size >= 2 && (score.resume ?? 0) >= Math.max(...others) - 1) return 'resume';
  const [best, value] = (Object.entries(score) as Array<[DocumentKind, number]>).sort((a, b) => b[1] - a[1])[0];
  if (value < 3) return headings.size >= 2 ? 'resume' : 'other';
  return best;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE = String.raw`(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?(?:19|20)\d{2}|\d{1,2}[/-]\d{1,2}[/-](?:19|20)?\d{2}|(?:19|20)\d{2}[/-]\d{1,2}(?:[/-]\d{1,2})?|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(?:19|20)\d{2}|(?:19|20)\d{2}|1[34]\d{2}(?:[/-]\d{1,2})?)`;

/** "March 5, 2019", "03/05/2019", "2019-03" or "2019" as "2019-03" / "2019". */
export function isoMonth(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const s = normalizeDigits(raw).trim();
  let m = /^(\d{4})[/-](\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  m = /^(\d{1,2})[/-]\d{1,2}[/-](\d{2,4})$/.exec(s);
  if (m) return `${m[2].length === 2 ? `20${m[2]}` : m[2]}-${m[1].padStart(2, '0')}`;
  m = /([a-z]{3,})\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?(\d{4})/i.exec(s) ?? /\d{1,2}\s+([a-z]{3,})\.?\s+(\d{4})/i.exec(s);
  if (m) {
    const i = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    if (i >= 0) return `${m[2]}-${String(i + 1).padStart(2, '0')}`;
  }
  m = /^(\d{4})$/.exec(s);
  return m ? m[1] : undefined;
}

const ORG = /\b(?:society|association|institute|board|university|college|academy|council|department|foundation|inc\.?|llc|corporation|center|centre|agency|commission|organization|school|bureau|authority|ministry)\b|انجمن|مؤسسه|موسسه|دانشگاه|دانشکده|آموزشکده|پژوهشگاه|پژوهشکده|سازمان|شرکت|آموزشگاه|مدرسه|هنرستان|اداره|بیمارستان|وزارت/i;
const GENERIC_TITLE = /^(?:certificate|certification|diploma|award)(?:\s+of\s+(?:completion|achievement|participation|attendance|excellence|merit|recognition))?$/i;
const LICENSE_WORD = /\blicen[cs]e|board of (?:registered )?nursing|\bpermit\b|پروانه/i;
/** A license is issued by a board ("Registered Nurse (RN)", "... License"); "Certified ..." is a certification. */
const isLicense = (name: string, context = '') => !/^(?:certified|certification|certificate)\b/i.test(name.trim()) && (LICENSE_WORD.test(`${name} ${context}`) || /^registered nurse\b|\(RN\)/i.test(name.trim()));
const NAME_LINE = /^(?:(?:dr|mr|mrs|ms)\.?\s+)?[A-Z][A-Za-z.'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){1,4}$/;

const SIGNATURE_WORDS = /\b(?:signature|signed|director|instructor|president|dean|chair(?:man|person)?|coordinator|manager|registrar|officer|seal|secretary|administrator|date|issued|valid|expires?|credential|certificate|no\.?|id)\b/i;

/**
 * A name the layout wrapped onto the next line: "Introduction to Online Teaching (30" + "hours)",
 * "Laboratory Safety and Chemical Hygiene" + "Training". The next line is joined when a bracket
 * is still open, or when it is one or two words that are not a label, a signature line, an
 * organization or the holder's name.
 */
function withWrappedEnd(name: string, lines: string[], holder?: string): string {
  const i = lines.findIndex((l) => l.endsWith(name.trim()));
  if (i < 0) return name;
  let out = name.trim();
  for (let j = i + 1; j < Math.min(lines.length, i + 3); j++) {
    const next = lines[j];
    const open = (out.match(/\(/g) ?? []).length > (out.match(/\)/g) ?? []).length;
    if (open && next.length <= 40) {
      out = `${out} ${next}`;
      continue;
    }
    if (!open && /^[A-Za-z][A-Za-z&'’-]*(?:\s+[A-Za-z][A-Za-z&'’-]*)?$/.test(next) && !ORG.test(next) && next !== holder && !SIGNATURE_WORDS.test(next) && !GENERIC_TITLE.test(next) && !NAME_LINE.test(next)) out = `${out} ${next}`;
    break;
  }
  return out;
}

/** The person after a Persian title: "سرکار خانم دکتر پریسا جعفری از ..." is "پریسا جعفری". */
export function persianPerson(text: string): string | undefined {
  return /(?:سرکار\s*خانم|جناب\s*آقای|خانم|آقای)\s+(?:(?:دکتر|مهندس|استاد)\s+)?((?:[؀-ۿ‌]+\s+){0,2}?[؀-ۿ‌]+)(?=\s+(?:از|به|در|که|فرزند|دارای|با|موفق|دوره|را)\s|[ \t]*(?:\r?\n|[\d0-9A-Za-z،.])|\s*$)/.exec(text)?.[1]?.trim();
}

export interface CertificateReading {
  credential: Omit<CredentialItem, 'id' | 'source'> | null;
  holder?: string;
}

/** What a certificate or license says: its name, issuer, holder, dates and number. */
export function readCertificate(text: string): CertificateReading {
  const t = normalizeDigits(text || '').replace(/[ \t]+/g, ' ');
  const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const joined = lines.join('\n');

  // The holder's name stays on one line ("Licensee: Maria Santos" / "License No. ...").
  let holder =
    /(?:this is to certify that|certif(?:y|ies) that|awarded to|presented to|granted to|issued to|licensee|name of (?:holder|licensee)|holder|name)[ \t]*[:：]?[ \t]*\n?[ \t]*((?:(?:dr|mr|mrs|ms)\.?[ \t]+)?[A-Z][A-Za-z.'’-]+(?:[ \t]+[A-Z][A-Za-z.'’-]+){1,4})/i.exec(joined)?.[1]?.trim();
  if (holder && !NAME_LINE.test(holder)) holder = holder.split(/\s+(?:has|is|for|who)\b/i)[0];
  // "بدینوسیله گواهی می‌شود خانم نرگس احمدی ...": up to three words after the title.
  if (!holder) holder = persianPerson(joined);

  // The credential's name: what the holder completed or was awarded, else the title line.
  let name =
    /(?:has (?:successfully )?(?:completed|earned|passed|achieved|met (?:all )?the requirements (?:for|of))|is (?:hereby )?(?:awarded|granted|certified as|recognized as|designated (?:as|a))|in recognition of (?:completing|completion of)|for (?:successfully )?completing)\s+(?:the\s+)?(?:requirements (?:for|of)\s+(?:the\s+)?)?(?:title of\s+|designation of\s+)?([^\n.;]{3,110}?)(?=\s+(?:on|dated)\s|\s+(?:in|from)\s+(?:\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)|\s+with\s+(?:distinction|honou?rs|merit|a\s+(?:grade|score))|\s+issued\b|\s+at\s+(?:the\s+)?[A-Z]|[\n.;]|$)/i.exec(
      joined
    )?.[1]?.trim();
  // Persian: the course named on the line before "را ... با موفقیت به پایان رسانده".
  if (!name) name = /([^\n]{3,80}?)\s*\n?\s*را\s+[^\n]{0,40}?(?:به\s*پایان\s*رسان|طی\s*کرد|گذراند|اخذ\s*کرد)/.exec(joined)?.[1]?.trim();
  if (!name || GENERIC_TITLE.test(name)) {
    const isTitle = (l: string) => l.length <= 90 && /\b(?:certified|certification|certificate in|certificate of|license|licensed|registered|diploma in|credential)\b|گواهینامه|پروانه/i.test(l) && !GENERIC_TITLE.test(l) && l !== holder && !/^(?:this|has|is)\b/i.test(l);
    // The credential's own title line before the issuer's name ("Registered Nurse License", not "Board of Registered Nursing").
    const titled = lines.find((l) => isTitle(l) && !ORG.test(l)) ?? lines.find(isTitle);
    name = titled ?? name;
  }
  if (!name) name = lines.find((l) => GENERIC_TITLE.test(l));
  if (name) name = withWrappedEnd(name, lines, holder);
  name = name?.replace(/^(?:a|an|the)\s+/i, '').replace(/\s+(?:certification|program)\s+requirements$/i, '').trim();
  // "REGISTERED NURSE LICENSE" as "Registered Nurse License" (abbreviations in brackets kept).
  if (name && /[A-Z]{4,}/.test(name) && name === name.toUpperCase()) name = name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\(([^)]+)\)/g, (_m, a: string) => `(${a.toUpperCase()})`);

  const issuedBy = /(?:issued by|awarded by|granted by|certified by|from)\s+(?:the\s+)?([A-Z][^\n,;]{3,80}?(?:society|association|institute|board|university|college|academy|council|foundation|inc\.?|llc|center|commission|organization|school))\b/i.exec(joined)?.[1];
  const issuer = issuedBy?.trim() ?? lines.find((l) => ORG.test(l) && l !== name && l !== holder && l.length <= 90 && !/\b(?:certify|awarded|completed|presented)\b/i.test(l));

  const issuedRaw = new RegExp(`(?:issued|date(?: of issue)?|awarded|granted|completed|certification date|effective|تاریخ(?:\\s*صدور)?|صادره)\\s*(?:on)?\\s*[:：]?\\s*(${DATE})`, 'i').exec(t)?.[1];
  const expiresRaw = new RegExp(`(?:expires?|expiration(?: date)?|valid (?:until|through|thru)|exp\\.?|renew(?:al)? by|اعتبار\\s*تا|تاریخ\\s*انقضا)\\s*[:：]?\\s*(${DATE})`, 'i').exec(t)?.[1];
  const firstDate = new RegExp(DATE, 'i').exec(t.replace(expiresRaw ?? '\u0000', ''))?.[0];
  const credentialId =
    /(?:certificate|certification|credential|license|cert\.?|registration|card)\s*(?:no\.?|number|#|id)\s*[:：#]?\s*([A-Z0-9][A-Z0-9-]{3,})/i.exec(t)?.[1] ??
    /شماره\s*(?:گواهی|گواهینامه|پروانه|مدرک|ثبت)\s*[:：]?\s*([0-9A-Z][0-9A-Z-]{2,})/.exec(t)?.[1] ??
    /\b(?:ID|No\.?)\s*[:：#]\s*([A-Z0-9][A-Z0-9-]{3,})/.exec(t)?.[1];

  if (!name) return { credential: null, holder };
  return {
    holder,
    credential: {
      kind: isLicense(name, `${issuer ?? ''} ${t.slice(0, 400)}`) ? 'license' : 'certificate',
      name,
      issuer: issuer?.replace(/^issued by\s+/i, '').trim(),
      holder,
      issued: isoMonth(issuedRaw ?? firstDate),
      expires: isoMonth(expiresRaw),
      credentialId,
      status: /\bactive\b/i.test(t) ? 'active' : undefined,
    },
  };
}

const NOT_A_CREDENTIAL = /\b(?:award(?:ed)?|prize|honou?rs?|scholarship|fellowship|dean'?s list|medal|grant)\b|جایزه|افتخار|بورسیه/i;

/** The certificates and licenses a résumé's "Certifications" / "Licenses" section lists, one per line. */
export function credentialsFromLines(lines: string[]): Array<Omit<CredentialItem, 'id' | 'source'>> {
  const out: Array<Omit<CredentialItem, 'id' | 'source'>> = [];
  for (const raw of lines) {
    const line = raw.replace(/^[-*•·–—\d.)\s]+/, '').trim();
    if (line.length < 3 || line.length > 160 || NOT_A_CREDENTIAL.test(line)) continue;
    // A sentence (a footer, a note) is not a credential: "Sample for testing — not a real record."
    if (/[.!?]$/.test(line) && /\b(?:not|is|are|was|were|this|these)\b/i.test(line)) continue;
    const year = /\b((?:19|20)\d{2})\b/.exec(normalizeDigits(line))?.[1];
    const expires = new RegExp(`(?:expires?|exp\\.?|valid (?:until|through))\\s*[:：]?\\s*(${DATE})`, 'i').exec(line)?.[1];
    let name = line;
    let issuer: string | undefined;
    let status: string | undefined;
    // "AWS Certified Welder: SMAW, GMAW (pipe and plate)": a colon keeps the whole line as the name.
    if (!/:/.test(line)) {
      const parts = line.split(/\s*[|–—]\s*|\s+-\s+|,\s+/).map((p) => p.trim()).filter(Boolean);
      name = parts[0];
      for (const p of parts.slice(1)) {
        if (/^(?:active|current|valid|in progress|expired|pending|inactive)$/i.test(p)) status = p.toLowerCase();
        else if (!issuer && !/^\d{4}$/.test(normalizeDigits(p)) && !/^(?:expires?|exp\.?|valid)/i.test(p) && (ORG.test(p) || /^[A-Z]/.test(p))) issuer = p;
      }
    }
    name = name.replace(new RegExp(`[,(\\s]*${year ?? '\u0000'}\\)?\\s*$`), '').trim();
    if (!name) continue;
    out.push({
      kind: isLicense(name, line.slice(name.length)) ? 'license' : 'certificate',
      name,
      issuer,
      issued: year,
      expires: isoMonth(expires),
      status,
    });
  }
  return out;
}

export interface TranscriptReading {
  institution?: string;
  gpa?: string;
  courses: Coursework[];
}

/** The courses (with units and grades), institution and GPA a transcript lists. */
export function readTranscript(text: string): TranscriptReading {
  const t = normalizeDigits(text || '');
  const lines = t.split(/\r?\n/).map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  const institution = lines.find((l) => l.length <= 90 && /\b(?:university|college|institute)\b|دانشگاه/i.test(l) && !/\btranscript\b/i.test(l)) ?? lines.find((l) => /\b(?:university|college|institute)\b/i.test(l));
  // "Cumulative average: 18.21 / 20" keeps its scale; a 4-point GPA is written as it was.
  const scaled = /(?:(?:cumulative|overall|total|final|graduate)\s+)?(?:average|GPA|grade point average|معدل(?:\s*کل)?)\s*[:：]?\s*(\d{1,2}(?:\.\d{1,3})?)\s*(?:\/|out of|of|از)\s*(20|10|5|4(?:\.0+)?|100)(?!\d)/i.exec(t);
  const gpa =
    (scaled && !/^4/.test(scaled[2]) ? `${scaled[1]}/${scaled[2]}` : scaled?.[1]) ??
    /(?:cumulative\s+|overall\s+|graduate\s+)?GPA\s*[:：]?\s*(\d\.\d{1,3})/i.exec(t)?.[1] ??
    /معدل\s*(?:کل)?\s*[:：]?\s*(\d{1,2}(?:\.\d{1,2})?)/.exec(t)?.[1];
  const quarter = /\bquarter\b/i.test(t);
  let context: Coursework['level'] | null = null;
  const courses: Coursework[] = [];
  for (const line of lines) {
    if (/\b(?:graduate|master'?s|doctoral|post-?baccalaureate)\b/i.test(line) && !/\bundergraduate\b/i.test(line) && line.length < 80) context = 'graduate';
    else if (/\bundergraduate|bachelor'?s|lower division|upper division\b/i.test(line) && line.length < 80) context = /\bupper\b/i.test(line) ? 'upper' : 'lower';
    const m = COURSE_LINE.exec(line);
    const g = m ? null : COURSE_LINE_GRADE_FIRST.exec(line);
    if (!m && !g) continue;
    const code = `${(m ?? g)![1]} ${(m ?? g)![2]}`;
    const title = (m ?? g)![3].trim();
    const units = Number(m ? m[4] : g![5]);
    const grade = m ? m[5] : g![4];
    if (!(units > 0 && units <= 15)) continue;
    const number = Number(/\d+/.exec((m ?? g)![2])?.[0] ?? 0);
    const level: Coursework['level'] = context ?? (number >= 500 ? 'graduate' : number >= 300 ? 'upper' : 'lower');
    courses.push({ id: `tr_${courses.length + 1}`, course: `${code} ${title}`, units, unitType: quarter ? 'quarter' : 'semester', level, grade });
  }
  return { institution, gpa, courses };
}

// ---------------------------------------------------------------------------------------------
// Owner, 2026-12-05: the rest of an academic applicant's file. Each reader keeps the document's
// own words; a field the text does not show stays empty.

const PERSIAN_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const FA_MONTH = PERSIAN_MONTHS.join('|');
const EN_DATE = String.raw`(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?(?:19|20)\d{2}|\d{1,2}[/-]\d{1,2}[/-](?:19|20)\d{2}|(?:19|20)\d{2}(?:[/-]\d{1,2})?)`;
const EN_PERSON = /(?:certif(?:y|ies)|verif(?:y|ies)|confirms?|recommend(?:ing)?|states?)\s+(?:that\s+)?((?:(?:[Dd]r|[Mm]rs?|[Mm]s|[Pp]rof)\.?\s+)?[A-Z][A-Za-z'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){1,3})(?=\s+[a-z]|[,.;:]|$)/;
const textLines = (text: string) => normalizeDigits(text || '').split(/\r?\n/).map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
const hasPersian = (s: string) => /[؀-ۿ]/.test(s);

/** A Persian year and month ("1393-07", or "1393") as its Gregorian month ("2014-10") or year. */
export function gregorianFromPersian(raw?: string): string | undefined {
  const m = /^(1[34]\d{2})(?:-(\d{1,2}))?$/.exec(raw ?? '');
  if (!m) return raw || undefined;
  const idx = jalaliMonthIndex(Number(m[1]), m[2] ? Number(m[2]) : undefined);
  return m[2] ? `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}` : String(Math.floor(idx / 12));
}

const faMonthYear = (month?: string, year?: string) => (year ? gregorianFromPersian(month ? `${year}-${PERSIAN_MONTHS.indexOf(month) + 1}` : year) : undefined);

/** "A, B and C" as its items ("online sections of X" is "X (online)"). */
function splitList(s: string): string[] {
  const parts = s.split(/\s*[,;،]\s*/);
  const last = parts.pop() ?? '';
  parts.push(...last.split(/\s+(?:and|&|و)\s+/));
  return parts
    .map((p) =>
      p
        .replace(/^(?:and|&|و)\s+/i, '')
        .replace(/^(online|hybrid)\s+sections?\s+of\s+(.+)$/i, '$2 ($1)')
        .replace(/^(?:sections?\s+of|courses?\s+(?:in|such as)|the\s+courses?)\s+/i, '')
        .trim()
    )
    .filter((p) => p.length >= 3 && p.length <= 90);
}

/** The employer named on a letterhead: the first line naming an organization, up to " — " or " · ". */
function letterhead(lines: string[], persian: boolean): string | undefined {
  const line = lines.find((l) => l.length <= 140 && ORG.test(l) && hasPersian(l) === persian && !/\b(?:certif|verif|employ|translat|recommend)/i.test(l));
  return line?.split(/\s+[—–]\s+|\s+·\s+|\s+\|\s+|\s+-\s+/)[0].replace(/[,،\s]+$/, '').trim();
}

export interface EmploymentReading {
  employer?: string;
  role?: string;
  department?: string;
  /** YYYY-MM or YYYY (Gregorian). */
  start?: string;
  end?: string;
  current: boolean;
  courses: string[];
  holder?: string;
}

/** What an employment or work-experience letter says: employer, post, department, dates and courses taught. */
export function readEmploymentLetter(text: string): EmploymentReading {
  const lines = textLines(text);
  const flat = lines.join(' ');
  const enRole = /\b(?:employed|worked|served|appointed|hired|engaged)\b[^.]{0,100}?\bas\s+(?:an?\s+|the\s+)?([^,.;]{2,80}?)(?=\s+(?:in|at|of|with|for|since|from|between|during|on|until)\s|[,.;]|$)/i.exec(flat)?.[1];
  const since = new RegExp(String.raw`\bsince\s+(${EN_DATE})`, 'i').exec(flat);
  const range = new RegExp(String.raw`\b(?:from|between)\s+(${EN_DATE})\s+(?:to|until|till|through|thru|and|[-–—])\s+(${EN_DATE}|(?:the\s+)?present|today|date)`, 'i').exec(flat);
  if (enRole || since || range) {
    const employer =
      /\b(?:employed|worked|served)\s+(?:by|at|with|for)\s+(?:the\s+)?([A-Z][^,.;]{2,80}?)(?=\s+(?:as|since|from|between|in|during)\s|[,.;])/.exec(flat)?.[1] ?? letterhead(lines, false);
    const department = /\b(Department of [A-Z][A-Za-z&' -]{2,60}?)(?=\s+(?:of|at|since|from|and|for|in|during)\s|[,.;]|$)/.exec(flat)?.[1];
    // A verb in a sentence ("has taught ...", "teaching ..."), never a title ("Certificate of Teaching Experience").
    const taught = /\b(?:has |have |had )?(?:taught|teaching|teaches|instructed)\s+(?:the\s+following\s+)?(?:courses?\s*(?:in|such as|including|:)?\s*)?([^.]{3,320}?)(?=\.(?:\s|$)|$)/.exec(flat)?.[1];
    const present = range && /present|today|date/i.test(range[2]);
    return {
      employer: employer?.trim(),
      role: enRole?.trim(),
      department,
      start: isoMonth(since?.[1] ?? range?.[1]),
      end: range && !present ? isoMonth(range[2]) : undefined,
      current: !!since || !!present || /\b(?:is currently|currently (?:employed|works|teaches|serves)|remains employed)\b/i.test(flat),
      courses: taught ? splitList(taught) : [],
      holder: EN_PERSON.exec(flat)?.[1]?.trim(),
    };
  }
  // Persian: "از مهر ۱۳۹۳ تا شهریور ۱۴۰۰ به عنوان مدرس در گروه شیمی ... به تدریس دروس الف، ب و ج اشتغال داشته‌اند".
  const faDate = `(?:(${FA_MONTH})\\s+)?(1[34]\\d{2})`;
  const faRange = new RegExp(`از\\s+(?:تاریخ\\s+)?${faDate}\\s+(?:تا|الی)\\s+(?:${faDate}|(کنون|اکنون|حال|امروز))`).exec(flat);
  const faSince = new RegExp(`از\\s+(?:تاریخ\\s+)?${faDate}\\s+(?:تاکنون|تا\\s*کنون|تا\\s*به\\s*حال)`).exec(flat);
  const role = /به\s*عنوان\s+((?:[؀-ۿ‌]+\s+){0,2}?[؀-ۿ‌]+)\s+(?:در|به|با)\s/.exec(flat)?.[1];
  const department = /در\s+(گروه\s+(?:آموزشی\s+)?[؀-ۿ‌]+)/.exec(flat)?.[1];
  const taught = /تدریس\s+(?:دروس|درس(?:‌?های)?)\s+(.+?)\s+(?:اشتغال|مشغول|پرداخته|اقدام)/.exec(flat)?.[1];
  return {
    employer: letterhead(lines, true),
    role,
    department,
    start: faRange ? faMonthYear(faRange[1], faRange[2]) : faSince ? faMonthYear(faSince[1], faSince[2]) : undefined,
    end: faRange && !faRange[5] ? faMonthYear(faRange[3], faRange[4]) : undefined,
    current: !!faSince || !!faRange?.[5],
    courses: taught ? splitList(taught) : [],
    holder: persianPerson(lines.join('\n')),
  };
}

const AUTHOR = String.raw`(?:[A-Z][a-z'’-]+\.?\s+){1,3}[A-Z][a-z'’-]+[*†‡\d]*`;
const AUTHOR_LINE = new RegExp(String.raw`^${AUTHOR}(?:\s*(?:,|and|&)\s*${AUTHOR})+\s*$`);

export interface PublicationReading {
  title?: string;
  authors: string[];
  venue?: string;
  year?: number;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  kind: Publication['kind'];
}

/** What a published article says about itself: title, authors, journal, year, volume, pages and DOI. */
export function readPublication(text: string): PublicationReading {
  const lines = textLines(text);
  const head = lines.slice(0, 12);
  const doi = /\b(?:doi\s*:\s*|https?:\/\/(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/[^\s,;]+)/i.exec(lines.join('\n'))?.[1]?.replace(/[.)\]]+$/, '');
  const venueIdx = head.findIndex((l) => /\b(?:vol(?:ume)?\.?\s*\d+|journal|proceedings|transactions|letters|review)\b/i.test(l) && /\b(?:19|20)\d{2}\b/.test(l));
  let venue: string | undefined;
  let volume: string | undefined;
  let issue: string | undefined;
  let pages: string | undefined;
  let year: number | undefined;
  if (venueIdx >= 0) {
    const vl = head[venueIdx].replace(/\s*[·|]\s*(?:doi|https?:).*$/i, '');
    venue = /^(.+?)(?:,\s*|\s+)(?:vol(?:ume)?\.?\s*\d|\(\s*(?:19|20)\d{2}|(?:19|20)\d{2})/i.exec(vl)?.[1]?.replace(/[,.\s]+$/, '');
    volume = /\bvol(?:ume)?\.?\s*(\d+)/i.exec(vl)?.[1];
    issue = /\b(?:no|issue)\.?\s*(\d+)/i.exec(vl)?.[1];
    pages = /\bpp?\.?\s*(\d+\s*[–-]\s*\d+)/i.exec(vl)?.[1]?.replace(/\s+/g, '').replace('–', '-');
    year = Number(/\b((?:19|20)\d{2})\b/.exec(vl)?.[1]) || undefined;
  }
  const authorIdx = head.findIndex((l, i) => i !== venueIdx && AUTHOR_LINE.test(l));
  const titleLines = authorIdx > 0 ? head.slice(venueIdx >= 0 && venueIdx < authorIdx ? venueIdx + 1 : 0, authorIdx).filter((l) => !/\bdoi\b|@|^(?:vol|issn)\b/i.test(l)) : [];
  const title = titleLines.join(' ').replace(/\s+/g, ' ').trim() || undefined;
  const authors = authorIdx >= 0 ? head[authorIdx].replace(/[*†‡]|\d+/g, '').split(/\s*,\s*|\s+and\s+|\s*&\s*/).map((a) => a.trim()).filter(Boolean) : [];
  year ??= Number(/\b((?:19|20)\d{2})\b/.exec(head.join(' '))?.[1]) || undefined;
  const top = head.join(' ');
  const kind: Publication['kind'] = /\b(?:proceedings|conference|symposium|congress)\b/i.test(venue ?? '')
    ? 'conference'
    : /\b(?:arxiv|biorxiv|chemrxiv|medrxiv|preprint)\b/i.test(top)
      ? 'preprint'
      : venue
        ? 'journal'
        : 'other';
  return { title, authors, venue, year, volume, issue, pages, doi, kind };
}

/** An article as a citation in its own words: "Jafari P, ... . Title. Journal. 2021;18(3):214-223. doi:...". */
export function publicationCitation(p: PublicationReading): string | undefined {
  if (!p.title) return undefined;
  const where = [p.venue, p.year ? `${p.year}${p.volume ? `;${p.volume}${p.issue ? `(${p.issue})` : ''}` : ''}${p.pages ? `:${p.pages}` : ''}` : undefined].filter(Boolean).join('. ');
  return `${p.authors.length ? `${p.authors.join(', ')}. ` : ''}${p.title.replace(/[.\s]+$/, '')}.${where ? ` ${where}.` : ''}${p.doi ? ` doi:${p.doi}` : ''}`;
}

export interface AwardReading {
  /** The honour in the letter's words ("مدرس نمونه دانشکده", "Outstanding Teaching Award"). */
  title?: string;
  issuer?: string;
  year?: number;
  holder?: string;
}

/** What a letter of appreciation or an award certificate says: the honour, who gave it and when. */
export function readAward(text: string): AwardReading {
  const lines = textLines(text);
  const flat = lines.join(' ');
  const persian = hasPersian(flat) && !/[A-Za-z]{4,}\s+[A-Za-z]{4,}\s+[A-Za-z]{4,}/.test(flat);
  let title =
    /\b(?:is (?:hereby )?|was )?(?:awarded|presented with|presented|given|receives?|received|named|selected as|recognized as)\s+(?:the\s+|this\s+)?((?:[A-Z][\w'’&-]*\s+(?:of\s+(?:the\s+)?)?){0,8}?(?:Award|Prize|Medal|Honou?r|Fellowship|Scholarship)|(?:[A-Z][\w'’&-]*\s+){1,5}of the Year)\b/.exec(flat)?.[1] ??
    lines.find((l) => /\b(?:award|prize|medal)\b/i.test(l) && l.length <= 90 && !/^(?:this|is|has|for|in)\b/i.test(l) && !/\bcertificate of\b/i.test(l)) ??
    /(?:کسب\s*(?:عنوان|رتبه|مقام|جایزه)|انتخاب\s*(?:شدن\s*)?به\s*عنوان)\s+(.{3,60}?)(?=\s+(?:در\s+(?:سال|نیمسال)|از\s+سوی|توسط)|\s*[،.]|$)/.exec(flat)?.[1];
  if (!title) {
    // No honour named: the letter's own title and its reason ("Letter of Appreciation — for ...").
    const strong = new RegExp(AWARD_STRONG.source, 'i');
    const docTitle = lines.find((l) => strong.test(l) && l.length <= 60);
    const reason =
      /in recognition of (?:your |his |her |their )?([^.]{5,120})/i.exec(flat)?.[1] ??
      /از\s+((?:تلاش|زحمات|خدمات|کوشش)[^.]{3,120}?)\s+(?:صمیمانه\s+)?(?:قدردانی|تشکر|تقدیر)/.exec(flat)?.[1];
    title = [docTitle, reason].filter(Boolean).join(' — ') || undefined;
  }
  const issuer = letterhead(lines, persian) ?? letterhead(lines, !persian);
  // The letter's date, else the academic year ("سال تحصیلی ۱۳۹۹-۱۳۹۸" is 1399), else the first year.
  const faDate = /(?:تاریخ|مورخ)\s*[:：]?\s*(1[34]\d{2})[/-](\d{1,2})/.exec(flat);
  const faYear = /سال\s*(?:تحصیلی)?\s*(1[34]\d{2})(?:\s*[-–/]\s*(1[34]\d{2}))?/.exec(flat);
  const enYear = new RegExp(`(?:date[d]?|on)\\s*[:：]?\\s*(${DATE})`, 'i').exec(flat)?.[1] ?? /\b((?:19|20)\d{2})\b/.exec(flat)?.[1];
  const raw = faDate ? gregorianFromPersian(`${faDate[1]}-${faDate[2]}`) : faYear ? gregorianFromPersian(String(Math.max(Number(faYear[1]), Number(faYear[2] ?? 0)))) : isoMonth(enYear);
  const year = Number(/^(\d{4})/.exec(raw ?? '')?.[1]) || undefined;
  return { title: title?.replace(/\s+/g, ' ').trim(), issuer, year, holder: EN_PERSON.exec(flat)?.[1] ?? persianPerson(lines.join('\n')) };
}

export interface RecommendationReading {
  writer?: { name: string; title?: string; institution?: string; email?: string; phone?: string };
  /** The person recommended. */
  holder?: string;
}

const CLOSING = /^(?:sincerely|respectfully|best regards|kind regards|regards|warm regards|yours (?:sincerely|truly|faithfully)|cordially|with (?:best|warm|kind) regards)[,.]?(?:\s+yours)?$/i;

/** Who wrote a recommendation letter (name, title, institution, e-mail, phone) and whom it recommends. */
export function readRecommendation(text: string): RecommendationReading {
  const lines = textLines(text);
  const flat = lines.join(' ');
  const holder = EN_PERSON.exec(flat)?.[1] ?? persianPerson(lines.join('\n'));
  const close = lines.findIndex((l) => CLOSING.test(l));
  if (close < 0) return { holder };
  const block = lines.slice(close + 1, close + 7).filter((l) => !/^(?:fictional|sample|نمونه)/i.test(l));
  const nameIdx = block.findIndex((l) => NAME_LINE.test(l.replace(/,\s*(?:ph\.?d\.?|ed\.?d\.?|m\.?d\.?)$/i, '')));
  if (nameIdx < 0) return { holder };
  const rest = block.slice(nameIdx + 1);
  const joined = rest.join(' · ');
  const email = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(joined)?.[0];
  const phone = /(?:\+\d[\d\s-]{7,}\d|\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})/.exec(joined)?.[0];
  const plain = rest.flatMap((l) => l.split(/\s*[·|•]\s*/)).filter((p) => p && !p.includes('@') && !/\d{3}.?\d{4}/.test(p));
  const title = plain[0] && !(ORG.test(plain[0]) && !/,/.test(plain[0]) && plain.length === 1) ? plain[0] : undefined;
  const institution = plain.slice(title ? 1 : 0).find((p) => ORG.test(p));
  return { holder, writer: { name: block[nameIdx].replace(/,\s*$/, ''), title, institution, email, phone } };
}

export interface TeachingEvaluationReading {
  ratings: number[];
  scale?: number;
  average?: number;
  courses: string[];
}

/** A summary of student evaluations: each course's overall rating, their average and the scale. */
export function readTeachingEvaluations(text: string): TeachingEvaluationReading {
  const lines = textLines(text);
  const flat = lines.join(' ');
  const scale = Number(/\(\s*1\s*[–-]\s*(\d{1,2})\s*\)|out of (\d{1,2})\b|\/\s*(\d{1,2})\b/i.exec(flat)?.slice(1).find(Boolean)) || undefined;
  const ratings: number[] = [];
  const courses = new Set<string>();
  for (const l of lines) {
    const m = /\s(\d(?:\.\d{1,2})?)\s*$/.exec(l);
    const code = /\b([A-Z]{2,5}\s?\d{2,4}[A-Z]?)\b/.exec(l)?.[1];
    if (!m || !code) continue;
    const r = Number(m[1]);
    if (r > 0 && r <= (scale ?? 5)) {
      ratings.push(r);
      courses.add(code);
    }
  }
  const average = ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 100) / 100 : undefined;
  return { ratings, scale, average, courses: [...courses] };
}

export interface EvaluationReading {
  evaluator?: string;
  reportType?: 'course_by_course' | 'document';
  /** "Doctor of Philosophy in Chemistry": each degree's U.S. equivalent, as the report words it. */
  equivalencies: string[];
  date?: string;
  holder?: string;
}

/** What a foreign credential evaluation says: the agency, the kind of report, its date and each U.S. equivalent. */
export function readEvaluationReport(text: string): EvaluationReading {
  const lines = textLines(text);
  const flat = lines.join(' ');
  const evaluator = lines.slice(0, 4).find((l) => l.length <= 80 && /\b(?:services?|evaluat\w*|foundation|international|educational|credential|agency|inc\.?|llc)\b/i.test(l) && !/\breport\b/i.test(l));
  const reportType = /course[- ]by[- ]course/i.test(flat) ? 'course_by_course' : /document[- ]by[- ]document|general (?:evaluation|report)/i.test(flat) ? 'document' : undefined;
  // One equivalent per line, up to the end of its sentence or a "·" separator.
  const equivalencies = lines.flatMap((l) => [...l.matchAll(/u\.?\s?s\.?\s+equivalen(?:cy|t)\s*[:：]\s*([^:·]{5,120}?)(?=\s+(?:from|credential|graduate|name|date)\b|[.;·]|$)/gi)].map((m) => m[1].trim()));
  const date = isoMonth(new RegExp(String.raw`(?:date|issued|report date)\s*[:：]?\s*(${DATE})`, 'i').exec(flat)?.[1]);
  const holder = /\b[Nn]ame[ \t]*[:：][ \t]*((?:(?:dr|mr|mrs|ms)\.?[ \t]+)?[A-Z][A-Za-z'’-]+(?:[ \t]+[A-Z][A-Za-z.'’-]+){1,3})/.exec(lines.join('\n'))?.[1];
  return { evaluator, reportType, equivalencies, date, holder };
}

/** What a document adds to the profile, and a few words saying what was read. */
export function documentFacts(kind: DocumentKind, text: string): { facts: DocumentFacts; summary?: string; holder?: string } {
  if (kind === 'employment') {
    const r = readEmploymentLetter(text);
    const when = [r.start, r.current ? 'present' : r.end].filter(Boolean).join(' – ');
    const teachingPost = r.courses.length > 0 || /\b(?:instructor|lecturer|professor|teacher|faculty|tutor)\b|مدرس|استاد|معلم|دانشیار|استادیار/i.test(r.role ?? '');
    const facts: DocumentFacts = {
      holder: r.holder,
      experience: r.employer || r.role ? { title: r.role, company: r.employer, startDate: r.start, endDate: r.current ? undefined : r.end, isCurrent: r.current, achievements: [], skillsUsed: [] } : undefined,
      teaching: teachingPost && r.employer ? [{ institution: r.employer, role: r.role, courses: r.courses, start: r.start, end: r.current ? undefined : r.end, current: r.current }] : undefined,
    };
    return { facts, holder: r.holder, summary: [r.role, r.employer, when, r.courses.length ? `${r.courses.length} courses` : ''].filter(Boolean).join(', ') || undefined };
  }
  if (kind === 'publication') {
    const p = readPublication(text);
    const citation = publicationCitation(p);
    return {
      facts: citation ? { publications: [{ text: citation, year: p.year, kind: p.kind, doi: p.doi, authors: p.authors, title: p.title }] } : {},
      summary: [p.title, p.venue, p.year].filter(Boolean).join(', ') || undefined,
    };
  }
  if (kind === 'award') {
    const a = readAward(text);
    const sep = a.title && hasPersian(a.title) ? '، ' : ', ';
    const itemText = a.title ? [a.title, a.issuer].filter(Boolean).join(sep) : undefined;
    return { facts: { holder: a.holder, awards: itemText ? [{ text: itemText, year: a.year }] : [] }, holder: a.holder, summary: [itemText, a.year].filter(Boolean).join(sep) || undefined };
  }
  if (kind === 'recommendation') {
    const r = readRecommendation(text);
    return {
      facts: { holder: r.holder, references: r.writer ? [r.writer] : [] },
      holder: r.holder,
      summary: r.writer ? [r.writer.name, r.writer.title, r.writer.institution].filter(Boolean).join(', ') : undefined,
    };
  }
  if (kind === 'evaluation') {
    const e = readEvaluationReport(text);
    return {
      facts: { holder: e.holder, evaluation: { evaluator: e.evaluator, reportType: e.reportType, equivalencies: e.equivalencies } },
      holder: e.holder,
      summary: [e.reportType === 'course_by_course' ? 'Course-by-course evaluation' : 'Credential evaluation', e.evaluator, e.date, e.equivalencies[0] ? `U.S. equivalent: ${e.equivalencies[0]}` : ''].filter(Boolean).join(', '),
    };
  }
  if (kind === 'teaching_evaluation') {
    const e = readTeachingEvaluations(text);
    return { facts: {}, summary: e.ratings.length ? `${e.ratings.length} course evaluations, average ${e.average}${e.scale ? ` of ${e.scale}` : ''}` : undefined };
  }
  if (kind === 'teaching_statement' || kind === 'research_statement' || kind === 'diversity_statement') {
    const words = (normalizeDigits(text).match(/[\p{L}\p{N}]+/gu) ?? []).length;
    return { facts: {}, summary: `${textLines(text)[0] ?? ''}, ${words} words` };
  }
  return { facts: {} };
}
