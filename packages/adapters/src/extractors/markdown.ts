import TurndownService from 'turndown';
import { cleanJobText, decodeEntities, looksLikeHtml } from '@kaarjoo/shared';

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
  emDelimiter: '_',
});

// Remove noisy/irrelevant tags
turndown.remove(['script', 'style', 'iframe', 'form', 'button', 'nav', 'footer', 'noscript']);

/**
 * Converts raw HTML content into clean, normalized Markdown.
 */
export function htmlToMarkdown(html: string): string {
  if (!html) return '';

  try {
    // Some boards encode their HTML twice ("&amp;lt;p&amp;gt;"): decode until the tags are real.
    let input = html;
    for (let i = 0; i < 3 && /&(?:amp;)*lt;\s*\/?\s*[a-z]/i.test(input) && !/<[a-z][^>]*>/i.test(input); i++) input = decodeEntities(input);
    const md = turndown
      .turndown(input)
      // Collapse more than two consecutive newlines into two
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    // Tags that survived as text are converted, never shown (owner, 2026-12-03).
    return looksLikeHtml(md) ? cleanJobText(md.replace(/\\([<>*_])/g, '$1')) : md;
  } catch {
    // Fallback: strip tags if turndown encounters malformed HTML
    return html
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
}
