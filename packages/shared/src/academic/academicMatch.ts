/**
 * How a candidate's degrees stand against teaching disciplines and academic job ads:
 * qualification (degree in the discipline, a qualifying combination, years of work needed for a
 * career-technical discipline, equivalency, not met), how close the course is to the candidate's
 * own specialty, the subjects to search for, and what an ad asks for that is still missing.
 * Reasons are codes with values, worded by the UI in English or Persian. Shown next to the match
 * score as an explanation, never as a hiring prediction (ADR 0002, Phase 1).
 */

import { degreeLevel, yearsOfExperience } from '../experience.js';
import { DISCIPLINES, disciplinesInText, disciplinesInTitle, hasTerm, type Discipline, type Specialty } from './disciplines.js';
import { readAcademicPosting, type AcademicDocumentKind, type AcademicPosting } from './academicPosting.js';
import { ACADEMIC_TITLE_SUFFIXES } from './facultyRole.js';

export interface CandidateDegree {
  degree?: string | null;
  fieldOfStudy?: string | null;
  institution?: string | null;
}

export type QualificationStatus = 'meets' | 'meets_combination' | 'experience_needed' | 'equivalency' | 'not_met' | 'unknown';

export interface DisciplineQualification {
  discipline: Discipline;
  status: QualificationStatus;
  /** The degree that qualifies (or comes closest). */
  degree?: CandidateDegree;
  /** The qualifying subject found in that degree. */
  subject?: string;
  /** Career-technical subjects: years of work in the field counted from the jobs. */
  experienceYears?: number;
}

/** A job from the profile, for years of work in a career-technical field. */
export interface CandidateWork {
  title?: string | null;
  company?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  isCurrent?: boolean;
}

/** Years of work whose job title names the field ("Pipe Welder", "Welding Inspector" for Welding). */
function fieldYears(work: CandidateWork[], discipline: Discipline): number {
  const inField = work.filter((w) => discipline.terms.some((t) => hasTerm(`${w.title ?? ''}`, t)) || discipline.specialties.some((s) => s.terms.some((t) => hasTerm(`${w.title ?? ''}`, t))));
  return yearsOfExperience(inField)?.years ?? 0;
}

/** Degree level 1-5 (5 = doctorate), Persian names and professional doctorates included. */
export function academicDegreeLevel(degree?: string | null): number {
  if (!degree) return 0;
  if (/\b(m\.?d|d\.?v\.?m|pharm\.?d|d\.?n\.?p|ed\.?d|psy\.?d|j\.?d|d\.?p\.?t|dds|dmd)\b/i.test(degree) || /دکتر[یا]/.test(degree)) return 5;
  if (/کارشناسی\s*ارشد|فوق\s*لیسانس/.test(degree)) return 4;
  if (/\b(msn|mph|mfa|m\.?\s?ed|msw|mlis|mls|mat|mpa|llm|m\.?phil|mres)\b/i.test(degree)) return 4;
  if (/\b(bsn|bfa|bba|b\.?\s?ed)\b/i.test(degree)) return 3;
  if (/کارشناسی|لیسانس/.test(degree)) return 3;
  if (/کاردانی|فوق\s*دیپلم/.test(degree)) return 2;
  return degreeLevel(degree)?.level ?? 0;
}

