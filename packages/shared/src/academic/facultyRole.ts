/**
 * Academic roles in job titles and ads: whether a job is a college or university teaching role,
 * what kind of appointment it is (adjunct, part-time, lecturer, faculty pool, full-time,
 * tenure-track, visiting, postdoc) and whether it is higher education or a K-12 school.
 * Rules only, so it costs nothing on a CPU-only computer (ADR 0002, Phase 1).
 */

export type AcademicSector = 'higher_ed' | 'k12' | 'unknown';

export type AcademicAppointment =
  | 'adjunct'
  | 'part_time'
  | 'lecturer'
  | 'instructor'
  | 'faculty_pool'
  | 'visiting'
  | 'full_time'
  | 'tenure_track'
  | 'clinical'
  | 'online'
  | 'postdoc'
  | 'research'
  | 'lab'
  | 'substitute';

export type AcademicRank = 'instructor' | 'lecturer' | 'assistant_professor' | 'associate_professor' | 'professor' | 'adjunct' | 'postdoc' | 'research';

export interface AcademicRole {
  /** A teaching or research appointment at a college or university. */
  isAcademic: boolean;
  sector: AcademicSector;
  appointments: AcademicAppointment[];
  rank?: AcademicRank;
  /** A standing list for future terms, not an opening now. */
  isPool: boolean;
  partTime: boolean;
}

const FACULTY_WORDS =
  /\b(adjunct|faculty|lecturer|professor|instructor|teaching fellow|postdoc(?:toral)?|post-doctoral|visiting scholar|academic staff|teaching staff|associate faculty|hourly faculty|sessional)\b/i;
const HIGHER_ED_EMPLOYER =
  /\b(college|university|community college|ccd|college district|state university|polytechnic|institute of technology|school of medicine|school of nursing|medical school|academy of art|conservatory|seminary)\b/i;
const HIGHER_ED_TEXT =
  /\b(college|university|campus|semester|quarter|credit hours?|units?|lecture hour|department chair|dean|syllabus|students? learning outcomes|accreditation|community college|faculty senate|tenure)\b/i;
const K12 =
  /\b(k-?12|elementary|middle school|high school|junior high|kindergarten|unified school district|elementary school district|union high school|charter school|credentialed teacher|teaching credential|single subject credential|multiple subject credential|classroom teacher|preschool|pre-k)\b/i;
