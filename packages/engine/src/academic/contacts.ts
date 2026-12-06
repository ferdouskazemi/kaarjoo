import * as cheerio from 'cheerio';
import { contactRoleOf, ROLE_ORDER, type ContactRole } from '@kaarjoo/shared';

/**
 * People on a public department page (ADR 0002, Phase 8): the chair, dean, coordinators,
 * faculty and staff a department lists, with the title and e-mail the page shows. Rules only,
 * from the one page the user gives; the user picks whom to keep.
 */

export interface ContactCandidate {
  name: string;
  title?: string;
  role: ContactRole;
  email?: string;
}

export interface DepartmentPage {
  institution?: string;
  department?: string;
  contacts: ContactCandidate[];
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const TITLE_HINT = /\b(?:chair(?:person)?|co-chair|dean|coordinator|director|professor|instructor|lecturer|faculty|assistant|specialist|head|manager|technician|secretary|lead)\b/i;
/** Words that make a line a place, a unit or a label, not a person's name. */
const NOT_A_NAME =
  /\b(?:department|college|university|school|division|office|program|center|centre|hall|room|building|phone|email|e-mail|fax|hours|campus|faculty|staff|directory|contact|biology|chemistry|history|mathematics|english|science|sciences|studies|arts|of|and|the|for|chair|dean|professor|instructor|lecturer|coordinator|director|assistant|associate|emeritus|adjunct|part-time|full-time)\b/i;
const DEGREE_SUFFIX = String.raw`(?:,\s*(?:Ph\.?\s?D\.?|Ed\.?\s?D\.?|D\.?N\.?P\.?|M\.?D\.?|M\.?S\.?N?\.?|M\.?A\.?|M\.?F\.?A\.?|M\.?B\.?A\.?|J\.?D\.?|R\.?N\.?))*`;
const NAME = new RegExp(String.raw`^(?:(?:Dr|Prof|Professor)\.?\s+)?[A-Z][a-zA-Z'’-]+(?:\s+[A-Z]\.)?(?:\s+[A-Z][a-zA-Z'’-]+){1,3}${DEGREE_SUFFIX}$`);

/** "Jane Q. Rivera, Ph.D." is a name; "Biology Department" and "Office Hours" are not. */
export function isPersonName(line: string): boolean {
  const s = line.replace(/\s+/g, ' ').trim();
  if (s.length < 5 || s.length > 60 || !NAME.test(s)) return false;
  const bare = s.replace(/^(?:Dr|Prof|Professor)\.?\s+/, '').replace(new RegExp(`${DEGREE_SUFFIX}$`), '');
  return !NOT_A_NAME.test(bare);
}

/** "jrivera [at] example [dot] edu" -> "jrivera@example.edu". */
export function deobfuscateEmail(text: string): string {
  return text
    .replace(/\s*[[(]\s*at\s*[\])]\s*/gi, '@')
    .replace(/\s+at\s+(?=[a-z0-9-]+\s*(?:[[(]\s*dot\s*[\])]|\.)\s*[a-z]{2,})/gi, '@')
    .replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, '.');
}

const BLOCK_END = /<\/?(?:br|p|div|li|tr|td|th|h[1-6]|dt|dd|section|article|header|footer|span|a|strong|b|em|figcaption|address)\b[^>]*>/gi;

function linesOf($: cheerio.CheerioAPI, el: cheerio.Cheerio<any>): string[] {
  const html = ($.html(el) ?? '').replace(BLOCK_END, '\n');
  return cheerio
    .load(`<div>${html}</div>`)('div')
    .first()
    .text()
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').replace(/^[\s,;:|•·–—-]+|[\s,;:|•·]+$/g, '').trim())
    .filter(Boolean);
}

function personFrom(lines: string[], mailto?: string): ContactCandidate | null {
  let name: string | undefined;
  let title: string | undefined;
  for (const line of lines) {
    if (!name) {
      if (isPersonName(line)) {
        name = line;
        continue;
      }
      // "Jane Rivera, Chair" / "Dr. Jane Rivera - Dean of Sciences"
      const m = /^(.+?)\s*(?:,|\s[-–—|]\s)\s*(.+)$/.exec(line);
      if (m && isPersonName(m[1]) && TITLE_HINT.test(m[2])) {
        name = m[1];
        title = m[2].slice(0, 120);
        continue;
      }
    } else if (!title && TITLE_HINT.test(line) && !EMAIL.test(line) && line.length <= 120) {
      title = line;
    }
  }
  if (!name) return null;
  if (!title) title = lines.find((l) => l !== name && TITLE_HINT.test(l) && !EMAIL.test(l) && l.length <= 120);
  const email = (mailto ?? EMAIL.exec(deobfuscateEmail(lines.join('\n')))?.[0])?.toLowerCase();
  return { name: name.replace(/\s+/g, ' ').trim(), title, role: contactRoleOf(title), email };
}

