import { holderMatches } from '../credentials.js';
import { monthIndex } from '../experience.js';
import type { ExperienceItem } from '../profile.js';
import { AcademicProfileSchema, type AcademicProfile, type AcademicReference, type Publication, type TeachingEntry } from './academicProfile.js';

/**
 * What a document other than the résumé adds to the profile (owner, 2026-12-05: an employment
 * letter, an article, a letter of appreciation, a recommendation letter...): a job, publications,
 * awards, teaching and references. Each fact is added once: a job, course, article, award or
 * reference the profile already has is completed, never repeated. Facts from a document whose
 * person is someone else are not added.
 */
export interface DocumentFacts {
  /** The person the document is about (or by, for an article: see `publications[].authors`). */
  holder?: string;
  experience?: Omit<ExperienceItem, 'id'>;
  publications?: Array<Omit<Publication, 'id'> & { authors?: string[]; title?: string }>;
  awards?: Array<{ text: string; year?: number }>;
  teaching?: Array<Omit<TeachingEntry, 'id' | 'source'>>;
  references?: Array<Omit<AcademicReference, 'id'>>;
  /** A foreign credential evaluation report: who evaluated, the kind of report, the U.S. equivalents. */
  evaluation?: { evaluator?: string; reportType?: 'course_by_course' | 'document'; equivalencies?: string[] };
}

export interface DocumentFactsOutcome {
  experiences: ExperienceItem[];
  academic: AcademicProfile;
  /** Whether the document's person is someone else (then nothing was added). */
  holderMismatch: boolean;
  added: { experience: 'added' | 'merged' | 'same' | null; publications: number; awards: number; teaching: number; references: number; courses: number };
  /** An evaluation report was read: the foreign degrees are evaluated. */
  evaluationReceived: boolean;
}

const STOP = new Set(['the', 'of', 'and', 'at', 'in', 'for', 'a', 'an', 'to', 'on', 'with']);
/** Lower-case words without accents, punctuation or filler words. */
export function factWords(s?: string | null): string[] {
  return (s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !STOP.has(w));
}

const isPersian = (s?: string | null) => /[؀-ۿ]/.test(s ?? '');

/** "University of Example, Tehran" and "University of Example, Tehran, Iran" are one employer (the shorter name's words, in order, inside the longer). */
export function sameOrganization(a?: string | null, b?: string | null): boolean {
  const x = factWords(a);
  const y = factWords(b);
  if (!x.length || !y.length) return false;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  for (let i = 0; i + s.length <= l.length; i++) if (s.every((w, j) => l[i + j] === w)) return true;
  return false;
}

/** Two names of one course ("General Chemistry I (CHEM 110)", "CHEM 110 General Chemistry I (lecture)"). */
export function sameCourse(a: string, b: string): boolean {
  const x = factWords(a);
  const y = factWords(b);
  if (!x.length || !y.length) return false;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.every((w) => l.includes(w));
}

/** The share of `a`'s words found in `b`. */
const overlap = (a: string, b: string) => {
  const x = factWords(a).filter((w) => w.length > 2);
  const y = new Set(factWords(b));
  return x.length ? x.filter((w) => y.has(w)).length / x.length : 0;
};

const yearOf = (s?: string | null) => {
  const m = monthIndex(s ?? undefined);
  return m === null ? null : Math.floor(m / 12);
};

function span(start?: string | null, end?: string | null, current?: boolean, now = new Date()): [number, number] | null {
  const s = monthIndex(start ?? undefined);
  if (s === null) return null;
  const e = current ? now.getFullYear() * 12 + now.getMonth() : (monthIndex(end ?? undefined) ?? s);
  return [s, Math.max(s, e)];
}

/** Months two dated periods share. */
function sharedMonths(a: [number, number] | null, b: [number, number] | null): number {
  if (!a || !b) return 0;
  return Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]) + 1);
}

/** A more exact date of the same year ("2014-09" for "2014"). */
const preciser = (have?: string | null, other?: string | null) =>
  have && other && yearOf(have) === yearOf(other) && /^\d{4}$/.test(have) && /^\d{4}-\d{2}$/.test(other) ? other : (have ?? other ?? undefined);

