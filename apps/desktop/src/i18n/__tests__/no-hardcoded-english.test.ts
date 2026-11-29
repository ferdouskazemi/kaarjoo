import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import en from '../en.json';

/**
 * Guard against user-visible English that bypasses i18n.
 *
 * Kaarjoo is Persian-first, so any English literal rendered in JSX shows up
 * untranslated in Persian mode. This test parses every .tsx file under
 * apps/desktop/src and flags:
 *   1. JSX text nodes that contain a word (e.g. `<span>Ready to send</span>`)
 *   2. string literals / template literals rendered directly inside JSX
 *      expressions (e.g. `{'Sent'}`, `{`${n} sent`}`)
 *   3. user-facing attributes with literal English
 *      (title, aria-label, placeholder, alt, label, ...)
 *   4. toast(...) / toast.success(...) etc. called with an English literal
 *   5. `label:` / `title:` / `placeholder:` object properties with literal English
 *      (option lists for Tabs, SegmentedControl, Stepper, ...)
 *
 * It also checks that every static t('some.key') call resolves in en.json, so a
 * missing key can't silently fall back to an English `defaultValue`.
 *
 * Put the text in en.json / fa.json and render it with t(...) instead.
 * Brand names and technical tokens that are intentionally not translated
 * belong in ALLOWED_TEXT below.
 */

const USER_FACING_ATTRS = new Set([
  'title',
  'aria-label',
  'ariaLabel',
  'disabledReason',
  'aria-description',
  'aria-valuetext',
  'placeholder',
  'alt',
  'label',
  'retryLabel',
  'message',
  'description',
  'subtitle',
  'heading',
  'emptyText',
]);

/** Object-literal properties that feed visible UI (Tabs items, SegmentedControl options, ...). */
const USER_FACING_PROPS = new Set(['label', 'title', 'placeholder', 'subtitle', 'description']);

const TOAST_METHODS = new Set(['success', 'error', 'info', 'warning', 'message', 'loading']);

/** Exact strings (trimmed) that are intentionally language-neutral. */
const ALLOWED_TEXT = new Set<string>([
  'Kaarjoo',
  'Ctrl',
  'Ctrl+K',
  '⌘K',
  'Esc',
  'Enter',
  'Tab',
  'AI',
  'ATS',
  'PDF',
  'DOCX',
  'TXT',
  'JSON',
  'URL',
  'CV',
  'GGUF',
  'LinkedIn',
  'GitHub',
  'TypeScript',
  // ATS / job-board brand names
  'Greenhouse',
  'Lever',
  'Ashby',
  'Workable',
  'SmartRecruiters',
  'Recruitee',
  'Personio',
  'Teamtailor',
  'BambooHR',
  'Breezy',
  'JazzHR',
  'Pinpoint',
  'Rippling',
  'Join.com',
  'Workday',
]);

/** A "word": at least two consecutive ASCII letters. */
const WORD = /[A-Za-z]{2,}/;

function isUserVisibleEnglish(raw: string): boolean {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return false;
  if (ALLOWED_TEXT.has(text)) return false;
  // URLs, emails and file-ish tokens are not prose.
  if (/^(https?:\/\/|mailto:|[\w.-]+@[\w.-]+$)/.test(text)) return false;
  return WORD.test(text);
}

function templateStaticText(node: ts.TemplateLiteral | ts.NoSubstitutionTemplateLiteral): string {
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(' ');
}

function getAllTsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['i18n', '__tests__', 'node_modules'].includes(entry.name)) continue;
      getAllTsxFiles(full, out);
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.tsx') &&
      !entry.name.includes('.test.') &&
      !entry.name.includes('.spec.')
    ) {
      out.push(full);
    }
  }
  return out;
}

interface Violation {
  file: string;
  line: number;
  kind: string;
  text: string;
}

