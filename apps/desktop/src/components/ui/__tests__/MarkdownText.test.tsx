// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { MarkdownText, parseMarkdownBlocks } from '../MarkdownText.js';

// The shape of a real description (Ashby posting converted to Markdown, 2026-12-02).
const DESCRIPTION = `Join Hire Hangar and work with fast-growing global companies.

**Job Title: Senior Marketing Designer
Location | Remote**

**Role Overview:**
We are seeking a versatile Marketing Designer &amp; illustrator.

**Key Responsibilities:**
\\- Design web graphics for the [website](https://example.com/careers)
\\- Export files in JPG, PNG and *vector* formats

## Benefits
1. Remote work
2. Paid time off`;

describe('MarkdownText', () => {
  it('reads headings, bold lines, escaped bullets, numbered lists and paragraphs', () => {
    const blocks = parseMarkdownBlocks(DESCRIPTION);
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'paragraph', 'heading', 'paragraph', 'heading', 'list', 'heading', 'list']);
    expect(blocks[2]).toEqual({ kind: 'heading', level: 4, text: 'Role Overview' });
    expect(blocks[5]).toMatchObject({ kind: 'list', ordered: false });
    expect((blocks[5] as { items: unknown[] }).items).toHaveLength(2);
    expect(blocks[7]).toMatchObject({ kind: 'list', ordered: true });
  });

  it('renders formatted elements without raw markers, and links as browser links', async () => {
    const el = document.createElement('div');
    const root = createRoot(el);
    await act(async () => root.render(<MarkdownText markdown={DESCRIPTION} />));
    const text = el.textContent ?? '';
    expect(text).not.toContain('**');
    expect(text).not.toContain('\\-');
    expect(text).toContain('Marketing Designer & illustrator');
    expect(el.querySelectorAll('ul li')).toHaveLength(2);
    expect(el.querySelectorAll('ol li')).toHaveLength(2);
    expect(el.querySelector('h5')?.textContent).toBe('Role Overview');
    expect(el.querySelector('h3')?.textContent).toBe('Benefits');
    const link = el.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://example.com/careers');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(el.querySelector('em')?.textContent).toBe('vector');
    expect(el.querySelector('strong')?.textContent).toContain('Job Title: Senior Marketing Designer');
    act(() => root.unmount());
  });

  it('never turns text into HTML', async () => {
    const el = document.createElement('div');
    const root = createRoot(el);
    await act(async () => root.render(<MarkdownText markdown={'<img src=x onerror="alert(1)"> and [x](javascript:alert(1))'} />));
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('a')).toBeNull();
    act(() => root.unmount());
  });
});
