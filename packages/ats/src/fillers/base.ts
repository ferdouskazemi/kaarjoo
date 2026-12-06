import { Page } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import {
  AtsType,
  FormField,
  FilledFieldValue,
  ReviewChecklistItem,
} from '@kaarjoo/shared';
import { FormFillerContext, FillResult, SubmitFormResult } from '../types.js';
import { detectCaptchaInPage, detectLoginWall, detectFieldsFromPage } from '../detector.js';
import { mapFields, type MappedFieldInfo } from '../mapper.js';
import { matchOption } from '../matcher.js';
import { readComboboxOptions, openComboboxOptions, closeCombobox } from '../formQuestions.js';
import { assistUnansweredQuestions } from '../assistant.js';

export interface BaseFillerOptions {
  atsType: AtsType;
  name: string;
  submitButtonSelectors: string[];
  confirmationSelectors: string[];
  confirmationTexts: string[];
}

export abstract class BaseAtsFiller {
  readonly atsType: AtsType;
  readonly name: string;
  readonly submitButtonSelectors: string[];
  readonly confirmationSelectors: string[];
  readonly confirmationTexts: string[];
  /** File name uploaded per selector, to recognise it when the form replaces the input. */
  protected lastUploadedFiles = new Map<string, string>();

  constructor(options: BaseFillerOptions) {
    this.atsType = options.atsType;
    this.name = options.name;
    this.submitButtonSelectors = options.submitButtonSelectors;
    this.confirmationSelectors = options.confirmationSelectors;
    this.confirmationTexts = options.confirmationTexts;
  }

  abstract canHandle(url: string, html?: string): boolean;

  async detectFields(page: Page): Promise<FormField[]> {
    return detectFieldsFromPage(page);
  }

