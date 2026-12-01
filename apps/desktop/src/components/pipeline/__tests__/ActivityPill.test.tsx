// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const applicationsPrepareMock = vi.fn();
const applicationsFillMock = vi.fn();

vi.mock('../../../bindings.js', () => ({
  commands: {
    applicationsPrepare: (...args: unknown[]) => applicationsPrepareMock(...args),
    applicationsFill: (...args: unknown[]) => applicationsFillMock(...args),
    applicationsCloseAll: vi.fn().mockResolvedValue({ status: 'ok', data: 0 }),
    jobsDiscover: vi.fn(),
  },
}));

vi.mock('react-i18next', async () => {
  const en = (await import('../../../i18n/en.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>(
      (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
      en
    );
  const t = (key: string, opts: Record<string, unknown> = {}) => {
    const pluralKey =
      typeof opts.count === 'number' ? `${key}_${opts.count === 1 ? 'one' : 'other'}` : undefined;
    const raw = (pluralKey && lookup(pluralKey)) ?? lookup(key) ?? opts.defaultValue ?? key;
    return String(raw).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts[name] ?? ''));
  };
  return {
    initReactI18next: { type: '3rdParty', init: () => {} },
    useTranslation: () => ({ t, i18n: { language: 'en' } }),
  };
});

import { ActivityPill } from '../ActivityPill.js';
import { usePipelineStore } from '../../../stores/pipelineStore.js';
import { useAppStore } from '../../../stores/appStore.js';

describe('ActivityPill discovery -> Jobs page flow', () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient();

    applicationsPrepareMock.mockReset();
    applicationsFillMock.mockReset();

    useAppStore.setState({ demoMode: false, currentView: 'home' } as any);
    usePipelineStore.setState({
      isVisible: true,
      isRunning: false,
      isCancelled: false,
      status: 'discovered',
      steps: { discover: 'done', tailor: 'pending', prefill: 'pending' },
      discoveredJobs: [
        {
          id: 'job_1',
          title: 'Senior Frontend Engineer',
          company: 'Stripe',
          applyUrl: 'https://boards.greenhouse.io/stripe/jobs/1',
          atsType: 'greenhouse',
          matchScore: 92,
          matchedSkills: ['React', 'TypeScript'],
          itemStatus: 'pending',
        },
        {
          id: 'job_2',
          title: 'Frontend Platform Engineer',
          company: 'GitLab',
          applyUrl: 'https://job-boards.greenhouse.io/gitlab/jobs/2',
          atsType: 'greenhouse',
          matchScore: 86,
          matchedSkills: ['TypeScript'],
          itemStatus: 'pending',
        },
      ],
      currentItemIndex: 0,
      totalItems: 2,
      currentItemLabel: '',
      errorMessage: null,
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('sends discovered jobs to the Jobs page instead of applying from the drawer', async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ActivityPill />
        </QueryClientProvider>
      );
    });

    // The pill now offers the list, and clicking it opens the Jobs page.
    const pillButton = container.querySelector('button');
    expect(pillButton?.textContent).toContain('2 matching jobs · View list');
    await act(async () => {
      pillButton!.click();
    });

    expect(useAppStore.getState().currentView).toBe('jobs');
    expect(usePipelineStore.getState().isVisible).toBe(false);
    expect(applicationsPrepareMock).not.toHaveBeenCalled();
    expect(applicationsFillMock).not.toHaveBeenCalled();
  });
});
