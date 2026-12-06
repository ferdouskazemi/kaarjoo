import type { Page } from 'playwright-core';
import type { FormField, FormFieldOption, FormFieldType } from '@kaarjoo/shared';

/** What the in-page collector returns for one question on the form. */
export interface RawFormQuestion {
  id: string;
  name: string;
  label: string;
  type: string;
  selector: string;
  required: boolean;
  placeholder?: string;
  options?: FormFieldOption[];
  section?: string;
}

const KNOWN_TYPES = new Set<FormFieldType>(['text', 'textarea', 'email', 'tel', 'url', 'select', 'radio', 'checkbox', 'file', 'date', 'number', 'combobox']);

export function toFormFieldType(type: string): FormFieldType {
  return KNOWN_TYPES.has(type as FormFieldType) ? (type as FormFieldType) : 'text';
}

/**
 * Runs inside the page (serialized by Playwright, so it must not reference anything outside
 * itself). Returns one entry per question a person would answer:
 *
 * - radio buttons that share a name (or a fieldset) become ONE question whose options are the
 *   individual buttons; the same for checkbox groups and Ashby's Yes/No button pairs;
 * - custom dropdowns (role="combobox", e.g. Greenhouse's react-select) are reported as
 *   "combobox"; the hidden "required" copies such widgets keep for validation are skipped;
 * - every selector is valid CSS even for ids that start with a digit (Ashby uses UUIDs), using
 *   [id="…"] / [name="…"] attribute selectors or a data-kaarjoo-field tag.
 */
