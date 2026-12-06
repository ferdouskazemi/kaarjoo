// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (ev: { payload: unknown }) => void>();
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, cb: (ev: { payload: unknown }) => void) => {
    handlers.set(name, cb);
    return () => handlers.delete(name);
  }),
}));

vi.mock('../../../bindings.js', () => ({
  commands: {
    settingsGetAll: vi.fn().mockResolvedValue({ status: 'ok', data: { 'pref.academic.home': JSON.stringify({ zip: '92618', speedMph: 35 }) } }),
  },
}));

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

import { SearchScanPanel } from '../SearchScanPanel.js';
import { resetSearchScanStore, useSearchScanStore } from '../../../stores/searchScanStore.js';

const flush = async () => {
  for (let i = 0; i < 8; i++) await act(async () => Promise.resolve());
};
const fire = async (name: string, payload: unknown) => {
  await act(async () => handlers.get(name)?.({ payload }));
  await flush();
};

describe('the search animation panel', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    handlers.clear();
    resetSearchScanStore();
    // Reduced motion: numbers show their value at once, the globe stays still.
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async (active: boolean, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <SearchScanPanel searching={active} goodMatches={3} />
        </QueryClientProvider>
      );
    });
    return client;
  };

  it('shows the size of the lists, the sources this search asks, and each answer as it comes', async () => {
    const client = await render(true);
    // The college list is read (4,059 US colleges and universities).
    for (let i = 0; i < 40 && !/[1-9],\d{3}/.test(container.textContent ?? ''); i++) await act(async () => new Promise((r) => setTimeout(r, 25)));
    expect(container.textContent).toMatch(/\d,\d{3}US colleges and universities in the app’s list/);
    expect(container.textContent).toContain('Getting ready: what this search will read');

    await fire('engine:jobs:searchPlan', {
      companyBoards: 7206,
      sources: [
        { id: 'insidehighered', name: 'Inside Higher Ed Careers', kind: 'academic' },
        { id: 'ucrecruit', name: 'UC Recruit (University of California)', kind: 'academic', institutions: 10 },
        { id: 'academicworkday:usc/ExternalUSCCareers', name: 'University of Southern California', kind: 'university', institutions: 1 },
      ],
    });
    const text = () => container.textContent ?? '';
    expect(text()).toContain('Asking 3 sources for jobs');
    // The stage word stands out (owner, 2026-12-06): its own larger, coloured element.
    const stageWord = Array.from(container.querySelectorAll('span')).find((el) => el.textContent === 'Asking');
    expect(stageWord?.className).toMatch(/text-xl/);
    expect(stageWord?.className).toMatch(/font-bold/);
    expect(text()).toContain('UC Recruit (University of California)· 10 campuses· asking…');
    expect(text()).toContain('2 academic job boards and 1 university career sites are asked.');
    expect(text()).not.toContain('found so far'); // nothing about employers before any is found

    await fire('engine:jobs:searchProgress', {
      source: 'ucrecruit',
      status: 'partial',
      done: 1,
      total: 3,
      jobs: [{ id: 'u1', title: 'Lecturer - Chemistry', company: 'UC Irvine', location: 'Irvine, CA', canonicalUrl: 'https://recruit.ap.uci.edu/JPF1' }],
    });
    expect(text()).toContain('1 of 3 have answered');
    expect(text()).toContain('slow, 1 job so far');
    expect(text()).toContain('1 employer found so far is a college in the list.');

    await fire('engine:matching:rankProgress', { done: 1, total: 1 });
    expect(text()).toContain('Scoring the jobs against your profile (1 of 1)');

    // The search finished.
    await render(false, client);
    await flush();
    expect(text()).toContain('Search finished: 1 job from 1 employers');
    // Honest about what is read.
    expect(text()).toContain('for every other college it links to the job page');
  });

  it('shows the last search as a thin bar after it, and opens the details again', async () => {
    useSearchScanStore.setState({
      scan: { phase: 'done', sources: [
        { id: 'higheredjobs', name: 'HigherEdJobs', kind: 'academic', status: 'ok', jobs: 12 },
        { id: 'ucrecruit', name: 'UC Recruit', kind: 'academic', status: 'partial', jobs: 4 },
        { id: 'csucareers', name: 'CSU Careers', kind: 'academic', status: 'failed', jobs: 0 },
      ], sourcesDone: 3, sourcesTotal: 3, jobs: 16, employers: ['example college', 'other university'], scored: 16, scoreTotal: 16 },
      hits: [], collegesFound: 2, running: false, finishedAt: Date.now() - 60_000,
    });
    await render(false);
    await flush();
    const text = () => container.textContent ?? '';
    expect(text()).toContain('Last search: 16 jobs from 2 employers');
    expect(text()).toContain('3 good matches');
    expect(text()).toContain('1 slow');
    expect(text()).toContain('1 no answer');
    expect(text()).not.toContain('Hide details'); // thin: no source list
    const details = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Details'))!;
    await act(async () => details.click());
    await flush();
    expect(text()).toContain('Hide details');
    expect(text()).toContain('UC Recruit');
  });
});
