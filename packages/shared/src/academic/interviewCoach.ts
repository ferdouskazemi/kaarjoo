import type { AcademicAppointment } from './facultyRole.js';
import type { DisciplineField } from './disciplines.js';

/**
 * Interview and teaching-demonstration coach (ADR 0002, Phase 9): a question bank chosen by
 * discipline, institution type and appointment; rule-based feedback on a practice answer
 * (CPU only, instant); and a teaching demonstration planner (timed lesson plan and slide
 * outline with [prompts] for what only the applicant can write). Questions are in English, as
 * the committee will ask them; what the feedback looks for is a code the UI translates.
 */

export type InstitutionType = 'community_college' | 'teaching_college' | 'research_university';
export type QuestionCategory = 'fit' | 'teaching' | 'students' | 'equity' | 'assessment' | 'subject' | 'online' | 'research' | 'service' | 'logistics';
export type LookFor =
  | 'example'
  | 'students'
  | 'method'
  | 'assessment'
  | 'result'
  | 'reflection'
  | 'equity'
  | 'technology'
  | 'subject'
  | 'institution'
  | 'collaboration'
  | 'research_plan'
  | 'availability';

export interface InterviewQuestion {
  id: string;
  text: string;
  category: QuestionCategory;
  /** What a strong answer covers. */
  lookFor: LookFor[];
  /** Asked only in these settings (any when left out). */
  institutions?: InstitutionType[];
  appointment?: 'part_time' | 'full_time';
  fields?: DisciplineField[];
  online?: boolean;
}

const CC: InstitutionType[] = ['community_college'];
const TEACHING: InstitutionType[] = ['community_college', 'teaching_college'];
const RESEARCH: InstitutionType[] = ['research_university'];