export function collectFormQuestionsInPage(): RawFormQuestion[] {
  const w = window as unknown as { __kaarjooFieldSeq?: number };
  const cssq = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const textOf = (el: Element | null | undefined) => (el ? (el as HTMLElement).innerText || el.textContent || '' : '');
  const clean = (t: string) =>
    t
      .replace(/\s+/g, ' ')
      .replace(/[*✱]/g, '')
      .replace(/\((required|optional)\)/gi, '')
      .trim();
  const labelsFor = (id: string | null) => (id ? (Array.from(document.querySelectorAll('label')) as HTMLLabelElement[]).filter((l) => l.htmlFor === id) : []);
  const isShown = (el: Element | null): boolean => {
    if (!el || !(el as HTMLElement).isConnected) return false;
    const s = getComputedStyle(el as HTMLElement);
    if (s.display === 'none' || s.visibility === 'hidden') return false;
    const r = (el as HTMLElement).getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const hasRequiredMark = (el: Element | null): boolean => {
    if (!el) return false;
    if (/[*✱]/.test(el.textContent || '')) return true;
    if (/required/i.test(typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className : '')) return true;
    for (const pseudo of ['::after', '::before']) {
      const content = getComputedStyle(el as HTMLElement, pseudo).content || '';
      if (content.includes('*')) return true;
    }
    return false;
  };
  const ensureKey = (el: Element): string => {
    let key = el.getAttribute('data-kaarjoo-field');
    if (!key) {
      w.__kaarjooFieldSeq = (w.__kaarjooFieldSeq ?? 0) + 1;
      key = `k${w.__kaarjooFieldSeq}`;
      el.setAttribute('data-kaarjoo-field', key);
    }
    return key;
  };
  const stableSelector = (el: Element): string => {
    const key = ensureKey(el);
    const id = el.getAttribute('id');
    if (id && document.querySelectorAll(`[id="${cssq(id)}"]`).length === 1) return `[id="${cssq(id)}"]`;
    const name = el.getAttribute('name');
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (name && type !== 'radio' && type !== 'checkbox' && document.querySelectorAll(`${tag}[name="${cssq(name)}"]`).length === 1) {
      return `${tag}[name="${cssq(name)}"]`;
    }
    return `[data-kaarjoo-field="${key}"]`;
  };
  const QUESTION_BOX =
    '.ashby-application-form-field-entry, [data-field-path], .field-wrapper, .application-question, .application-field, .field, .form-group, fieldset, [role="radiogroup"], [role="group"], .question, [class*="question"], [class*="Question"], li';
  const firstLabelIn = (box: Element, exclude: (el: Element) => boolean): Element | null => {
    const candidates = box.querySelectorAll('legend, label, [class*="label"], [class*="Label"], [class*="title"], h3, h4, p');
    for (const c of Array.from(candidates)) {
      if (exclude(c)) continue;
      if (clean(textOf(c)).length > 0) return c;
    }
    return null;
  };
  const sectionOf = (el: Element): string | undefined => {
    let node: Element | null = el.parentElement;
    for (let depth = 0; node && depth < 10; depth++, node = node.parentElement) {
      const heading = Array.from(node.children).find((c) => /^(H1|H2|H3|LEGEND)$/.test(c.tagName) && !c.contains(el));
      if (heading) {
        const t = clean(textOf(heading));
        if (t && t.length < 80) return t;
      }
    }
    return undefined;
  };
  const labelOf = (el: Element): { text: string; labelEl: Element | null } => {
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const parts = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .filter(Boolean) as Element[];
      const t = clean(parts.map((p) => textOf(p)).join(' '));
      if (t) return { text: t, labelEl: parts[0] };
    }
    const forLabel = labelsFor(el.getAttribute('id'))[0];
    if (forLabel && clean(textOf(forLabel))) return { text: clean(textOf(forLabel)), labelEl: forLabel };
    const wrapping = el.closest('label');
    if (wrapping && clean(textOf(wrapping))) return { text: clean(textOf(wrapping)), labelEl: wrapping };
    const aria = el.getAttribute('aria-label');
    if (aria && clean(aria)) return { text: clean(aria), labelEl: null };
    // The nearest wrapper may hold only the input (Lever's .application-field); the question text
    // is then one or two wrappers further up (.application-question).
    let box = el.closest(QUESTION_BOX);
    for (let depth = 0; box && depth < 3; depth++) {
      const found = firstLabelIn(box, (c) => c.contains(el));
      if (found) return { text: clean(textOf(found)), labelEl: found };
      box = box.parentElement ? box.parentElement.closest(QUESTION_BOX) : null;
    }
    const prev = el.previousElementSibling;
    if (prev && /^(LABEL|SPAN|P)$/.test(prev.tagName) && clean(textOf(prev))) return { text: clean(textOf(prev)), labelEl: prev };
    return { text: '', labelEl: null };
  };
  const commonAncestor = (els: Element[]): Element | null => {
    let node: Element | null = els[0]?.parentElement ?? null;
    while (node && !els.every((e) => node!.contains(e))) node = node.parentElement;
    return node;
  };
  /** The question text of a group of options (radio buttons, checkboxes, Yes/No buttons). */
  const groupLabel = (members: Element[], optionLabelEls: Set<Element>): { text: string; labelEl: Element | null } => {
    const memberIds = new Set(members.map((m) => m.getAttribute('id')).filter(Boolean) as string[]);
    const isOptionLabel = (c: Element) =>
      optionLabelEls.has(c) || members.some((m) => c.contains(m)) || (c.tagName === 'LABEL' && memberIds.has((c as HTMLLabelElement).htmlFor));
    const fieldset = members[0].closest('fieldset');
    if (fieldset && members.every((m) => fieldset.contains(m))) {
      const legend = fieldset.querySelector('legend');
      if (legend && clean(textOf(legend))) return { text: clean(textOf(legend)), labelEl: legend };
    }
    const group = members[0].closest('[role="radiogroup"], [role="group"]');
    if (group && group.getAttribute('aria-labelledby')) {
      const lab = document.getElementById(group.getAttribute('aria-labelledby')!.split(/\s+/)[0]);
      if (lab && clean(textOf(lab))) return { text: clean(textOf(lab)), labelEl: lab };
    }
    let node = commonAncestor(members);
    for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
      const found = firstLabelIn(node, isOptionLabel);
      if (found) return { text: clean(textOf(found)), labelEl: found };
    }
    return { text: '', labelEl: null };
  };
  const optionLabelOf = (input: Element): { text: string; labelEl: Element | null } => {
    const forLabel = labelsFor(input.getAttribute('id'))[0];
    if (forLabel && clean(textOf(forLabel))) return { text: clean(textOf(forLabel)), labelEl: forLabel };
    const wrapping = input.closest('label');
    if (wrapping && clean(textOf(wrapping))) return { text: clean(textOf(wrapping)), labelEl: wrapping };
    const aria = input.getAttribute('aria-label');
    if (aria) return { text: clean(aria), labelEl: null };
    const next = input.nextElementSibling;
    if (next && clean(textOf(next))) return { text: clean(textOf(next)), labelEl: next };
    return { text: clean((input as HTMLInputElement).value || ''), labelEl: null };
  };
  const isMirrorInput = (el: HTMLElement): boolean => {
    if (el.closest('[aria-hidden="true"]')) return true;
    if (/requiredInput/i.test(el.className || '')) return true;
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (el.tabIndex === -1 && type !== 'file' && type !== 'radio' && type !== 'checkbox' && el.getAttribute('role') !== 'combobox') {
      const s = getComputedStyle(el);
      if (s.opacity === '0' || el.getBoundingClientRect().width <= 2) return true;
    }
    return false;
  };

  const out: RawFormQuestion[] = [];
  const handled = new Set<Element>();

  // 1. Yes/No button pairs (Ashby): <button data-option="yes">Yes</button><button data-option="no">No</button>
  const buttonGroups = new Map<Element, HTMLElement[]>();
  for (const btn of Array.from(document.querySelectorAll<HTMLElement>('button[data-option]'))) {
    if (!btn.parentElement) continue;
    const list = buttonGroups.get(btn.parentElement) ?? [];
    list.push(btn);
    buttonGroups.set(btn.parentElement, list);
  }
  for (const [parent, buttons] of buttonGroups) {
    if (buttons.length < 2 || !isShown(parent)) continue;
    const hiddenInputs = Array.from(parent.querySelectorAll('input'));
    hiddenInputs.forEach((i) => handled.add(i));
    const { text, labelEl } = groupLabel(buttons, new Set());
    const entry = parent.closest('[data-field-path]');
    const options = buttons.map((b) => ({
      label: clean(textOf(b)),
      value: b.getAttribute('data-option') || clean(textOf(b)),
      selector: entry
        ? `[data-field-path="${cssq(entry.getAttribute('data-field-path')!)}"] button[data-option="${cssq(b.getAttribute('data-option') || '')}"]`
        : `[data-kaarjoo-field="${ensureKey(b)}"]`,
    }));
    const anchor = buttons[0];
    const name = hiddenInputs[0]?.getAttribute('name') || entry?.getAttribute('data-field-path') || ensureKey(anchor);
    out.push({
      id: name,
      name,
      label: text || name,
      type: 'radio',
      selector: options[0].selector,
      required: hasRequiredMark(labelEl) || hiddenInputs.some((i) => i.required),
      options,
      section: sectionOf(anchor),
    });
  }

  // 2. Radio and checkbox groups
  const groups = new Map<string, HTMLInputElement[]>();
  for (const input of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="radio"], input[type="checkbox"]'))) {
    if (handled.has(input) || input.closest('[aria-hidden="true"]')) continue;
    const container = input.closest('fieldset, [role="radiogroup"], [role="group"]');
    const containerKey = container ? ensureKey(container) : '';
    // "Select all that apply" lists often give each checkbox its own name (the option text), so
    // checkboxes group by their fieldset; radios group by name (within their fieldset).
    const multiInContainer = container ? container.querySelectorAll(`input[type="${input.type}"]`).length > 1 : false;
    const key =
      input.type === 'checkbox' && multiInContainer
        ? `checkbox:${containerKey}`
        : `${input.type}:${input.name || containerKey || ensureKey(input)}|${input.name ? containerKey : ''}`;
    const list = groups.get(key) ?? [];
    list.push(input);
    groups.set(key, list);
  }
  for (const [key, inputs] of groups) {
    const type = key.startsWith('radio') ? 'radio' : 'checkbox';
    inputs.forEach((i) => handled.add(i));
    const visible = inputs.filter((i) => isShown(i) || isShown(optionLabelOf(i).labelEl));
    if (visible.length === 0) continue;
    inputs.splice(0, inputs.length, ...visible);
    if (type === 'checkbox' && inputs.length === 1) {
      const single = inputs[0];
      const { text, labelEl } = labelOf(single);
      const box = single.closest(QUESTION_BOX);
      const question = box ? firstLabelIn(box, (c) => c === labelEl || c.contains(single)) : null;
      out.push({
        id: single.id || single.name || ensureKey(single),
        name: single.name || single.id || ensureKey(single),
        label: text || clean(textOf(question)) || single.name,
        type: 'checkbox',
        selector: stableSelector(single),
        required: single.required || single.getAttribute('aria-required') === 'true' || hasRequiredMark(labelEl) || hasRequiredMark(question),
        section: sectionOf(single),
      });
      continue;
    }
    const optionLabelEls = new Set<Element>();
    const options = inputs.map((i) => {
      const { text, labelEl } = optionLabelOf(i);
      if (labelEl) optionLabelEls.add(labelEl);
      return { label: text, value: i.value && i.value !== 'on' ? i.value : text, selector: stableSelector(i) };
    });
    const { text, labelEl } = groupLabel(inputs, optionLabelEls);
    const name = inputs[0].name || ensureKey(inputs[0]);
    out.push({
      id: name,
      name,
      label: text || name,
      type,
      selector: options[0].selector,
      required:
        inputs.some((i) => i.required || i.getAttribute('aria-required') === 'true') ||
        hasRequiredMark(labelEl) ||
        inputs[0].closest('[aria-required="true"]') !== null,
      options,
      section: sectionOf(inputs[0]),
    });
  }

  // 3. Everything else: text-like inputs, textareas, native selects, custom comboboxes, file uploads
  const controls = Array.from(
    document.querySelectorAll<HTMLElement>(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="radio"]):not([type="checkbox"]), textarea, select, [role="combobox"]:not(input)'
    )
  );
  for (const el of controls) {
    if (handled.has(el) || isMirrorInput(el)) continue;
    const tag = el.tagName.toLowerCase();
    const inputType = (el.getAttribute('type') || '').toLowerCase();
    const isFile = inputType === 'file';
    if (!isFile && !isShown(el)) continue;
    // Ashby's "Autofill from resume" uploader is not a question; using it would make the site
    // re-fill (and reset) the form from its own résumé parser.
    if (isFile && el.closest('[class*="autofill"], [class*="Autofill"]')) continue;
    const isCombobox = el.getAttribute('role') === 'combobox' && tag !== 'select';
    let type = tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select' : isCombobox ? 'combobox' : inputType || 'text';
    if (isCombobox && el.closest('[class*="phone"], [class*="Phone"], .iti')) type = 'combobox';
    const { text, labelEl } = labelOf(el);
    const placeholder = el.getAttribute('placeholder') || '';
    let options: FormFieldOption[] | undefined;
    if (tag === 'select') {
      options = Array.from((el as HTMLSelectElement).options).map((o) => ({ label: clean(o.textContent || o.value), value: o.value }));
    } else if (isCombobox) {
      const listId = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
      const list = listId ? document.getElementById(listId) : null;
      const opts = list
        ? Array.from(list.querySelectorAll('[role="option"]'))
            .map((o) => clean(textOf(o)))
            .filter(Boolean)
        : [];
      if (opts.length) options = opts.map((label) => ({ label, value: label }));
    }
    const key = ensureKey(el);
    out.push({
      id: el.getAttribute('id') || el.getAttribute('name') || `field_${key}`,
      name: el.getAttribute('name') || el.getAttribute('id') || `field_${key}`,
      label: text || placeholder || el.getAttribute('name') || '',
      type,
      selector: stableSelector(el),
      required: (el as HTMLInputElement).required === true || el.getAttribute('aria-required') === 'true' || hasRequiredMark(labelEl),
      placeholder,
      options,
      section: sectionOf(el),
    });
  }
  return out;
}

