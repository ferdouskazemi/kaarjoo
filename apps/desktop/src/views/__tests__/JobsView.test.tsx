// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const applicationsPrepareMock = vi.fn();
const applicationsFillMock = vi.fn();
const jobsSearchMock = vi.fn();

const { SAVED_JOBS } = vi.hoisted(() => {
  const job = (id: string, title: string, score: number, atsType: string, applyUrl: string) => ({
    id,
    sourceId: atsType,
    sourceName: atsType,
    canonicalUrl: applyUrl,
    applyUrl,
    title,
    company: `Company ${id}`,
    location: 'Remote',
    remoteType: 'remote',
    employmentType: null,
    salary: null,
    descriptionMarkdown: 'React and TypeScript role',
    requirements: [],
    postedAt: null,
    expiresAt: null,
    atsType,
    contentHash: `h_${id}`,
    simHash: null,
    matchScore: score,
  });

  const SAVED_JOBS = [
    job('j_low', 'Frontend Engineer (low)', 61, 'lever', 'https://jobs.lever.co/acme/1'),
    job('j_top', 'Senior Frontend Engineer', 92, 'greenhouse', 'https://boards.greenhouse.io/acme/jobs/2'),
    job('j_manual', 'React Developer', 88, 'generic', 'https://www.linkedin.com/jobs/view/3'),
    job('j_weak', 'Office Manager', 20, 'greenhouse', 'https://boards.greenhouse.io/acme/jobs/4'),
  ];
  return { SAVED_JOBS };
});

vi.mock('../../bindings.js', () => ({
  commands: {
    profileGet: vi.fn().mockResolvedValue({
      status: 'ok',
      data: { id: 'p1', targetTitles: ['Frontend Engineer'], skills: [{ name: 'React' }], contact: {}, experiences: [] },
    }),
    settingsGetAll: vi.fn().mockResolvedValue({ status: 'ok', data: {} }),
    jobsGetAll: vi.fn().mockResolvedValue({ status: 'ok', data: SAVED_JOBS }),
    jobsSearch: (...args: unknown[]) => jobsSearchMock(...args),
    applicationsPrepare: (...args: unknown[]) => applicationsPrepareMock(...args),
    applicationsFill: (...args: unknown[]) => applicationsFillMock(...args),
    applicationsGetAll: vi.fn().mockResolvedValue({ status: 'ok', data: [] }),
    matchingRecordFeedback: vi.fn().mockResolvedValue({ status: 'ok', data: null }),
    pipelineCancel: vi.fn().mockResolvedValue({ status: 'ok', data: null }),
  },
}));

vi.mock('react-i18next', async () => {
  const en = (await import('../../i18n/en.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>(
      (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
      en
    );
  const t = (key: string, opts: Record<string, unknown> = {}) => {
    const pluralKey = typeof opts.count === 'number' ? `${key}_${opts.count === 1 ? 'one' : 'other'}` : undefined;
    const raw = (pluralKey && lookup(pluralKey)) ?? lookup(key) ?? opts.defaultValue ?? key;
    return String(raw).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts[name] ?? ''));
  };
  return {
    initReactI18next: { type: '3rdParty', init: () => {} },
    useTranslation: () => ({ t, i18n: { language: 'en' } }),
  };
});

import { JobsView } from '../JobsView.js';
import { useBatchStore } from '../../stores/batchStore.js';

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('JobsView: choose jobs and start a batch', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    applicationsPrepareMock.mockReset();
    applicationsFillMock.mockReset();
    jobsSearchMock.mockReset();
    useBatchStore.getState().dismiss();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <JobsView />
        </QueryClientProvider>
      );
    });
    await flush();
    await flush();
  };

  it('lists good matches and hides manual-only jobs until asked, which then cannot be selected', async () => {
    await render();
    let text = container.textContent ?? '';
    expect(text).toContain('Senior Frontend Engineer');
    expect(text).not.toContain('React Developer'); // manual-only (LinkedIn): hidden by default
    expect(text).not.toContain('Office Manager'); // below 55%: only on the "All" tab
    expect(jobsSearchMock).not.toHaveBeenCalled(); // saved jobs exist, so no automatic search

    const showManual = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Show 1 manual-only job')
    );
    expect(showManual).toBeTruthy();
    await act(async () => showManual!.click());

    text = container.textContent ?? '';
    expect(text).toContain('React Developer');
    expect(text).toContain('Manual only');
    const manualBox = container.querySelector(
      'input[aria-label="Select React Developer at Company j_manual"]'
    ) as HTMLInputElement;
    expect(manualBox.disabled).toBe(true);
  });

  it('selects every applicable job and starts the batch best match first', async () => {
    applicationsPrepareMock.mockResolvedValue({
      status: 'ok',
      data: [
        { id: 'a_low', jobId: 'j_low' },
        { id: 'a_top', jobId: 'j_top' },
      ],
    });
    applicationsFillMock.mockResolvedValue({ status: 'ok', data: [] });
    await render();

    const selectAll = container.querySelector('input[aria-label="Select all jobs in this list"]') as HTMLInputElement;
    await act(async () => selectAll.click());

    const startBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Prepare & apply (2)')
    );
    expect(startBtn).toBeTruthy();
    await act(async () => startBtn!.click());
    await flush();

    expect(applicationsPrepareMock).toHaveBeenCalledWith(['j_top', 'j_low']);
    expect(applicationsFillMock).toHaveBeenCalledWith(['a_top', 'a_low']);
    expect(useBatchStore.getState().phase).toBe('filling');
  });
});
