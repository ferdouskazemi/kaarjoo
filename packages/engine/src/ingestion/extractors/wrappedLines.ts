/**
 * PDF text keeps the résumé's line breaks, so one bullet point or one list of tools often spans
 * two or three lines. Read line by line, the continuation was lost ("Profile Setting" / "and …).")
 * or split a name in two ("…, Git, Google" / "Tag Manager, Microsoft Teams, …").
 */

const BULLET = /^[-*•·–—]\s*|^\d+[.)]\s+/;
const LIST_SEPARATOR = /[,،;]/g;
const LABEL = /^[^:：]{2,40}[:：]\s*/;
const YEAR = /(?:^|[^0-9])(?:19|20)\d{2}(?:[^0-9]|$)|(?:^|[^0-9])1[34]\d{2}(?:[^0-9]|$)/;

const separators = (line: string) => (line.match(LIST_SEPARATOR) ?? []).length;
const wordCount = (line: string) => line.trim().split(/\s+/).length;

/** A line that lists short names: "Technologies: React, Next.js, Figma" or "Git, GitHub, MS Teams". */
export function isListLine(line: string): boolean {
  const body = line.replace(BULLET, '').replace(LABEL, '');
  const items = body.split(LIST_SEPARATOR).map((s) => s.trim()).filter(Boolean);
  if (items.length < 2) return false;
  return items.filter((s) => wordCount(s) <= 4).length >= items.length * 0.75;
}

/** Whether `line` carries on the list on the line before it. */
function continuesList(prev: string, line: string): boolean {
  if (!isListLine(prev) || BULLET.test(line) || LABEL.test(line) || YEAR.test(line)) return false;
  if (/[,،;]\s*$/.test(prev)) return wordCount(line) <= 12;
  if (/[.!?]\s*$/.test(prev)) return false;
  // "Tag Manager, Microsoft Teams, HubSpot" or the list's last line "Development, Testing."
  return (separators(line) >= 2 && isListLine(line)) || (separators(line) >= 1 && /\.\s*$/.test(line) && wordCount(line) <= 5);
}

/** Whether `line` carries on the bullet point on the line before it. */
function continuesBullet(prev: string, line: string): boolean {
  if (!BULLET.test(prev) || BULLET.test(line) || LABEL.test(line) || wordCount(line) > 40) return false;
  if (YEAR.test(line) && !/^[a-z(]/.test(line)) return false;
  const opens = (prev.match(/\(/g) ?? []).length > (prev.match(/\)/g) ?? []).length;
  const unfinished = /(?:[,(&/:-]|\b(?:and|or|with|of|to|the|for|in|on|by|as|a|an))\s*$/i.test(prev);
  return /^[a-z(&]/.test(line) || opens || unfinished;
}

/** The lines with each wrapped bullet point and wrapped list joined back into one line. */
export function joinWrappedLines(lines: string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const prev = out[out.length - 1];
    if (prev !== undefined && (continuesBullet(prev, line) || continuesList(prev, line))) {
      out[out.length - 1] = `${prev} ${line}`.replace(/\s+([,،;.])/g, '$1').replace(/\s+/g, ' ');
    } else {
      out.push(line);
    }
  }
  return out;
}