/** Adds a job from an employment letter unless the profile already lists it (then fills what it lacks). */
export function mergeExperience(list: ExperienceItem[], exp: Omit<ExperienceItem, 'id'>, id: string): { experiences: ExperienceItem[]; outcome: 'added' | 'merged' | 'same' } {
  const letter = span(exp.startDate, exp.endDate, exp.isCurrent);
  const experiences = list.map((x) => ({ ...x }));
  for (const x of experiences) {
    if (!sameOrganization(x.company, exp.company)) continue;
    const same = (yearOf(x.startDate) !== null && yearOf(x.startDate) === yearOf(exp.startDate)) || sharedMonths(span(x.startDate, x.endDate, x.isCurrent), letter) >= 6;
    if (!same) continue;
    const before = JSON.stringify(x);
    x.title = x.title || exp.title;
    x.startDate = preciser(x.startDate, exp.startDate);
    if (!x.isCurrent) x.endDate = preciser(x.endDate, exp.endDate);
    if (!x.endDate && exp.isCurrent) x.isCurrent = true;
    x.location = x.location || exp.location;
    return { experiences, outcome: JSON.stringify(x) === before ? 'same' : 'merged' };
  }
  // A Persian letter for a job the résumé lists in English (or the other way round): the same
  // period at a teaching or work post is the same job, which a name in another script cannot show.
  if (letter && experiences.some((x) => x.company && isPersian(x.company) !== isPersian(exp.company) && sharedMonths(span(x.startDate, x.endDate, x.isCurrent), letter) >= 12)) {
    return { experiences, outcome: 'same' };
  }
  experiences.push({ ...exp, id, achievements: exp.achievements ?? [], skillsUsed: exp.skillsUsed ?? [], isCurrent: exp.isCurrent ?? false });
  return { experiences, outcome: 'added' };
}

const doiOf = (p: { doi?: string; text: string }) => (p.doi ?? /\b10\.\d{4,9}\/[^\s,;]+/i.exec(p.text)?.[0] ?? '').replace(/[.)\]]+$/, '').toLowerCase();

function samePublication(a: { doi?: string; text: string; title?: string }, b: { doi?: string; text: string }): boolean {
  const da = doiOf(a);
  const db = doiOf(b);
  if (da && db) return da === db;
  return overlap(a.title || a.text, b.text) >= 0.85 || overlap(b.text, a.text) >= 0.85;
}

const sameText = (a: string, b: string) => {
  const x = factWords(a).join(' ');
  const y = factWords(b).join(' ');
  return x === y || (isPersian(a) === isPersian(b) && (overlap(a, b) >= 0.8 || overlap(b, a) >= 0.8));
};

type TeachingLike = Pick<TeachingEntry, 'institution' | 'start' | 'end' | 'current'>;

/** One teaching post: the same institution from the same year (or sharing six months), or the same period under a name in another script. */
export function sameTeachingPost(x: TeachingLike, t: TeachingLike, now?: Date): boolean {
  const shared = sharedMonths(span(x.start, x.end, x.current, now), span(t.start, t.end, t.current, now));
  if (sameOrganization(x.institution, t.institution)) return (yearOf(x.start) !== null && yearOf(x.start) === yearOf(t.start)) || shared >= 6 || (!x.start && !t.start);
  return !!x.institution && !!t.institution && isPersian(x.institution) !== isPersian(t.institution) && shared >= 12;
}

/** Completes a teaching post with another reading of it; returns how many courses were added. */
export function joinTeachingPost(match: TeachingEntry, t: Omit<TeachingEntry, 'id' | 'source'>): number {
  // Course names in another script are not added to an English list (or the reverse).
  if (isPersian(match.institution) !== isPersian(t.institution)) return 0;
  let n = 0;
  for (const c of t.courses ?? []) {
    if (match.courses.some((x) => sameCourse(x, c))) continue;
    match.courses.push(c);
    n++;
  }
  match.start = preciser(match.start, t.start);
  if (!match.current) match.end = preciser(match.end, t.end);
  if (t.current && !match.end) match.current = true;
  match.role = match.role || t.role;
  return n;
}

const uniqueId = (taken: Set<string>, id: string) => {
  let out = id;
  for (let n = 2; taken.has(out); n++) out = `${id}_${n}`;
  taken.add(out);
  return out;
};

