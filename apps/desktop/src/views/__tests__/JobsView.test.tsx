// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const applicationsPrepareMock = vi.fn();
const applicationsFillMock = vi.fn();
const jobsSearchMock = vi.fn();
const jobsGetAllMock = vi.fn();
const jobsCompanyLogosMock = vi.fn();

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
      data: {
        id: 'p1',
        targetTitles: ['Frontend Engineer'],
        skills: [{ name: 'React' }],
        contact: {},
        experiences: [],
      },
    }),
    settingsGetAll: vi.fn().mockResolvedValue({ status: 'ok', data: {} }),
    jobsGetAll: (...args: unknown[]) => jobsGetAllMock(...args),
    jobsSearch: (...args: unknown[]) => jobsSearchMock(...args),
    jobsCompanyLogos: (...args: unknown[]) => jobsCompanyLogosMock(...args),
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
    key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), en);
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
import { resetSearchScanStore, useSearchScanStore } from '../../stores/searchScanStore.js';

// The page always shows the search bar, which reads the list of 4,000 US colleges once: on a busy
// computer (the whole suite at once) the first test that renders it takes more than 5 s.
vi.setConfig({ testTimeout: 20_000 });
import { useBatchStore } from '../../stores/batchStore.js';
import { resetLogoStore } from '../../stores/logoStore.js';
import { commands } from '../../bindings.js';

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
    jobsGetAllMock.mockReset();
    jobsGetAllMock.mockResolvedValue({ status: 'ok', data: SAVED_JOBS });
    jobsCompanyLogosMock.mockReset();
    jobsCompanyLogosMock.mockImplementation(async (items: Array<{ company: string }>) => ({
      status: 'ok',
      data: items.map((i) => ({ company: i.company, dataUrl: null })),
    }));
    resetLogoStore();
    resetSearchScanStore();
    useBatchStore.getState().dismiss();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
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

  const tabCount = (label: string) => {
    const tab = Array.from(container.querySelectorAll('[role="tab"], button')).find((b) => b.textContent?.startsWith(label));
    return Number(tab?.textContent?.replace(label, '').trim());
  };
  const rowTitles = () => Array.from(container.querySelectorAll('ul[role="list"] li')).map((li) => li.textContent ?? '');

  it('shows every good match the tab counts, with manual-only jobs marked and not selectable', async () => {
    await render();
    const text = container.textContent ?? '';
    expect(text).toContain('Senior Frontend Engineer');
    expect(text).toContain('React Developer'); // manual-only (LinkedIn) is listed, not hidden
    expect(text).not.toContain('Office Manager'); // below 55%: only on the "All" tab
    expect(jobsSearchMock).not.toHaveBeenCalled(); // saved jobs exist, so no automatic search

    // Regression: the tab said "71" while the list was empty because manual jobs were hidden.
    expect(tabCount('Good matches')).toBe(rowTitles().length);
    expect(rowTitles().length).toBe(3);

    expect(text).toContain('Manual only');
    const manualBox = container.querySelector('input[aria-label="Select React Developer at Company j_manual"]') as HTMLInputElement;
    expect(manualBox.disabled).toBe(true);

    const fillableOnly = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Only jobs Kaarjoo can fill'));
    await act(async () => fillableOnly!.click());
    expect(container.textContent).not.toContain('React Developer');
    expect(tabCount('Good matches')).toBe(rowTitles().length);
    expect(rowTitles().length).toBe(2);
  });

  it('explains when none of the good matches can be filled instead of claiming there are none', async () => {
    jobsGetAllMock.mockResolvedValueOnce({
      status: 'ok',
      data: SAVED_JOBS.filter((j) => j.id === 'j_manual' || j.id === 'j_weak'),
    });
    await render();
    const text = container.textContent ?? '';
    expect(text).not.toContain('No good matches yet');
    expect(text).toContain('React Developer');
    expect(text).toContain("Kaarjoo can't fill the form for this job");
    expect(tabCount('Good matches')).toBe(1);
  });

  it('opens a manual-only job with an apply-on-site link and never shows a made-up score', async () => {
    jobsGetAllMock.mockResolvedValueOnce({
      status: 'ok',
      data: SAVED_JOBS.map((j) => (j.id === 'j_manual' ? { ...j, matchScore: null } : j)),
    });
    await render();
    await act(async () => setTabAll());
    const row = Array.from(container.querySelectorAll('ul[role="list"] li')).find((li) => li.textContent?.includes('React Developer')) as HTMLElement;
    await act(async () => row.click());
    const dialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('Not scored yet');
    expect(dialog.textContent).not.toMatch(/88%|Kubernetes Operator SDK/);
    const applyLink = Array.from(dialog.querySelectorAll('a')).find((a) => a.textContent?.includes('Apply on the site'));
    expect(applyLink?.getAttribute('href')).toBe('https://www.linkedin.com/jobs/view/3');
    expect(dialog.textContent).not.toContain('Review Mode Apply');
  });

  it('lists a role posted in several cities once and applies to that one posting only', async () => {
    const base = SAVED_JOBS.find((j) => j.id === 'j_top')!;
    jobsGetAllMock.mockResolvedValueOnce({
      status: 'ok',
      data: [
        { ...base, id: 'clera_sf', company: 'Clera', title: 'Founding Engineer', location: 'San Francisco', matchScore: 80 },
        { ...base, id: 'clera_nyc', company: 'Clera', title: 'Founding Engineer', location: 'New York', matchScore: 86 },
        { ...base, id: 'clera_sea', company: 'Clera', title: 'Founding Engineer', location: 'Seattle', matchScore: 82 },
      ],
    });
    applicationsPrepareMock.mockResolvedValue({ status: 'ok', data: [{ id: 'a1', jobId: 'clera_nyc' }] });
    applicationsFillMock.mockResolvedValue({ status: 'ok', data: [] });
    await render();
    expect(rowTitles()).toHaveLength(1);
    expect(tabCount('Good matches')).toBe(1);
    expect(container.textContent).toContain('Also in 2 other locations');

    const selectAll = container.querySelector('input[aria-label="Select all jobs in this list"]') as HTMLInputElement;
    await act(async () => selectAll.click());
    const startBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Prepare & apply (1)'));
    await act(async () => startBtn!.click());
    await flush();
    expect(applicationsPrepareMock).toHaveBeenCalledWith(['clera_nyc']); // the best match, once
  });

  const setTabAll = () => {
    const allTab = Array.from(container.querySelectorAll('[role="tab"], button')).find((b) => b.textContent?.startsWith('All jobs')) as HTMLElement;
    allTab.click();
  };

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

    const startBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Prepare & apply (2)'));
    expect(startBtn).toBeTruthy();
    await act(async () => startBtn!.click());
    await flush();

    expect(applicationsPrepareMock).toHaveBeenCalledWith(['j_top', 'j_low']);
    expect(applicationsFillMock).toHaveBeenCalledWith(['a_top', 'a_low']);
    expect(useBatchStore.getState().phase).toBe('filling');
  });

  it("shows the board's posting date, labels old postings, filters by age and sorts newest first", async () => {
    // Regression for 2026-12-01: the date shown was the day Kaarjoo first saw the job.
    const base = SAVED_JOBS.find((j) => j.id === 'j_top')!;
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    jobsGetAllMock.mockResolvedValue({
      status: 'ok',
      data: [
        { ...base, id: 'old', company: 'Old Co', title: 'Frontend Engineer A', postedAt: daysAgo(120), matchScore: 95 },
        { ...base, id: 'fresh', company: 'Fresh Co', title: 'Frontend Engineer B', postedAt: daysAgo(3), matchScore: 80 },
        { ...base, id: 'nodate', company: 'Nodate Co', title: 'Frontend Engineer C', postedAt: null, matchScore: 85 },
      ],
    });
    await render();
    const rows = () => rowTitles();
    // Newest posting first by default (owner's request), undated last.
    expect(rows().map((r) => r.match(/(Old|Fresh|Nodate) Co/)?.[1])).toEqual(['Fresh', 'Old', 'Nodate']);
    const old = rows().find((r) => r.includes('Old Co'))!;
    expect(old).toContain('Old posting');
    expect(old).toMatch(/Posted .*months? ago/);
    expect(rows().find((r) => r.includes('Fresh Co'))).not.toContain('Old posting');
    expect(rows().find((r) => r.includes('Nodate Co'))).toContain('No posting date');

    const sort = container.querySelector('select[aria-label="Sort"]') as HTMLSelectElement;
    await act(async () => {
      sort.value = 'match';
      sort.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(rows()[0]).toContain('Old Co'); // best match first

    const posted = container.querySelector('select[aria-label="Posted"]') as HTMLSelectElement;
    await act(async () => {
      posted.value = '30';
      posted.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain('Fresh Co');
  });

  it('puts the newest posting first and breaks ties by match score', async () => {
    const base = SAVED_JOBS.find((j) => j.id === 'j_top')!;
    const day = new Date(Date.now() - 2 * 86_400_000).toISOString();
    jobsGetAllMock.mockResolvedValue({
      status: 'ok',
      data: [
        { ...base, id: 'lower', company: 'Lower Co', title: 'Frontend Engineer A', postedAt: day, matchScore: 70 },
        { ...base, id: 'higher', company: 'Higher Co', title: 'Frontend Engineer B', postedAt: day, matchScore: 90 },
        { ...base, id: 'older', company: 'Older Co', title: 'Frontend Engineer C', postedAt: new Date(Date.now() - 9 * 86_400_000).toISOString(), matchScore: 99 },
      ],
    });
    await render();
    expect(rowTitles().map((r) => r.match(/(Lower|Higher|Older) Co/)?.[1])).toEqual(['Higher', 'Lower', 'Older']);
  });

  it("shows each company's logo, and initials when it has none", async () => {
    const pixel = 'data:image/png;base64,iVBORw0KGgo=';
    jobsCompanyLogosMock.mockImplementation(async (items: Array<{ company: string }>) => ({
      status: 'ok',
      data: items.map((i) => ({ company: i.company, dataUrl: i.company === 'Company j_top' ? pixel : null, small: false })),
    }));
    await render();
    await flush();
    const requested = jobsCompanyLogosMock.mock.calls.flatMap((c) => c[0] as Array<{ company: string; canonicalUrl: string }>);
    expect(requested.map((r) => r.company).sort()).toEqual(['Company j_low', 'Company j_manual', 'Company j_top']);
    expect(requested.find((r) => r.company === 'Company j_top')?.canonicalUrl).toBe('https://boards.greenhouse.io/acme/jobs/2');
    const topRow = Array.from(container.querySelectorAll('ul[role="list"] li')).find((li) => li.textContent?.includes('Senior Frontend Engineer'))!;
    expect(topRow.querySelector('[data-testid="company-logo"] img')?.getAttribute('src')).toBe(pixel);
    const lowRow = Array.from(container.querySelectorAll('ul[role="list"] li')).find((li) => li.textContent?.includes('Frontend Engineer (low)'))!;
    expect(lowRow.querySelector('[data-testid="company-logo"]')).toBeNull();
    expect(lowRow.textContent).toContain('C'); // the initial instead
  });

  it('marks the jobs the latest search found for the first time and filters to them', async () => {
    const base = SAVED_JOBS.find((j) => j.id === 'j_top')!;
    jobsGetAllMock.mockResolvedValue({
      status: 'ok',
      data: [
        { ...base, id: 'seen', company: 'Seen Co', title: 'Frontend Engineer A', firstSeen: '2026-11-20 10:00:00' },
        { ...base, id: 'new1', company: 'New Co', title: 'Frontend Engineer B', firstSeen: '2026-12-02 08:00:00' },
        { ...base, id: 'new2', company: 'Newer Co', title: 'Frontend Engineer C', firstSeen: '2026-12-02 08:00:20' },
      ],
    });
    await render();
    const rows = () => rowTitles();
    expect(rows().find((r) => r.includes('New Co'))).toContain('New');
    expect(rows().find((r) => r.includes('Seen Co'))).not.toMatch(/\bNew\b/);
    const newChip = Array.from(container.querySelectorAll('button[aria-pressed]')).find((b) => b.textContent?.startsWith('New'))!;
    expect(newChip.textContent).toContain('2');
    await act(async () => (newChip as HTMLButtonElement).click());
    expect(rows()).toHaveLength(2);
    expect(rows().join(' ')).not.toContain('Seen Co');
  });

  it('shows the jobs a running search finds at the top of the one list, not in a second panel', async () => {
    // 2026-12-05: the jobs appeared twice, in a "Found N jobs" panel and in the list.
    let finish: (v: unknown) => void = () => {};
    jobsSearchMock.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await render();
    const find = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Find new jobs'))!;
    await act(async () => find.click());
    await flush();
    await act(async () => useSearchScanStore.getState().addJobs([{ id: 'arr1', title: 'Chemistry Lecturer', company: 'Example College', location: 'Example City, CA', arrivedAt: Date.now() }]));
    await flush();
    const list = container.querySelector('ul[aria-label="Jobs arriving now"]');
    expect(list?.textContent).toContain('Chemistry Lecturer');
    expect(list?.textContent).toContain('scoring…');
    expect(container.textContent).not.toMatch(/Found d+ jobs ·/); // no second panel
    await act(async () => finish({ status: 'ok', data: { jobs: [], sources: [] } }));
    await flush();
    expect(container.querySelector('ul[aria-label="Jobs arriving now"]')).toBeNull();
  });

  it('says how many new jobs a search found', async () => {
    const base = SAVED_JOBS.find((j) => j.id === 'j_top')!;
    const before = [{ ...base, id: 'old1', company: 'Old Co', title: 'Frontend Engineer A' }];
    const after = [...before, { ...base, id: 'n1', company: 'N1', title: 'Frontend Engineer B', matchScore: 90 }, { ...base, id: 'n2', company: 'N2', title: 'Frontend Engineer C', matchScore: 30 }];
    jobsGetAllMock.mockResolvedValue({ status: 'ok', data: before });
    jobsSearchMock.mockResolvedValue({ status: 'ok', data: { jobs: [], sources: [] } });
    await render();
    jobsGetAllMock.mockResolvedValue({ status: 'ok', data: after });
    const find = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Find new jobs'))!;
    await act(async () => find.click());
    await flush();
    await flush();
    expect(jobsSearchMock).toHaveBeenCalledWith(expect.objectContaining({ limit: 300 }));
    expect(container.textContent).toContain('Found 2 new jobs; 1 of them good matches.');
  });

  it('names a site that was too slow to finish instead of treating it as fine', async () => {
    // 2026-12-05: a slow board ran out of time with no jobs and the search said nothing.
    const base = SAVED_JOBS.find((j) => j.id === 'j_top')!;
    jobsGetAllMock.mockResolvedValue({ status: 'ok', data: [{ ...base, id: 'old1', company: 'Old Co', title: 'Frontend Engineer A' }] });
    jobsSearchMock.mockResolvedValue({
      status: 'ok',
      data: {
        jobs: [],
        sources: [
          { id: 'greenhouse:acme', status: 'ok', error: null, name: 'Acme', timedOut: null },
          { id: 'csucareers', status: 'failed', error: 'CSU Careers did not finish within 45 s', name: 'CSU Careers', timedOut: true },
        ],
      },
    });
    await render();
    const find = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Find new jobs'))!;
    await act(async () => find.click());
    await flush();
    await flush();
    expect(container.textContent).toContain('CSU Careers was slow and did not finish, so some of its jobs may be missing.');
    expect(container.textContent).not.toMatch(/job source failed/); // a slow site is not counted as an error too
  });

  it("marks a job whose conditions the profile does not meet, using the Application answers", async () => {
    const base = SAVED_JOBS.find((j) => j.id === 'j_top')!;
    // Every reader of the settings (the list and the search bar) gets the same answers.
    const settingsMock = commands.settingsGetAll as unknown as { mockResolvedValue: (v: unknown) => void };
    settingsMock.mockResolvedValue({
      status: 'ok',
      data: { 'pref.answers': JSON.stringify({ visa_sponsorship: 'Yes' }) },
    });
    jobsGetAllMock.mockResolvedValue({
      status: 'ok',
      data: [
        { ...base, id: 'novisa', company: 'NoVisa Co', title: 'Frontend Engineer A', descriptionMarkdown: `Requirements:
- React

We are unable to provide visa sponsorship.` },
        { ...base, id: 'fine', company: 'Fine Co', title: 'Frontend Engineer B', descriptionMarkdown: `Requirements:
- React` },
      ],
    });
    await render();
    await flush();
    expect(rowTitles().find((r) => r.includes('NoVisa Co'))).toContain('No visa sponsorship');
    expect(rowTitles().find((r) => r.includes('Fine Co'))).not.toContain('visa');
    settingsMock.mockResolvedValue({ status: 'ok', data: {} });
  });
});
