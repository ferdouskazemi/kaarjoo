// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewChecklistItem } from '@kaarjoo/shared';

const answerFieldsMock = vi.fn();

vi.mock('../../../bindings.js', () => ({
  commands: {
    applicationsAnswerFields: (...args: unknown[]) => answerFieldsMock(...args),
  },
}));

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

import { NeedsAnswersCard } from '../NeedsAnswersCard.js';

const ITEMS: ReviewChecklistItem[] = [
  {
    id: 'office',
    label: 'Are you able to work from the office 3 days per week?',
    value: '',
    status: 'empty_required',
    category: 'custom',
    required: true,
    fieldType: 'radio',
    canonicalField: 'onsite',
    options: [
      { label: 'Yes, I’m based in this location', value: 'a' },
      { label: 'No, I’m only able to work remotely', value: 'b' },
    ],
  },
  {
    id: 'consent',
    label: 'Please confirm receipt of the Privacy Notice.',
    value: '',
    status: 'empty_required',
    category: 'custom',
    required: true,
    fieldType: 'checkbox',
    canonicalField: 'consent',
  },
  { id: 'why', label: 'Why do you want to join?', value: '', status: 'empty_required', category: 'custom', required: true, fieldType: 'textarea' },
];

describe('NeedsAnswersCard', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    answerFieldsMock.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('offers the form’s own choices and fills the given answers into the open form', async () => {
    const onAnswered = vi.fn();
    answerFieldsMock.mockResolvedValue({
      status: 'ok',
      data: {
        reviewChecklist: [{ id: 'office', label: 'x', value: 'No, I’m only able to work remotely', status: 'ok', category: 'custom' }],
        missingRequiredFields: [],
        results: [
          { fieldId: 'office', ok: true, error: null },
          { fieldId: 'consent', ok: true, error: null },
        ],
      },
    });
    await act(async () => root.render(<NeedsAnswersCard appId="app_1" items={ITEMS} canFill onAnswered={onAnswered} />));

    expect(container.textContent).toContain('Kaarjoo needs 3 answers');
    const remote = Array.from(container.querySelectorAll('button[role="radio"]')).find((b) => b.textContent?.includes('only able to work remotely'))!;
    await act(async () => (remote as HTMLButtonElement).click());
    const consent = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => consent.click());

    const fill = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Fill 2 answers'))!;
    await act(async () => (fill as HTMLButtonElement).click());

    expect(answerFieldsMock).toHaveBeenCalledWith(
      'app_1',
      [
        { fieldId: 'office', label: ITEMS[0].label, value: 'No, I’m only able to work remotely', canonicalField: 'onsite' },
        { fieldId: 'consent', label: ITEMS[1].label, value: 'Yes', canonicalField: 'consent' },
      ],
      true
    );
    expect(onAnswered).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: 'office', status: 'ok' })]));
  });

  it('cannot fill while the form window is closed', async () => {
    await act(async () => root.render(<NeedsAnswersCard appId="app_1" items={ITEMS} canFill={false} onAnswered={() => {}} />));
    expect(container.textContent).toContain('Open the form window');
    expect((container.querySelector('textarea') as HTMLTextAreaElement).disabled).toBe(true);
  });
});