/** Persian field names as the English subject words the disciplines use. */
const FA_SUBJECTS: Array<[RegExp, string]> = [
  [/میکروب[‌\s]?شناسی/, 'microbiology'],
  [/زیست[‌\s]?شناسی|بیولوژی/, 'biology'],
  [/ژنتیک/, 'genetics'],
  [/بیوشیمی|زیست[‌\s]?شیمی/, 'biochemistry'],
  [/بیوتکنولوژی|زیست[‌\s]?فناوری/, 'biotechnology'],
  [/ایمنی[‌\s]?شناسی/, 'immunology'],
  [/شیمی/, 'chemistry'],
  [/فیزیک/, 'physics'],
  [/ریاضی/, 'mathematics'],
  [/آمار/, 'statistics'],
  [/(?:علوم|مهندسی)\s*کامپیوتر|نرم[‌\s]?افزار/, 'computer science'],
  [/پرستاری/, 'nursing'],
  [/بهداشت\s*عمومی/, 'public health'],
  [/پزشکی/, 'medicine'],
  [/تغذیه/, 'nutrition'],
  [/روان[‌\s]?شناسی/, 'psychology'],
  [/جامعه[‌\s]?شناسی/, 'sociology'],
  [/اقتصاد/, 'economics'],
  [/علوم\s*سیاسی/, 'political science'],
  [/تاریخ/, 'history'],
  [/فلسفه/, 'philosophy'],
  [/ادبیات\s*انگلیسی|زبان\s*انگلیسی/, 'english'],
  [/آموزش\s*زبان\s*انگلیسی/, 'tesol'],
  [/حسابداری/, 'accounting'],
  [/مدیریت\s*بازرگانی|مدیریت/, 'business administration'],
  [/مهندسی\s*برق/, 'electrical engineering'],
  [/مهندسی\s*مکانیک/, 'mechanical engineering'],
  [/مهندسی\s*عمران/, 'civil engineering'],
  [/زمین[‌\s]?شناسی/, 'geology'],
  [/علوم\s*تربیتی/, 'education'],
];