  /**
   * Core form filling routine adhering strictly to Review Mode by default:
   * 1. Check for CAPTCHA / bot challenge -> STOP immediately if detected!
   * 2. Check for login wall -> STOP immediately if detected!
   * 3. Detect interactive form fields
   * 4. Map candidate profile and answers to fields
   * 5. Fill input fields, select dropdowns, and attach files
   * 6. Capture full-page screenshot before submit
   * 7. If mode is Review (default): Pause and return status 'needs_review'
   * 8. If mode is Auto and all required fields are satisfied: Submit form and confirm.
   */
  async fillForm(page: Page, context: FormFillerContext): Promise<FillResult> {
    // 1. CAPTCHA Check (Strict Rule: NEVER bypass captchas)
    const captcha = await detectCaptchaInPage(page);
    if (captcha.detected) {
      const screenshot = await this.captureScreenshot(page);
      return {
        success: false,
        status: 'needs_user',
        stopReason: 'captcha_detected',
        stopMessage: 'Anti-bot challenge or CAPTCHA detected. User interaction required in browser.',
        filledFields: [],
        reviewChecklist: [],
        screenshotBeforeSubmit: screenshot,
        missingRequiredFields: [],
      };
    }

    // 2. Login Wall Check
    const loginWall = await detectLoginWall(page);
    if (loginWall.detected) {
      const screenshot = await this.captureScreenshot(page);
      return {
        success: false,
        status: 'needs_user',
        stopReason: 'login_wall',
        stopMessage: `Login required: ${loginWall.reason}. Please sign in via the browser.`,
        filledFields: [],
        reviewChecklist: [],
        screenshotBeforeSubmit: screenshot,
        missingRequiredFields: [],
      };
    }

    // 3. Detect Fields
    const fields = await this.detectFields(page);
    if (fields.length === 0) {
      const screenshot = await this.captureScreenshot(page);
      return {
        success: false,
        status: 'needs_user',
        stopReason: 'unrecognized_page',
        stopMessage: 'No interactive form fields found on application page.',
        filledFields: [],
        reviewChecklist: [],
        screenshotBeforeSubmit: screenshot,
        missingRequiredFields: [],
      };
    }

    // 4. Map Candidate Profile & Answers (dropdown options are read first so answers can be
    //    matched to one of them)
    await page.evaluate(() => {
      (window as any).__kaarjooFilling = true;
    }).catch(() => {});
    await readComboboxOptions(page, fields);
    const { mappedValues, filledFields } = mapFields(fields, context);
    // 4b. Optional local AI for required questions the rules left open (saved answers worded
    //     differently, options phrased differently, drafts for open questions as suggestions).
    const assisted = await assistUnansweredQuestions(fields, mappedValues, context);
    for (const [selector, mapping] of assisted.added) mappedValues.set(selector, mapping);
    const fillErrors = new Map<string, string>();
    const failedSelectors = new Set<string>();

    // 5. Fill Interactive Elements on Page (guarding live-edit watchers)
    await page.evaluate(() => {
      (window as any).__kaarjooFilling = true;
    }).catch(() => {});

    try {
      for (const field of fields) {
        const mapping = mappedValues.get(field.selector);
        if (!mapping) continue;

        try {
          await this.fillOneField(page, field, mapping);
        } catch (err: any) {
          const msg = err?.message || String(err);
          fillErrors.set(field.selector, msg);
          failedSelectors.add(field.selector);
        }
      }
    } finally {
      await page.evaluate(() => {
        (window as any).__kaarjooFilling = false;
      }).catch(() => {});
    }

    // Never report a field as filled if fill threw
    const verifiedFilledFields: FilledFieldValue[] = [];
    const selectorByFieldId = new Map(fields.map((f) => [f.id, f.selector]));
    for (const ff of filledFields) {
      const sel = selectorByFieldId.get(ff.fieldId);
      if (!sel || !failedSelectors.has(sel)) {
        verifiedFilledFields.push(ff);
      }
    }

    // 5b. Read back every detected field's actual DOM value
    const { reviewChecklist, missingRequiredFields } = await this.readBackChecklist(
      page,
      fields,
      mappedValues,
      fillErrors,
      context.userEditedSelectors,
      assisted.suggestions
    );

    // 6. Capture High-Resolution Screenshot
    const screenshot = await this.captureScreenshot(page);

    // 7. Review Mode Decision (Default)
    const isAutoMode = context.mode === 'auto';
    const canAutoSubmit =
      isAutoMode &&
      missingRequiredFields.length === 0 &&
      fillErrors.size === 0 &&
      verifiedFilledFields.every((f) => f.confidence >= (context.autoSubmitMinConfidence ?? 0.9));

    if (!canAutoSubmit) {
      return {
        success: true,
        status: 'needs_review',
        stopReason: missingRequiredFields.length > 0 ? 'unknown_required_field' : 'none',
        stopMessage: missingRequiredFields.length > 0
          ? `Please provide answers for required fields: ${missingRequiredFields.join(', ')}`
          : undefined,
        filledFields: verifiedFilledFields,
        reviewChecklist,
        screenshotBeforeSubmit: screenshot,
        missingRequiredFields,
        mappedValues,
        suggestions: assisted.suggestions,
      };
    }

    // 8. Auto-Submit Mode (Opt-in only)
    const submitResult = await this.submitForm(page);
    return {
      success: submitResult.success,
      status: submitResult.success ? 'submitted' : 'failed',
      stopReason: submitResult.success ? 'none' : 'unrecognized_page',
      stopMessage: submitResult.success ? undefined : 'Form submission button clicked but confirmation could not be verified.',
      filledFields: verifiedFilledFields,
      reviewChecklist,
      screenshotBeforeSubmit: screenshot,
      screenshotConfirmation: submitResult.screenshotConfirmation,
      submissionConfirmationText: submitResult.confirmationText,
      missingRequiredFields,
    };
  }

