import {
  academicJobFit,
  courseworkIn,
  graduateUnitsIn,
  disciplinesInTitle,
  minimumQualificationSummary,
  salutationFor,
  teachingYears,
  type AcademicDocumentKind,
  type AcademicProfile,
  type ContactRole,
  type UserProfile,
} from '@kaarjoo/shared';

/**
 * Academic application documents (ADR 0002, Phase 3), written from the profile's facts only:
 * every name, date, course, citation and number comes from the résumé or the academic profile.
 * What only the applicant can say (why this college, a teaching belief, an example from class)
 * is left as a [bracketed prompt] to replace before sending; nothing is invented. Deterministic,
 * so it runs the same on a CPU-only computer.
 */

export type AcademicDocKind =
  | 'academic_cv'
  | 'cover_letter'
  | 'letter_of_interest'
  | 'teaching_philosophy'
  | 'research_statement'
  | 'diversity_statement'
  | 'equivalency_statement'
  | 'references_list'
  | 'teaching_portfolio';

export const ACADEMIC_DOC_KINDS: AcademicDocKind[] = [
  'academic_cv',
  'cover_letter',
  'letter_of_interest',
  'teaching_philosophy',
  'research_statement',
  'diversity_statement',
  'equivalency_statement',
  'references_list',
  'teaching_portfolio',
];

/** Which generated document answers which document an ad asks for. */
export const DOC_FOR_POSTING: Partial<Record<AcademicDocumentKind, AcademicDocKind>> = {
  cv: 'academic_cv',
  cover_letter: 'cover_letter',
  teaching_philosophy: 'teaching_philosophy',
  research_statement: 'research_statement',
  diversity_statement: 'diversity_statement',
  references: 'references_list',
  equivalency_form: 'equivalency_statement',
  syllabus: 'teaching_portfolio',
  teaching_demo: 'teaching_portfolio',
};

export interface AcademicDocInput {
  kind: AcademicDocKind;
  profile: Pick<UserProfile, 'contact' | 'experiences' | 'education' | 'skills'> & Partial<UserProfile>;
  academic: AcademicProfile;
  job?: { title: string; company: string; description?: string | null } | null;
  /** For a letter of interest without a posting: the institution and subject. */
  institution?: string;
  subject?: string;
  /** A letter of interest to one person (ADR 0002, Phase 8): the chair, dean or coordinator. */
  recipient?: { name: string; title?: string; role?: string; department?: string } | null;
  foreignDegree?: boolean | null;
  /** Today, for the letter's date (tests pass a fixed one). */
  today?: Date;
}