// "Doctor of Philosophy", "Master of Arts" and "Bachelor of Science" name the degree, not its
// subject (2026-12-05: a "Doctor of Philosophy" in chemistry was offered philosophy posts).
const DEGREE_NAME_SUBJECT = /\b(doctor|master|bachelor|associate)(?:'?s)?\s+of\s+(?:philosophy|arts?|science|sciences|applied science)\b/gi;

const subjectOf = (d: CandidateDegree) => {
  const text = [d.fieldOfStudy, (d.degree ?? '').replace(DEGREE_NAME_SUBJECT, '$1')].filter(Boolean).join(' ');
  const english = FA_SUBJECTS.filter(([rx]) => rx.test(text)).map(([, en]) => en);
  return english.length ? `${text} ${english.join(' ')}` : text;
};

const SUBJECT_EDUCATION = /\b(?:nursing|health|physical|medical|music|art|science|mathematics|math|engineering|business|language|religious|dental|patient)\s+education\b/i;

/** The longest subject of `subjects` named in the degree's field (or degree title). */
function subjectHit(d: CandidateDegree, subjects: string[] | undefined): string | undefined {
  if (!subjects?.length) return undefined;
  const text = subjectOf(d);
  let best: string | undefined;
  for (const s of subjects) {
    if (!hasTerm(text, s)) continue;
    // "Nursing Education" or "Health Education" is a degree in that subject's teaching, not in
    // Education as a discipline (2026-12-03: an MSN in Nursing Education was offered Education).
    if (s === 'education' && SUBJECT_EDUCATION.test(text) && !/\b(?:in|of)\s+education\b|^\s*education\b/i.test(text)) continue;
    if (!best || s.length > best.length) best = s;
  }
  return best;
}

/** How a candidate's degrees qualify them for one discipline. */
export function qualifyForDiscipline(degrees: CandidateDegree[], discipline: Discipline, work?: CandidateWork[]): DisciplineQualification {
  const known = degrees.filter((d) => d && (d.degree || d.fieldOfStudy));
  if (known.length === 0) return { discipline, status: 'unknown' };
  const graduate = known.filter((d) => academicDegreeLevel(d.degree) >= 4);
  const bachelors = known.filter((d) => academicDegreeLevel(d.degree) === 3);

  if (discipline.minDegree === 'bachelors_plus_experience') {
    const d = known.filter((x) => academicDegreeLevel(x.degree) >= 2).find((x) => subjectHit(x, discipline.degreeSubjects));
    // The Disciplines List: any bachelor's and two years of work in the field, or any associate
    // degree and six years (2026-12-03: an A.S. in welding with nine years of welding was "needs experience").
    if (work?.length) {
      const years = fieldYears(work, discipline);
      const best = [...known].sort((a, b) => academicDegreeLevel(b.degree) - academicDegreeLevel(a.degree))[0];
      const level = academicDegreeLevel(best?.degree);
      if (best && ((level >= 3 && years >= 2) || (level >= 2 && years >= 6))) {
        return { discipline, status: 'meets', degree: d ?? best, subject: d ? subjectHit(d, discipline.degreeSubjects) : discipline.name, experienceYears: years };
      }
      if (d) return { discipline, status: 'experience_needed', degree: d, subject: subjectHit(d, discipline.degreeSubjects), experienceYears: years };
      if (years > 0 && level >= 2) return { discipline, status: 'experience_needed', degree: best, subject: discipline.name, experienceYears: years };
    }
    if (d) return { discipline, status: 'experience_needed', degree: d, subject: subjectHit(d, discipline.degreeSubjects) };
  } else {
    for (const d of graduate) {
      const subject = subjectHit(d, discipline.degreeSubjects);
      if (subject) return { discipline, status: 'meets', degree: d, subject };
    }
    const b = bachelors.find((x) => subjectHit(x, discipline.alsoBachelors));
    const m = graduate.find((x) => subjectHit(x, discipline.alsoMasters));
    if (b && m) return { discipline, status: 'meets_combination', degree: m, subject: subjectHit(m, discipline.alsoMasters) };
  }

  // A graduate degree in a subject the discipline names as a qualifying master's (without the
  // matching bachelor's): possibly through the college's equivalency process.
  for (const d of graduate) {
    const subject = subjectHit(d, discipline.alsoMasters);
    if (subject) return { discipline, status: 'equivalency', degree: d, subject };
  }
  return { discipline, status: 'not_met' };
}

export type SearchPriority = 'very_high' | 'high' | 'check';

export interface AcademicTarget {
  discipline: Discipline;
  specialty?: Specialty;
  priority: SearchPriority;
  qualification: DisciplineQualification;
}

/** Specialties that colleges often want specific coursework for, even within the discipline. */
const COURSEWORK_CHECK = /\b(anatomy|physiology|organic chemistry|clinical|nursing)\b/i;

/** The subjects worth searching, with priorities, from the candidate's degrees. */
export function academicTargets(degrees: CandidateDegree[], work?: CandidateWork[]): AcademicTarget[] {
  const out: AcademicTarget[] = [];
  const fields = degrees.filter((d) => academicDegreeLevel(d.degree) >= 3).map(subjectOf).join(' | ');
  for (const discipline of DISCIPLINES) {
    const q = qualifyForDiscipline(degrees, discipline, work);
    if (q.status === 'not_met' || q.status === 'unknown') continue;
    discipline.specialties.forEach((specialty, i) => {
      const own = specialty.terms.some((t) => hasTerm(fields, t));
      let priority: SearchPriority;
      if (q.status === 'meets' || q.status === 'meets_combination') {
        priority = own || i === 0 ? 'very_high' : COURSEWORK_CHECK.test(specialty.name) ? 'check' : 'high';
      } else if (q.status === 'experience_needed') {
        // The degree subject fits; the college also asks for years of work in the field.
        priority = 'high';
      } else {
        priority = 'check';
      }
      out.push({ discipline, specialty, priority, qualification: q });
    });
  }
  const rank: Record<SearchPriority, number> = { very_high: 0, high: 1, check: 2 };
  return out.sort((a, b) => rank[a.priority] - rank[b.priority]);
}

/** Job titles to search for ("Microbiology Instructor", "Biology Adjunct Faculty"), most promising first. */
export function academicSearchTitles(targets: AcademicTarget[], max = 12): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (t: string) => {
    const k = t.toLowerCase();
    if (!seen.has(k) && out.length < max) {
      seen.add(k);
      out.push(t);
    }
  };
  const subject = (t: AcademicTarget) => (t.specialty && t.specialty.name !== t.discipline.name ? t.specialty.name : t.discipline.name).replace(/^General /, '');
  // The best subjects in every form employers use, then one form for the other good subjects.
  for (const t of targets.filter((x) => x.priority === 'very_high')) for (const suffix of ACADEMIC_TITLE_SUFFIXES.slice(0, 3)) add(`${subject(t)} ${suffix}`);
  for (const t of targets.filter((x) => x.priority === 'high')) add(`${subject(t)} ${ACADEMIC_TITLE_SUFFIXES[0]}`);
  return out;
}