  /**
   * Fills one question on the page. Radio groups and Yes/No buttons click the chosen option
   * itself; custom dropdowns are opened, filtered by typing and an option that matches the
   * answer is clicked (none matching: nothing is chosen and an error is raised); a single
   * checkbox is ticked only for a yes/true answer.
   */
  async fillOneField(page: Page, field: FormField, mapping: MappedFieldInfo): Promise<void> {
    const target = page.locator(field.selector).first();

    if (field.type === 'file') {
      const filePath = String(mapping.value);
      if (!filePath || !fs.existsSync(filePath)) throw new Error(`Resume file not found: ${filePath}`);
      // The employer sees the uploaded file's name: use "Jane Doe - Resume.pdf", not the stored name.
      const uploadPath = mapping.uploadName ? copyForUpload(filePath, mapping.uploadName) : filePath;
      await target.setInputFiles(uploadPath);
      this.lastUploadedFiles.set(field.selector, path.basename(uploadPath));
      return;
    }

    if (field.type === 'select') {
      if (mapping.option) await page.selectOption(field.selector, mapping.option.value);
      else await page.selectOption(field.selector, { label: String(mapping.value) });
      return;
    }

    if ((field.type === 'radio' || field.type === 'checkbox') && field.options && field.options.length > 0) {
      const option = mapping.option ?? matchOption(field.options, String(mapping.value), Boolean(mapping.eeo));
      if (!option?.selector) throw new Error(`No option of "${field.label}" matches "${String(mapping.value)}"`);
      const optionEl = page.locator(option.selector).first();
      const tag = await optionEl.evaluate((el) => el.tagName.toLowerCase());
      if (tag !== 'input') {
        await optionEl.click();
        return;
      }
      try {
        await optionEl.check({ force: true });
      } catch {
        // Styled checkboxes (Lever's multi-select) ignore a direct check: click the label instead.
        await optionEl.evaluate((el) => {
          const input = el as HTMLInputElement;
          const label = input.id ? document.querySelector(`label[for="${CSS.escape(input.id)}"]`) : input.closest('label');
          ((label as HTMLElement | null) ?? input).click();
        });
        if (!(await optionEl.isChecked())) throw new Error(`Could not tick "${option.label}" for "${field.label}"`);
      }
      return;
    }

    if (field.type === 'checkbox') {
      if (mapping.value === true) await target.check({ force: true });
      else await target.uncheck({ force: true });
      return;
    }

    if (field.type === 'combobox') {
      await this.chooseComboboxOption(page, field, mapping);
      return;
    }

    await target.fill(String(mapping.value));
  }

  /** Opens a custom dropdown, types to filter and clicks the option matching the answer. */
  private async chooseComboboxOption(page: Page, field: FormField, mapping: MappedFieldInfo): Promise<void> {
    const input = page.locator(field.selector).first();
    const wanted = mapping.option?.label ?? String(mapping.value);
    const candidates = [wanted, ...(mapping.alternatives ?? [])];
    try {
      await input.click({ timeout: 2500 });
    } catch {
      // Something (another menu) covers it: open it from the keyboard instead.
      await input.focus();
      await page.keyboard.press('ArrowDown').catch(() => {});
    }
    const isTextInput = await input.evaluate((el) => el.tagName === 'INPUT');
    // Typing filters long lists (schools, countries); yes/no lists are short enough to read directly.
    if (isTextInput && !mapping.eeo && (field.options?.length ?? 0) !== 2) await input.fill(mapping.searchText ?? wanted);

    for (let attempt = 0; attempt < 3; attempt++) {
      await page.waitForTimeout(attempt === 0 ? 300 : 700);
      // Only the options of THIS dropdown (a phone-number country list elsewhere on the page has
      // role="option" items too).
      const { scope, options: visible } = await openComboboxOptions(page, field.selector);
      if (!scope) continue;
      const options = visible.map((o) => ({ label: o.label, value: String(o.index) }));
      let pick: { label: string; value: string } | null = null;
      for (const c of candidates) pick = pick ?? matchOption(options, c, Boolean(mapping.eeo));
      if (pick) {
        await page.locator(`${scope} [role="option"]`).nth(Number(pick.value)).click();
        await page.waitForTimeout(150);
        // What the form now shows is the option picked ("Austin, Texas, United States").
        mapping.option = { label: pick.label, value: pick.label };
        return;
      }
    }
    await closeCombobox(page, field.selector);
    if (isTextInput) await input.fill('').catch(() => {});
    throw new Error(`No option of "${field.label}" matches "${wanted}"`);
  }

