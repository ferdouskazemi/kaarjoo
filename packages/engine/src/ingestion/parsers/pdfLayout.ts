/**
 * Turns the text pieces of one PDF page into reading-order lines.
 *
 * - Reading order: PDFs written by Word, Chrome or LibreOffice store text in the order it is
 *   read (a two-column page: the left column, then the right one; a table: cell by cell).
 *   Sorting the pieces top-to-bottom instead mixes columns line by line ("Email: 2021 -
 *   Present"), so the stored order is kept when it is coherent, and the old top-to-bottom order
 *   is used only when it is not.
 * - Right-to-left: Persian PDFs often store each letter as its own piece, left to right as drawn
 *   on screen, in "presentation form" shapes; read as stored the text comes out backwards
 *   ("یﻠﺳوﺗ رامﮭﺑ"). Persian lines are read right to left, Latin runs inside them left to right,
 *   and presentation forms become ordinary letters.
 */

export interface LayoutPiece {
  text: string;
  x: number;
  /** Top-left based, like ParsedBlock.bbox.y. */
  y: number;
  width: number;
  height: number;
}

// Persian and Arabic-Indic digits (U+06F0-06F9, U+0660-0669) are numbers, written left to right
// like any number: they are not right-to-left letters (2026-12-03: "۱۳۹۶" came out "۶۹۳۱").
const RTL_LETTER = /[\u0590-\u065F\u066A-\u06EF\u06FA-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
/** Digits (Latin, Arabic-Indic, Persian) and the separators that join one number, no spaces. */
const NUMBER_GLYPHS = /^[\d٠-٩۰-۹.,:/٫٬-]+$/;
const NUMBER_PIECE = /^[\d\u0660-\u0669\u06F0-\u06F9][\d\u0660-\u0669\u06F0-\u06F9\s.,:/\u066B\u066C-]*$/;
const MIRRORED: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '«': '»', '»': '«', '<': '>', '>': '<' };
// Digits are weak: they take the direction of the text around them.
const LTR_LETTER = /[A-Za-z\u00C0-\u024F]/;
const PRESENTATION_FORMS = /[\uFB00-\uFB06\uFB50-\uFDFF\uFE70-\uFEFF]/g;

type Dir = 'rtl' | 'ltr' | 'neutral';

function pieceDir(text: string): Dir {
  const rtl = [...text].filter((c) => RTL_LETTER.test(c)).length;
  const ltr = [...text].filter((c) => LTR_LETTER.test(c)).length;
  if (rtl === 0 && ltr === 0) return 'neutral';
  return rtl >= ltr ? 'rtl' : 'ltr';
}

/** Presentation-form letters ("ﺳ", "ﻠ") and Latin ligatures ("ﬁ") as ordinary characters. */
export function normalizeShapedText(text: string): string {
  return (
    text
      .replace(PRESENTATION_FORMS, (c) => c.normalize('NFKC'))
      // Shaped Persian "he" decomposes to U+06BE; in Persian text it is the ordinary "ه".
      .replace(/\u06BE/g, '\u0647')
      // "نمون ٔه": the hamza above (U+0654) is a mark on the letter before it, not a word.
      .replace(/(\S) ?\u0654(\u0647|\u0629|\u06C0)/g, '$1$2\u0654')
      .replace(/ \u0654(?=\s|$)/g, '\u0654')
  );
}

function sameLine(a: LayoutPiece, b: LayoutPiece): boolean {
  const tol = Math.max(3, Math.min(a.height, b.height) * 0.45);
  return Math.abs(a.y - b.y) <= tol;
}

/**
 * In right-to-left text, numbers separated by spaces are drawn right to left ("1397 - 1400" is
 * drawn "1400 - 1397"), and some PDFs store the piece as drawn. A piece made only of numbers and
 * separators is put back in reading order.
 */
function reverseSpacedNumbers(p: LayoutPiece): LayoutPiece {
  const t = p.text.trim();
  if (!/^\d[\d\s./-]*\d$/.test(t) || !/\d\s*[-/]?\s+\d|\d\s+[-/]?\s*\d/.test(t)) return p;
  const numbers = t.split(/\s*[-/]\s*|\s+/).filter(Boolean);
  const sep = /-/.test(t) ? ' - ' : ' ';
  return { ...p, text: numbers.reverse().join(sep) };
}

