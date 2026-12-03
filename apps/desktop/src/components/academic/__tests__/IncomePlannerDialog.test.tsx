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

// Made-up postings.
const job = (id: string, title: string, company: string, location: string, description: string) => ({
  id, title, company, location, description, descriptionMarkdown: description, sourceId: 'x', sourceName: 'x', canonicalUrl: `https://example.edu/${id}`, applyUrl: `https://example.edu/${id}`, remoteType: 'on-site', requirements: [],
});
const JOBS = [
  job('a', 'Biology Instructor - Part-Time Faculty Pool', 'Example Valley College', 'Los Angeles, CA', 'Part-time adjunct biology pool. Salary: $1,800 per lecture hour equivalent (LHE).'),
  job('b', 'Adjunct Biology Instructor', 'Example Coast College', 'San Diego, CA', 'Adjunct instructor. Pay: $4,500 per course.'),
  job('c', 'Senior Software Engineer', 'Example Corp', 'Remote', 'Build APIs.'),
];
const store: Record<string, string> = {};
vi.mock('../../../bindings.js', () => ({
  commands: {
    settingsGetAll: vi.fn(async () => ({ status: 'ok', data: { ...store } })),
    settingsSet: vi.fn(async (key: string, value: string) => {
      store[key] = value;
      return { status: 'ok', data: null };
    }),
    jobsGetAll: vi.fn(async () => ({ status: 'ok', data: JOBS })),
  },
}));

import { IncomePlannerDialog } from '../IncomePlannerDialog.js';

const flush = async () => {
  for (let i = 0; i < 6; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};

describe('IncomePlannerDialog', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('lists academic jobs with pay per course and adds up the plan with the load limit', async () => {
    store['academic.incomePlan'] = JSON.stringify({ items: { a: { courses: 4 }, b: { courses: 1 } } });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <IncomePlannerDialog onClose={() => {}} />
        </QueryClientProvider>
      );
    });
    await flush();
    const rows = [...container.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(container.textContent).not.toContain('Senior Software Engineer');
    const perCourse = (id: string) => (rows.find((r) => r.textContent?.includes(id))!.querySelectorAll('input')[0] as HTMLInputElement).value;
    expect(perCourse('Example Valley College')).toBe('5400');
    expect(perCourse('Example Coast College')).toBe('4500');
    const summary = container.querySelector('aside')!.textContent!;
    // 4 x 5,400 + 1 x 4,500 = 26,100 a term; two terms a year.
    expect(summary).toContain('$26,100');
    expect(summary).toContain('$52,200');
    expect(summary).toContain('12 of 10 units allowed');
    expect(summary).toContain('Over the part-time limit');
    expect(summary).toContain('Education Code 87482.5');
  });
});
