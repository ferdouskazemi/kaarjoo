/**
 * Job text that still holds HTML (owner, 2026-12-03: the full description and the requirements
 * check showed `<div class="content-intro"><p><span style=...>`). Some boards send their HTML
 * encoded twice (`&amp;lt;p&amp;gt;`), so one decoding leaves tags as text. This turns such text
 * into the plain Markdown the app shows: paragraphs, headings, lists and bold, no tags, no
 * entities. Text without HTML is returned unchanged.
 */

const TAG = /<\/?(?:p|div|span|ul|ol|li|strong|em|b|i|u|br|hr|h[1-6]|a|table|tbody|thead|tr|td|th|section|article|header|footer|font|blockquote|small|sup|sub)\b[^>]*>/i;
const ENCODED_TAG = /&(?:amp;)*lt;\s*\/?\s*(?:p|div|span|ul|ol|li|strong|em|b|i|br|h[1-6]|a|table|tr|td)\b/i;

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', eacute: 'é', egrave: 'è', aacute: 'á', oacute: 'ó', uacute: 'ú', iacute: 'í', ntilde: 'ñ',
};

/** One pass of HTML entity decoding (named and numeric). */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/** Whether text holds HTML tags, written or encoded. */
export function looksLikeHtml(s: string): boolean {
  return TAG.test(s) || ENCODED_TAG.test(s);
}

/** HTML (even encoded twice) as plain Markdown: blocks on their own lines, lists, bold, no tags. */
export function htmlToPlainMarkdown(input: string): string {
  let s = input;
  // Decode until the tags are real (boards that encode twice need two passes).
  for (let i = 0; i < 3 && ENCODED_TAG.test(s); i++) s = decodeEntities(s);
  s = s
    .replace(/<(script|style|noscript|iframe)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\b[^>]*>/gi, '\n\n---\n\n')
    .replace(/<h([1-6])\b[^>]*>/gi, (_m, l: string) => `\n\n${'#'.repeat(Math.min(4, Number(l) + 1))} `)
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li>/gi, '')
    .replace(/<\/?(?:p|div|section|article|header|footer|ul|ol|table|tbody|thead|tr|blockquote)\b[^>]*>/gi, '\n\n')
    .replace(/<\/?(?:td|th)\b[^>]*>/gi, ' ')
    .replace(/<(strong|b)\b[^>]*>\s*/gi, '**')
    .replace(/\s*<\/(strong|b)>/gi, '**')
    .replace(/<(em|i)\b[^>]*>\s*/gi, '*')
    .replace(/\s*<\/(em|i)>/gi, '*')
    .replace(/<[^>]+>/g, '');
  s = decodeEntities(s)
    .replace(/\*\*\s*\*\*/g, '')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    // A bold heading line ("**Company Summary**") stands alone.
    .replace(/^- \s*$/gm, '')
    .trim();
  return s;
}

/** Job text as the app shows and reads it: HTML converted, anything else unchanged. */
export function cleanJobText(text: string | null | undefined): string {
  if (!text) return '';
  return looksLikeHtml(text) ? htmlToPlainMarkdown(text) : text;
}
