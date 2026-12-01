import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { chromium, BrowserContext, Page } from 'playwright-core';
import type { UserProfile } from '@kaarjoo/shared';
import { discoverSystemBrowsers } from '../discovery.js';
import { AshbyFiller } from '../fillers/ashby.js';
import { GreenhouseFiller } from '../fillers/greenhouse.js';

/**
 * Live-browser checks against fixtures that copy the structure of real Ashby and Greenhouse
 * (new form) applications as seen on 2026-11-30: UUID ids starting with a digit, Yes/No button
 * pairs, radio fieldsets, react-select dropdowns with hidden "required" copies.
 */
describe('Form questions: detection, matching and filling', () => {
  const fixturesDir = path.resolve(__dirname, '../../fixtures');
  const resumePath = path.join(fixturesDir, 'test_resume.pdf');
  let context: BrowserContext;
  let page: Page;
  let tempDir: string;

  const profile: UserProfile = {
    id: 'usr_form_questions',
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    contact: {
      fullName: 'Jane Doe',
      email: 'jane.doe@example.com',
      phone: '+1 415 555 0100',
      location: 'Austin, TX, United States',
      linkedinUrl: 'https://www.linkedin.com/in/jane-doe-example',
    },
    experiences: [
      { id: 'exp_1', title: 'Frontend Engineer', company: 'Example Corp', startDate: '2021-03', isCurrent: true, achievements: [], skillsUsed: [] },
    ],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    targetTitles: ['Frontend Engineer'],
    workAuthorization: ['US'],
  };

  const open = async (file: string) => {
    await page.goto(`file://${path.join(fixturesDir, file).replace(/\\/g, '/')}`);
  };

  beforeAll(async () => {
    const browsers = discoverSystemBrowsers();
    const browser = browsers.find((b) => b.name === 'chrome') || browsers.find((b) => b.name === 'msedge') || browsers[0];
    if (!browser) throw new Error('No system browser found for Playwright testing');
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo_questions_'));
    context = await chromium.launchPersistentContext(tempDir, { executablePath: browser.executablePath, headless: true });
    page = await context.newPage();
  });

  afterAll(async () => {
    await context?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }, 30000);

  it('reads an Ashby form as questions: grouped options, digit-leading ids, Yes/No buttons', async () => {
    await open('ashby_modern_mock.html');
    const fields = await new AshbyFiller().detectFields(page);
    const byLabel = (start: string) => fields.find((f) => f.label.startsWith(start));

    expect(byLabel('Legal First and Last Name')?.canonicalField).toBe('full_name');
    expect(byLabel('Preferred Last Name')?.canonicalField).toBe('last_name');
    expect(byLabel('Phone Number')?.canonicalField).toBe('phone');
    expect(byLabel('Phone Number')?.selector).toBe('[id="05c647fe-127c"]');

    const auth = byLabel('Are you legally authorized');
    expect(auth?.type).toBe('radio');
    expect(auth?.canonicalField).toBe('work_authorization');
    expect(auth?.options?.map((o) => o.label)).toEqual(['Yes', 'No']);
    expect(auth?.required).toBe(true);

    const sponsorship = byLabel('Will you now or will you in the future');
    expect(sponsorship?.options).toHaveLength(2);
    expect(sponsorship?.canonicalField).toBe('visa_sponsorship');

    const office = byLabel('This role is based in our New York office');
    expect(office?.options).toHaveLength(3);
    // Option texts are never questions of their own (the old detector made "...work remotely" a phone field).
    expect(fields.some((f) => /only able to work remotely/.test(f.label))).toBe(false);
    expect(fields.find((f) => f.type === 'combobox')?.canonicalField).toBe('location');
    // The "Autofill from resume" uploader is not a question; "Additional Attachments" is the cover letter slot.
    expect(fields.filter((f) => f.type === 'file').map((f) => f.label)).toEqual(['Resume', 'Additional Attachments']);
    expect(byLabel('Additional Attachments')?.canonicalField).toBe('cover_letter');
  }, 30000);

  it('fills the Ashby form without ticking any option it has no answer for', async () => {
    await open('ashby_modern_mock.html');
    const result = await new AshbyFiller().fillForm(page, {
      profile,
      tailoredResumePath: resumePath,
      coverLetterPath: resumePath, // any PDF stands in for the generated cover letter
      answers: { work_authorization: 'Yes', visa_sponsorship: 'No' },
    });

    expect(await page.inputValue('[id="05c647fe-127c"]')).toBe('+1 415 555 0100');
    expect(await page.inputValue('[id="143934c4-84ab"]')).toBe('Doe');
    expect(await page.inputValue('[id="_systemfield_name"]')).toBe('Jane Doe');
    expect(await page.inputValue('[id="9e1d2c3b-aaaa"]')).toBe('https://www.linkedin.com/in/jane-doe-example');
    expect(await page.getAttribute('button[data-option="yes"]', 'aria-pressed')).toBe('true');
    expect(await page.isChecked('[id="c2d62fe9-c44b-labeled-radio-1"]')).toBe(true);
    expect(await page.inputValue('#location-input')).toBe('Austin, Texas, United States');
    // Files reach the employer under readable names, and the cover letter fills "Additional Attachments".
    const fileNames = async (sel: string) => page.evaluate((x) => Array.from((document.querySelector(x) as HTMLInputElement).files ?? []).map((f) => f.name), sel);
    expect(await fileNames('[id="_systemfield_resume"]')).toEqual(['Jane Doe - Resume.pdf']);
    expect(await fileNames('[id="b1890667-attach"]')).toEqual(['Jane Doe - Cover Letter.pdf']);
    expect(result.reviewChecklist.find((i) => i.label === 'Location')?.status).toBe('ok');

    // No answer saved for the office question: nothing ticked, and it is the only open question.
    for (const i of [0, 1, 2]) expect(await page.isChecked(`[id="77aa11bb-office-labeled-radio-${i}"]`)).toBe(false);
    expect(result.missingRequiredFields).toEqual(['This role is based in our New York office. Are you able to work from the office 3 days per week?']);
    const openItem = result.reviewChecklist.find((i) => i.status === 'empty_required');
    expect(openItem?.fieldType).toBe('radio');
    expect(openItem?.options).toHaveLength(3);
  }, 30000);

  it('reads a Greenhouse react-select form once per question and answers from options only', async () => {
    await open('greenhouse_remix_mock.html');
    const filler = new GreenhouseFiller();
    const fields = await filler.detectFields(page);
    const labels = fields.map((f) => f.label);
    // The hidden "required" copies are not separate questions.
    expect(labels.filter((l) => l === 'Are you at least 18 years of age?')).toHaveLength(1);
    expect(fields.find((f) => f.label === 'Company name')?.canonicalField).toBe('current_company');
    expect(fields.find((f) => f.label === 'Title')?.canonicalField).toBe('current_title');
    expect(fields.find((f) => f.label.startsWith('Have you previously been employed'))?.canonicalField).toBe('previously_employed');
    expect(fields.find((f) => f.label.startsWith('Are you a current government official'))?.canonicalField).toBe('government_official');
    expect(fields.find((f) => f.label.startsWith('Please confirm receipt'))?.canonicalField).toBe('consent');

    const result = await filler.fillForm(page, {
      profile,
      company: 'Acme',
      tailoredResumePath: resumePath,
      answers: { age_18: 'Yes', how_heard: 'Job board', government_official: 'No' },
    });
    const shown = async (id: string) =>
      page.evaluate((sel) => document.getElementById(sel)?.closest('.select__control')?.querySelector('.select__single-value')?.textContent ?? '', id);

    expect(await shown('question_18')).toBe('Yes');
    expect(await shown('question_heard')).toBe('Job board (e.g. Indeed)');
    expect(await shown('question_prev')).toBe('No'); // Acme is not in the résumé
    expect(await shown('question_official')).toBe('No');
    expect(await shown('question_gender')).toBe("I don't wish to answer");
    expect(await shown('start-date-month-0')).toBe('March');
    expect(await page.inputValue('#start-date-year-0')).toBe('2021');
    expect(await page.inputValue('#company-name-0')).toBe('Example Corp');
    // The upload replaced the file input with the file name; it still counts as attached.
    expect(result.reviewChecklist.find((i) => i.fieldType === 'file')?.status).toBe('ok');
    // The phone country list (role="option" items elsewhere on the page) was never touched.
    expect(result.reviewChecklist.find((i) => i.label === 'Are you at least 18 years of age?')?.status).toBe('ok');
    // Consents are left for the applicant.
    expect(await shown('question_consent')).toBe('');
    expect(result.missingRequiredFields).toEqual(['Please confirm receipt of the above linked Global Data Privacy Notice.']);
    expect(result.reviewChecklist.find((i) => i.status === 'empty_required')?.note).toBe('Tick this yourself');
  }, 45000);
});
