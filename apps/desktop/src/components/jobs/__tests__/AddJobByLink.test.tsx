// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// "Add a job" (2026-12-06): by link, or by pasting the text of a posting the app may not read
// (LinkedIn's robots.txt keeps apps out). Made-up postings.
const importUrl = vi.fn();
const importText = vi.fn();
vi.mock('../../../bindings.js', () => ({
  commands: {
    jobsImportUrl: (...a: unknown[]) => importUrl(...a),
    jobsImportText: (...a: unknown[]) => importText(...a),
  },
}));

vi.mock('react-i18next', async () => {
  const en = (await import('../../../i18n/en.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), en);
  const t = (key: string) => String(lookup(key) ?? key);
  return { initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

import { AddJobByLink } from '../AddJobByLink.js';

const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const flush = async () => {
  for (let i = 0; i < 6; i++) await act(async () => Promise.resolve());
};

describe('Add a job', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onAdded = vi.fn();
  const button = (label: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  const inputByLabel = (label: string) =>
    Array.from(container.querySelectorAll('label')).find((l) => l.textContent?.startsWith(label))?.querySelector('input, textarea') as HTMLInputElement | HTMLTextAreaElement;

  beforeEach(async () => {
    importUrl.mockReset();
    importText.mockReset();
    onAdded.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<AddJobByLink onAdded={onAdded} />));
    await act(async () => button('Add a job')!.click());
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('adds a pasted posting: title, company and place come from the text, the person can check them', async () => {
    importText.mockResolvedValue({ status: 'ok', data: { id: 'pasted_1', title: 'Senior Frontend Engineer' } });
    await act(async () => button('Paste the text')!.click());
    const text = [
      'Senior Frontend Engineer',
      'Northwind Labs · San Diego, CA (Hybrid) · 2 weeks ago · Over 100 applicants',
      'About the job',
      'Northwind Labs is hiring a Senior Frontend Engineer to build our customer portal in React and TypeScript.',
    ].join('\n');
    await act(async () => setValue(inputByLabel('Job text'), text));
    expect(inputByLabel('Job title').value).toBe('Senior Frontend Engineer');
    expect(inputByLabel('Company').value).toBe('Northwind Labs');
    expect(inputByLabel('Place').value).toBe('San Diego, CA (Hybrid)');
    expect(container.textContent).toContain('filled in from the text');

    await act(async () => button('Add this job')!.click());
    await flush();
    expect(importText).toHaveBeenCalledWith({ text, title: 'Senior Frontend Engineer', company: 'Northwind Labs', location: 'San Diego, CA (Hybrid)', url: null });
    expect(onAdded).toHaveBeenCalledWith({ id: 'pasted_1', title: 'Senior Frontend Engineer' });
  });

  it('keeps the Add button off until there is a whole description, a title and a company', async () => {
    await act(async () => button('Paste the text')!.click());
    await act(async () => setValue(inputByLabel('Job text'), 'Engineer wanted'));
    expect(button('Add this job')!.disabled).toBe(true);
    expect(container.textContent).toContain('Paste the whole job description');
  });

  it('offers to paste the text when a link is from a site that keeps apps out (LinkedIn)', async () => {
    importUrl.mockResolvedValue({ status: 'error', error: 'IMPORT_BLOCKED: this site does not allow apps to read its pages' });
    const link = 'https://www.linkedin.com/jobs/view/4012345678/';
    await act(async () => setValue(container.querySelector('input[type="url"]') as HTMLInputElement, link));
    await act(async () => button('Add')!.click());
    await flush();
    expect(container.textContent).toContain('does not allow apps to read its pages');
    await act(async () => button('Paste its text instead')!.click());
    expect(inputByLabel('Link to the posting').value).toBe(link);
    expect(inputByLabel('Job text')).toBeDefined();
  });
});