export interface AcademicDoc {
  kind: AcademicDocKind;
  title: string;
  markdown: string;
  /** The [bracketed prompts] still to replace. */
  placeholders: string[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2021-08" -> "Aug 2021", "2019" -> "2019". */
function when(d?: string | null): string {
  if (!d) return '';
  const m = /^(\d{4})(?:-(\d{1,2}))?/.exec(d.trim());
  if (!m) return d;
  return m[2] ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : m[1];
}
const span = (start?: string | null, end?: string | null, current?: boolean | null) => {
  const a = when(start);
  const b = current ? 'Present' : when(end);
  return a || b ? ` (${[a, b].filter(Boolean).join(' – ')})` : '';
};
const joinList = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const yearOf = (d?: string | null) => /(\d{4})/.exec(d ?? '')?.[1];

const TEACHING_TITLE = /\b(adjunct|instructor|lecturer|professor|teaching assistant|teaching fellow|tutor|faculty)\b/i;

function contactLine(p: AcademicDocInput['profile']): string {
  const c = p.contact ?? {};
  return [c.location, c.email, c.phone, c.linkedinUrl].filter(Boolean).join(' · ');
}

const DOC_NAMES: Record<AcademicDocumentKind, string> = {
  cv: 'curriculum vitae',
  cover_letter: 'cover letter',
  teaching_philosophy: 'teaching philosophy',
  research_statement: 'research statement',
  diversity_statement: 'diversity statement',
  transcripts: 'transcripts',
  references: 'list of references',
  recommendation_letters: 'letters of recommendation',
  equivalency_form: 'equivalency request',
  foreign_evaluation: 'foreign credential evaluation',
  teaching_evaluations: 'teaching evaluations',
  syllabus: 'sample syllabus',
  teaching_demo: 'teaching demonstration materials',
  writing_sample: 'writing sample',
  license: 'license',
};

function academicCv(i: AcademicDocInput): string {
  const { profile: p, academic: a } = i;
  const out: string[] = [`# ${p.contact?.fullName ?? '[Your name]'}`, contactLine(p), ''];
  if (p.education?.length) {
    out.push('## Education');
    for (const d of p.education) out.push(`- **${[d.degree, d.fieldOfStudy].filter(Boolean).join(', ')}**, ${d.institution}${yearOf(d.endDate) ? `, ${yearOf(d.endDate)}` : ''}`);
    out.push('');
  }
  if (a.teaching.length) {
    out.push('## Teaching Experience');
    for (const t of a.teaching) {
      out.push(`- **${t.role ?? 'Instructor'}**, ${t.institution ?? ''}${span(t.start, t.end, t.current)}`.replace(/,\s*\(/, ' ('));
      if (t.courses.length) out.push(`  - Courses: ${t.courses.join('; ')}`);
    }
    out.push('');
  }
  const other = (p.experiences ?? []).filter((e) => !TEACHING_TITLE.test(e.title ?? '') || !a.teaching.some((t) => t.source === 'experience' && t.role === e.title));
  if (other.length) {
    out.push('## Research and Professional Experience');
    for (const e of other) {
      out.push(`- **${e.title ?? ''}**, ${e.company ?? ''}${span(e.startDate, e.endDate, e.isCurrent)}`);
      for (const b of (e.achievements ?? []).slice(0, 4)) out.push(`  - ${b}`);
    }
    out.push('');
  }
  const numbered = (title: string, items: Array<{ text: string }>) => {
    if (!items.length) return;
    out.push(`## ${title}`, ...items.map((x, n) => `${n + 1}. ${x.text}`), '');
  };
  numbered('Publications', a.publications);
  numbered('Presentations', a.presentations);
  numbered('Grants and Funding', a.grants);
  numbered('Awards and Honors', a.awards);
  if (a.coursesTaught.length) out.push('## Courses Taught', ...a.coursesTaught.map((c) => `- ${c}`), '');
  if (a.researchInterests.length) out.push('## Research Interests', a.researchInterests.join(', '), '');
  if (a.memberships.length) out.push('## Professional Memberships', ...a.memberships.map((m) => `- ${m}`), '');
  if (a.service.length) out.push('## Service', ...a.service.map((s) => `- ${s}`), '');
  const skills = (p.skills ?? []).slice(0, 18).map((s) => s.name);
  if (skills.length) out.push('## Skills', skills.join(', '), '');
  out.push('## References', a.references.length ? 'Listed on the attached list of references.' : 'Available on request.');
  return out.join('\n');
}

/** The qualification sentence of a letter, from the academic check (never stronger than it). */
function qualificationSentence(i: AcademicDocInput): string | null {
  if (!i.job) return null;
  const fit = academicJobFit(i.job, { degrees: i.profile.education ?? [], foreignDegree: i.foreignDegree ?? null });
  const r = fit.reasons[0];
  if (!r || !fit.discipline) return null;
  switch (r.code) {
    case 'degree_in_discipline':
      return `My ${r.degree.toLowerCase().replace("master's", "master's degree")} in ${r.subject} meets the minimum qualifications for ${r.discipline}.`;
    case 'degree_combination':
      return `My bachelor's degree together with my master's degree in ${r.subject} meets the minimum qualifications for ${r.discipline}.`;
    case 'equivalency_possible':
      return `My graduate degree in ${r.subject} is closely related to ${r.discipline}, and I am requesting equivalency with this application.`;
    case 'experience_needed':
      return `My degree in ${r.subject} relates directly to ${r.discipline}, and [add your years of professional experience in the field].`;
    default:
      return null;
  }
}

function coverLetter(i: AcademicDocInput, interestOnly: boolean): string {
  const { profile: p, academic: a, job } = i;
  const name = p.contact?.fullName ?? '[Your name]';
  const today = (i.today ?? new Date()).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const institution = job?.company ?? i.institution ?? '[Institution]';
  const discipline = disciplinesInTitle(job?.title ?? i.subject ?? '')[0];
  const subject = discipline?.specialty?.name ?? discipline?.discipline.name ?? i.subject ?? '[subject]';
  const fit = job ? academicJobFit(job, { degrees: p.education ?? [] }) : null;
  const years = teachingYears(a.teaching, i.today ?? new Date());
  const relevant = a.coursesTaught.filter((c) => !discipline || discipline.discipline.specialties.some((s) => s.terms.some((t) => c.toLowerCase().includes(t))) || c.toLowerCase().includes(discipline.term));
  const to = interestOnly ? i.recipient : null;
  const department = to?.department?.trim();
  const addressee: string[] = to ? [to.name, to.title, department].filter((x): x is string => !!x) : [interestOnly ? 'Department Chair' : 'Search Committee'];
  const out: string[] = [name, [p.contact?.email, p.contact?.phone].filter(Boolean).join(' · '), today, '', ...addressee, institution, ''];
  out.push(to ? salutationFor({ name: to.name, title: to.title, role: (to.role as ContactRole) ?? 'other' }) : interestOnly ? 'Dear Department Chair,' : 'Dear Members of the Search Committee,', '');
  const opening = interestOnly
    ? `I am writing to express my interest in teaching ${subject} courses${department ? ` in the ${department.replace(/^the\s+/i, '')}` : ''} at ${institution} as a part-time or adjunct instructor.`
    : fit?.posting.role.isPool
      ? `I am writing to apply to the ${job!.title} at ${institution} and would like to be considered for your part-time faculty pool in ${subject}.`
      : `I am writing to apply for the ${job!.title} position at ${institution}.`;
  const qual = qualificationSentence(i);
  out.push([opening, qual].filter(Boolean).join(' '), '');
  const teach: string[] = [];
  if (years > 0) teach.push(`I have taught at the college level for ${years} ${years === 1 ? 'year' : 'years'}${a.teaching.some((t) => t.institution) ? `, at ${joinList([...new Set(a.teaching.map((t) => t.institution).filter(Boolean) as string[])].slice(0, 3))}` : ''}.`);
  if (relevant.length) teach.push(`My courses have included ${joinList(relevant.slice(0, 4))}.`);
  else if (a.coursesTaught.length) teach.push(`My courses have included ${joinList(a.coursesTaught.slice(0, 4))}.`);
  if (teach.length) out.push(teach.join(' '), '');
  if (a.publications.length || a.researchInterests.length) {
    const parts: string[] = [];
    if (a.researchInterests.length) parts.push(`My research focuses on ${joinList(a.researchInterests.slice(0, 3))}`);
    if (a.publications.length) parts.push(`${parts.length ? 'and has resulted in' : 'My work has resulted in'} ${a.publications.length} ${a.publications.length === 1 ? 'publication' : 'publications'}`);
    out.push(`${parts.join(' ')}.`, '');
  }
  out.push(`[Write two or three sentences, in your own words, about why you want to teach at ${institution} and how you support its students.]`, '');
  // The letter itself is not "enclosed".
  const docs = fit?.posting.documents.filter((d) => d.need !== 'optional' && d.kind !== 'cover_letter').map((d) => DOC_NAMES[d.kind]) ?? [];
  if (docs.length) out.push(`As requested, I have enclosed my ${joinList([...new Set(docs)])}.`, '');
  out.push(`Thank you for your consideration. I would welcome the opportunity to discuss how I can contribute to ${institution}.`, '', 'Sincerely,', '', name);
  return out.join('\n');
}

function teachingPhilosophy(i: AcademicDocInput): string {
  const { profile: p, academic: a } = i;
  const subject = disciplinesInTitle(i.job?.title ?? i.subject ?? '')[0]?.discipline.name ?? '[your subject]';
  const courses = a.coursesTaught.slice(0, 4);
  const places = [...new Set(a.teaching.map((t) => t.institution).filter(Boolean) as string[])].slice(0, 3);
  return [
    '# Teaching Philosophy',
    p.contact?.fullName ?? '[Your name]',
    '',
    `[Open with your core belief about how students learn ${subject} — one or two sentences in your own words.]`,
    '',
    '## In my classroom',
    courses.length ? `I have taught ${joinList(courses)}${places.length ? ` at ${joinList(places)}` : ''}.` : '[Name the courses you have taught or would teach.]',
    '[Describe two teaching methods you use (for example active learning, labs or case studies) and one concrete example from a course you taught.]',
    '',
    '## Assessing learning',
    '[Explain how you check that students are learning (quizzes, projects, lab reports) and how you use the results to adjust your teaching.]',
    '',
    '## Supporting every student',
    '[Describe how you support students with different backgrounds and preparation, with one example.]',
    '',
    '## Growing as a teacher',
    '[Name one thing you changed in your teaching after student feedback or training.]',
  ].join('\n');
}

function researchStatement(i: AcademicDocInput): string {
  const { profile: p, academic: a } = i;
  const research = (p.experiences ?? []).filter((e) => /\b(research|postdoc|scientist|fellow|laboratory|lab)\b/i.test(`${e.title} ${e.company}`));
  const out = ['# Research Statement', p.contact?.fullName ?? '[Your name]', '', '## Research interests', a.researchInterests.length ? a.researchInterests.join(', ') : '[List your research interests.]', '', '## Past and current work'];
  if (research.length) {
    for (const e of research.slice(0, 4)) out.push(`- **${e.title}**, ${e.company}${span(e.startDate, e.endDate, e.isCurrent)}${e.achievements?.[0] ? `: ${e.achievements[0]}` : ''}`);
  } else out.push('[Summarize your past research in two or three sentences.]');
  if (a.publications.length) {
    out.push('', `Selected publications (${a.publications.length} in total):`, ...a.publications.slice(0, 3).map((x, n) => `${n + 1}. ${x.text}`));
  }
  out.push(
    '',
    '## Future directions',
    '[Describe the questions you want to pursue in the next three to five years and why they matter.]',
    '',
    '## Involving students',
    '[Explain how undergraduate or community college students could take part in this research.]',
    '',
    '## Fit with the department',
    '[Name the department strengths or facilities your work would use.]'
  );
  return out.join('\n');
}

function diversityStatement(i: AcademicDocInput): string {
  return [
    '# Statement on Diversity, Equity and Inclusion',
    i.profile.contact?.fullName ?? '[Your name]',
    '',
    'Write this statement only from your own experience; Kaarjoo adds nothing here.',
    '',
    '[Describe what equity and inclusion mean in your teaching, in your own words.]',
    '',
    '[Give one or two concrete examples of how you have supported students from different backgrounds, and what you learned.]',
    '',
    '[Describe what you would do at this institution to support every student.]',
  ].join('\n');
}

function equivalencyStatement(i: AcademicDocInput): string {
  const { profile: p, academic: a, job } = i;
  const named = disciplinesInTitle(job?.title ?? i.subject ?? '')[0];
  const discipline = named?.discipline;
  const out = [
    `# Request for Equivalency${discipline ? ` — ${discipline.name}` : ''}`,
    `Applicant: ${p.contact?.fullName ?? '[Your name]'}`,
    job ? `Position: ${job.title}, ${job.company}` : '',
    '',
    '## Minimum qualifications (summary)',
    discipline ? `${minimumQualificationSummary(discipline)}. This is a summary; the college's posting and the Disciplines List decide.` : "[Copy the posting's minimum qualifications.]",
    '',
    '## My degrees',
    ...(p.education ?? []).map(
      (d) => `- ${[d.degree, d.fieldOfStudy].filter(Boolean).join(', ')}, ${d.institution}${yearOf(d.endDate) ? ` (${yearOf(d.endDate)})` : ''}${i.foreignDegree ? ' — earned outside the US; a credential evaluation by a NACES member is attached' : ''}`
    ),
    '',
    '## How my preparation is equivalent',
  ];
  // The user's own transcript courses in the discipline (Phase 4), else a table to fill.
  const courses = discipline ? courseworkIn(a.coursework ?? [], discipline) : [];
  if (courses.length) {
    const units = graduateUnitsIn(a.coursework ?? [], discipline!);
    out.push(
      `My transcript includes the following coursework in ${discipline!.name}${units > 0 ? `, ${units} graduate semester units in total` : ''}:`,
      '',
      '| Course | Units | Level | Grade |',
      '| --- | --- | --- | --- |',
      ...courses.map((c) => `| ${c.course} | ${c.units} ${c.unitType === 'quarter' ? 'quarter' : 'semester'} | ${c.level === 'graduate' ? 'Graduate' : c.level === 'upper' ? 'Upper division' : 'Lower division'} | ${c.grade ?? ''} |`),
      ''
    );
  } else {
    out.push(
      `[List the graduate courses${discipline ? ` in ${discipline.name}` : ''} you completed, with units and grades, from your transcript or credential evaluation.]`,
      '',
      '| Course | Units | Level | Grade |',
      '| --- | --- | --- | --- |',
      '| [Course] | [Units] | [Graduate or upper division] | [Grade] |',
      ''
    );
  }
  const related = a.teaching.filter((t) => t.courses.length);
  if (related.length) out.push(`College teaching in related courses: ${joinList([...new Set(related.flatMap((t) => t.courses))].slice(0, 5))}.`, '');
  out.push(`[Explain in two or three sentences why your degrees and coursework are equivalent to the minimum qualifications${discipline ? ` for ${discipline.name}` : ''}.]`, '', '## Attached', `- Transcripts${i.foreignDegree ? '\n- Foreign credential evaluation (course by course, NACES member)' : ''}`);
  return out.filter((l, n, arr) => !(l === '' && arr[n - 1] === '')).join('\n');
}

function referencesList(i: AcademicDocInput): string {
  const refs = i.academic.references;
  const out = ['# Professional References', i.profile.contact?.fullName ?? '[Your name]', ''];
  if (!refs.length) out.push('[Add three references: name, title, institution, e-mail and phone. Ask each person first.]');
  for (const r of refs) out.push(`**${r.name}**`, ...[r.title, r.institution, r.email, r.phone].filter(Boolean) as string[], '');
  return out.join('\n');
}

function teachingPortfolio(i: AcademicDocInput): string {
  const { academic: a } = i;
  const course = disciplinesInTitle(i.job?.title ?? i.subject ?? '')[0]?.specialty?.name ?? a.coursesTaught[0] ?? '[Course name]';
  return [
    '# Teaching Portfolio',
    i.profile.contact?.fullName ?? '[Your name]',
    '',
    '## Courses taught',
    ...(a.coursesTaught.length ? a.coursesTaught.map((c) => `- ${c}`) : ['[List the courses you have taught.]']),
    '',
    `## Sample syllabus: ${course}`,
    '- Course description: [Two or three sentences from the catalog or your own.]',
    '- Student learning outcomes: [Three to five outcomes, each starting with a verb: explain, apply, analyze.]',
    '- Schedule: [Weekly topics for the term.]',
    '- Assessment: [Exams, labs, projects and their weights.]',
    '- Policies: [Attendance, late work, accessibility and academic integrity.]',
    '',
    `## Sample lesson plan: ${course}`,
    '- Topic and outcome: [What students will be able to do by the end.]',
    '- Opening (5 min): [A question or short activity.]',
    '- Main activity (30 min): [How students work with the material.]',
    '- Check for understanding (10 min): [How you will know they learned it.]',
    '- Closing (5 min): [Summary and what comes next.]',
    '',
    '## Evidence of teaching effectiveness',
    '[Attach student evaluation summaries or a peer observation, if you have them.]',
  ].join('\n');
}

const TITLES: Record<AcademicDocKind, string> = {
  academic_cv: 'Curriculum Vitae',
  cover_letter: 'Cover Letter',
  letter_of_interest: 'Letter of Interest',
  teaching_philosophy: 'Teaching Philosophy',
  research_statement: 'Research Statement',
  diversity_statement: 'Diversity Statement',
  equivalency_statement: 'Request for Equivalency',
  references_list: 'List of References',
  teaching_portfolio: 'Teaching Portfolio',
};

/** The [bracketed prompts] a document still has. */
export function placeholdersIn(markdown: string): string[] {
  return [...markdown.matchAll(/\[[^\]\n]{3,}\]/g)].map((m) => m[0]);
}

/** One academic document from the profile's facts. */
export function generateAcademicDocument(input: AcademicDocInput): AcademicDoc {
  const build: Record<AcademicDocKind, () => string> = {
    academic_cv: () => academicCv(input),
    cover_letter: () => (input.job ? coverLetter(input, false) : coverLetter(input, true)),
    letter_of_interest: () => coverLetter(input, true),
    teaching_philosophy: () => teachingPhilosophy(input),
    research_statement: () => researchStatement(input),
    diversity_statement: () => diversityStatement(input),
    equivalency_statement: () => equivalencyStatement(input),
    references_list: () => referencesList(input),
    teaching_portfolio: () => teachingPortfolio(input),
  };
  const markdown = build[input.kind]().replace(/\n{3,}/g, '\n\n').trim();
  return { kind: input.kind, title: TITLES[input.kind], markdown, placeholders: placeholdersIn(markdown) };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]{3,})\]/g, '<mark>[$1]</mark>');