  /** Reads what a question currently holds on the page (chosen option label, text, file names). */
  async readFieldValue(page: Page, field: FormField): Promise<{ value: string; selectValue?: string }> {
    if ((field.type === 'radio' || field.type === 'checkbox') && field.options && field.options.length > 0) {
      const chosen: string[] = [];
      for (const option of field.options) {
        if (!option.selector) continue;
        const el = page.locator(option.selector).first();
        if ((await el.count()) === 0) continue;
        const on = await el.evaluate((node) => {
          if (node.tagName === 'INPUT') return (node as HTMLInputElement).checked;
          return node.getAttribute('aria-pressed') === 'true' || node.getAttribute('aria-checked') === 'true' || node.getAttribute('data-state') === 'on';
        });
        if (on) chosen.push(option.label);
      }
      return { value: chosen.join(', ') };
    }

    const el = await page.$(field.selector);
    if (!el && field.type === 'file') {
      // Some forms (Greenhouse) replace the file input with the uploaded file's name.
      return { value: await this.uploadedFileNameOnPage(page, field) };
    }
    if (!el) throw new Error(`Element not found for selector: ${field.selector}`);
    if (field.type === 'file') {
      return { value: await el.evaluate((input: HTMLInputElement) => Array.from(input.files || []).map((f) => f.name).join(', ')) };
    }
    if (field.type === 'checkbox' || field.type === 'radio') {
      return { value: (await el.isChecked()) ? 'true' : 'false' };
    }
    if (field.type === 'select') {
      const sel = await el.evaluate((node: HTMLSelectElement) => {
        const opt = node.options[node.selectedIndex];
        return { value: node.value || '', label: opt ? opt.text.trim() : '' };
      });
      return { value: sel.label || sel.value, selectValue: sel.value };
    }
    if (field.type === 'combobox') {
      const shown = await el.evaluate((node) => {
        // react-select keeps the chosen value in a sibling of the input's wrapper: walk up until
        // it is found, but never into a neighbouring question (an ancestor with another combobox).
        let scope: Element | null = node.parentElement;
        for (let depth = 0; scope && depth < 6; depth++, scope = scope.parentElement) {
          const others = Array.from(scope.querySelectorAll('[role="combobox"]')).filter((c) => c !== node);
          if (others.length > 0) break;
          const single = scope.querySelector('[class*="single-value"], [class*="singleValue"], [class*="SingleValue"]');
          if (single && (single.textContent || '').trim()) return (single.textContent || '').trim();
          const multi = Array.from(scope.querySelectorAll('[class*="multi-value__label"], [class*="multiValue__label"]')).map((m) => (m.textContent || '').trim());
          if (multi.length) return multi.join(', ');
        }
        return (node as HTMLInputElement).value ?? '';
      });
      return { value: String(shown || '') };
    }
    return { value: await el.inputValue() };
  }

  /**
   * When the file input is gone after an upload, the file's name shown in its place. Greenhouse
   * uploads the file first and shows the name only when done, so this waits up to 10 s
   * (2026-12-01: a résumé read back right after attaching was reported as failed).
   */
  private async uploadedFileNameOnPage(page: Page, field: FormField, waitMs = 10_000): Promise<string> {
    const names = [path.basename(field.placeholder || ''), ...(this.lastUploadedFiles.get(field.selector) ? [this.lastUploadedFiles.get(field.selector)!] : [])].filter(Boolean);
    const deadline = Date.now() + (names.length ? waitMs : 0);
    for (;;) {
      const text = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
      const found = names.find((n) => text.includes(n));
      if (found) return found;
      if (Date.now() >= deadline) break;
      await page.waitForTimeout(500);
    }
    throw new Error(`The uploaded file did not appear on the form (looked for ${names.join(', ') || field.selector})`);
  }