/**
 * Some build tools (tsx/esbuild with keepNames) wrap named inner functions in a `__name(...)`
 * helper. Functions serialized into the page by Playwright then fail with "__name is not
 * defined", so the page gets a no-op stand-in before such a function runs.
 */
export async function ensurePageNameShim(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      const g = globalThis as unknown as { __name?: unknown };
      if (typeof g.__name !== 'function') g.__name = (target: unknown) => target;
    })
    .catch(() => {});
}

/** Detects every question on a live page, grouped as a person would see them. */
export async function detectQuestionsFromPage(page: Page, identify: (field: FormField) => string | undefined): Promise<FormField[]> {
  await ensurePageNameShim(page);
  const raw = await page.evaluate(collectFormQuestionsInPage);
  return raw.map((q) => {
    const field: FormField = {
      id: q.id,
      name: q.name,
      label: q.label,
      type: toFormFieldType(q.type),
      selector: q.selector,
      required: q.required,
      placeholder: q.placeholder,
      options: q.options,
      section: q.section,
    };
    field.canonicalField = identify(field);
    return field;
  });
}

/**
 * The options currently offered by an open dropdown, read from ITS OWN list: the listbox named
 * by aria-controls / aria-owns, else the dropdown's container. Other option lists on the page
 * (e.g. the 244-country list of a phone-number picker) are never mixed in. `index` is the
 * option's position in `scope`, for clicking it.
 */