/** A generated (or edited) document as print-ready HTML for the PDF export. */
export function academicMarkdownToHtml(markdown: string, title: string): string {
  const lines = markdown.split(/\r?\n/);
  const body: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let table: string[][] | null = null;
  const closeList = () => {
    if (list) body.push(`</${list}>`);
    list = null;
  };
  const closeTable = () => {
    if (!table) return;
    const [head, , ...rows] = table;
    body.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    table = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^\|.*\|$/.test(line.trim())) {
      closeList();
      (table ??= []).push(line.trim().slice(1, -1).split('|').map((c) => c.trim()));
      continue;
    }
    closeTable();
    if (!line.trim()) {
      closeList();
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      closeList();
      body.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      continue;
    }
    const sub = /^\s{2,}-\s+(.*)$/.exec(raw);
    const ul = /^-\s+(.*)$/.exec(line);
    const ol = /^\d+\.\s+(.*)$/.exec(line);
    if (sub) {
      body.push(`<div class="sub">${inline(sub[1])}</div>`);
      continue;
    }
    if (ul || ol) {
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) {
        closeList();
        body.push(`<${kind}>`);
        list = kind;
      }
      body.push(`<li>${inline((ul ?? ol)![1])}</li>`);
      continue;
    }
    closeList();
    body.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  closeTable();
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  @page { margin: 22mm 20mm; }
  body { font-family: Georgia, 'Times New Roman', serif; font-size: 11pt; line-height: 1.45; color: #111; }
  h1 { font-size: 18pt; margin: 0 0 4pt; } h2 { font-size: 12pt; margin: 14pt 0 4pt; border-bottom: 1px solid #999; padding-bottom: 2pt; text-transform: uppercase; letter-spacing: .04em; }
  p { margin: 0 0 6pt; } ul, ol { margin: 0 0 6pt 18pt; padding: 0; } li { margin: 0 0 3pt; } .sub { margin: 0 0 3pt 30pt; color: #333; }
  table { border-collapse: collapse; margin: 6pt 0; } th, td { border: 1px solid #999; padding: 3pt 6pt; text-align: left; }
  mark { background: #fff3b0; }
</style></head><body>${body.join('\n')}</body></html>`;
}
