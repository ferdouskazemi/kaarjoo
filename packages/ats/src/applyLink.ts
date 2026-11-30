import type { Page } from 'playwright-core';
import type { FormField } from '@kaarjoo/shared';

/**
 * Job listing pages (Himalayas, Remote OK, We Work Remotely, ...) are not application forms.
 * They usually carry one "Apply" link or button that leads to the employer's form. This module
 * finds that single, unambiguous target so the engine can follow it once, in the same tab.
 *
 * Classification runs in Node (pure, unit-testable); the page only reports raw candidates.
 */

/** A clickable element the page reported, before classification. */
export interface RawApplyCandidate {
  /** Index into the page's marked candidates (`data-kaarjoo-apply-candidate`). */
  index: number;
  tag: string;
  /** Visible text, or aria-label / title / value when the element has no text. */
  label: string;
  /** Absolute href for anchors with a navigable href; undefined for buttons and `href="#"`. */
  href?: string;
}

export type ApplyTarget =
  | { kind: 'none' }
  | { kind: 'ambiguous'; labels: string[] }
  | { kind: 'link'; href: string; label: string }
  | { kind: 'button'; index: number; label: string };

/** Marker attribute set on candidate elements so a chosen button can be clicked by locator. */
export const APPLY_CANDIDATE_ATTR = 'data-kaarjoo-apply-candidate';

const APPLY_LABEL_PATTERNS: RegExp[] = [
  /^apply$/,
  /^apply (now|here|today|online)$/,
  /^apply for (this|the) (job|position|role|vacancy)$/,
  /^apply for (job|position|role)$/,
  /^apply (on|at|via|through) .{1,40}$/,
  /^apply externally$/,
  /^(go|continue|proceed) to (the )?application( form)?$/,
  /^(start|begin) (your |the |an )?application$/,
  /^i'?m interested$/,
  // Persian
  /^درخواست$/,
  /^ارسال درخواست$/,
  /^ثبت درخواست$/,
  /^درخواست (کار|همکاری)$/,
  /^اقدام( برای (استخدام|درخواست))?$/,
  /^(همین )?(الان|اکنون) درخواست (بدهید|دهید)$/,
];

/**
 * Upsells and unrelated actions that contain the word "apply" but are not the employer's form.
 * We Work Remotely, for example, shows a paid "Job Copilot / auto apply" button next to Apply.
 */
const NOT_APPLY_PATTERNS = /auto[\s-]?apply|copilot|promot|easy apply|ai[\s-]apply|save|share|alert|similar|subscribe|newsletter|filter|coupon|discount/;

