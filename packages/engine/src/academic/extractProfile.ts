import { AcademicProfileSchema, joinTeachingPost, sameTeachingPost, type AcademicProfile, type Publication, type TeachingEntry, type UserProfile } from '@kaarjoo/shared';
import { detectSectionType } from '../ingestion/sections.js';
import { joinWrappedLines } from '../ingestion/extractors/wrappedLines.js';

/**
 * The academic sections of a résumé (ADR 0002, Phase 2), read by rules: publications,
 * presentations, grants, teaching (with the courses taught), research interests, awards,
 * memberships, service and references; plus teaching jobs found among the work experience.
 * Nothing is invented: every item is a line (or wrapped lines) of the résumé.
 */

type AcademicSection =
  | 'publications'
  | 'presentations'
  | 'grants'
  | 'teaching'
  | 'courses'
  | 'research_interests'
  | 'awards'
  | 'memberships'
  | 'service'
  | 'references';

const HEADINGS: Array<[AcademicSection, RegExp]> = [
  ['publications', /^(?:selected\s+|peer[- ]reviewed\s+|refereed\s+|recent\s+)?(?:publications?|journal articles|articles|papers|scholarly works|bibliography)$|^مقالات|^انتشارات/i],
  ['presentations', /^(?:selected\s+|invited\s+|conference\s+)?(?:presentations?|talks|posters?|conference papers|abstracts|invited talks)(?:\s+(?:and|&)\s+(?:posters|talks|presentations))?$|^ارائه/i],
  ['grants', /^(?:grants?|funding|research funding|fellowships|grants?\s+(?:and|&)\s+(?:funding|fellowships|awards))$|^گرنت/i],
  ['teaching', /^(?:teaching(?:\s+(?:experience|history|appointments))?|academic\s+(?:experience|appointments|teaching)|instructional experience|college teaching|university teaching)$|^سوابق\s*تدریس|^تدریس/i],
  ['courses', /^(?:courses?\s+taught|courses\s+(?:i\s+)?(?:can|am able to)\s+teach|teaching\s+(?:interests|competencies))$|^دروس/i],
  ['research_interests', /^(?:research(?:\s+(?:interests|areas|focus))?)$|^علایق\s*پژوهشی|^زمینه[‌\s]*های\s*پژوهشی/i],
  ['awards', /^(?:awards?|hono(?:u)?rs?|awards?\s+(?:and|&)\s+hono(?:u)?rs|distinctions|scholarships)$|^جوایز|^افتخارات/i],
  ['memberships', /^(?:professional\s+(?:memberships|affiliations|associations|societies)|memberships|affiliations)$|^عضویت/i],
  ['service', /^(?:service|professional service|university service|departmental service|committees?|outreach|community service)$/i],
  ['references', /^(?:references|referees|professional references)$|^معرف/i],
];

const clean = (l: string) => l.replace(/^[-*•·–—]\s*|^\d+[.)]\s+|^\[\d+\]\s*/, '').trim();
const headingOf = (line: string): AcademicSection | null => {
  const t = line.trim().replace(/[:：]\s*$/, '');
  if (t.split(/\s+/).length > 6) return null;
  for (const [section, rx] of HEADINGS) if (rx.test(t)) return section;
  return null;
};

/** Other headings of an academic CV ("Research Experience", "Postdoctoral Training") end a section. */
const OTHER_HEADING =
  /^(?:[A-Z][A-Za-z&]*\s+){0,3}(?:experience|positions|appointments|training|employment|education|skills|certifications?|licenses?|languages|activities|projects|summary|profile)\s*:?$|^(?:[A-Z&]+\s+){0,3}(?:EXPERIENCE|POSITIONS|APPOINTMENTS|TRAINING|EMPLOYMENT|EDUCATION|SKILLS|CERTIFICATIONS?|LANGUAGES|PROJECTS)\s*:?$/;

const YEAR = /\b(19[5-9]\d|20[0-4]\d)\b/;
const yearOf = (s: string) => {
  const m = YEAR.exec(s);
  return m ? Number(m[1]) : undefined;
};