/** Adds what one document says to the profile's jobs and academic profile. */
export function mergeDocumentFacts(args: { experiences: ExperienceItem[]; academic: AcademicProfile; facts: DocumentFacts; docId: string; fullName?: string | null; now?: Date }): DocumentFactsOutcome {
  const { facts, docId, fullName } = args;
  const academic = AcademicProfileSchema.parse(JSON.parse(JSON.stringify(args.academic ?? {})));
  const added: DocumentFactsOutcome['added'] = { experience: null, publications: 0, awards: 0, teaching: 0, references: 0, courses: 0 };
  // A letter about someone else adds nothing (an article is checked by its authors below).
  if (facts.holder && holderMatches(facts.holder, fullName) === false) {
    return { experiences: args.experiences, academic, holderMismatch: true, added, evaluationReceived: false };
  }
  let experiences = args.experiences;
  if (facts.experience && (facts.experience.company || facts.experience.title)) {
    const r = mergeExperience(experiences, facts.experience, `exp_${docId}`);
    experiences = r.experiences;
    added.experience = r.outcome;
  }

  const ids = new Set<string>([...academic.publications, ...academic.awards, ...academic.teaching, ...academic.references].map((x) => x.id));
  (facts.publications ?? []).forEach((p, i) => {
    if (fullName && p.authors?.length && !p.authors.some((a) => holderMatches(a, fullName) === true)) return;
    if (academic.publications.some((x) => samePublication(p, x))) return;
    const { authors: _a, title: _t, ...item } = p;
    academic.publications.push({ ...item, id: uniqueId(ids, `pub_${docId}_${i + 1}`) });
    added.publications++;
  });
  (facts.awards ?? []).forEach((a, i) => {
    if (academic.awards.some((x) => sameText(a.text, x.text) && (!a.year || !x.year || a.year === x.year))) return;
    academic.awards.push({ ...a, id: uniqueId(ids, `award_${docId}_${i + 1}`) });
    added.awards++;
  });
  (facts.teaching ?? []).forEach((t, i) => {
    const match = academic.teaching.find((x) => sameTeachingPost(x, t, args.now));
    if (match) {
      added.courses += joinTeachingPost(match, t);
      return;
    }
    academic.teaching.push({ ...t, courses: t.courses ?? [], current: t.current ?? false, id: uniqueId(ids, `teach_${docId}_${i + 1}`), source: 'document' });
    added.teaching++;
  });
  const listScript = academic.coursesTaught.length ? isPersian(academic.coursesTaught[0]) : null;
  for (const c of (facts.teaching ?? []).flatMap((t) => t.courses ?? [])) {
    if (listScript !== null && isPersian(c) !== listScript) continue;
    if (!academic.coursesTaught.some((x) => sameCourse(x, c))) academic.coursesTaught.push(c);
  }
  (facts.references ?? []).forEach((r, i) => {
    const match = academic.references.find((x) => holderMatches(x.name, r.name) === true);
    if (match) {
      match.title = match.title || r.title;
      match.institution = match.institution || r.institution;
      match.email = match.email || r.email;
      match.phone = match.phone || r.phone;
      match.letterDocumentId = r.letterDocumentId ?? match.letterDocumentId;
      return;
    }
    academic.references.push({ ...r, id: uniqueId(ids, `ref_${docId}_${i + 1}`) });
    added.references++;
  });
  // An evaluation report: each foreign degree the user marked is evaluated, by this agency.
  if (facts.evaluation) {
    for (const c of academic.credentials) {
      if (!c.foreign || c.evaluation === 'received' || c.evaluation === 'not_needed') continue;
      c.evaluation = 'received';
      c.evaluator = c.evaluator || facts.evaluation.evaluator;
      c.reportType = c.reportType ?? facts.evaluation.reportType;
    }
  }
  return { experiences, academic, holderMismatch: false, added, evaluationReceived: !!facts.evaluation };
}

/**
 * A new reading of a résumé's academic sections joined to the stored academic profile: nothing
 * already there is lost (items from documents, the user's own items, a first CV's articles when
 * a shorter résumé is read second); what the new reading adds is appended once. The user's
 * foreign-degree answers stay.
 */
export function mergeAcademicReading(existing: AcademicProfile | null | undefined, fresh: AcademicProfile): AcademicProfile {
  if (!existing) return fresh;
  const out = AcademicProfileSchema.parse(JSON.parse(JSON.stringify(existing)));
  const ids = new Set<string>([...out.publications, ...out.presentations, ...out.grants, ...out.awards, ...out.teaching, ...out.references, ...out.coursework].map((x) => x.id));
  const add = <T extends { id: string }>(list: T[], items: T[], same: (a: T, b: T) => boolean) => {
    for (const item of items) if (!list.some((x) => same(x, item))) list.push({ ...item, id: uniqueId(ids, item.id) });
  };
  add(out.publications, fresh.publications, (a, b) => samePublication(a, b));
  add(out.presentations, fresh.presentations, (a, b) => sameText(a.text, b.text));
  add(out.grants, fresh.grants, (a, b) => sameText(a.text, b.text));
  add(out.awards, fresh.awards, (a, b) => sameText(a.text, b.text));
  add(out.coursework, fresh.coursework, (a, b) => sameCourse(a.course, b.course));
  add(out.references, fresh.references, (a, b) => holderMatches(a.name, b.name) === true);
  for (const t of fresh.teaching) {
    const match = out.teaching.find((x) => sameTeachingPost(x, t));
    if (match) joinTeachingPost(match, t);
    else out.teaching.push({ ...t, id: uniqueId(ids, t.id) });
  }
  const union = (a: string[], b: string[], same: (x: string, y: string) => boolean = (x, y) => x.toLowerCase() === y.toLowerCase()) => {
    const list = [...a];
    for (const s of b) if (!list.some((x) => same(x, s))) list.push(s);
    return list;
  };
  out.coursesTaught = union(out.coursesTaught, fresh.coursesTaught, sameCourse);
  out.researchInterests = union(out.researchInterests, fresh.researchInterests);
  out.memberships = union(out.memberships, fresh.memberships);
  out.service = union(out.service, fresh.service);
  out.canTeach = union(out.canTeach, fresh.canTeach);
  for (const c of fresh.credentials) if (!out.credentials.some((x) => sameText(x.degree, c.degree))) out.credentials.push(c);
  out.updatedAt = fresh.updatedAt ?? out.updatedAt;
  return out;
}