function normalizeLabel(label: string): string {
  return label
    .replace(/[←-⇿➔-➿\u{1F300}-\u{1FAFF}→←↗›»«‹]/gu, ' ')
    .replace(/[!.:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** True when a button or link label reads as "Apply" for the job (English or Persian). */
export function isApplyLabel(label: string): boolean {
  const text = normalizeLabel(label);
  if (!text || text.length > 60) return false;
  if (NOT_APPLY_PATTERNS.test(text)) return false;
  return APPLY_LABEL_PATTERNS.some((re) => re.test(text));
}

const AUTH_PATH_SEGMENTS = new Set([
  'login',
  'log-in',
  'log_in',
  'signin',
  'sign-in',
  'sign_in',
  'signup',
  'sign-up',
  'sign_up',
  'register',
  'registration',
  'auth',
  'oauth',
  'oauth2',
  'sso',
]);

/**
 * True when a URL is a sign-in or sign-up page (e.g. We Work Remotely's
 * `/job-seekers/account/register`). Kaarjoo never signs in for the user, so it does not follow these.
 */
export function looksLikeAuthUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(url.protocol)) return false;
  if (/^(login|signin|auth|sso|accounts)\./i.test(url.hostname)) return true;
  return url.pathname
    .toLowerCase()
    .split('/')
    .some((segment) => AUTH_PATH_SEGMENTS.has(segment));
}

function stripHash(href: string): string {
  try {
    const u = new URL(href);
    u.hash = '';
    return u.toString();
  } catch {
    return href;
  }
}

/**
 * Picks the single clear Apply target from raw candidates.
 * Identical links (same href, e.g. a header and a footer Apply button) count once.
 * Two or more different targets are ambiguous: the user decides, Kaarjoo does not guess.
 */
export function pickApplyTarget(candidates: RawApplyCandidate[], currentUrl?: string): ApplyTarget {
  const current = currentUrl ? stripHash(currentUrl) : undefined;
  const links = new Map<string, RawApplyCandidate>();
  const buttons = new Map<string, RawApplyCandidate>();

  for (const c of candidates) {
    if (!isApplyLabel(c.label)) continue;
    if (c.href) {
      const href = stripHash(c.href);
      if (href === current) continue; // an anchor back to this same page
      if (!links.has(href)) links.set(href, c);
    } else {
      const key = normalizeLabel(c.label);
      if (!buttons.has(key)) buttons.set(key, c);
    }
  }

  // A button that repeats a link's label is usually the same action rendered twice (mobile/desktop).
  const linkLabels = new Set(Array.from(links.values()).map((c) => normalizeLabel(c.label)));
  for (const key of Array.from(buttons.keys())) {
    if (linkLabels.has(key)) buttons.delete(key);
  }

  const total = links.size + buttons.size;
  if (total === 0) return { kind: 'none' };
  if (total > 1) {
    const labels = [...links.values(), ...buttons.values()].map((c) => c.label.replace(/\s+/g, ' ').trim());
    return { kind: 'ambiguous', labels };
  }
  if (links.size === 1) {
    const [href, c] = Array.from(links.entries())[0];
    return { kind: 'link', href, label: c.label.trim() };
  }
  const c = Array.from(buttons.values())[0];
  return { kind: 'button', index: c.index, label: c.label.trim() };
}

/** Reads visible links and buttons from the live page and classifies them. */
export async function findApplyTarget(page: Page): Promise<ApplyTarget> {
  const candidates = await page
    .evaluate((attr: string) => {
      const out: Array<{ index: number; tag: string; label: string; href?: string }> = [];
      document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
      const nodes = Array.from(
        document.querySelectorAll<HTMLElement>(
          'a[href], button, [role="button"], input[type="button"], input[type="submit"]'
        )
      );
      for (const el of nodes) {
        if (out.length >= 400) break;
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        if (rect.width === 0 || rect.height === 0 || style.visibility === 'hidden' || style.display === 'none') {
          continue;
        }
        // Submit buttons inside a form belong to that form (search, newsletter), not to "Apply".
        if (el.closest('form') && (el.tagName === 'BUTTON' || el.tagName === 'INPUT')) continue;
        const text = (el.innerText || (el as HTMLInputElement).value || '').replace(/\s+/g, ' ').trim();
        const label = text || el.getAttribute('aria-label') || el.getAttribute('title') || '';
        if (!label || label.length > 80) continue;
        let href: string | undefined;
        if (el.tagName === 'A') {
          const raw = (el.getAttribute('href') || '').trim();
          if (/^(mailto:|tel:|javascript:)/i.test(raw)) continue;
          if (raw && raw !== '#') href = (el as HTMLAnchorElement).href;
        }
        const index = out.length;
        el.setAttribute(attr, String(index));
        out.push({ index, tag: el.tagName.toLowerCase(), label, href });
      }
      return out;
    }, APPLY_CANDIDATE_ATTR)
    .catch(() => [] as RawApplyCandidate[]);

  return pickApplyTarget(candidates, page.url());
}

const IDENTITY_FIELDS = new Set(['first_name', 'last_name', 'full_name', 'email', 'phone']);

/**
 * True when detected fields look like a job application (a file upload for the CV, or at least two
 * identity fields). A listing page's search box or newsletter e-mail box does not qualify.
 */
export function looksLikeApplicationForm(fields: FormField[]): boolean {
  if (fields.some((f) => f.type === 'file')) return true;
  const identity = new Set(
    fields.map((f) => f.canonicalField).filter((c): c is string => !!c && IDENTITY_FIELDS.has(c))
  );
  return identity.size >= 2;
}

/** User-facing stop messages. The desktop UI matches these phrases to show a translated text. */
export const APPLY_LINK_MESSAGES = {
  noApplyLink:
    'This page is a job listing, not an application form, and it has no clear Apply button. ' +
    "Open the employer's application form in the browser window, then click Resume in Chrome.",
  ambiguous: (labels: string[]) =>
    `This job listing has several different Apply buttons (${labels.slice(0, 4).join(', ')}). ` +
    'Click the right one in the browser window, then click Resume in Chrome.',
  followedNoForm:
    "Kaarjoo opened the listing's Apply link, but the next page has no application form either. " +
    'Finish the steps in the browser window, then click Resume in Chrome.',
  authTarget: (host: string) =>
    `Login required: the Apply button leads to a sign-in or sign-up page on ${host}. ` +
    'Kaarjoo never signs in for you. Sign in yourself in the browser window, open the application form, then click Resume in Chrome.',
} as const;