function scanSource(fileName: string, source: string): Omit<Violation, 'file'>[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: Omit<Violation, 'file'>[] = [];
  const report = (node: ts.Node, kind: string, text: string) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    found.push({ line: line + 1, kind, text: text.replace(/\s+/g, ' ').trim() });
  };

  /** Literals that end up rendered when used as a JSX child expression. */
  const checkRenderedExpression = (expr: ts.Expression, kind: string, owner: ts.Node) => {
    if (ts.isParenthesizedExpression(expr)) {
      checkRenderedExpression(expr.expression, kind, owner);
    } else if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
      if (isUserVisibleEnglish(expr.text)) report(owner, kind, expr.text);
    } else if (ts.isTemplateExpression(expr)) {
      const text = templateStaticText(expr);
      if (isUserVisibleEnglish(text)) report(owner, kind, text);
    } else if (ts.isConditionalExpression(expr)) {
      checkRenderedExpression(expr.whenTrue, kind, owner);
      checkRenderedExpression(expr.whenFalse, kind, owner);
    } else if (
      ts.isBinaryExpression(expr) &&
      (expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        expr.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        expr.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    ) {
      checkRenderedExpression(expr.right, kind, owner);
    }
  };

  /** Only object literals passed into JSX (e.g. `items={[{ label: 'X' }]}`) are UI, not data/fixtures. */
  const isInsideJsx = (node: ts.Node): boolean => {
    for (let cur = node.parent; cur; cur = cur.parent) {
      if (ts.isJsxAttribute(cur) || ts.isJsxExpression(cur)) return true;
      if (ts.isFunctionLike(cur) || ts.isSourceFile(cur)) return false;
    }
    return false;
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      if (isUserVisibleEnglish(node.text)) report(node, 'jsx-text', node.text);
    } else if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) {
      checkRenderedExpression(node.expression, 'jsx-expression', node);
    } else if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(sf);
      if (USER_FACING_ATTRS.has(name) && node.initializer) {
        const init = node.initializer;
        if (ts.isStringLiteral(init)) {
          if (isUserVisibleEnglish(init.text)) report(node, `attr:${name}`, init.text);
        } else if (ts.isJsxExpression(init) && init.expression) {
          checkRenderedExpression(init.expression, `attr:${name}`, node);
        }
      }
    } else if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      USER_FACING_PROPS.has(node.name.text) &&
      (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer)) &&
      isInsideJsx(node)
    ) {
      // Lowercase identifiers ('saved', 'needs_review') are enum values, not prose.
      const value = node.initializer.text;
      if (!/^[a-z][a-z0-9_]*$/.test(value) && isUserVisibleEnglish(value)) {
        report(node, `prop:${node.name.text}`, value);
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const isToast =
        (ts.isIdentifier(callee) && callee.text === 'toast') ||
        (ts.isPropertyAccessExpression(callee) &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === 'toast' &&
          TOAST_METHODS.has(callee.name.text));
      if (isToast && node.arguments[0]) {
        checkRenderedExpression(node.arguments[0], 'toast', node);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

describe('Hardcoded English Guard', () => {
  const srcDir = path.resolve(__dirname, '../../');
  const files = getAllTsxFiles(srcDir);

  it('discovers the UI source files', () => {
    expect(files.length).toBeGreaterThan(15);
  });

  it('flags English JSX text, attributes and toasts (self-test)', () => {
    const sample = `
      const A = () => (
        <div title="Open settings" aria-label={t('x')}>
          Ready to send
          {cond ? 'Sent' : t('y')}
          {\`\${n} applications\`}
          <span>Kaarjoo</span>
          <span>{formatNumber(n)} · {t('z')}</span>
          <Tabs items={[{ id: 'a', label: 'For you' }, { id: 'b', label: t('w') }]} />
        </div>
      );
      const fixture = { title: 'Senior Engineer' };
      toast.success('Saved!');
    `;
    const kinds = scanSource('sample.tsx', sample).map((v) => `${v.kind}:${v.text}`);
    expect(kinds).toEqual([
      'attr:title:Open settings',
      'jsx-text:Ready to send',
      'jsx-expression:Sent',
      'jsx-expression:applications',
      'prop:label:For you',
      'toast:Saved!',
    ]);
  });

  it('ensures no user-visible English literals in apps/desktop/src JSX', () => {
    const violations: Violation[] = [];
    for (const file of files) {
      const rel = path.relative(srcDir, file).replace(/\\/g, '/');
      for (const v of scanSource(file, fs.readFileSync(file, 'utf-8'))) {
        violations.push({ file: rel, ...v });
      }
    }
    if (violations.length > 0) {
      console.error(
        'Hardcoded English found; move it to src/i18n/{en,fa}.json and use t():\n' +
          violations.map((v) => `  ${v.file}:${v.line} [${v.kind}] ${v.text}`).join('\n')
      );
    }
    expect(violations).toEqual([]);
  });
});

/** Collect static `t('a.b')` / `i18n.t('a.b')` keys from a source file. */
function collectStaticKeys(fileName: string, source: string): Array<{ key: string; line: number }> {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const keys: Array<{ key: string; line: number }> = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.arguments[0]) {
      const callee = node.expression;
      const isT =
        (ts.isIdentifier(callee) && callee.text === 't') ||
        (ts.isPropertyAccessExpression(callee) && callee.name.text === 't');
      const arg = node.arguments[0];
      if (isT && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        keys.push({ key: arg.text, line: line + 1 });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return keys;
}

function hasKey(dict: Record<string, unknown>, key: string): boolean {
  const lookup = (k: string) =>
    k.split('.').reduce<unknown>((o, part) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[part] : undefined), dict);
  // i18next plural forms: t('x', { count }) resolves x_one / x_other.
  return typeof lookup(key) === 'string' || typeof lookup(`${key}_other`) === 'string';
}

describe('Translation Key Guard', () => {
  it('every static t() key exists in en.json (and therefore fa.json via the parity test)', () => {
    const srcDir = path.resolve(__dirname, '../../');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!['i18n', '__tests__', 'node_modules'].includes(entry.name)) walk(full);
        } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') && !entry.name.includes('.test.')) {
          files.push(full);
        }
      }
    };
    walk(srcDir);

    const missing: string[] = [];
    for (const file of files) {
      for (const { key, line } of collectStaticKeys(file, fs.readFileSync(file, 'utf-8'))) {
        if (!hasKey(en as Record<string, unknown>, key)) {
          missing.push(`${path.relative(srcDir, file).replace(/\\/g, '/')}:${line} ${key}`);
        }
      }
    }
    if (missing.length > 0) console.error('t() keys missing from en.json:\n  ' + missing.join('\n  '));
    expect(missing).toEqual([]);
  });
});