const K12_TITLE = /\b(teacher|para ?educator|paraprofessional|teacher'?s aide|substitute teacher)\b/i;
/** "Instructor" outside teaching at a college. */
const NON_ACADEMIC_INSTRUCTOR =
  /\b(fitness|yoga|pilates|swim(?:ming)?|driving|driver|flight|ski|dance|cycling|spin|martial arts|golf|tennis|music lessons?|gym|personal trainer|lifeguard|cdl|forklift|safety|corporate trainer|software trainer)\b/i;

const POOL = /\b(faculty pool|applicant pool|adjunct pool|part[- ]time (?:faculty )?pool|instructor pool|lecturer pool|pool(?:ed)? (?:posting|recruitment|position)|continuous (?:pool|recruitment)|ongoing pool|hiring pool|on-?call pool|future (?:openings|assignments|vacancies)|as needed basis|as-needed|ongoing recruitment)\b/i;
/**
 * "This is a pool of part-time lecturers for the department to draw on": specific enough to read
 * anywhere in the ad (2026-12-05: it stood after 6,000 characters of campus description).
 */
const POOL_OF = /\bpool of (?:qualified |temporary |part[- ]time |adjunct )*(?:lecturers|instructors|faculty|adjuncts|teachers)\b/i;
const PART_TIME_POOL = /\bpool of (?:qualified |temporary )*(?:part[- ]time|adjunct)\b/i;
const PART_TIME = /\b(part[- ]?time|adjunct|associate faculty|hourly|sessional|per[- ]course|per[- ]unit|per[- ]credit|non-?tenure[- ]track part)\b/i;
const FULL_TIME = /\b(full[- ]?time|tenure[- ]track|tenured|permanent faculty|10-month|nine-month|9-month|annual contract)\b/i;

/** What kind of academic role a job is, from its title and (optionally) its ad and employer. */
export function classifyAcademicRole(title: string, text = '', employer = ''): AcademicRole {
  const all = `${title || ''}\n${employer}\n${text}`;
  const appointments = new Set<AcademicAppointment>();
  // Some academic boards title an ad by its subject only ("Theoretical Particle Physics") and name
  // the role in the first sentence ("... seek a postdoctoral researcher"): read that sentence too
  // when the employer is a college or university.
  const opening = text.slice(0, 400);
  const roleInOpening = !FACULTY_WORDS.test(title || '') && FACULTY_WORDS.test(opening) && (HIGHER_ED_EMPLOYER.test(employer) || HIGHER_ED_EMPLOYER.test(opening));
  const t = roleInOpening ? `${title || ''} ${(FACULTY_WORDS.exec(opening)?.[0] ?? '')}`.trim() : title || '';

  const facultyTitle = FACULTY_WORDS.test(t);
  const instructorOnly = /\binstructor\b/i.test(t) && !/\b(faculty|adjunct|lecturer|professor)\b/i.test(t);
  const higherEdEmployer = HIGHER_ED_EMPLOYER.test(employer) || HIGHER_ED_EMPLOYER.test(t);
  const higherEdText = HIGHER_ED_TEXT.test(text);
  const k12 = K12.test(all) || (K12_TITLE.test(t) && !facultyTitle);

  let sector: AcademicSector = 'unknown';
  if (higherEdEmployer || (facultyTitle && higherEdText)) sector = 'higher_ed';
  if (k12 && !higherEdEmployer) sector = 'k12';

  let isAcademic = false;
  if (facultyTitle) {
    // A fitness or driving "instructor" is not faculty; an instructor at a college is.
    if (instructorOnly && NON_ACADEMIC_INSTRUCTOR.test(t)) isAcademic = false;
    else if (instructorOnly) isAcademic = sector === 'higher_ed' || (!k12 && higherEdText);
    else isAcademic = sector !== 'k12';
  }
  if (!isAcademic) return { isAcademic: false, sector, appointments: [], isPool: false, partTime: false };
  if (sector === 'unknown') sector = 'higher_ed';

  const lower = t.toLowerCase();
  if (/\badjunct\b/.test(lower)) appointments.add('adjunct');
  if (/\blecturer\b/.test(lower)) appointments.add('lecturer');
  if (/\binstructor\b/.test(lower)) appointments.add('instructor');
  if (/\bvisiting\b/.test(lower)) appointments.add('visiting');
  if (/\bclinical\b/.test(lower)) appointments.add('clinical');
  if (/\bonline|distance education|remote\b/.test(lower)) appointments.add('online');
  if (/\bpost-?doc|post-doctoral|postdoctoral\b/.test(lower)) appointments.add('postdoc');
  if (/\bresearch (?:associate|scientist|fellow|professor)\b/.test(lower)) appointments.add('research');
  if (/\blab(?:oratory)? (?:instructor|coordinator|technician|manager)\b/.test(lower)) appointments.add('lab');
  if (/\bsubstitute\b/.test(lower)) appointments.add('substitute');
  if (/\btenure[- ]track|tenured\b/.test(lower)) appointments.add('tenure_track');

  const isPool = POOL.test(t) || POOL.test(text.slice(0, 4000)) || POOL_OF.test(text);
  if (isPool) appointments.add('faculty_pool');
  const partTime =
    PART_TIME.test(t) || (!FULL_TIME.test(t) && ((PART_TIME.test(text.slice(0, 3000)) && !FULL_TIME.test(text.slice(0, 1500))) || PART_TIME_POOL.test(text)));
  if (partTime) appointments.add('part_time');
  else if (FULL_TIME.test(t) || FULL_TIME.test(text.slice(0, 1500))) appointments.add('full_time');

  let rank: AcademicRank | undefined;
  if (appointments.has('postdoc')) rank = 'postdoc';
  else if (/\bassistant professor\b/.test(lower)) rank = 'assistant_professor';
  else if (/\bassociate professor\b/.test(lower)) rank = 'associate_professor';
  else if (/\bprofessor\b/.test(lower) && !/\badjunct professor\b/.test(lower)) rank = 'professor';
  else if (appointments.has('adjunct')) rank = 'adjunct';
  else if (appointments.has('lecturer')) rank = 'lecturer';
  else if (appointments.has('instructor')) rank = 'instructor';
  else if (appointments.has('research')) rank = 'research';

  return { isAcademic, sector, appointments: [...appointments], rank, isPool, partTime };
}

/** Title words that name an academic appointment, used to build searches ("Biology Adjunct Faculty"). */
export const ACADEMIC_TITLE_SUFFIXES = ['Instructor', 'Adjunct Faculty', 'Lecturer', 'Part-Time Faculty', 'Adjunct Instructor', 'Faculty'] as const;

/**
 * The career track when the person has not chosen one (2026-12-05: with no choice, an adjunct
 * biology instructor's search asked 40 company job boards and none of the academic ones). It
 * follows the desired job titles: all academic (adjunct, lecturer, professor, faculty, a subject
 * instructor) gives "academic", some give "both", none give "industry". A choice the person made
 * always wins over this.
 */
export function inferCareerTrack(titles: ReadonlyArray<string | null | undefined>): 'industry' | 'academic' | 'both' {
  const list = titles.map((t) => (t ?? '').trim()).filter(Boolean);
  if (list.length === 0) return 'industry';
  // As a college's title ("Chemistry Instructor" teaches at a college; a fitness instructor does not).
  const academic = list.filter((t) => classifyAcademicRole(t, '', 'college').isAcademic).length;
  return academic === 0 ? 'industry' : academic === list.length ? 'academic' : 'both';
}