/** Subject words for keyword-searched boards ("microbiology", "biology"). */
export function academicKeywords(targets: AcademicTarget[], max = 8): string[] {
  const out: string[] = [];
  for (const t of targets) {
    if (t.priority === 'check') continue;
    const word = (t.specialty?.terms[0] ?? t.discipline.terms[0]).toLowerCase();
    if (!out.includes(word) && out.length < max) out.push(word);
  }
  return out;
}

export type SpecialtyFit = 'exact' | 'core' | 'same_discipline' | 'related' | 'other';

export type AcademicReason =
  | { code: 'degree_in_discipline'; degree: string; subject: string; discipline: string }
  | { code: 'degree_combination'; subject: string; discipline: string }
  | { code: 'experience_needed'; subject: string; discipline: string }
  | { code: 'equivalency_possible'; subject: string; discipline: string }
  | { code: 'degree_not_matching'; discipline: string }
  | { code: 'specialty'; fit: SpecialtyFit; specialty: string }
  | { code: 'doctorate_bonus' }
  | { code: 'taught_course'; course: string }
  | { code: 'teaching_experience'; years: number }
  | { code: 'field_experience'; years: number; discipline: string }
  | { code: 'license_held'; license: string };

export type AcademicGap =
  | { code: 'document'; kind: AcademicDocumentKind }
  | { code: 'foreign_evaluation' }
  | { code: 'equivalency_request' }
  | { code: 'license'; license: string }
  | { code: 'work_experience' }
  | { code: 'degree_level'; level: string };

/** Whether a held credential is the license a discipline needs (a registered nurse license for Nursing). */
export function licenseFits(discipline: Discipline, credential: string): boolean {
  const c = credential.toLowerCase();
  if (/registered nurse/i.test(discipline.license ?? '')) return /\bregistered nurse\b|\(rn\)|\brn\b(?! to)/i.test(credential) && !/^certified\b/i.test(credential.trim());
  return /licen[cs]e|certif/i.test(c) && discipline.terms.some((t) => hasTerm(c, t));
}

export interface CandidateAcademicFacts {
  degrees: CandidateDegree[];
  /** Jobs from the profile (career-technical subjects count years of work in the field). */
  work?: CandidateWork[];
  /** Certificates and licenses the person holds. */
  licenses?: string[];
  /** Degrees earned outside the US (the user's answer; null when not given). */
  foreignDegree?: boolean | null;
  /** A foreign credential evaluation report is on hand. */
  evaluationDone?: boolean | null;
  /** Documents the user already has ready. */
  documentsReady?: AcademicDocumentKind[];
  /** Years of college teaching (academic profile, overlaps counted once). */
  teachingYears?: number;
  /** Courses the candidate has taught or says they can teach. */
  coursesTaught?: string[];
}

export interface AcademicJobFit {
  posting: AcademicPosting;
  /** The discipline and specialty the job is about, when the title or ad names one. */
  discipline?: Discipline;
  specialty?: Specialty;
  qualification?: DisciplineQualification;
  specialtyFit?: SpecialtyFit;
  /** 0-100: how well the subject and degree fit (not a chance of being hired). */
  subjectFit: number;
  reasons: AcademicReason[];
  gaps: AcademicGap[];
}

const DEGREE_NAMES = ['', 'High school', 'Associate', "Bachelor's", "Master's", 'Doctorate'];

