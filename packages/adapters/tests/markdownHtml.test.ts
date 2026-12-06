import { describe, expect, it } from 'vitest';
import { htmlToMarkdown } from '../src/extractors/markdown.js';

describe('board HTML to Markdown', () => {
  const html = '<div class="content-intro"><p><strong>About us</strong></p><p>We teach.</p></div><ul><li>Master&#39;s degree</li><li>Two years of teaching</li></ul>';
  it('converts real, once-encoded and twice-encoded HTML the same way, with no tags left', () => {
    const once = html.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const twice = once.replace(/&/g, '&amp;');
    for (const input of [html, once, twice]) {
      const md = htmlToMarkdown(input);
      expect(md).not.toMatch(/<\/?[a-z]|&lt;|&amp;lt;/i);
      expect(md).toContain('About us');
      expect(md).toMatch(/-\s+Master's degree/);
    }
  });
});
