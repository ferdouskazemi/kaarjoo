import { z } from 'zod';

/**
 * Documents the user uploads besides the résumé (owner, 2026-12-03: "if someone uploads a photo,
 * a certificate and a résumé, the app must read all of them"): certificates and licenses (read
 * into credentials), transcripts (read into coursework), credential evaluations, employment
 * letters (a job and its courses), articles (publications), letters of appreciation (awards),
 * recommendation letters (a reference), statements and student evaluations (kept for forms), a
 * photo and other files. Stored on the device (setting `profile.documents`), because the profile table
 * keeps no certifications. A credential whose holder name differs from the profile's name is
 * flagged and left out of matching until the user confirms it.
 */

export const DOCUMENT_KINDS = [
  'resume',
  'certificate',
  'license',
  'transcript',
  'evaluation',
  // Owner, 2026-12-05: the rest of an academic applicant's file, each read for what it adds.
  'employment',
  'publication',
  'award',
  'recommendation',
  'teaching_statement',
  'research_statement',
  'diversity_statement',
  'teaching_evaluation',
  'photo',
  'other',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const CredentialItemSchema = z.object({
  id: z.string(),
  kind: z.enum(['certificate', 'license']).default('certificate'),
  name: z.string().min(1),
  issuer: z.string().optional(),
  holder: z.string().optional(),
  /** YYYY or YYYY-MM. */
  issued: z.string().optional(),
  expires: z.string().optional(),
  credentialId: z.string().optional(),
  status: z.string().optional(),
  source: z.enum(['resume', 'document', 'manual']).default('resume'),
  documentId: z.string().optional(),
  /** The user confirmed a credential whose holder name differs from the profile's. */
  confirmed: z.boolean().optional(),
});
export type CredentialItem = z.infer<typeof CredentialItemSchema>;

export const UploadedDocumentSchema = z.object({
  id: z.string(),
  fileName: z.string(),
  /** The copy kept in the app's own folder. */
  filePath: z.string(),
  kind: z.enum(DOCUMENT_KINDS),
  addedAt: z.string().optional(),
  /** What was read, in a few words ("AWS Certified Welding Inspector, 2019"). */
  summary: z.string().optional(),
  holder: z.string().optional(),
  ocr: z.boolean().optional(),
  /** What the document adds to the profile, until it is merged (read before any résumé). */
  pendingFacts: z.unknown().optional(),
  /** Why nothing was added from it ("holder": it is about someone else). */
  factsSkipped: z.string().optional(),
});
export type UploadedDocument = z.infer<typeof UploadedDocumentSchema>;

export const ProfileDocumentsSchema = z.object({
  credentials: z.array(CredentialItemSchema).default([]),
  documents: z.array(UploadedDocumentSchema).default([]),
  /** The photo document's id and a small inline copy for display. */
  photo: z.object({ documentId: z.string(), dataUrl: z.string().optional() }).optional(),
});
export type ProfileDocuments = z.infer<typeof ProfileDocumentsSchema>;

export function parseProfileDocuments(json?: string | null): ProfileDocuments {
  try {
    const raw = JSON.parse(json ?? '{}') as Record<string, unknown>;
    const credentials = (Array.isArray(raw.credentials) ? raw.credentials : []).map((c) => CredentialItemSchema.safeParse(c)).filter((r) => r.success).map((r) => r.data as CredentialItem);
    const documents = (Array.isArray(raw.documents) ? raw.documents : []).map((d) => UploadedDocumentSchema.safeParse(d)).filter((r) => r.success).map((r) => r.data as UploadedDocument);
    const photo = ProfileDocumentsSchema.shape.photo.safeParse(raw.photo);
    return { credentials, documents, photo: photo.success ? photo.data : undefined };
  } catch {
    return { credentials: [], documents: [] };
  }
}

const norm = (s?: string | null) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(?:dr|mr|mrs|ms|prof|phd|ph\.d|msn|rn|md|mba)\b\.?/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Whether the name on a certificate is the profile's person (all of the shorter name's words appear in the longer); null when it cannot be told. */
export function holderMatches(holder?: string | null, fullName?: string | null): boolean | null {
  // "پریسا جعفری" and "Parisa Jafari" cannot be compared letter by letter: unknown, not a mismatch.
  const persian = (s?: string | null) => /[؀-ۿ]/.test(s ?? '');
  const latin = (s?: string | null) => /[A-Za-z]/.test(s ?? '');
  if ((persian(holder) && !latin(holder) && latin(fullName) && !persian(fullName)) || (persian(fullName) && !latin(fullName) && latin(holder) && !persian(holder))) return null;
  const a = norm(holder).split(' ').filter((w) => w.length > 1);
  const b = norm(fullName).split(' ').filter((w) => w.length > 1);
  if (!a.length || !b.length) return null;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.every((w) => long.includes(w));
}

