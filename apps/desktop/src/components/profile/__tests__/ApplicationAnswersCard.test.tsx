// @vitest-environment jsdom
import React, { useState } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserProfileDto } from '../../../bindings.js';

vi.mock('react-i18next', async () => {
  const en = (await import('../../../i18n/en.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), en);
  const t = (key: string, opts: Record<string, unknown> = {}) => {
    const pluralKey = typeof opts.count === 'number' ? `${key}_${opts.count === 1 ? 'one' : 'other'}` : undefined;
    const raw = (pluralKey && lookup(pluralKey)) ?? lookup(key) ?? opts.defaultValue ?? key;
    return String(raw).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts[name] ?? ''));
  };
  return { initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

import { ApplicationAnswersCard, contactDraftFrom, OWN_QUESTIONS, type ContactDraft } from '../ApplicationAnswersCard.js';

const PROFILE: UserProfileDto = {
  id: 'p1',
  version: 1,
  summary: null,
  createdAt: '',
  updatedAt: '',
  contact: {
    fullName: 'Jane Doe',
    email: 'jane@example.com',
    phone: null,
    location: 'Austin, TX, United States',
    linkedinUrl: 'https://linkedin.com/in/janedoe-example',
    githubUrl: null,
    portfolioUrl: null,
    provenance: null,
  },
  experiences: [
    { id: 'e0', title: 'Junior Developer', company: 'First Co', location: null, startDate: '2016-01', endDate: '2018-12', isCurrent: false, description: null, provenance: null },
    { id: 'e1', title: 'Frontend Engineer', company: 'Example Corp', location: null, startDate: '2021-03', endDate: null, isCurrent: true, description: null, provenance: null },
  ],
  education: [{ id: 'ed', institution: 'Example State University', degree: 'BSc Computer Science', fieldOfStudy: 'Computer Science', startDate: '2011-09', endDate: '2015-06', grade: null, provenance: null }],
};

let latest: { contact: ContactDraft; answers: Record<string, string> } = { contact: contactDraftFrom(PROFILE.contact), answers: {} };

const Harness: React.FC<{ initialAnswers?: Record<string, string> }> = ({ initialAnswers = {} }) => {
  const [contact, setContact] = useState(() => contactDraftFrom(PROFILE.contact));
  const [answers, setAnswers] = useState<Record<string, string>>(initialAnswers);
  latest = { contact, answers };
  return (
    <ApplicationAnswersCard
      profile={PROFILE}
      contact={contact}
      onContactChange={(key, value) => setContact((prev) => ({ ...prev, [key]: value }))}
      answers={answers}
      onAnswersChange={setAnswers}
    />
  );
};

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('ApplicationAnswersCard', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 1));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  const row = (key: string) => container.querySelector(`[data-testid="answer-row-${key}"]`) as HTMLElement;

  it('shows what forms will receive from the CV, marked for checking, and what only the applicant can answer', () => {
    act(() => root.render(<Harness />));
    expect((row('current_company').querySelector('input') as HTMLInputElement).value).toBe('Example Corp');
    expect(row('current_company').textContent).toContain('From your CV');
    expect((row('education_degree').querySelector('input') as HTMLInputElement).value).toBe('BSc Computer Science');
    expect((row('education_end_year').querySelector('input') as HTMLInputElement).value).toBe('2015');
    // 2016-01..2018-12 (36 months) + 2021-03..2026-12 (70 months) = 8 years
    expect((row('years_of_experience').querySelector('input') as HTMLInputElement).value).toBe('8');
    expect(row('years_of_experience').textContent).toContain('2 dated jobs');
    // Not on the CV: flagged, never filled in.
    expect((row('phone').querySelector('input') as HTMLInputElement).value).toBe('');
    expect(row('phone').textContent).toContain('Needed');
    expect(row('githubUrl').textContent).toContain('Optional');
    // Only the applicant knows: empty and flagged, no default answer.
    for (const q of OWN_QUESTIONS) {
      const input = row(q.key).querySelector('input') as HTMLInputElement | null;
      if (input) expect(input.value).toBe('');
      expect(row(q.key).querySelector('[aria-checked="true"]')).toBeNull();
    }
    expect(row('notice_period').textContent).toContain('Needed');
    expect(row('preferred_name').textContent).toContain('Optional');
  });

  it('saves a correction to a CV fact, and forgets it again when the CV value is restored', () => {
    act(() => root.render(<Harness />));
    const input = row('current_company').querySelector('input') as HTMLInputElement;
    act(() => typeInto(input, 'Example Corp (contract)'));
    expect(latest.answers.current_company).toBe('Example Corp (contract)');
    expect(row('current_company').textContent).toContain('Edited by you');
    const reset = [...row('current_company').querySelectorAll('button')].find((b) => b.textContent?.includes('Use the CV value'))!;
    act(() => reset.click());
    expect('current_company' in latest.answers).toBe(false);
    expect(row('current_company').textContent).toContain('From your CV');
  });

  it('counts how much is ready, ignoring optional rows', () => {
    act(() => root.render(<Harness />));
    const badge = () => container.querySelector('[role="progressbar"]')!.getAttribute('aria-label')!;
    const before = badge();
    const yes = [...row('work_authorization').querySelectorAll('button')].find((b) => b.textContent === 'Yes')!;
    act(() => yes.click());
    expect(latest.answers.work_authorization).toBe('Yes');
    const [readyBefore, totalBefore] = before.match(/\d+/g)!.map(Number);
    const [readyAfter, totalAfter] = badge().match(/\d+/g)!.map(Number);
    expect(totalAfter).toBe(totalBefore);
    expect(readyAfter).toBe(readyBefore + 1);
    // Optional rows (GitHub, portfolio, pronouns, preferred name) are not counted.
    expect(totalBefore).toBe(7 - 2 + 7 + OWN_QUESTIONS.length - 2);
  });

  it('edits contact details in place (saved into the profile by the panel)', () => {
    act(() => root.render(<Harness />));
    act(() => typeInto(row('phone').querySelector('input') as HTMLInputElement, '+1 555 0100'));
    expect(latest.contact.phone).toBe('+1 555 0100');
    expect(row('phone').textContent).toContain('Edited by you');
  });
});