export async function openComboboxOptions(page: Page, selector: string): Promise<{ scope: string; options: Array<{ index: number; label: string }> }> {
  return page.evaluate((sel) => {
    const input = document.querySelector(sel);
    if (!input) return { scope: '', options: [] };
    const cssq = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const listId = input.getAttribute('aria-controls') || input.getAttribute('aria-owns');
    let scope = '';
    let root: Element | null = listId ? document.getElementById(listId) : null;
    if (root) scope = `[id="${cssq(listId!)}"]`;
    if (!root) {
      let node: Element | null = input.parentElement;
      for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
        if (node.querySelector('[role="option"]')) {
          root = node;
          break;
        }
      }
      if (root) {
        if (!root.getAttribute('data-kaarjoo-listscope')) root.setAttribute('data-kaarjoo-listscope', String(Date.now()));
        scope = `[data-kaarjoo-listscope="${root.getAttribute('data-kaarjoo-listscope')}"]`;
      }
    }
    if (!root) return { scope: '', options: [] };
    const options = Array.from(root.querySelectorAll('[role="option"]'))
      .map((o, index) => {
        const r = (o as HTMLElement).getBoundingClientRect();
        return { index, label: ((o as HTMLElement).innerText || o.textContent || '').replace(/\s+/g, ' ').trim(), shown: r.width > 0 && r.height > 0 };
      })
      .filter((o) => o.shown && o.label)
      .map(({ index, label }) => ({ index, label }));
    return { scope, options };
  }, selector);
}

/** Closes an open dropdown without choosing anything. */
export async function closeCombobox(page: Page, selector: string): Promise<void> {
  await page.keyboard.press('Escape').catch(() => {});
  await page
    .locator(selector)
    .first()
    .evaluate((el) => (el as HTMLElement).blur())
    .catch(() => {});
}

/**
 * Opens each custom dropdown briefly to read its options (nothing is selected), so answers can
 * be matched to one of them before filling. Not used by the live-edit watchers.
 */
export async function readComboboxOptions(page: Page, fields: FormField[]): Promise<void> {
  for (const field of fields) {
    if (field.type !== 'combobox' || (field.options && field.options.length > 0)) continue;
    try {
      await page.locator(field.selector).first().click({ timeout: 2000 });
      await page.waitForTimeout(250);
      const { options } = await openComboboxOptions(page, field.selector);
      await closeCombobox(page, field.selector);
      if (options.length > 0 && options.length <= 300) field.options = options.map((o) => ({ label: o.label, value: o.label }));
    } catch {
      // Not openable (async search box such as "School"); it is filled by typing instead.
    }
  }
}