  /**
   * Reads every detected field's actual DOM value and builds `reviewChecklist`.
   */
  async readBackChecklist(
    page: Page,
    fields: FormField[],
    mappedValues?: Map<string, MappedFieldInfo>,
    fillErrors?: Map<string, string>,
    userEditedSelectors?: Set<string>,
    suggestions?: Map<string, string>
  ): Promise<{ reviewChecklist: ReviewChecklistItem[]; missingRequiredFields: string[] }> {
    const reviewChecklist: ReviewChecklistItem[] = [];
    const missingRequiredFields: string[] = [];

    for (const field of fields) {
      const mapping = mappedValues?.get(field.selector);
      const fillErr = fillErrors?.get(field.selector);
      const isUserEdited = userEditedSelectors?.has(field.selector) ?? false;

      let actualValue = '';
      let actualSelectValue = '';
      let readErr: string | undefined;

      try {
        const read = await this.readFieldValue(page, field);
        actualValue = read.value;
        actualSelectValue = read.selectValue ?? '';
      } catch (err: any) {
        readErr = err?.message || String(err);
      }

      const category = mapping?.category ?? 'custom';
      const source = isUserEdited ? 'user' : (mapping?.source ?? 'unknown');
      const intendedDisplay = mapping
        ? mapping.option
          ? mapping.option.label
          : field.type === 'file'
          ? mapping.uploadName ?? path.basename(String(mapping.value))
          : String(mapping.value)
        : undefined;

      let status: ReviewChecklistItem['status'];
      let note: string | undefined;

      if (fillErr || readErr) {
        status = 'failed';
        note = fillErr || readErr;
        if (field.required) missingRequiredFields.push(field.label);
      } else if (isUserEdited) {
        if (field.required && isEmptyValue(field, actualValue)) {
          status = 'empty_required';
          missingRequiredFields.push(field.label);
          note = 'Required by employer';
        } else {
          status = 'user_edited';
        }
      } else if (!mapping) {
        if (field.required && isEmptyValue(field, actualValue)) {
          status = 'empty_required';
          missingRequiredFields.push(field.label);
          note = 'Required by employer';
        } else {
          status = 'unknown_field';
          note = 'Detected on form but not mapped';
        }
      } else if (isEmptyValue(field, actualValue) || (field.type === 'select' && actualSelectValue === '')) {
        status = field.required ? 'empty_required' : 'empty_optional';
        if (field.required) {
          missingRequiredFields.push(field.label);
          note = 'Required by employer';
        }
      } else {
        const expectedNorm = String(intendedDisplay ?? '').trim();
        const actualNorm = actualValue.trim();
        const matches =
          field.type === 'select'
            ? actualSelectValue === String(mapping.value) || actualNorm === expectedNorm
            : field.type === 'file'
            ? actualNorm.includes(expectedNorm)
            : field.type === 'checkbox' && !field.options?.length
            ? actualNorm === String(Boolean(mapping.value))
            : field.type === 'combobox' || field.type === 'tel'
            ? normalizeLoose(actualNorm).includes(normalizeLoose(expectedNorm)) || normalizeLoose(expectedNorm).includes(normalizeLoose(actualNorm))
            : actualNorm === expectedNorm;
        status = matches ? 'ok' : 'mismatch';
        if (status === 'mismatch') {
          note = `Expected "${expectedNorm}", DOM has "${actualNorm}"`;
        }
      }

      reviewChecklist.push({
        id: field.id,
        label: field.label,
        value: actualValue,
        status,
        category,
        selector: field.selector,
        intendedValue: intendedDisplay,
        source,
        error: fillErr || readErr,
        required: field.required,
        note: !mapping && field.canonicalField === 'consent' && status === 'empty_required' ? 'Tick this yourself' : note,
        fieldType: field.type,
        options: field.options,
        canonicalField: field.canonicalField,
        suggestion: status === 'empty_required' ? suggestions?.get(field.selector) : undefined,
      });
    }

    return { reviewChecklist, missingRequiredFields };
  }

