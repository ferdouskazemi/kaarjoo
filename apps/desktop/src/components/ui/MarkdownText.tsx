import React from 'react';
import { cleanJobText } from '@kaarjoo/shared';

/**
 * A small, safe Markdown renderer for job descriptions (owner, 2026-12-02: the description showed
 * raw "**Role Overview:**" and "\- item"). It builds React elements only (no HTML is injected):
 * headings, a bold line on its own as a sub-heading, bullet and numbered lists (nested by
 * indentation), paragraphs with line breaks, horizontal rules, **bold**, *italic*, `code`, and
 * links. Links are plain http(s) anchors that open in the system browser like every other link.
 */

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list'; ordered: boolean; items: Array<{ text: string; depth: number }> }
  | { kind: 'paragraph'; text: string }
  | { kind: 'rule' };

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/** Markdown escapes ("\-", "\*", "\#") and HTML entities left in converted descriptions. */
function clean(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? m).replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1');
}

const BULLET = /^(\s*)(?:[-*+•·]|\\-)\s+(.*)$/;
const NUMBERED = /^(\s*)(\d{1,3})[.)]\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BOLD_LINE = /^\s*(?:\*\*|__)([^*_].*?)(?:\*\*|__)\s*:?\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;

export function parseMarkdownBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: Extract<Block, { kind: 'list' }> | null = null;
  const flushParagraph = () => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: paragraph.join('\n') });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };

  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\t/g, '  ');
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    if (RULE.test(line)) {
      flushParagraph();
      flushList();
      blocks.push({ kind: 'rule' });
      continue;
    }
    const heading = HEADING.exec(line.trim());
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      const indent = (bullet ?? numbered)![1].length;
      const text = bullet ? bullet[2] : numbered![3];
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { kind: 'list', ordered, items: [] };
      }
      list.items.push({ text, depth: Math.min(3, Math.floor(indent / 2)) });
      continue;
    }
    // A bold line on its own ("**Key Responsibilities:**") reads as a sub-heading.
    const boldLine = BOLD_LINE.exec(line);
    if (boldLine && boldLine[1].length <= 80 && paragraph.length === 0) {
      flushList();
      blocks.push({ kind: 'heading', level: 4, text: boldLine[1].replace(/:$/, '') });
      continue;
    }
    if (list && /^\s{2,}\S/.test(raw)) {
      // A wrapped list item continues on an indented line.
      const last = list.items[list.items.length - 1];
      last.text = `${last.text} ${line.trim()}`;
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  return blocks;
}

const INLINE = /(\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|\*([^*\n]+)\*|_([^_\n]+)_)/g;

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  let i = 0;
  const pushText = (s: string) => {
    const parts = clean(s).split('\n');
    parts.forEach((p, idx) => {
      if (idx > 0) out.push(<br key={`${keyPrefix}-br-${i++}`} />);
      if (p) out.push(p);
    });
  };
  for (const m of text.matchAll(INLINE)) {
    const start = m.index ?? 0;
    if (start > last) pushText(text.slice(last, start));
    const key = `${keyPrefix}-${i++}`;
    if (m[2] !== undefined || m[3] !== undefined) {
      out.push(
        <strong key={key} className="font-semibold text-text">
          {renderInline(m[2] ?? m[3], key)}
        </strong>
      );
    } else if (m[4] !== undefined) {
      out.push(
        <code key={key} className="px-1 py-0.5 rounded bg-surface-3 text-[0.92em] font-mono">
          {m[4]}
        </code>
      );
    } else if (m[5] !== undefined) {
      out.push(
        <a key={key} href={m[6]} target="_blank" rel="noopener noreferrer" className="text-accent-text underline underline-offset-2 hover:opacity-80">
          {clean(m[5])}
        </a>
      );
    } else if (m[7] !== undefined) {
      out.push(
        <a key={key} href={m[7]} target="_blank" rel="noopener noreferrer" className="text-accent-text underline underline-offset-2 break-all hover:opacity-80" dir="ltr">
          {m[7]}
        </a>
      );
    } else {
      out.push(
        <em key={key} className="italic">
          {clean(m[8] ?? m[9])}
        </em>
      );
    }
    last = start + m[0].length;
  }
  if (last < text.length) pushText(text.slice(last));
  return out;
}

const HEADING_CLASS: Record<number, string> = {
  1: 'text-lg font-bold',
  2: 'text-base font-bold',
  3: 'text-[15px] font-semibold',
  4: 'text-sm font-semibold',
  5: 'text-sm font-semibold',
  6: 'text-sm font-semibold',
};

export const MarkdownText: React.FC<{ markdown: string; className?: string }> = ({ markdown, className }) => {
  // Descriptions saved with HTML in them (owner, 2026-12-03) are shown without the tags.
  const blocks = parseMarkdownBlocks(cleanJobText(markdown));
  return (
    <div className={`text-[15px] leading-7 text-text flex flex-col gap-3.5 max-w-[68ch] ${className ?? ''}`} dir="auto">
      {blocks.map((b, idx) => {
        const key = `b${idx}`;
        if (b.kind === 'rule') return <hr key={key} className="border-border" />;
        if (b.kind === 'heading') {
          const Tag = (`h${Math.min(6, b.level + 1)}` as unknown) as keyof React.JSX.IntrinsicElements;
          return (
            <Tag key={key} className={`${HEADING_CLASS[b.level]} text-text ${idx > 0 ? 'mt-2' : ''}`}>
              {renderInline(b.text, key)}
            </Tag>
          );
        }
        if (b.kind === 'list') {
          const ListTag = b.ordered ? 'ol' : 'ul';
          return (
            <ListTag key={key} className={`${b.ordered ? 'list-decimal' : 'list-disc'} ps-5 flex flex-col gap-1.5 marker:text-muted`}>
              {b.items.map((item, j) => (
                <li key={`${key}-${j}`} style={{ marginInlineStart: `${item.depth * 1.1}rem` }}>
                  {renderInline(item.text, `${key}-${j}`)}
                </li>
              ))}
            </ListTag>
          );
        }
        return <p key={key}>{renderInline(b.text, key)}</p>;
      })}
    </div>
  );
};
