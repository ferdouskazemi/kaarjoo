import { describe, expect, it } from 'vitest';
import { cleanJobText, htmlToPlainMarkdown, looksLikeHtml } from '../htmlText.js';
import { checkJobConditions } from '../jobConditions.js';

// Shaped like a real board's description (made-up company), as the app showed it.
const SHOWN =
  '<div class="content-intro"><p><span style="color: rgb(0, 0, 0);"><strong>Company Summary</strong></span></p> <p><span style="color: rgb(0, 0, 0);">Example Network is a growing education company.</span></p></div>' +
  '<h3>Requirements</h3><ul><li>Bachelor&#39;s degree required</li><li>3+ years of experience teaching</li></ul><p>Pay: $50&nbsp;per hour &amp; benefits.</p>';

describe('job text with HTML', () => {
  it('turns tags into readable paragraphs, headings and lists', () => {
    const md = htmlToPlainMarkdown(SHOWN);
    expect(md).not.toMatch(/<|&[a-z#0-9]+;|style=/i);
    expect(md).toContain('**Company Summary**');
    expect(md).toContain('Example Network is a growing education company.');
    expect(md).toContain('#### Requirements');
    expect(md).toContain("- Bachelor's degree required");
    expect(md).toContain('- 3+ years of experience teaching');
    expect(md).toContain('Pay: $50 per hour & benefits.');
  });

  it('handles HTML encoded once or twice', () => {
    const once = SHOWN.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const twice = once.replace(/&/g, '&amp;');
    for (const s of [once, twice]) {
      expect(looksLikeHtml(s)).toBe(true);
      const md = cleanJobText(s);
      expect(md).not.toMatch(/<|&[a-z#0-9]+;/i);
      expect(md).toContain('- 3+ years of experience teaching');
    }
  });

  it('leaves plain text and Markdown alone', () => {
    const md = '## About\n\n- Teach **biology** to 3 < 5 groups\n- Salary $1,000 & more';
    expect(cleanJobText(md)).toBe(md);
    expect(cleanJobText(null)).toBe('');
  });

  it('quotes the requirements check without tags', () => {
    const conditions = checkJobConditions(SHOWN, {} as never);
    expect(conditions.length).toBeGreaterThan(0);
    for (const c of conditions) expect(c.evidence).not.toMatch(/<|style=/);
  });
});