export const INTERVIEW_QUESTIONS: InterviewQuestion[] = [
  // Everyone
  { id: 'why_us', text: 'Tell us about yourself and why you want to teach at our college.', category: 'fit', lookFor: ['institution', 'students', 'example'] },
  { id: 'philosophy', text: 'Describe your teaching philosophy and give an example of how it shows in your classroom.', category: 'teaching', lookFor: ['method', 'example', 'students'] },
  { id: 'struggling', text: 'Our students come with very different levels of preparation. How do you support students who are struggling?', category: 'students', lookFor: ['students', 'method', 'example', 'result'] },
  { id: 'equity', text: 'How do you create an inclusive and equitable classroom for students from diverse backgrounds?', category: 'equity', lookFor: ['equity', 'method', 'example'] },
  { id: 'assess', text: 'How do you assess student learning, and how do you use the results to improve your teaching?', category: 'assessment', lookFor: ['assessment', 'reflection', 'example'] },
  { id: 'failed_lesson', text: 'Tell us about a lesson that did not go as planned. What did you do, and what did you learn?', category: 'teaching', lookFor: ['example', 'reflection', 'result'] },
  { id: 'technology', text: 'How do you use technology or the learning management system, such as Canvas, in your courses?', category: 'teaching', lookFor: ['technology', 'method', 'example'] },
  { id: 'accessible', text: 'How do you make your course materials accessible, including for students with disabilities?', category: 'equity', lookFor: ['equity', 'technology', 'example'] },
  { id: 'grade_dispute', text: 'A student is upset about a grade and challenges it. What do you do?', category: 'students', lookFor: ['students', 'assessment', 'method'] },
  { id: 'disruption', text: 'How do you handle disruptive behavior in class?', category: 'students', lookFor: ['students', 'method', 'example'] },
  { id: 'current', text: 'How do you keep current in your field, and how does that reach your students?', category: 'subject', lookFor: ['subject', 'students', 'example'] },
  { id: 'courses', text: 'Which courses in our schedule are you prepared to teach, and which would you most like to teach?', category: 'subject', lookFor: ['subject', 'institution'] },
  { id: 'questions_for_us', text: 'Do you have any questions for us?', category: 'fit', lookFor: ['institution', 'students'] },
  // Community and teaching colleges
  { id: 'working_students', text: 'Many of our students work full-time or care for family. How do you help them succeed in your course?', category: 'students', lookFor: ['students', 'equity', 'method', 'example'], institutions: CC },
  { id: 'slo', text: 'What is your experience with student learning outcomes and course assessment?', category: 'assessment', lookFor: ['assessment', 'result', 'collaboration'], institutions: CC },
  { id: 'first_gen', text: 'How would you support first-generation college students in your classes?', category: 'equity', lookFor: ['equity', 'students', 'method'], institutions: TEACHING },
  { id: 'teaching_focus', text: 'Why do you want to work at a teaching-focused institution?', category: 'fit', lookFor: ['institution', 'students', 'method'], institutions: ['teaching_college'] },
  // Part-time and full-time
  { id: 'availability', text: 'What is your availability: days, evenings, weekends or online?', category: 'logistics', lookFor: ['availability'], appointment: 'part_time' },
  { id: 'short_notice', text: 'Classes are sometimes assigned shortly before the term starts. How would you prepare a course on short notice?', category: 'logistics', lookFor: ['method', 'example'], appointment: 'part_time' },
  { id: 'service', text: 'How would you contribute to the department and the college beyond teaching?', category: 'service', lookFor: ['collaboration', 'institution', 'example'], appointment: 'full_time' },
  { id: 'curriculum', text: 'Describe your experience developing or revising a course or curriculum.', category: 'teaching', lookFor: ['example', 'assessment', 'collaboration', 'result'], appointment: 'full_time' },
  // Research universities
  { id: 'research_agenda', text: 'What is your research agenda for the next five years, and how would you involve undergraduates?', category: 'research', lookFor: ['research_plan', 'students', 'subject'], institutions: RESEARCH },
  { id: 'balance', text: 'How do you balance teaching, research and service?', category: 'research', lookFor: ['research_plan', 'method', 'example'], institutions: RESEARCH },
  { id: 'funding', text: 'What external funding would you pursue for your research?', category: 'research', lookFor: ['research_plan', 'subject'], institutions: RESEARCH, appointment: 'full_time' },
  // Online teaching
  { id: 'online_engage', text: 'How do you keep students engaged and connected in an online course?', category: 'online', lookFor: ['technology', 'method', 'students', 'example'], online: true },
  { id: 'online_integrity', text: 'How do you assess learning fairly in an online course?', category: 'online', lookFor: ['assessment', 'technology', 'equity'], online: true },
  // By field
  { id: 'lab_safety', text: 'How do you run lab sessions safely and make sure every student takes part?', category: 'subject', lookFor: ['method', 'students', 'example'], fields: ['life_sciences', 'physical_sciences', 'engineering'] },
  { id: 'lab_lecture', text: 'How do you connect lab work to what students learn in lecture?', category: 'subject', lookFor: ['subject', 'method', 'example'], fields: ['life_sciences', 'physical_sciences'] },
  { id: 'math_anxiety', text: 'How do you help students who are anxious about math?', category: 'students', lookFor: ['students', 'method', 'example'], fields: ['math_computing', 'physical_sciences', 'business'] },
  { id: 'abstract', text: 'How do you teach a concept that students find abstract or difficult?', category: 'subject', lookFor: ['subject', 'method', 'example', 'assessment'], fields: ['math_computing', 'physical_sciences', 'engineering', 'life_sciences'] },
  { id: 'writing_feedback', text: 'How do you teach writing and give feedback on student papers?', category: 'assessment', lookFor: ['assessment', 'method', 'students'], fields: ['humanities', 'languages', 'social_sciences'] },
  { id: 'discussion', text: 'How do you lead a discussion where students strongly disagree?', category: 'students', lookFor: ['method', 'equity', 'example'], fields: ['humanities', 'social_sciences', 'languages'] },
  { id: 'controversial', text: 'How do you handle controversial topics in class?', category: 'students', lookFor: ['method', 'equity', 'students'], fields: ['social_sciences', 'humanities'] },
  { id: 'evaluate_research', text: 'How do you teach students to read and evaluate research and data?', category: 'subject', lookFor: ['subject', 'method', 'assessment'], fields: ['social_sciences', 'health', 'life_sciences'] },
  { id: 'clinical', text: 'How do you prepare students for clinical settings and licensure exams?', category: 'subject', lookFor: ['subject', 'method', 'result'], fields: ['health'] },
  { id: 'unsafe_student', text: 'What would you do if a student was unsafe in a clinical setting?', category: 'students', lookFor: ['students', 'method', 'collaboration'], fields: ['health'] },
  { id: 'critique', text: 'How do you give critique that helps students grow?', category: 'assessment', lookFor: ['assessment', 'students', 'example'], fields: ['arts'] },
  { id: 'mixed_levels', text: 'How do you teach students with very different skill levels in one class?', category: 'teaching', lookFor: ['method', 'students', 'equity'], fields: ['arts', 'languages', 'math_computing'] },
  { id: 'real_world', text: 'How do you bring real-world experience into your classes?', category: 'subject', lookFor: ['example', 'subject', 'method'], fields: ['business', 'career_technical', 'engineering', 'math_computing'] },
  { id: 'industry', text: 'How do you keep the program aligned with industry standards and what employers need?', category: 'subject', lookFor: ['subject', 'collaboration', 'result'], fields: ['career_technical', 'health', 'business'] },
  { id: 'model_teaching', text: 'How do you model good teaching for future teachers?', category: 'teaching', lookFor: ['method', 'example', 'reflection'], fields: ['education'] },
];

