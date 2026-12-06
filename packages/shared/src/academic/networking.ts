import { z } from 'zod';

/**
 * Academic networking (ADR 0002, Phase 8): department chairs, deans and hiring coordinators the
 * user chooses to write to, read only from a public department page the user gives (or entered
 * by hand). Kaarjoo writes a letter of interest per person as a draft; the user reviews it and
 * sends it from their own e-mail. Limits keep outreach polite: a few people per institution in
 * a term, one follow-up after two weeks, and a do-not-contact list that always wins.
 * Stored on the device (setting `academic.networking`).
 */

export const CONTACT_ROLES = ['chair', 'dean', 'coordinator', 'faculty', 'staff', 'other'] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];

export const CONTACT_STATUSES = ['to_contact', 'drafted', 'sent', 'replied', 'do_not_contact'] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export const AcademicContactSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  title: z.string().optional(),
  role: z.enum(CONTACT_ROLES).default('other'),
  department: z.string().optional(),
  institution: z.string().min(1),
  email: z.string().optional(),
  /** The public page the contact was read from (shown so the user can check it). */
  sourceUrl: z.string().optional(),
  status: z.enum(CONTACT_STATUSES).default('to_contact'),
  /** The letter draft for this person (markdown, with [prompts] until the user finishes it). */
  letter: z.string().optional(),
  sentAt: z.string().optional(),
  followUps: z.number().int().min(0).default(0),
  lastFollowUpAt: z.string().optional(),
  note: z.string().optional(),
  addedAt: z.string().optional(),
});
export type AcademicContact = z.infer<typeof AcademicContactSchema>;

export const NetworkingStateSchema = z.object({
  contacts: z.array(AcademicContactSchema).default([]),
  /** E-mail addresses, e-mail domains ("example.edu") or institution names never to contact. */
  doNotContact: z.array(z.string()).default([]),
});
export type NetworkingState = z.infer<typeof NetworkingStateSchema>;

export function parseNetworking(json?: string | null): NetworkingState {
  try {
    const raw = JSON.parse(json ?? '{}') as { contacts?: unknown[]; doNotContact?: unknown[] };
    const contacts = (Array.isArray(raw?.contacts) ? raw.contacts : [])
      .map((c) => AcademicContactSchema.safeParse(c))
      .filter((r) => r.success)
      .map((r) => r.data as AcademicContact);
    const doNotContact = (Array.isArray(raw?.doNotContact) ? raw.doNotContact : []).filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    return { contacts, doNotContact };
  } catch {
    return { contacts: [], doNotContact: [] };
  }
}