  /**
   * Submits the form by clicking the confirmed submit button and verifying confirmation via DOM diff.
   */
  async submitForm(page: Page): Promise<SubmitFormResult> {
    const beforeText = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
    const beforeUrl = page.url();

    let submitClicked = false;
    for (const selector of this.submitButtonSelectors) {
      try {
        const btn = await page.$(selector);
        if (btn && (await btn.isVisible())) {
          await btn.click();
          submitClicked = true;
          break;
        }
      } catch {
        // try next selector
      }
    }

    if (!submitClicked) {
      return {
        success: false,
        status: 'failed',
        submitButtonNotFound: true,
      };
    }

    // Wait for navigation / network idle (max 20s)
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(250);

    const confirmed = await this.detectConfirmation(page, beforeText, beforeUrl);
    const confirmationScreenshot = await this.captureScreenshot(page);

    return {
      success: confirmed.success,
      status: confirmed.success ? 'verified' : 'unverified',
      confirmationText: confirmed.text,
      screenshotConfirmation: confirmationScreenshot,
    };
  }

  async detectConfirmation(
    page: Page,
    beforeText = '',
    beforeUrl = ''
  ): Promise<{ success: boolean; text?: string }> {
    // 1. Selector check
    for (const sel of this.confirmationSelectors) {
      try {
        const el = await page.$(sel);
        if (el && (await el.isVisible())) {
          const text = (await el.textContent())?.trim();
          return { success: true, text };
        }
      } catch {
        // continue
      }
    }

    // 2. Text phrases ONLY in content that appeared AFTER the click (DOM diff)
    try {
      const afterText = await page.evaluate(() => document.body?.innerText || '');
      const beforeLines = new Set(
        beforeText
          .split(/\r?\n/)
          .map((l) => l.trim().toLowerCase())
          .filter(Boolean)
      );
      const addedText = afterText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !beforeLines.has(l.toLowerCase()))
        .join('\n');

      for (const phrase of this.confirmationTexts) {
        if (addedText.toLowerCase().includes(phrase.toLowerCase())) {
          return { success: true, text: phrase };
        }
      }
    } catch {
      // ignore
    }

    // 3. URL pattern check (only if URL changed or matches confirmation route)
    const afterUrl = page.url();
    if (afterUrl !== beforeUrl && /thank|confirm|success/i.test(afterUrl)) {
      return { success: true, text: `URL navigated to ${afterUrl}` };
    }

    return { success: false };
  }

  /**
   * Error messages the form shows (a required field left empty, a file still uploading, "Please
   * complete the CAPTCHA"...), so the user is told why a submit did not go through.
   */
  async readFormErrors(page: Page): Promise<string[]> {
    try {
      return await page.evaluate(() => {
        const visible = (el: Element) => {
          const box = (el as HTMLElement).getBoundingClientRect();
          const style = getComputedStyle(el as HTMLElement);
          return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
        };
        const nodes = Array.from(
          document.querySelectorAll('[role="alert"], [aria-live="assertive"], .error, .errors, .field-error, .error-message, [class*="error" i], [id*="error" i]')
        );
        const texts: string[] = [];
        for (const el of nodes) {
          if (!visible(el)) continue;
          const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (t.length >= 3 && t.length <= 200 && !texts.includes(t) && !texts.some((x) => x.includes(t))) texts.push(t);
          if (texts.length >= 5) break;
        }
        return texts;
      });
    } catch {
      return [];
    }
  }

  async captureScreenshot(page: Page): Promise<string> {
    try {
      const buffer = await page.screenshot({ fullPage: true, type: 'jpeg', quality: 75 });
      return `data:image/jpeg;base64,${buffer.toString('base64')}`;
    } catch {
      return '';
    }
  }
}

/** An unticked single checkbox or an empty value means the question is unanswered. */
function isEmptyValue(field: FormField, value: string): boolean {
  if (field.type === 'checkbox' && !field.options?.length) return value !== 'true';
  return value.trim() === '';
}

function normalizeLoose(v: string): string {
  return v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/** A copy of `filePath` named `uploadName` in a private temp folder, for uploading. */
export function copyForUpload(filePath: string, uploadName: string): string {
  const dir = path.join(os.tmpdir(), 'kaarjoo-uploads', createHash('sha1').update(filePath).digest('hex').slice(0, 12));
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, uploadName);
  fs.copyFileSync(filePath, target);
  return target;
}