const CC_NAME = /\b(?:community college|junior college|technical college|college district|city college|valley college)\b/i;
const UNIVERSITY = /\buniversity\b/i;

/** The kind of institution a posting is at, from its name and appointment. */
export function institutionTypeOf(company: string, appointments: AcademicAppointment[] = [], text = ''): InstitutionType {
  if (CC_NAME.test(company) || /\b(?:community college|associate degree|transfer students?)\b/i.test(text.slice(0, 3000))) return 'community_college';
  if (UNIVERSITY.test(company) && (appointments.includes('tenure_track') || appointments.includes('research') || /\b(?:research statement|research agenda|external funding|publication record|Ph\.?D\. required)\b/i.test(text))) return 'research_university';
  return 'teaching_college';
}

export interface QuestionContext {
  institution: InstitutionType;
  appointment: 'part_time' | 'full_time';
  field?: DisciplineField | null;
  online?: boolean;
}

/** The questions for a setting: field and setting questions first, then the general ones. */
export function interviewQuestions(ctx: QuestionContext, limit = 12): InterviewQuestion[] {
  const fits = (q: InterviewQuestion) =>
    (!q.institutions || q.institutions.includes(ctx.institution)) && (!q.appointment || q.appointment === ctx.appointment) && (!q.fields || (!!ctx.field && q.fields.includes(ctx.field))) && (!q.online || !!ctx.online);
  const chosen = INTERVIEW_QUESTIONS.filter(fits);
  // A fair share for each kind of specific question, then the rest.
  const field = chosen.filter((q) => q.fields);
  const inst = chosen.filter((q) => !q.fields && q.institutions);
  const appt = chosen.filter((q) => !q.fields && !q.institutions && q.appointment);
  const online = chosen.filter((q) => !q.fields && !q.institutions && !q.appointment && q.online);
  const quota = [...field.slice(0, 3), ...inst.slice(0, 2), ...appt.slice(0, 1), ...online.slice(0, 1)];
  const specific = [...quota, ...field.slice(3), ...inst.slice(2), ...appt.slice(1), ...online.slice(1)];
  const general = chosen.filter((q) => !specific.includes(q));
  // Opening and closing questions keep their places; the rest mix general and specific.
  const open = general.filter((q) => q.id === 'why_us');
  const close = general.filter((q) => q.id === 'questions_for_us');
  const g = general.filter((q) => q.id !== 'why_us' && q.id !== 'questions_for_us');
  const room = Math.max(0, limit - open.length - close.length);
  let nGeneral = Math.min(g.length, Math.max(room - quota.length, Math.floor(room * 0.4)));
  const nSpecific = Math.min(specific.length, room - nGeneral);
  nGeneral = Math.min(g.length, room - nSpecific);
  const middle: InterviewQuestion[] = [];
  for (let i = 0; i < Math.max(nGeneral, nSpecific); i++) {
    if (i < nGeneral) middle.push(g[i]);
    if (i < nSpecific) middle.push(specific[i]);
  }
  return [...open, ...middle, ...close];
}

