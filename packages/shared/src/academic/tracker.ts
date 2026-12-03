import { z } from 'zod';

/**
 * Faculty pools and the academic tracker (ADR 0002, Phase 6): the academic stage of each
 * application (in a pool, under review, interview, teaching demonstration, offer, classes
 * assigned, not selected), pool expiry and re-application reminders, upcoming deadlines, and a
 * rule-based reading of a university e-mail the user pastes (never a mailbox connection).
 * Stored on the device (setting `academic.tracker`).
 */

export const ACADEMIC_STAGES = ['submitted', 'in_pool', 'under_review', 'interview', 'teaching_demo', 'offer', 'classes_assigned', 'not_selected'] as const;
export type AcademicStage = (typeof ACADEMIC_STAGES)[number];

export const AcademicTrackerEntrySchema = z.object({
  stage: z.enum(ACADEMIC_STAGES).default('submitted'),
  /** YYYY-MM-DD: when the pool stops considering the application. */
  poolExpires: z.string().optional(),
  /** The term the user hopes to teach ("Fall 2027"). */
  term: z.string().optional(),
  note: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type AcademicTrackerEntry = z.infer<typeof AcademicTrackerEntrySchema>;

/** application id -> entry */
export type AcademicTracker = Record<string, AcademicTrackerEntry>;

export function parseAcademicTracker(json?: string | null): AcademicTracker {
  try {
    const raw = JSON.parse(json ?? '{}') as Record<string, unknown>;
    const out: AcademicTracker = {};
    for (const [id, v] of Object.entries(raw ?? {})) {
      const parsed = AcademicTrackerEntrySchema.safeParse(v);
      if (parsed.success) out[id] = parsed.data;
    }
    return out;
  } catch {
    return {};
  }
}

const DAY = 86_400_000;
const daysUntil = (iso: string, today: Date) => Math.ceil((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / DAY);

export type ReminderKind = 'pool_expired' | 'pool_expiring' | 'deadline_soon';
export interface AcademicReminder {
  kind: ReminderKind;
  /** Application id (pools) or job id (deadlines). */
  id: string;
  title: string;
  company: string;
  date: string;
  days: number;
}

/**
 * Reminders: pools that expired (re-apply for the next term) or expire within `poolDays`, and
 * closing dates of saved jobs within `deadlineDays` that have no application yet.
 */
export function academicReminders(
  tracker: AcademicTracker,
  applications: Array<{ id: string; jobId: string; title: string; company: string }>,
  deadlines: Array<{ jobId: string; title: string; company: string; date?: string }>,
  today = new Date(),
  { poolDays = 30, deadlineDays = 14 } = {}
): AcademicReminder[] {
  const out: AcademicReminder[] = [];
  for (const app of applications) {
    const e = tracker[app.id];
    if (!e?.poolExpires || e.stage === 'not_selected' || e.stage === 'classes_assigned') continue;
    const days = daysUntil(e.poolExpires, today);
    if (days < 0) out.push({ kind: 'pool_expired', id: app.id, title: app.title, company: app.company, date: e.poolExpires, days });
    else if (days <= poolDays) out.push({ kind: 'pool_expiring', id: app.id, title: app.title, company: app.company, date: e.poolExpires, days });
  }
  const applied = new Set(applications.map((a) => a.jobId));
  for (const d of deadlines) {
    if (!d.date || applied.has(d.jobId)) continue;
    const days = daysUntil(d.date, today);
    if (days >= 0 && days <= deadlineDays) out.push({ kind: 'deadline_soon', id: d.jobId, title: d.title, company: d.company, date: d.date.slice(0, 10), days });
  }
  return out.sort((a, b) => a.days - b.days);
}

export interface EmailReading {
  stage: AcademicStage | 'materials_requested' | null;
  /** The e-mail's own words that decided it. */
  evidence: string;
  /** A college or university named in the e-mail, to find the application. */
  institution?: string;
}

const EMAIL_RULES: Array<[EmailReading['stage'], RegExp]> = [
  ['not_selected', /\b(regret to inform|not (?:been )?selected|unable to offer you|decided to (?:move forward|proceed) with other|position has been filled|will not be moving forward|other candidates whose qualifications)\b/i],
  ['classes_assigned', /\b(assign(?:ed)? you (?:to )?(?:teach|the following)|schedule(?:d)? you to teach|teaching assignment for|following section(?:s)? for (?:the )?(?:spring|summer|fall|winter))\b/i],
  ['offer', /\b(pleased to offer|offer(?:ing)? you (?:the|a) (?:position|appointment)|letter of (?:offer|appointment)|appointment offer)\b/i],
  ['teaching_demo', /\b(teaching demonstration|teaching demo|sample lesson|teach a (?:short|brief) (?:lesson|class))\b/i],
  ['interview', /\b(invite you (?:to|for) (?:an? )?interview|schedule (?:an? )?interview|interview (?:with|before) the (?:search |hiring )?committee|selected for (?:an? )?interview|first[- ]round interview)\b/i],
  // "placed in our part-time faculty pool": several words may come before "pool".
  ['in_pool', /\b((?:added|placed|kept|remain(?:s)?|entered) (?:to|in|on|into) (?:our|the) (?:(?:part[- ]time|adjunct|faculty|applicant|instructor|candidate|hiring|teaching|[a-z]+)\s+){0,3}pool|pool of (?:qualified )?(?:candidates|applicants)|active in (?:our|the) pool)\b/i],
  ['materials_requested', /\b(missing (?:document|material|transcript)s?|please (?:submit|upload|provide) (?:your |the )?(?:official )?(?:transcripts?|evaluation|references|materials)|application is incomplete)\b/i],
  ['under_review', /\b(application (?:has been|was) received|under review|being reviewed|reviewing applications|thank you for (?:your interest|applying))\b/i],
];

/** What a pasted university e-mail says about an application (rules only; the user confirms). */
export function readAcademicEmail(text: string): EmailReading {
  const plain = text.replace(/\s+/g, ' ').trim();
  for (const [stage, rx] of EMAIL_RULES) {
    const m = rx.exec(plain);
    if (m) {
      const start = Math.max(0, plain.lastIndexOf('.', m.index) + 1);
      const end = plain.indexOf('.', m.index + m[0].length);
      const evidence = plain.slice(start, end < 0 ? undefined : end + 1).trim().slice(0, 240);
      return { stage, evidence, institution: institutionIn(plain) };
    }
  }
  return { stage: null, evidence: '', institution: institutionIn(plain) };
}

function institutionIn(text: string): string | undefined {
  const m = /\b((?:[A-Z][A-Za-z.&'-]+\s+){0,5}(?:Community College(?: District)?|College|University|Institute of Technology)(?:\s+of(?:\s+[A-Z][A-Za-z.&'-]+){1,3})?)\b/.exec(text);
  return m?.[1]?.replace(/^(?:The|Dear|From|At)\s+/, '').trim();
}

/** The application an e-mail is most likely about: the one whose employer the e-mail names. */
export function matchApplicationForEmail<T extends { company: string; title: string }>(reading: EmailReading, text: string, applications: T[]): T | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const body = norm(text);
  const scored = applications
    .map((a) => {
      const company = norm(a.company);
      let score = 0;
      if (company && body.includes(company)) score += 3;
      if (reading.institution && company && (norm(reading.institution).includes(company) || company.includes(norm(reading.institution)))) score += 2;
      const titleWords = norm(a.title).split(' ').filter((w) => w.length > 4);
      score += titleWords.filter((w) => body.includes(w)).length * 0.5;
      return { a, score };
    })
    .filter((x) => x.score >= 2)
    .sort((x, y) => y.score - x.score);
  return scored[0]?.a;
}