function emailsIn($: cheerio.CheerioAPI, el: cheerio.Cheerio<any>, own: string): Set<string> {
  const out = new Set([own.toLowerCase()]);
  el.find('a[href^="mailto:" i]').each((_, x) => {
    const e = decodeURIComponent(($(x).attr('href') ?? '').replace(/^mailto:/i, '').split('?')[0]).trim().toLowerCase();
    if (e) out.add(e);
  });
  for (const m of deobfuscateEmail(linesOf($, el).join('\n')).matchAll(new RegExp(EMAIL.source, 'g'))) out.add(m[0].toLowerCase());
  return out;
}

/** The people a department page lists (at most `limit`), chairs first. */
export function readDepartmentPage(html: string, pageUrl = '', limit = 80): DepartmentPage {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, template').remove();
  const found = new Map<string, ContactCandidate>();
  const add = (c: ContactCandidate | null) => {
    if (!c) return;
    const key = c.email ?? c.name.toLowerCase();
    const prev = found.get(key) ?? [...found.values()].find((x) => x.name.toLowerCase() === c.name.toLowerCase());
    if (!prev) found.set(key, c);
    else {
      prev.title ??= c.title;
      prev.email ??= c.email;
      if (prev.role === 'other') prev.role = c.role;
    }
  };

  // 1. Every e-mail link: the smallest block around it that names a person.
  $('a[href^="mailto:" i]').each((_, a) => {
    const mailto = decodeURIComponent(($(a).attr('href') ?? '').replace(/^mailto:/i, '').split('?')[0]).trim();
    if (!EMAIL.test(mailto)) return;
    let el = $(a);
    let best = null as ContactCandidate | null;
    for (let depth = 0; depth < 6 && el.length; depth++) {
      const text = el.text().replace(/\s+/g, ' ').trim();
      if (text.length > 900) break;
      // A block with another address belongs to more than this person.
      if (emailsIn($, el, mailto).size > 1) break;
      const person = personFrom(linesOf($, el), mailto);
      if (person && !best) best = person;
      else if (person && best && person.name === best.name && person.title && !best.title) best = { ...best, title: person.title, role: person.role };
      if (best?.title) break;
      el = el.parent();
    }
    add(best);
  });

  // 2. Listings without e-mail links (a name with a title; obfuscated addresses).
  $('li, tr, article, dl, address, p, .views-row, [class*="person"], [class*="profile"], [class*="staff"], [class*="faculty"], [class*="directory"], [class*="card"]').each((_, el) => {
    const node = $(el);
    const text = node.text().replace(/\s+/g, ' ').trim();
    if (text.length < 8 || text.length > 500 || !TITLE_HINT.test(text)) return;
    add(personFrom(linesOf($, node)));
  });

  const contacts = [...found.values()].sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role)).slice(0, limit);
  return { institution: institutionOf($, pageUrl), department: departmentOf($), contacts };
}

const INSTITUTION = /\b(?:(?:[A-Z][A-Za-z.&'-]+\s+){0,5}(?:Community College|College|University|Institute of Technology)(?:\s+of(?:\s+[A-Z][A-Za-z.&'-]+){1,3})?)\b/;

function institutionOf($: cheerio.CheerioAPI, pageUrl: string): string | undefined {
  const site = $('meta[property="og:site_name"]').attr('content')?.trim();
  if (site && INSTITUTION.test(site)) return INSTITUTION.exec(site)![0].trim();
  for (const text of [$('title').text(), $('header').first().text(), $('footer').first().text()]) {
    const m = INSTITUTION.exec(text.replace(/\s+/g, ' '));
    if (m) return m[0].replace(/^(?:The|Home|Welcome to)\s+/i, '').trim();
  }
  if (site) return site;
  try {
    return new URL(pageUrl).hostname.replace(/^www\./, '') || undefined;
  } catch {
    return undefined;
  }
}

function departmentOf($: cheerio.CheerioAPI): string | undefined {
  const unit = /\b(?:Department|School|Division|Program|Faculty) of [A-Z][A-Za-z,&' -]{2,60}|\b[A-Z][A-Za-z&' ]{2,40} (?:Department|Division|Program)\b/;
  for (const text of [$('h1').first().text(), $('title').text(), $('h2').first().text()]) {
    const m = unit.exec(text.replace(/\s+/g, ' '));
    if (m) return m[0].trim();
  }
  return undefined;
}