/** What a person's title says their part is ("Chair, Department of Biology" -> chair). */
export function contactRoleOf(title?: string | null): ContactRole {
  const t = (title ?? '').toLowerCase();
  if (!t.trim()) return 'other';
  if (/\b(?:chair(?:person|woman|man)?|co-chair|head of (?:the )?department|department head)\b/.test(t)) return 'chair';
  if (/\bdean\b/.test(t) && !/\bdean'?s list\b/.test(t)) return 'dean';
  if (/\b(?:coordinator|program director|director of|program chair|lead faculty|discipline lead)\b/.test(t)) return 'coordinator';
  if (/\b(?:administrative|assistant to|secretary|office manager|specialist|technician|clerk|analyst)\b/.test(t)) return 'staff';
  if (/\b(?:professor|instructor|lecturer|faculty|teacher)\b/.test(t)) return 'faculty';
  return 'other';
}

/** Who to write to first: the chair decides adjunct hiring at most colleges. */
export const ROLE_ORDER: ContactRole[] = ['chair', 'coordinator', 'dean', 'faculty', 'staff', 'other'];

export const NETWORKING_LIMITS = {
  /** People written to at one institution within `windowDays`. */
  perInstitution: 2,
  windowDays: 120,
  /** Days to wait after a letter before one follow-up. */
  followUpAfterDays: 14,
  maxFollowUps: 1,
} as const;

const DAY = 86_400_000;
const daysSince = (iso: string, today: Date) => Math.floor((today.getTime() - Date.parse(iso)) / DAY);
const norm = (s?: string | null) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Whether a contact is on the do-not-contact list (by address, domain or institution). */
export function isDoNotContact(contact: Pick<AcademicContact, 'email' | 'institution' | 'status'>, list: string[]): boolean {
  if (contact.status === 'do_not_contact') return true;
  const email = norm(contact.email);
  const domain = email.includes('@') ? email.split('@')[1] : '';
  const institution = norm(contact.institution);
  return list.some((raw) => {
    const entry = norm(raw).replace(/^@/, '');
    if (!entry) return false;
    if (entry.includes('@')) return entry === email;
    if (domain && (domain === entry || domain.endsWith(`.${entry}`))) return true;
    return entry === institution;
  });
}

export type ContactBlock = 'do_not_contact' | 'replied' | 'institution_limit' | 'follow_up_wait' | 'follow_up_done';
export interface ContactCheck {
  ok: boolean;
  /** Why not (when `ok` is false). */
  block?: ContactBlock;
  /** The next letter would be the follow-up. */
  followUp?: boolean;
  /** Days left before a follow-up is polite. */
  waitDays?: number;
}

/** Whether writing to this person now keeps within the limits. */
export function canContact(contact: AcademicContact, state: NetworkingState, today = new Date()): ContactCheck {
  if (isDoNotContact(contact, state.doNotContact)) return { ok: false, block: 'do_not_contact' };
  if (contact.status === 'replied') return { ok: false, block: 'replied' };
  if (contact.status === 'sent' && contact.sentAt) {
    if (contact.followUps >= NETWORKING_LIMITS.maxFollowUps) return { ok: false, block: 'follow_up_done' };
    const since = daysSince(contact.lastFollowUpAt ?? contact.sentAt, today);
    if (since < NETWORKING_LIMITS.followUpAfterDays) return { ok: false, block: 'follow_up_wait', waitDays: NETWORKING_LIMITS.followUpAfterDays - since };
    return { ok: true, followUp: true };
  }
  const institution = norm(contact.institution);
  const recent = state.contacts.filter(
    (c) => c.id !== contact.id && norm(c.institution) === institution && c.sentAt && daysSince(c.sentAt, today) < NETWORKING_LIMITS.windowDays
  ).length;
  if (recent >= NETWORKING_LIMITS.perInstitution) return { ok: false, block: 'institution_limit' };
  return { ok: true };
}

export interface FollowUpDue {
  id: string;
  name: string;
  institution: string;
  days: number;
}

/** Letters sent long enough ago for the one polite follow-up, with no reply yet. */
export function followUpsDue(state: NetworkingState, today = new Date()): FollowUpDue[] {
  return state.contacts
    .filter((c) => c.status === 'sent' && c.sentAt && canContact(c, state, today).followUp)
    .map((c) => ({ id: c.id, name: c.name, institution: c.institution, days: daysSince(c.sentAt!, today) }))
    .sort((a, b) => b.days - a.days);
}

/** How to greet a person: "Dr. Rivera" only when the page says Dr. or Ph.D., "Professor" from the title. */
export function salutationFor(contact: Pick<AcademicContact, 'name' | 'title' | 'role'>): string {
  const name = contact.name.replace(/\s+/g, ' ').trim();
  const doctor = /^dr\.?\s/i.test(name) || /,?\s*(?:ph\.?\s?d\.?|ed\.?\s?d\.?|d\.?n\.?p\.?|m\.?d\.?)\b/i.test(name);
  const bare = name
    .replace(/^(?:dr|prof|professor|mr|mrs|ms|mx)\.?\s+/i, '')
    .replace(/,?\s*(?:ph\.?\s?d|ed\.?\s?d|d\.?n\.?p|m\.?d|m\.?s|m\.?a|mba|mfa)\.?(?=,|$|\s).*$/i, '')
    .trim();
  const last = bare.split(' ').filter(Boolean).pop() ?? bare;
  if (doctor) return `Dear Dr. ${last},`;
  if (/\bprofessor\b/i.test(contact.title ?? '') || /^prof(?:essor)?\.?\s/i.test(name)) return `Dear Professor ${last},`;
  return `Dear ${bare},`;
}

/**
 * A `mailto:` link that opens the user's own e-mail app with the letter (the user sends it).
 * Long letters are cut from the link (some e-mail apps refuse long links); the full letter is
 * copied separately.
 */
export function mailtoLink(email: string, subject: string, body: string, maxLength = 1800): { href: string; bodyIncluded: boolean } | null {
  const address = email.trim();
  // One plain address only (no list, no extra headers hidden in it).
  if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(address)) return null;
  const base = `mailto:${address}?subject=${encodeURIComponent(subject)}`;
  const withBody = `${base}&body=${encodeURIComponent(body)}`;
  return withBody.length <= maxLength ? { href: withBody, bodyIncluded: true } : { href: base, bodyIncluded: false };
}

/** The letter as plain text for an e-mail (markdown headings and emphasis removed). */
export function letterAsPlainText(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The one polite follow-up, short, with a prompt for anything new (the user edits and sends it). */
export function followUpNote(contact: Pick<AcademicContact, 'name' | 'title' | 'role' | 'institution' | 'sentAt'>, applicantName: string, subject?: string): string {
  const date = contact.sentAt ? new Date(contact.sentAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : '[date of your letter]';
  return [
    salutationFor(contact),
    '',
    `I am following up on my letter of ${date} about teaching ${subject?.trim() || '[subject]'} courses at ${contact.institution}. I remain very interested in part-time teaching opportunities and would be glad to send any materials that would help.`,
    '',
    '[Add one sentence about anything new since your letter, or delete this line.]',
    '',
    'Thank you for your time.',
    '',
    'Sincerely,',
    applicantName.trim() || '[Your name]',
  ].join('\n');
}