const LOOK_FOR_RULES: Record<LookFor, RegExp> = {
  example: /\b(?:for example|for instance|once|last (?:semester|term|year|spring|fall|summer)|in my [a-z0-9 -]{0,30}(?:class|course|section|lab)|one (?:student|time|semester|term)|when i (?:taught|was teaching)|i remember)\b/i,
  students: /\bstudents?\b[\s\S]*\bstudents?\b/i,
  method: /\b(?:active learning|group work|small groups?|think[- ]pair[- ]share|discussion|case stud(?:y|ies)|projects?|labs?|hands[- ]on|flipped|peer|collaborative|demonstrations?|problem[- ]solving|scaffold\w*|worked examples?|office hours|tutoring|study groups?|check[- ]ins?|one[- ]on[- ]one|meet with)\b/i,
  assessment: /\b(?:quiz(?:zes)?|exams?|tests?|rubrics?|feedback|assess\w*|grades?|grading|learning outcomes?|slos?|exit tickets?|formative|summative|evaluat\w*)\b/i,
  result: /\b(?:as a result|resulted|improved|increased?|higher|pass(?:ing)? rates?|success rates?|retention|completed|percent|\d+\s?%|\d+ (?:of|out of) \d+|by the end)\b/i,
  reflection: /\b(?:i learned|learned that|i realized|i changed|i now|now i|next time|reflect\w*|adjust\w*|revis\w*|improve my)\b/i,
  equity: /\b(?:equity|equitable|inclusive|inclusion|divers\w*|first[- ]generation|underrepresented|belonging|culturally|accessib\w*|disabilit\w*|accommodation\w*|english learners?|multilingual|backgrounds?)\b/i,
  technology: /\b(?:canvas|blackboard|moodle|d2l|brightspace|lms|zoom|online|videos?|simulations?|software|technology|digital|polls?|discussion boards?|captions?)\b/i,
  subject: /\b(?:concepts?|topics?|theor(?:y|ies)|course content|curriculum|research|field|discipline|literature|data)\b/i,
  institution: /\b(?:your (?:college|university|students|mission|community|department|campus|district|program)|mission|community|this college|this university)\b/i,
  collaboration: /\b(?:colleagues?|department|committees?|collaborat\w*|team|faculty|counselors?|advisors?|chair|coordinator)\b/i,
  research_plan: /\b(?:research|publish\w*|publications?|grants?|funding|undergraduate research|manuscripts?|journals?)\b/i,
  availability: /\b(?:mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|evenings?|weekends?|mornings?|afternoons?|online|available|availability)\b/i,
};

