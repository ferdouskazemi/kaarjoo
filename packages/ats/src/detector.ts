import { Page } from 'playwright-core';
import * as cheerio from 'cheerio';
import { FormField, FormFieldType, FormFieldOption } from '@kaarjoo/shared';
import { identifyCanonicalField } from './matcher.js';
import { detectQuestionsFromPage } from './formQuestions.js';
import { CaptchaCheckResult } from './types.js';

/**
 * Checks whether the page contains an active CAPTCHA or anti-bot challenge.
 * We adhere to strict behavioral rules: NEVER bypass or solve CAPTCHAs.
 */
export async function detectCaptchaInPage(page: Page): Promise<CaptchaCheckResult> {
  const captchaSelectors = [
    { type: 'recaptcha' as const, selector: 'iframe[src*="google.com/recaptcha"], iframe[src*="recaptcha/api"], .g-recaptcha, #g-recaptcha' },
    { type: 'turnstile' as const, selector: 'iframe[src*="cloudflare.com/cdn-cgi/challenge-platform"], iframe[src*="challenges.cloudflare.com"], .cf-turnstile' },
    { type: 'hcaptcha' as const, selector: 'iframe[src*="hcaptcha.com"], .h-captcha' },
    { type: 'arkose' as const, selector: 'iframe[src*="arkoselabs"], iframe[src*="funcaptcha"]' },
  ];

  for (const item of captchaSelectors) {
    try {
      const el = await page.$(item.selector);
      if (el) {
        const isVisible = await el.isVisible().catch(() => false);
        if (isVisible) {
          return { detected: true, type: item.type, selector: item.selector };
        }
      }
    } catch {
      // Ignore evaluation errors
    }
  }

  // Text-based bot check heuristics
  try {
    const { textContent, title } = await page.evaluate(() => ({
      textContent: document.body?.innerText || '',
      title: document.title || '',
    }));
    if (
      /verify you are human|prove you are not a robot|security check to proceed|cloudflare ray id/i.test(
        textContent
      ) ||
      // Cloudflare's interstitial ("Just a moment..."), seen on Himalayas listing pages.
      /performing security verification|verif(?:y|ies) you are not a bot|checking if the site connection is secure/i.test(
        textContent
      ) ||
      /^just a moment\.{0,3}$/i.test(title.trim())
    ) {
      return { detected: true, type: 'generic' };
    }
  } catch {
    // Ignore
  }

  return { detected: false };
}

/**
 * Checks whether the page requires the user to log in or create an account.
 */
export async function detectLoginWall(page: Page): Promise<{ detected: boolean; reason?: string }> {
  try {
    const hasPassword = await page.$('input[type="password"]');
    if (hasPassword && (await hasPassword.isVisible())) {
      return { detected: true, reason: 'Password input detected' };
    }

    const textContent = await page.evaluate(() => document.body?.innerText || '');
    if (
      /sign in to apply|please log in to continue|already have an account\? log in/i.test(textContent) &&
      !/first name|resume|upload/i.test(textContent)
    ) {
      return { detected: true, reason: 'Login wall text detected' };
    }
  } catch {
    // Ignore
  }

  return { detected: false };
}

/**
 * Detects every question on a live Playwright page: radio/checkbox groups and Yes/No button
 * pairs as one question with options, custom dropdowns as "combobox", and selectors that stay
 * valid CSS for any id (see formQuestions.ts).
 */
export async function detectFieldsFromPage(page: Page): Promise<FormField[]> {
  return detectQuestionsFromPage(page, identifyCanonicalField);
}

/**
 * Detects form fields from raw HTML (used in unit testing and headless HTML parsing).
 */
export function detectFieldsFromHtml(html: string): FormField[] {
  const $ = cheerio.load(html);
  const fields: FormField[] = [];

  $('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select').each(
    (i, el) => {
      const $el = $(el);
      const tagName = el.tagName.toLowerCase();
      if ($el.closest('[aria-hidden="true"]').length > 0) return;
      // Radio buttons sharing a name are one question; it is added once, for the first button.
      if (($el.attr('type') || '').toLowerCase() === 'radio' && $el.attr('name')) {
        const name = $el.attr('name')!;
        if (fields.some((f) => f.type === 'radio' && f.name === name)) return;
        const radios = $(`input[type="radio"][name="${name}"]`);
        const options: FormFieldOption[] = radios
          .map((_, r) => {
            const $r = $(r);
            const text = ($r.attr('id') ? $(`label[for="${$r.attr('id')}"]`).text() : '') || $r.closest('label').text() || $r.attr('value') || '';
            return { label: text.replace(/\s+/g, ' ').trim(), value: $r.attr('value') || text.trim(), selector: $r.attr('id') ? `[id="${$r.attr('id')}"]` : undefined };
          })
          .get();
        const legend = $el.closest('fieldset').find('legend').first().text();
        const field: FormField = {
          id: name,
          name,
          label: (legend || name).replace(/\s+/g, ' ').replace(/\*/g, '').trim(),
          type: 'radio',
          selector: options[0]?.selector ?? `input[name="${name}"]`,
          required: radios.is('[required]') || /\*/.test(legend),
          options,
        };
        field.canonicalField = identifyCanonicalField(field);
        fields.push(field);
        return;
      }
      let inputType = 'text';

      if (tagName === 'textarea') {
        inputType = 'textarea';
      } else if (tagName === 'select') {
        inputType = 'select';
      } else {
        inputType = ($el.attr('type') || 'text').toLowerCase();
      }

      let type: FormFieldType = 'text';
      if (['textarea', 'select', 'radio', 'checkbox', 'file', 'email', 'tel', 'url', 'date', 'number'].includes(inputType)) {
        type = inputType as FormFieldType;
      }

      const id = $el.attr('id') || `field_${i}`;
      const name = $el.attr('name') || id;
      const placeholder = $el.attr('placeholder') || '';
      const required =
        $el.attr('required') !== undefined ||
        $el.attr('aria-required') === 'true' ||
        $el.parent().text().includes('*');

      let label = '';
      if ($el.attr('id')) {
        label = $(`label[for="${$el.attr('id')}"]`).text() || '';
      }
      if (!label && $el.closest('label').length > 0) {
        label = $el.closest('label').text() || '';
      }
      if (!label && $el.attr('aria-label')) {
        label = $el.attr('aria-label') || '';
      }
      if (!label) {
        const prev = $el.prev();
        if (prev.length > 0 && ['label', 'span', 'p'].includes(prev.prop('tagName')?.toLowerCase() || '')) {
          label = prev.text() || '';
        }
      }

      label = label.replace(/\s+/g, ' ').replace(/\*/g, '').trim();

      let options: FormFieldOption[] | undefined;
      if (tagName === 'select') {
        options = [];
        $el.find('option').each((_, opt) => {
          options!.push({
            label: ($(opt).text() || $(opt).attr('value') || '').trim(),
            value: $(opt).attr('value') || '',
          });
        });
      }

      const q = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      let selector = '';
      if ($el.attr('id')) {
        selector = `[id="${q($el.attr('id')!)}"]`;
      } else if ($el.attr('name')) {
        selector = `${tagName}[name="${q($el.attr('name')!)}"]`;
      } else {
        selector = `${tagName}:nth-of-type(${i + 1})`;
      }

      const field: FormField = {
        id,
        name,
        label: label || placeholder || name,
        type,
        selector,
        required,
        placeholder,
        options,
      };
      field.canonicalField = identifyCanonicalField(field);
      fields.push(field);
    }
  );

  return fields;
}