/**
 * The name without a closing note in brackets: "Teaching Online (30 hours)" is "Teaching Online"
 * (2026-12-05: a résumé line and the certificate itself were kept as two credentials). An
 * abbreviation in brackets ("(CWI)") is part of the name.
 */
export const credentialBaseName = (name: string) => name.replace(/\s*\((?![A-Z][A-Z0-9-]{1,9}\))[^()]*\)\s*$/, '').trim() || name;
const credentialKey = (c: Pick<CredentialItem, 'name' | 'issuer'>) => `${norm(credentialBaseName(c.name))}|${norm(c.issuer)}`;
/** "(CWI)" in "AWS Certified Welding Inspector (CWI)" and "Certified Welding Inspector (CWI)": the same credential. */
const abbreviation = (name: string) => /\(([A-Z][A-Z0-9-]{1,9})\)/.exec(name)?.[1];
const sameCredential = (a: CredentialItem, b: CredentialItem) =>
  credentialKey(a) === credentialKey(b) ||
  (norm(credentialBaseName(a.name)) === norm(credentialBaseName(b.name)) && (!a.issuer || !b.issuer)) ||
  (!!abbreviation(a.name) && abbreviation(a.name) === abbreviation(b.name));

/** Adds credentials, keeping one of each (same name and issuer); later readings fill blanks. */
export function mergeCredentials(existing: CredentialItem[], incoming: CredentialItem[]): CredentialItem[] {
  const out = existing.map((c) => ({ ...c }));
  for (const c of incoming) {
    const same = out.find((x) => sameCredential(x, c));
    if (!same) {
      out.push(c);
      continue;
    }
    same.issuer ??= c.issuer;
    same.issued ??= c.issued;
    same.expires ??= c.expires;
    same.credentialId ??= c.credentialId;
    same.holder ??= c.holder;
    same.status ??= c.status;
    if (c.source === 'document') {
      // The certificate itself names it in full ("… (30 hours)"); a résumé line may shorten it.
      if (same.source !== 'document') same.name = c.name;
      same.documentId ??= c.documentId;
      same.source = 'document';
    }
  }
  return out;
}

/** The credentials that count as the person's own: no holder name, a matching one, or confirmed. */
export function ownCredentials(docs: ProfileDocuments, fullName?: string | null): CredentialItem[] {
  return docs.credentials.filter((c) => c.confirmed || holderMatches(c.holder, fullName) !== false);
}

/** "AWS Certified Welding Inspector (American Welding Society, 2019)": a credential as one line. */
export function credentialLine(c: CredentialItem): string {
  const extra = [c.issuer, c.issued?.slice(0, 4)].filter(Boolean).join(', ');
  return extra ? `${c.name} (${extra})` : c.name;
}

/** Whether a credential has expired (by its expiry date), as of `today`. */
export function credentialExpired(c: Pick<CredentialItem, 'expires'>, today = new Date()): boolean {
  if (!c.expires) return false;
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(c.expires);
  if (!m) return false;
  const end = new Date(Number(m[1]), m[2] ? Number(m[2]) : 12, 0);
  return end < today;
}