const FILLERS = /\b(?:um+|uh+|you know|basically|kind of|sort of|like,)\b/gi;
const HEDGES = /\b(?:i guess|i think maybe|maybe i|i'?m not sure|probably|i would try to maybe)\b/gi;

export type FeedbackNote = 'too_short' | 'a_bit_short' | 'too_long' | 'fillers' | 'hedging' | 'no_first_person';

export interface AnswerFeedback {
  /** 0-100 */
  score: number;
  words: number;
  /** Speaking time at about 130 words a minute. */
  minutes: number;
  covered: LookFor[];
  missing: LookFor[];
  notes: FeedbackNote[];
}

/** Rule-based feedback on a practice answer: length, what a strong answer covers, fillers. */
export function answerFeedback(question: Pick<InterviewQuestion, 'lookFor'>, answer: string): AnswerFeedback {
  const text = answer.replace(/\s+/g, ' ').trim();
  const words = text ? text.split(' ').length : 0;
  const minutes = Math.round((words / 130) * 10) / 10;
  const covered = question.lookFor.filter((l) => LOOK_FOR_RULES[l].test(text));
  const missing = question.lookFor.filter((l) => !covered.includes(l));
  const notes: FeedbackNote[] = [];
  if (words < 60) notes.push('too_short');
  else if (words < 90) notes.push('a_bit_short');
  else if (words > 330) notes.push('too_long');
  const fillers = text.match(FILLERS)?.length ?? 0;
  if (fillers >= 3) notes.push('fillers');
  if ((text.match(HEDGES)?.length ?? 0) >= 2) notes.push('hedging');
  if (words >= 30 && !/\b(?:i|my|me)\b/i.test(text)) notes.push('no_first_person');
  if (words === 0) return { score: 0, words, minutes, covered: [], missing: question.lookFor, notes: ['too_short'] };
  const coverage = question.lookFor.length ? covered.length / question.lookFor.length : 1;
  const lengthScore = words < 60 ? words / 60 : words < 90 ? 0.8 : words <= 330 ? 1 : Math.max(0.5, 1 - (words - 330) / 400);
  const exampleBonus = covered.includes('example') || LOOK_FOR_RULES.example.test(text) ? 1 : 0;
  const clean = notes.some((n) => n === 'fillers' || n === 'hedging' || n === 'no_first_person') ? 0.4 : 1;
  const score = Math.round(45 * coverage + 30 * lengthScore + 15 * exampleBonus + 10 * clean);
  return { score: Math.max(0, Math.min(100, score)), words, minutes, covered, missing, notes };
}

export interface TeachingDemoInput {
  topic: string;
  course?: string;
  minutes: number;
  level: 'intro' | 'advanced';
  modality: 'in_person' | 'online';
  presenter?: string;
}

const SEGMENTS: Array<{ key: string; name: string; share: number; you: (i: TeachingDemoInput) => string; students: (i: TeachingDemoInput) => string }> = [
  { key: 'hook', name: 'Hook', share: 0.1, you: (i) => `[A question, image or short story that makes ${i.topic} matter to students]`, students: (i) => (i.modality === 'online' ? 'Answer in the chat or a quick poll' : 'Think and answer aloud') },
  { key: 'objectives', name: 'Objectives', share: 0.05, you: () => 'State what students will be able to do by the end', students: () => 'Read the objectives' },
  { key: 'mini_lecture', name: 'Mini-lecture', share: 0.3, you: (i) => `[Explain the key idea of ${i.topic} with one worked example]`, students: () => 'Take notes; answer one quick question' },
  { key: 'activity', name: 'Active learning', share: 0.3, you: (i) => (i.modality === 'online' ? '[Set a short task in breakout rooms or a shared document]' : '[Set a short think-pair-share or small-group task]'), students: () => 'Work on the task and share an answer' },
  { key: 'check', name: 'Check for understanding', share: 0.15, you: () => '[Ask two or three quick questions that show whether the objectives were met]', students: (i) => (i.modality === 'online' ? 'Answer in a poll or the chat' : 'Answer on paper or by show of hands') },
  { key: 'wrap_up', name: 'Wrap-up', share: 0.1, you: () => 'Summarize the key idea and connect it to the next class', students: () => 'Ask questions' },
];

/** Whole minutes per segment that add up to the total (at least one each). */
export function demoTimeline(total: number): number[] {
  const minutes = Math.max(SEGMENTS.length, Math.round(total));
  const raw = SEGMENTS.map((s) => Math.max(1, Math.round(s.share * minutes)));
  let diff = minutes - raw.reduce((a, b) => a + b, 0);
  // Adjust the longest segments first.
  const order = [2, 3, 4, 0, 5, 1];
  for (let k = 0; diff !== 0 && k < 50; k++) {
    const idx = order[k % order.length];
    if (diff > 0) {
      raw[idx]++;
      diff--;
    } else if (raw[idx] > 1) {
      raw[idx]--;
      diff++;
    }
  }
  return raw;
}

/** A timed lesson plan and slide outline for a teaching demonstration (markdown with [prompts]). */
export function teachingDemoPlan(i: TeachingDemoInput): string {
  const topic = i.topic.trim() || '[Topic]';
  const input = { ...i, topic };
  const times = demoTimeline(i.minutes);
  let at = 0;
  const rows = SEGMENTS.map((s, k) => {
    const from = at;
    at += times[k];
    return `| ${from}–${at} min | ${s.name} | ${s.you(input)} | ${s.students(input)} |`;
  });
  const level = i.level === 'intro' ? 'introductory' : 'advanced';
  return [
    `# Teaching Demonstration: ${topic}`,
    [i.course?.trim() || '[Course]', `${at} minutes`, `${level} students`, i.modality === 'online' ? 'online' : 'in person'].join(' · '),
    '',
    '## Learning objectives',
    'By the end of this lesson, students will be able to:',
    '1. [Write an objective with an action verb, such as explain, calculate, compare or apply.]',
    '2. [Write a second objective.]',
    '',
    '## Plan',
    '| Time | Segment | What you do | What students do |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    '## Check for understanding',
    '1. [Question that checks the first objective.]',
    '2. [Question that checks the second objective.]',
    '',
    '## Materials',
    `- Slides (outline below)`,
    i.modality === 'online' ? '- [Poll or shared document link; test screen sharing beforehand]' : '- [Handout or worksheet; board and markers]',
    '',
    '## Slide outline',
    `1. ${topic}${i.presenter ? ` — ${i.presenter}` : ''}`,
    '2. Learning objectives',
    `3. Hook: [question or image about ${topic}]`,
    '4. Key idea 1: [one idea, with an example]',
    '5. Key idea 2: [one idea, with an example]',
    `6. ${i.modality === 'online' ? 'Activity: [breakout or shared-document task, with the time limit]' : 'Activity: [think-pair-share or group task, with the time limit]'}`,
    '7. Check: [two or three quick questions]',
    '8. Summary and next steps',
    '',
    '## Before the demonstration',
    `- Treat the committee as ${level} students: ask them questions and let them answer.`,
    '- Have students do something at least every five minutes.',
    `- Practise with a timer; finish by minute ${Math.max(1, at - 1)} to leave time for questions.`,
    i.modality === 'online' ? '- Test your camera, microphone, slides and poll links the day before.' : '- Bring a copy of the slides on a USB drive and printed notes.',
  ].join('\n');
}
