import type { Coursework, CredentialItem, DocumentKind } from '@kaarjoo/shared';
import { normalizeDigits } from './normalizer.js';
import { detectSectionType } from './sections.js';

/**
 * Documents other than the résumé (owner, 2026-12-03): what kind a file is (résumé,
 * certificate, license, transcript, credential evaluation, photo, other), and what a
 * certificate, a license or a transcript says. Rules only, on the text the parsers (and OCR for
 * scans and photos) produce; nothing is guessed: a field the text does not show stays empty.
 */

const CERT_WORDS = /\b(?:certif(?:y|ies|icate|ied|ication)|this is to certify|has (?:successfully )?completed|awarded to|presented to|in recognition of|diploma)\b|گواهی|گواهینامه|بدینوسیله|تقدیرنامه|مدرک/gi;
const LICENSE_WORDS = /\b(?:licen[cs]e(?:d)?|license (?:no|number|#)|registered nurse|board of (?:registered )?nursing|permit|registration (?:no|number))\b|پروانه|مجوز/gi;
const TRANSCRIPT_WORDS = /\b(?:transcript|academic record|grade report|record of courses)\b|ریز\s*نمرات|کارنامه/gi;
const EVALUATION_WORDS = /\b(?:credential evaluation|course[- ]by[- ]course|document[- ]by[- ]document|u\.?\s?s\.? equivalen\w*|equivalency (?:report|statement)|naces|evaluation report)\b/gi;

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
  const score: Record<Exclude<DocumentKind, 'photo' | 'other'>, number> = {
    resume: headings.size * 2 + (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t) ? 1 : 0) + (t.length > 1200 ? 1 : 0),
    certificate: Math.min(6, count(CERT_WORDS, t) * 2) + (t.length < 2500 ? 1 : 0),
    license: Math.min(6, count(LICENSE_WORDS, t) * 2) + (/\blicen[cs]e\s*(?:no|number|#)/i.test(t) ? 2 : 0),
    transcript: Math.min(6, count(TRANSCRIPT_WORDS, t) * 4) + (/\bGPA\b|معدل/.test(t) ? 2 : 0) + (courseLines >= 4 ? 4 : courseLines >= 2 ? 2 : 0),
    evaluation: Math.min(8, count(EVALUATION_WORDS, t) * 3),
  };
  // A résumé mentions certificates and licenses too: with its own headings it stays a résumé.
  if (headings.size >= 2 && score.resume >= Math.max(score.certificate, score.license, score.transcript, score.evaluation) - 1) return 'resume';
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

const ORG = /\b(?:society|association|institute|board|university|college|academy|council|department|foundation|inc\.?|llc|corporation|center|centre|agency|commission|organization|school|bureau|authority|ministry)\b|انجمن|مؤسسه|موسسه|دانشگاه|سازمان|شرکت|آموزشگاه|وزارت/i;
const GENERIC_TITLE = /^(?:certificate|certification|diploma|award)(?:\s+of\s+(?:completion|achievement|participation|attendance|excellence|merit|recognition))?$/i;
const LICENSE_WORD = /\blicen[cs]e|board of (?:registered )?nursing|\bpermit\b|پروانه/i;
/** A license is issued by a board ("Registered Nurse (RN)", "... License"); "Certified ..." is a certification. */
const isLicense = (name: string, context = '') => !/^(?:certified|certification|certificate)\b/i.test(name.trim()) && (LICENSE_WORD.test(`${name} ${context}`) || /^registered nurse\b|\(RN\)/i.test(name.trim()));
const NAME_LINE = /^(?:(?:dr|mr|mrs|ms)\.?\s+)?[A-Z][A-Za-z.'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){1,4}$/;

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
  // "بدینوسیله گواهی می‌شود خانم نرگس احمدی ...": up to three words after the title, before a number or Latin text.
  if (!holder) holder = /(?:سرکار\s*خانم|جناب\s*آقای|خانم|آقای)\s+((?:[؀-ۿ‌]+\s*){1,3}?)(?=\s*(?:[\d0-9A-Za-z]|فرزند|دارای|با\s|موفق|دوره|$))/m.exec(joined)?.[1]?.trim();

  // The credential's name: what the holder completed or was awarded, else the title line.
  let name =
    /(?:has (?:successfully )?(?:completed|earned|passed|achieved|met (?:all )?the requirements (?:for|of))|is (?:hereby )?(?:awarded|granted|certified as|recognized as|designated (?:as|a))|in recognition of (?:completing|completion of)|for (?:successfully )?completing)\s+(?:the\s+)?(?:requirements (?:for|of)\s+(?:the\s+)?)?(?:title of\s+|designation of\s+)?([^\n.;]{3,110}?)(?=\s+(?:on|in|at|with|from|issued|dated)\s|[\n.;]|$)/i.exec(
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
  const gpa = /(?:cumulative\s+|overall\s+|graduate\s+)?GPA\s*[:：]?\s*(\d\.\d{1,3})/i.exec(t)?.[1] ?? /معدل\s*(?:کل)?\s*[:：]?\s*(\d{1,2}(?:\.\d{1,2})?)/.exec(t)?.[1];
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
