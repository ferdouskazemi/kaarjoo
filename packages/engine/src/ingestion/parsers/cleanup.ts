import type { ParsedDocument } from './types.js';

/**
 * Clean-up applied to every parsed document before its facts are read:
 *
 * - Bullets drawn with a symbol font come out as private-use characters (Word's Symbol bullet
 *   is U+F0B7) that nothing recognises as a bullet: a real résumé lost every job's bullet
 *   points (2026-12-02). They become "•".
 * - A résumé that repeats its header on later pages (name, city, phone and email, "Resume")
 *   had that header land in the middle of a job. Lines from the top of the first page are
 *   removed when they come back at the top of a later page.
 */

const SYMBOL_BULLETS = /[\uF0A7\uF0A8\uF0B7\uF076\uF0D8\uF0E0\uF0FC\uF06C\uF06E\uF0A1\u25AA\u25CF\u25E6\u2023\u2043\u2219]/g;

export function normalizeBullets(text: string): string {
  // Word's "o" sub-bullet (Courier New) comes out as a letter o: "o AI-Centric Tool Mastery: ...".
  return text
    .replace(SYMBOL_BULLETS, '•')
    .replace(/^•(?=\S)/gm, '• ')
    .replace(/^o[ \t]+(?=[A-Z0-9])/gm, '• ');
}

const HEADER_LINES = 8;

const key = (line: string) => line.replace(/\s+/g, ' ').trim().toLowerCase();

export function removeRepeatedPageHeaders(pages: string[]): string[] {
  if (pages.length < 2) return pages;
  const firstLines = pages[0]
    .split(/\r?\n/)
    .map(key)
    .filter(Boolean)
    .slice(0, HEADER_LINES);
  // A bare "Resume" / "CV" title line repeated as a page header goes too.
  const header = new Set([...firstLines, 'resume', 'curriculum vitae', 'cv', 'résumé']);
  return pages.map((page, i) => {
    if (i === 0) return page;
    const lines = page.split(/\r?\n/);
    // Only the top of the page: a later line that matches is content, not a header.
    let seen = 0;
    return lines
      .filter((line) => {
        if (!line.trim()) return true;
        seen++;
        return !(seen <= HEADER_LINES + 2 && header.has(key(line)));
      })
      .join('\n');
  });
}

export function cleanUpParsedDocument(doc: ParsedDocument): ParsedDocument {
  const texts = removeRepeatedPageHeaders(doc.pages.map((p) => normalizeBullets(p.text)));
  const pages = doc.pages.map((p, i) => ({ ...p, text: texts[i] }));
  const rawText = pages.length > 0 ? pages.map((p) => p.text).join('\n\n') : normalizeBullets(doc.rawText);
  return { ...doc, pages, rawText };
}