/** Orders one line's pieces for reading and joins them, adding spaces at visual gaps. */
function joinLine(pieces: LayoutPiece[], pageDir: 'rtl' | 'ltr'): string {
  if (pieces.length === 0) return '';
  const dirs = pieces.map((p) => pieceDir(p.text));
  const rtlChars = pieces.reduce((n, p, i) => n + (dirs[i] === 'rtl' ? p.text.length : 0), 0);
  const ltrChars = pieces.reduce((n, p, i) => n + (dirs[i] === 'ltr' ? p.text.length : 0), 0);
  // A line with no letters (a date range) follows the page's direction.
  const rtlLine = rtlChars > ltrChars || (rtlChars === 0 && ltrChars === 0 && pageDir === 'rtl');
  const items = pieces.map((p, i) => ({ p: rtlLine ? reverseSpacedNumbers(p) : p, dir: dirs[i] }));

  let ordered: typeof items;
  if (rtlLine) {
    // Right to left; runs of Latin/digit pieces keep their own left-to-right order.
    // Digits stored one glyph at a time are glued back into numbers first: touching digits (and
    // a "-", "/", "." or ":" between them, as in "001-213-555-0176" or "1402/04") are one number,
    // read left to right; numbers apart ("1397 - 1400") follow the right-to-left order.
    const byX: typeof items = [];
    for (const it of [...items].sort((a, b) => b.p.x - a.p.x)) {
      const prev = byX[byX.length - 1];
      const gap = prev ? prev.p.x - (it.p.x + it.p.width) : Infinity;
      if (prev && NUMBER_GLYPHS.test(prev.p.text) && NUMBER_GLYPHS.test(it.p.text) && gap < Math.max(1.5, Math.min(prev.p.height, it.p.height) * 0.25)) {
        byX[byX.length - 1] = { dir: 'neutral', p: { ...it.p, text: it.p.text + prev.p.text, width: prev.p.x + prev.p.width - it.p.x } };
      } else byX.push(it);
    }
    ordered = [];
    let run: typeof items = [];
    const flush = () => {
      // Punctuation after the last Latin piece (to its left on screen) belongs to the
      // right-to-left text around it: "Location" + ":" reads "Location:", not ":Location".
      let lastLtr = -1;
      run.forEach((it, i) => {
        if (it.dir === 'ltr') lastLtr = i;
      });
      ordered.push(...run.slice(0, lastLtr + 1).reverse(), ...run.slice(lastLtr + 1));
      run = [];
    };
    for (const it of byX) {
      if (it.dir === 'ltr' || (it.dir === 'neutral' && run.length > 0 && /^[\s.,:@+/#%()-]+$/.test(it.p.text))) run.push(it);
      else {
        flush();
        // A bracket drawn in right-to-left text is the mirror image of the one written.
        const t = it.p.text.trim();
        ordered.push(MIRRORED[t] ? { ...it, p: { ...it.p, text: it.p.text.replace(t, MIRRORED[t]) } } : it);
      }
    }
    flush();
  } else {
    // Left to right; a run of right-to-left pieces inside it ("Stata، EViews، تدریس آنلاین")
    // is drawn right to left, so its pieces are put back in reading order.
    const byX = [...items].sort((a, b) => a.p.x - b.p.x);
    ordered = [];
    let run: typeof items = [];
    const flush = () => {
      let end = run.length;
      while (end > 0 && run[end - 1].dir !== 'rtl') end--;
      ordered.push(...run.slice(0, end).reverse(), ...run.slice(end));
      run = [];
    };
    for (const it of byX) {
      if (it.dir === 'rtl' || (run.length > 0 && it.dir === 'neutral' && !NUMBER_PIECE.test(it.p.text.trim()) && /^[\s،]*$/.test(it.p.text))) run.push(it);
      else {
        flush();
        ordered.push(it);
      }
    }
    flush();
  }

  let line = '';
  for (let i = 0; i < ordered.length; i++) {
    const cur = ordered[i].p;
    const txt = cur.text;
    if (!txt.trim()) continue;
    if (!line) {
      line = txt.trim();
      continue;
    }
    const prev = ordered[i - 1].p;
    // Gap between neighbours as drawn, whichever side the previous piece is on.
    const gap = cur.x >= prev.x ? cur.x - (prev.x + prev.width) : prev.x - (cur.x + cur.width);
    const joint = gap > Math.max(1.5, Math.min(cur.height, prev.height) * 0.12) || /\s$/.test(line) || /^\s/.test(txt);
    line += joint ? ` ${txt.trim()}` : txt.trim();
  }
  return normalizeShapedText(line.replace(/\s+/g, ' ').trim());
}

/** Lines in the order the PDF stores them (a new line whenever the baseline changes). */
function streamLines(pieces: LayoutPiece[]): LayoutPiece[][] {
  const lines: LayoutPiece[][] = [];
  for (const p of pieces) {
    const cur = lines[lines.length - 1];
    if (cur && sameLine(cur[cur.length - 1], p)) cur.push(p);
    else lines.push([p]);
  }
  return lines;
}

/** Lines sorted top to bottom (the old behaviour), for PDFs whose stored order is scrambled. */
function geometricLines(pieces: LayoutPiece[]): LayoutPiece[][] {
  const rows: LayoutPiece[][] = [];
  for (const p of [...pieces].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find((r) => sameLine(r[0], p));
    if (row) row.push(p);
    else rows.push([p]);
  }
  return rows;
}

/**
 * Whether the stored order reads top to bottom, allowing a few jumps back up (one per column
 * or table cell). Scrambled files jump up and down constantly.
 */
function streamIsCoherent(lines: LayoutPiece[][]): boolean {
  if (lines.length < 4) return true;
  let jumpsUp = 0;
  for (let i = 1; i < lines.length; i++) {
    const prevY = lines[i - 1][0].y;
    const y = lines[i][0].y;
    if (y < prevY - Math.max(4, lines[i][0].height * 0.5)) jumpsUp++;
  }
  return jumpsUp <= Math.max(3, Math.ceil(lines.length * 0.25));
}

export function layoutPageLines(pieces: LayoutPiece[]): string[] {
  const usable = pieces.filter((p) => p.text.trim().length > 0);
  if (usable.length === 0) return [];
  const stream = streamLines(usable);
  const lines = streamIsCoherent(stream) ? stream : geometricLines(usable);
  const text = usable.map((p) => p.text).join('');
  const rtl = [...text].filter((c) => RTL_LETTER.test(c)).length;
  const ltr = [...text].filter((c) => LTR_LETTER.test(c)).length;
  const pageDir = rtl > ltr ? 'rtl' : 'ltr';
  return lines.map((line) => joinLine(line, pageDir)).filter(Boolean);
}
