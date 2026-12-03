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

const store: Record<string, string> = {};
const academicCall = vi.fn();
vi.mock('../../../bindings.js', () => ({
  commands: {
    profileGet: vi.fn().mockResolvedValue({ status: 'ok', data: { id: 'p1', contact: { fullName: 'Sam Rivera' }, experiences: [], education: [] } }),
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
    documentsExportPdf: vi.fn(),
  },
}));

import { InterviewCoachDialog } from '../InterviewCoachDialog.js';

// A made-up posting.
const JOB = { title: 'Biology Instructor - Part-Time Faculty Pool', company: 'Example Valley College', descriptionMarkdown: 'Part-time adjunct pool for biology lecture and lab courses.' };
const flush = async () => {
  for (let i = 0; i < 6; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};
const button = (c: HTMLElement, text: string) => [...c.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as HTMLButtonElement;
function typeInto(el: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('InterviewCoachDialog', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
    academicCall.mockReset();
    academicCall.mockImplementation(async (method: string) => (method === 'academic.interview.aiAvailable' ? { available: false, cpuOnly: false } : {}));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  const render = async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <InterviewCoachDialog job={JOB} onClose={() => {}} />
        </QueryClientProvider>
      );
    });
    await flush();
  };

  it('asks community-college, part-time and lab questions for this posting', async () => {
    await render();
    const text = container.querySelector('nav')!.textContent!;
    expect(text).toContain('How do you run lab sessions safely');
    expect(text).toContain('Many of our students work full-time');
    expect(text).toContain('What is your availability');
    expect(text).not.toContain('research agenda');
    // No local model: no AI button.
    expect(button(container, 'Suggestions from the local AI')).toBeUndefined();
  });

  it('checks an answer, shows what to add, and keeps it on the device', async () => {
    await render();
    typeInto(container.querySelector('textarea')!, 'I would help them.');
    await flush();
    await act(async () => button(container, 'Check my answer').click());
    await flush();
    expect(container.textContent).toContain('Too short: add an example and a result.');
    expect(container.textContent).toContain('Show you know this college');
    const saved = JSON.parse(store['academic.interview']);
    expect(Object.values(saved.answers as Record<string, { text: string }>)[0].text).toBe('I would help them.');
  });

  it('writes a teaching demonstration plan for the topic', async () => {
    await render();
    await act(async () => button(container, 'Teaching demo').click());
    await flush();
    typeInto(container.querySelector('aside input') as HTMLInputElement, 'Cellular respiration');
    await flush();
    await act(async () => button(container, 'Write the plan').click());
    await flush();
    const plan = (container.querySelector('textarea') as HTMLTextAreaElement).value;
    expect(plan).toContain('# Teaching Demonstration: Cellular respiration');
    expect(plan).toContain('Introduction to Biological Sciences · 15 minutes');
    expect(plan).toContain('1. Cellular respiration — Sam Rivera');
  });
});