/** Everything the academic panel shows for one job. */
export function academicJobFit(
  job: { title: string; description?: string | null; company?: string | null },
  facts: CandidateAcademicFacts
): AcademicJobFit {
  const posting = readAcademicPosting(job.title, job.description ?? '', job.company ?? '');
  const reasons: AcademicReason[] = [];
  const gaps: AcademicGap[] = [];
  const named = disciplinesInTitle(job.title)[0] ?? disciplinesInText((job.description ?? '').slice(0, 1500))[0];
  const fit: AcademicJobFit = { posting, subjectFit: 0, reasons, gaps };

  if (named) {
    fit.discipline = named.discipline;
    fit.specialty = named.specialty;
    const q = qualifyForDiscipline(facts.degrees, named.discipline, facts.work);
    fit.qualification = q;
    const deg = q.degree ? DEGREE_NAMES[academicDegreeLevel(q.degree.degree)] || q.degree.degree || '' : '';
    // The field as the profile writes it ("Microbiology"), not the rule's lower-case word.
    const shown = q.degree?.fieldOfStudy?.trim() || q.subject || '';
    if (q.status === 'meets') reasons.push({ code: 'degree_in_discipline', degree: deg, subject: shown, discipline: named.discipline.name });
    else if (q.status === 'meets_combination') reasons.push({ code: 'degree_combination', subject: shown, discipline: named.discipline.name });
    else if (q.status === 'experience_needed') {
      reasons.push({ code: 'experience_needed', subject: shown, discipline: named.discipline.name });
      gaps.push({ code: 'work_experience' });
    } else if (q.status === 'equivalency') {
      reasons.push({ code: 'equivalency_possible', subject: shown, discipline: named.discipline.name });
      gaps.push({ code: 'equivalency_request' });
    } else if (q.status === 'not_met') reasons.push({ code: 'degree_not_matching', discipline: named.discipline.name });

    // How close the course is to the candidate's own field.
    const fields = facts.degrees.map(subjectOf).join(' | ');
    let specialtyFit: SpecialtyFit = 'other';
    if (named.specialty && named.specialty.terms.some((t) => hasTerm(fields, t))) specialtyFit = 'exact';
    else if (named.specialty && named.discipline.specialties[0] === named.specialty) specialtyFit = q.status === 'not_met' ? 'other' : 'core';
    else if (q.status === 'meets' || q.status === 'meets_combination') specialtyFit = 'same_discipline';
    else if (q.status === 'equivalency' || q.status === 'experience_needed') specialtyFit = 'related';
    fit.specialtyFit = specialtyFit;
    if (named.specialty) reasons.push({ code: 'specialty', fit: specialtyFit, specialty: named.specialty.name });
    if (q.experienceYears && q.experienceYears > 0 && named.discipline.minDegree === 'bachelors_plus_experience') {
      reasons.push({ code: 'field_experience', years: q.experienceYears, discipline: named.discipline.name });
    }
    // A license the profile holds (from the résumé or an uploaded license) is not a gap.
    if (named.discipline.license) {
      const held = (facts.licenses ?? []).find((l) => licenseFits(named.discipline, l));
      if (held) reasons.push({ code: 'license_held', license: held });
      else gaps.push({ code: 'license', license: named.discipline.license });
    }

    const base: Record<QualificationStatus, number> = { meets: 60, meets_combination: 55, experience_needed: 45, equivalency: 35, unknown: 30, not_met: 10 };
    const bonus: Record<SpecialtyFit, number> = { exact: 35, core: 30, same_discipline: 22, related: 10, other: 0 };
    let score = base[q.status] + bonus[specialtyFit];
    if (specialtyFit === 'same_discipline' && named.specialty && COURSEWORK_CHECK.test(named.specialty.name)) score -= 18;
    if (q.degree && academicDegreeLevel(q.degree.degree) === 5 && (q.status === 'meets' || q.status === 'meets_combination')) {
      reasons.push({ code: 'doctorate_bonus' });
      score += 3;
    }
    // A course the candidate has taught before (Phase 2: the academic profile).
    const taught = (facts.coursesTaught ?? []).find((c) => named.specialty?.terms.some((t) => hasTerm(c, t)) || hasTerm(c, named.term));
    if (taught) {
      reasons.push({ code: 'taught_course', course: taught });
      score += 4;
    }
    if ((facts.teachingYears ?? 0) > 0) reasons.push({ code: 'teaching_experience', years: facts.teachingYears ?? 0 });
    fit.subjectFit = Math.max(0, Math.min(100, score));
  }

  // A degree level the ad asks for that the candidate does not have: the subject may fit, but the
  // posting is out of reach (a tenure-track post asking for a Ph.D. from a master's holder).
  let wanted = posting.minimumQualifications?.level;
  // "Any bachelor's and two years, or any associate degree and six years": the lower degree is the minimum.
  const adText = `${job.title} ${job.description ?? ''}`;
  if (wanted === 'bachelors' && /\bassociate(?:'s)?\s+degree\b[^.]{0,60}\b(?:years|experience)\b/i.test(adText)) wanted = 'associate';
  // A tenure-track or assistant/associate professor post at a four-year institution asks for a
  // doctorate almost always, even when the short text a board sends does not say so; a master's is
  // the minimum only when the ad says it (2026-12-03: master's holders saw these at the top).
  // "Assistant Professor", "Assistant/Associate Teaching Professor", "Director/Professor of Nursing"
  // (an adjunct, part-time, visiting or clinical professor is not meant here).
  const professorship =
    (/\bprofessor\b/i.test(job.title) && !/\b(?:adjunct|part[- ]time|visiting|clinical|emerit\w*)\b/i.test(job.title)) || /\btenure[- ]track\b/i.test(job.title) || posting.role.appointments.includes('tenure_track');
  // A postdoctoral position needs a doctorate, wherever it is.
  if (/\bpost-?doc(?:toral)?\b/i.test(job.title)) wanted = 'doctorate';
  const twoYear = /\b(?:community|junior|technical|city)\s+college\b|\bcollege district\b|\bccd\b/i.test(`${job.company} ${adText.slice(0, 2000)}`);
  const mastersOk = /\bmaster'?s\b[^.]{0,80}\b(?:required|minimum|or higher|acceptable|considered|in hand)\b|\bminimum[^.]{0,40}\bmaster'?s\b/i.test(adText);
  if (professorship && !twoYear && !mastersOk && (!wanted || wanted === 'masters')) wanted = 'doctorate';
  // "Master's required; Ph.D. preferred": the master's is the minimum.
  if (wanted === 'doctorate' && mastersOk && /(?:\bph\.?\s?d\.?|\bdoctorate\b|\bdoctoral degree\b)\s*[^.;]{0,30}?\bpreferred\b/i.test(adText)) wanted = 'masters';
  const best = Math.max(0, ...facts.degrees.map((d) => academicDegreeLevel(d.degree)));
  const need = wanted === 'doctorate' ? 5 : wanted === 'masters' ? 4 : wanted === 'bachelors' ? 3 : wanted === 'associate' ? 2 : 0;
  // A career-technical rule met through years of work satisfies the degree it asks for.
  const workRuleMet = fit.discipline?.minDegree === 'bachelors_plus_experience' && fit.qualification?.status === 'meets';
  if (need && best && best < need && !workRuleMet) {
    gaps.push({ code: 'degree_level', level: DEGREE_NAMES[need] });
    fit.subjectFit = Math.max(0, fit.subjectFit - 30);
  }

  if (posting.foreignDegree?.evaluationRequired && facts.foreignDegree !== false && facts.evaluationDone !== true) gaps.push({ code: 'foreign_evaluation' });
  if (posting.equivalency?.offered && fit.qualification?.status === 'equivalency' && !gaps.some((g) => g.code === 'equivalency_request')) gaps.push({ code: 'equivalency_request' });
  const ready = new Set(facts.documentsReady ?? []);
  for (const doc of posting.documents) if (doc.need !== 'optional' && !ready.has(doc.kind)) gaps.push({ code: 'document', kind: doc.kind });
  return fit;
}