/** The résumé's lines grouped under the academic headings (other headings end a section). */
export function academicSections(rawText: string): Record<AcademicSection, string[]> {
  const out = Object.fromEntries(HEADINGS.map(([s]) => [s, [] as string[]])) as Record<AcademicSection, string[]>;
  let current: AcademicSection | null = null;
  for (const raw of rawText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const academic = headingOf(line);
    if (academic) {
      current = academic;
      continue;
    }
    if (detectSectionType(line.replace(/[:：]\s*$/, '')) !== 'unknown' || OTHER_HEADING.test(line)) {
      current = null;
      continue;
    }
    if (current) out[current].push(line);
  }
  return out;
}

/** A line that starts a citation: a number or bullet, or authors ("Smith, J.", "Smith JA,"). */
const CITATION_START = /^(?:\[\d+\]|\d+[.)]|[-*•·–—])\s*|^[A-Z][A-Za-z'’-]+,\s*(?:[A-Z]\.|[A-Z][a-z]+)|^[A-Z][a-z]+\s+[A-Z]{1,2}[,.]/;

/** One item per citation or bullet: wrapped lines are joined back. */
function items(lines: string[], startPattern: RegExp = CITATION_START): string[] {
  const out: string[] = [];
  for (const line of joinWrappedLines(lines)) {
    const prev = out[out.length - 1];
    // A wrapped citation goes on with its year, volume, pages or DOI ("2021;12(3):45-52. doi:...").
    const continues =
      prev !== undefined &&
      !startPattern.test(line) &&
      (/[,;:(&-]$|\b(?:and|of|in|the|for)$/i.test(prev) || /^[a-z(]/.test(line) || /^(?:\d|doi\b|pp\.|vol\.|https?:)/i.test(line) || !/[.!?)]$/.test(prev));
    if (continues) out[out.length - 1] = `${prev} ${line}`.replace(/\s+/g, ' ');
    else out.push(line);
  }
  // A page footer or note inside a section ("Sample for testing — not a real record.") is not an item.
  const footer = (x: string) => /[.!?]$/.test(x) && /\b(?:not|is|are|was|were|this|these)\b/i.test(x) && !/\b(?:19|20)\d{2}\b|\b10\.\d{4,9}\//.test(x);
  return out.map(clean).filter((x) => x.length >= 3 && !footer(x));
}

function publication(text: string, i: number): Publication {
  const kind: Publication['kind'] = /\b(biorxiv|medrxiv|arxiv|preprint|ssrn)\b/i.test(text)
    ? 'preprint'
    : /\b(chapter|in:\s|eds?\.)\b/i.test(text)
      ? 'chapter'
      : /\b(conference|proceedings|symposium|annual meeting|congress)\b/i.test(text)
        ? 'conference'
        : /\b(press|publisher|isbn)\b/i.test(text)
          ? 'book'
          : /\b(journal|j\.|vol\.|volume|\d+\(\d+\)|pp\.)/i.test(text)
            ? 'journal'
            : 'other';
  const doi = /\b10\.\d{4,9}\/[^\s,;]+/.exec(text)?.[0]?.replace(/[.)]+$/, '');
  return { id: `pub_${i + 1}`, text, year: yearOf(text), kind, ...(doi ? { doi } : {}) };
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE = `(?:(?:${MONTH}\\s+)?(?:19|20)\\d{2}|(?:spring|summer|fall|autumn|winter)\\s+(?:19|20)\\d{2})`;
const RANGE = new RegExp(`(${DATE})\\s*(?:-|–|—|to)\\s*(${DATE}|present|current|now)`, 'i');
const SINGLE_TERM = new RegExp(`\\b(${DATE})\\b`, 'i');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TERM_MONTH: Record<string, number> = { spring: 1, summer: 6, fall: 8, autumn: 8, winter: 12 };

/** "Fall 2021" -> 2021-08, "Jan 2020" -> 2020-01, "2019" -> 2019. */
function isoMonth(s: string): string | undefined {
  const t = s.trim().toLowerCase();
  const year = /(19|20)\d{2}/.exec(t)?.[0];
  if (!year) return undefined;
  const term = /^(spring|summer|fall|autumn|winter)/.exec(t)?.[1];
  if (term) return `${year}-${String(TERM_MONTH[term]).padStart(2, '0')}`;
  const m = MONTHS.findIndex((x) => t.startsWith(x));
  return m >= 0 ? `${year}-${String(m + 1).padStart(2, '0')}` : year;
}

// Persian words have no \b boundary in JavaScript regular expressions: they are matched on their own.
const INSTITUTION = /\b(?:college|university|community college|institute|school of|academy|polytechnic)\b|دانشگاه|مؤسسه|موسسه|دانشکده|آموزشکده/i;
const TEACHING_ROLE = /\b(?:adjunct|instructor|lecturer|professor|teaching assistant|graduate teaching|teaching fellow|TA|tutor|faculty|lab instructor|course coordinator)\b|مدرس|استاد|دستیار\s*آموزشی|عضو\s*هیئت\s*علمی|حق[‌\s]*التدریس/i;
/** A course code ("BIO 210", "MICRO-101L") or a course-looking name. */
const COURSE_CODE = /\b[A-Z]{2,5}\s?-?\d{2,4}[A-Z]?\b/;

/** Course names in a line: "Courses: General Biology; Microbiology (BIO 210)" or "Taught Microbiology to nursing majors". */
export function coursesIn(line: string): string[] {
  const text = clean(line);
  const taught = /\b(?:taught|teaching|instructed|developed|designed)\s+(?:courses?\s+(?:in|on)\s+)?(.+?)(?=\s+(?:to|for|with|at|in which|using)\b|[.;]|$)/i.exec(text);
  const listed = /^(?:courses?(?:\s+taught)?|classes)\s*[:：]\s*(.+)$/i.exec(text);
  const body = listed?.[1] ?? taught?.[1] ?? (COURSE_CODE.test(text) || text.split(/\s+/).length <= 7 ? text : '');
  if (!body) return [];
  return body
    .split(/\s*[;,]\s*|\s+and\s+(?=[A-Z])/)
    .map((c) => c.replace(/^(?:a|an|the)\s+/i, '').replace(/[.]+$/, '').trim())
    .filter((c) => c.length >= 3 && c.split(/\s+/).length <= 8 && !/^\d+$/.test(c) && !YEAR.test(c.replace(COURSE_CODE, '')));
}

function teachingFromSection(lines: string[]): TeachingEntry[] {
  const out: TeachingEntry[] = [];
  let cur: TeachingEntry | null = null;
  for (const line of joinWrappedLines(lines)) {
    const range = RANGE.exec(line);
    const single = !range ? SINGLE_TERM.exec(line) : null;
    const words = line.split(/\s+/).length;
    const bullet = /^[-*•·–—]/.test(line);
    // A sentence ("Supervised 22 projects; Outstanding Lecturer of the Faculty, 2020") is not a heading.
    const sentence = /;/.test(line) || words > 12;
    const isHeader = !bullet && !sentence && ((INSTITUTION.test(line) && (range || single || words <= 10)) || (TEACHING_ROLE.test(line) && (range || single)));
    if (isHeader) {
      const head = line.replace(RANGE, '').replace(single ? SINGLE_TERM : /$^/, '').replace(/[|•·,–—-]+\s*$/, '').trim();
      const parts = head.split(/\s*[|•·,–—]\s*|\s+-\s+/).filter(Boolean);
      const institution = parts.find((p) => INSTITUTION.test(p));
      const role = parts.find((p) => TEACHING_ROLE.test(p) && !INSTITUTION.test(p));
      const dates = {
        start: range ? isoMonth(range[1]) : single ? isoMonth(single[1]) : undefined,
        end: range && !/present|current|now/i.test(range[2]) ? isoMonth(range[2]) : undefined,
        current: Boolean(range && /present|current|now/i.test(range[2])),
      };
      // "Adjunct Instructor, Chemistry" on one line and "Example College | 2022 – Present" on the
      // next are one post (2026-12-05: each role was given to the next college).
      if (cur && cur.role && !cur.institution && !cur.start && cur.courses.length === 0 && !role) {
        Object.assign(cur, { institution, ...dates });
        continue;
      }
      cur = { id: `teach_${out.length + 1}`, institution, role, courses: [], ...dates, source: 'section' };
      out.push(cur);
      continue;
    }
    const roleLine = !bullet && !sentence && TEACHING_ROLE.test(line) && words <= 8 && !COURSE_CODE.test(line);
    if (roleLine) {
      // The role of the post just named, or the first line of the next post.
      if (cur && !cur.role && cur.courses.length === 0) cur.role = clean(line);
      else {
        cur = { id: `teach_${out.length + 1}`, role: clean(line), courses: [], current: false, source: 'section' };
        out.push(cur);
      }
      continue;
    }
    if (!cur) {
      cur = { id: `teach_${out.length + 1}`, courses: [], current: false, source: 'section' };
      out.push(cur);
    }
    // "(online)" wrapped onto its own line belongs to the course before it.
    if (/^\([^()]{2,30}\)[.,;]?$/.test(line) && cur.courses.length) {
      cur.courses[cur.courses.length - 1] = `${cur.courses[cur.courses.length - 1]} ${line.replace(/[.,;]$/, '')}`;
      continue;
    }
    for (const c of coursesIn(line)) if (!cur.courses.includes(c)) cur.courses.push(c);
  }
  return out.filter((t) => t.institution || t.role || t.courses.length > 0);
}

/** Teaching jobs among the work experience ("Adjunct Instructor" at "Example College"). */
function teachingFromExperience(profile?: Pick<UserProfile, 'experiences'> | null): TeachingEntry[] {
  return (profile?.experiences ?? [])
    .filter((e) => TEACHING_ROLE.test(e.title ?? '') && (INSTITUTION.test(e.company ?? '') || /\b(adjunct|lecturer|professor|teaching assistant)\b/i.test(e.title ?? '')))
    .map((e, i) => ({
      id: `teach_exp_${i + 1}`,
      institution: e.company ?? undefined,
      role: e.title ?? undefined,
      courses: [...new Set((e.achievements ?? []).flatMap((a) => (/\b(taught|teaching|course|lab|lecture)\b/i.test(a) ? coursesIn(a) : [])))],
      start: e.startDate ?? undefined,
      end: e.isCurrent ? undefined : e.endDate ?? undefined,
      current: Boolean(e.isCurrent),
      source: 'experience' as const,
    }));
}

const PERSON = /^(?:(?:[Dd]r|[Pp]rof|Professor|Mr|Ms|Mrs)\.?\s+)?[A-Z][a-zA-Z'’-]+(?:\s+[A-Z]\.?)?(?:\s+[A-Z][a-zA-Z'’-]+){1,2}(?:,\s*(?:[Pp]h\.?\s?[Dd]|M\.?D|Ed\.?D|DNP)\.?)?$/;

const REFERENCE_TITLE = /\b(professor|chair|director|dean|manager|supervisor|coordinator|lecturer|scientist|principal investigator|instructor|head|president|nurse manager|superintendent|principal)\b/i;

function references(lines: string[]): AcademicProfile['references'] {
  if (lines.some((l) => /available (?:up)?on request/i.test(l))) return [];
  const out: AcademicProfile['references'] = [];
  for (const raw of lines) {
    const line = clean(raw);
    const email = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(line)?.[0];
    const phone = /\+?\(?\d[\d\s().-]{7,}\d/.exec(line)?.[0];
    const cur = out[out.length - 1];
    if (PERSON.test(line) && !INSTITUTION.test(line)) {
      out.push({ id: `ref_${out.length + 1}`, name: line });
      continue;
    }
    // One line per reference: "Dr. Maria Ortega, Professor of Biology, Example State University, maria@x.edu, (323) 555-0110".
    const parts = line
      .replace(email ?? '\u0000', '')
      .replace(phone ?? '\u0000', '')
      .split(/\s*[,;|]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    if ((parts.length >= 3 || email) && PERSON.test(parts[0]) && !INSTITUTION.test(parts[0]) && !REFERENCE_TITLE.test(parts[0])) {
      const degree = /^(?:ph\.?\s?d|m\.?d|ed\.?d|dnp|msn|rn|mba|ms|ma)\.?$/i;
      const rest = parts.slice(1).filter((p) => !degree.test(p));
      const title = rest.find((p) => REFERENCE_TITLE.test(p) && !INSTITUTION.test(p)) ?? rest.find((p) => REFERENCE_TITLE.test(p));
      const institution = rest.find((p) => p !== title && INSTITUTION.test(p)) ?? rest.find((p) => p !== title && /\b(?:inc|llc|center|hospital|medical|company|corporation|lab|laboratory)\b/i.test(p));
      out.push({ id: `ref_${out.length + 1}`, name: parts[0], title, institution, email, phone: phone?.trim() });
      continue;
    }
    if (!cur) continue;
    if (email && !cur.email) cur.email = email;
    if (phone && !cur.phone) cur.phone = phone.trim();
    const rest = line.replace(email ?? '', '').replace(phone ?? '', '').replace(/^[,;|\s]+|[,;|\s]+$/g, '').trim();
    if (!rest) continue;
    if (!cur.title && REFERENCE_TITLE.test(rest)) {
      const [title, ...inst] = rest.split(/\s*,\s*/);
      cur.title = title;
      if (!cur.institution && inst.length) cur.institution = inst.join(', ');
    } else if (!cur.institution && INSTITUTION.test(rest)) cur.institution = rest;
  }
  return out;
}

const listItems = (lines: string[]) =>
  [...new Set(joinWrappedLines(lines).flatMap((l) => clean(l).split(/\s*[;•·]\s*|,\s+(?=[A-Za-z])/)).map((x) => x.replace(/[.]+$/, '').trim()).filter((x) => x.length >= 3 && x.split(/\s+/).length <= 10))];

/** The academic profile read from a résumé's text (and its teaching jobs). */
export function extractAcademicProfile(rawText: string, profile?: Pick<UserProfile, 'experiences'> | null): AcademicProfile {
  const s = academicSections(rawText);
  // One entry per post: a teaching job listed both in the Teaching section and among the jobs is joined.
  const teaching: TeachingEntry[] = [];
  for (const t of [...teachingFromSection(s.teaching), ...teachingFromExperience(profile)]) {
    const same = teaching.find((x) => sameTeachingPost(x, t));
    if (same) joinTeachingPost(same, t);
    else teaching.push(t);
  }
  const coursesTaught = [...new Set([...teaching.flatMap((t) => t.courses), ...s.courses.flatMap(coursesIn)])];
  const simple = (lines: string[], prefix: string) => items(lines, /^(?:[-*•·–—]|\d+[.)])\s*/).map((text, i) => ({ id: `${prefix}_${i + 1}`, text, year: yearOf(text) }));
  return AcademicProfileSchema.parse({
    publications: items(s.publications).map(publication),
    presentations: simple(s.presentations, 'pres'),
    grants: simple(s.grants, 'grant').map((g) => {
      const amount = /\$\s?\d{1,3}(?:,\d{3})*(?:\.\d+)?(?:\s*(?:k|m|million|thousand)\b)?/i.exec(g.text)?.[0];
      return amount ? { ...g, amount: amount.trim() } : g;
    }),
    teaching,
    coursesTaught,
    researchInterests: listItems(s.research_interests),
    awards: simple(s.awards, 'award'),
    memberships: listItems(s.memberships),
    service: items(s.service, /^(?:[-*•·–—]|\d+[.)])\s*/),
    references: references(s.references),
    updatedAt: new Date().toISOString(),
  });
}
