// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async () => {
  const en = (await import('../../../i18n/en.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), en);
  const t = (key: string, opts: Record<string, unknown> = {}) => {
    const pluralKey = typeof opts.count === 'number' ? `${key}_${opts.count === 1 ? 'one' : 'other'}` : undefined;
    const raw = (pluralKey && lookup(pluralKey)) ?? lookup(key) ?? key;
    return String(raw).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts[name] ?? ''));
  };
  return { initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

// Made-up people and colleges.
const store: Record<string, string> = {};
const academicCall = vi.fn();
const systemOpenUrl = vi.fn().mockResolvedValue({ status: 'ok', data: null });
vi.mock('../../../bindings.js', () => ({
  commands: {
    profileGet: vi.fn().mockResolvedValue({ status: 'ok', data: { id: 'p1', contact: { fullName: 'Sam Rivera', email: 'sam@example.com' }, experiences: [], education: [] } }),
    settingsGetAll: vi.fn(async () => ({ status: 'ok', data: { ...store } })),
    settingsSet: vi.fn(async (key: string, value: string) => {
      store[key] = value;
      return { status: 'ok', data: null };
    }),
    academicCall: async (method: string, params: string) => {
      try {
        return { status: 'ok', data: JSON.stringify(await academicCall(method, JSON.parse(params))) };
      } catch (err) {
        return { status: 'error', error: (err as Error).message };
      }
    },
    systemOpenUrl: (url: string) => systemOpenUrl(url),
  },
}));

import { DepartmentContactsDialog } from '../DepartmentContactsDialog.js';

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const flush = async () => {
  for (let i = 0; i < 6; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};
const button = (container: HTMLElement, text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as HTMLButtonElement;
function typeInto(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
const networking = () => JSON.parse(store['academic.networking'] ?? '{}');

describe('DepartmentContactsDialog', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
    academicCall.mockReset();
    systemOpenUrl.mockClear();
    store['academic.networking'] = JSON.stringify({
      contacts: [
        { id: 'a', name: 'Jane Rivera', role: 'chair', institution: 'Example Valley College', email: 'jrivera@example.edu', status: 'sent', sentAt: daysAgo(10), followUps: 0 },
        { id: 'b', name: 'Sara Ahmadi', role: 'dean', institution: 'Example Valley College', email: 'sahmadi@example.edu', status: 'sent', sentAt: daysAgo(20), followUps: 0 },
        { id: 'c', name: 'Tom Becker', role: 'coordinator', institution: 'Example Valley College', email: 'tbecker@example.edu', status: 'to_contact', followUps: 0 },
        { id: 'd', name: 'Ana Torres', role: 'chair', title: 'Chair, Biology', institution: 'Example Coast College', email: 'atorres@example.edu', status: 'to_contact', followUps: 0 },
      ],
      doNotContact: [],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async (props: { institution?: string; subject?: string } = {}) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <DepartmentContactsDialog {...props} onClose={() => {}} />
        </QueryClientProvider>
      );
    });
    await flush();
  };

  it('lists contacts by institution and keeps to the per-institution limit', async () => {
    await render({ institution: 'Example Coast College' });
    const sections = [...container.querySelectorAll('section[aria-label]')].map((s) => s.getAttribute('aria-label'));
    expect(sections.indexOf('Example Coast College')).toBeLessThan(sections.indexOf('Example Valley College'));
    expect(container.textContent).toContain('You already wrote to 2 people at this institution recently.');
    expect(container.textContent).toContain('Wait 4 more days before a follow-up.');
  });

  it('reads a department page and adds the people the user picks', async () => {
    academicCall.mockResolvedValueOnce({
      institution: 'Example Hills College',
      department: 'Department of Biology',
      contacts: [
        { name: 'Dr. Lee Park', title: 'Department Chair', role: 'chair', email: 'lpark@example.edu' },
        { name: 'Kim Wu', title: 'Administrative Assistant', role: 'staff', email: 'kwu@example.edu' },
      ],
    });
    await render();
    typeInto(container.querySelector('input[type="url"]') as HTMLInputElement, 'https://www.example.edu/biology/faculty');
    await flush();
    await act(async () => button(container, 'Read the page').click());
    await flush();
    expect(academicCall).toHaveBeenCalledWith('academic.networking.readPage', { url: 'https://www.example.edu/biology/faculty' });
    // Only the chair is picked to start with.
    await act(async () => button(container, 'Add 1 selected').click());
    await flush();
    const added = networking().contacts.filter((c: { institution: string }) => c.institution === 'Example Hills College');
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ name: 'Dr. Lee Park', role: 'chair', department: 'Department of Biology', sourceUrl: 'https://www.example.edu/biology/faculty', status: 'to_contact' });
  });

  it('says so when the site does not allow reading the page', async () => {
    academicCall.mockRejectedValueOnce(new Error('robots_disallowed'));
    await render();
    typeInto(container.querySelector('input[type="url"]') as HTMLInputElement, 'https://www.example.edu/people');
    await flush();
    await act(async () => button(container, 'Read the page').click());
    await flush();
    expect(container.textContent).toContain('This site asks tools not to read this page.');
  });

  it('opens a finished letter in the e-mail app and never marks it sent by itself', async () => {
    academicCall.mockResolvedValueOnce({ markdown: 'Sam Rivera\n\nAna Torres\nExample Coast College\n\nDear Ana Torres,\n\nI am writing to express my interest.\n\nSincerely,\n\nSam Rivera' });
    await render({ subject: 'Biology' });
    const row = [...container.querySelectorAll('li')].find((li) => li.textContent?.includes('Ana Torres'))!;
    await act(async () => (button(row as HTMLElement, 'Letter') as HTMLButtonElement).click());
    await flush();
    expect(academicCall).toHaveBeenCalledWith('academic.documents.generate', expect.objectContaining({ kind: 'letter_of_interest', recipient: expect.objectContaining({ name: 'Ana Torres', role: 'chair' }), subject: 'Biology' }));
    const open = button(container, 'Open in e-mail app');
    expect(open.disabled).toBe(false);
    await act(async () => open.click());
    await flush();
    const href = systemOpenUrl.mock.calls[0][0] as string;
    expect(href.startsWith('mailto:atorres@example.edu?subject=Part-time%20Biology%20teaching')).toBe(true);
    expect(decodeURIComponent(href)).toContain('Dear Ana Torres,');
    expect(decodeURIComponent(href)).not.toContain('Example Coast College\n\nDear');
    expect(networking().contacts.find((c: { id: string }) => c.id === 'd').status).toBe('to_contact');
  });

  it('keeps the e-mail button off while prompts are left', async () => {
    academicCall.mockResolvedValueOnce({ markdown: 'Dear Ana Torres,\n\n[Write two or three sentences in your own words.]\n\nSincerely,' });
    await render();
    const row = [...container.querySelectorAll('li')].find((li) => li.textContent?.includes('Ana Torres'))!;
    await act(async () => (button(row as HTMLElement, 'Letter') as HTMLButtonElement).click());
    await flush();
    expect(button(container, 'Open in e-mail app').disabled).toBe(true);
    expect(button(container, 'I sent it').disabled).toBe(true);
  });
});
