// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const skipMock = vi.fn();
const submitMock = vi.fn();

const { APPS } = vi.hoisted(() => ({
  APPS: [
    { id: 'a1', jobId: 'j1', status: 'needs_review', stopReason: null, stopMessage: null },
    { id: 'a2', jobId: 'j2', status: 'failed', stopReason: 'login_wall', stopMessage: null },
    { id: 'a3', jobId: 'j3', status: 'ready_to_fill', stopReason: null, stopMessage: null },
  ],
}));

vi.mock('../../../bindings.js', () => ({
  commands: {
    applicationsGetAll: vi.fn().mockResolvedValue({ status: 'ok', data: APPS }),
    applicationsSkipReview: (...args: unknown[]) => skipMock(...args),
    applicationsSubmitReviewed: (...args: unknown[]) => submitMock(...args),
    applicationsExecuteReview: vi.fn().mockResolvedValue({ status: 'ok', data: {} }),
    pipelineCancel: vi.fn().mockResolvedValue({ status: 'ok', data: null }),
  },
}));

vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));

vi.mock('react-i18next', async () => {
  const en = (await import('../../../i18n/en.json')).default as Record<string, unknown>;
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

import { BatchPanel } from '../BatchPanel.js';
import { useBatchStore } from '../../../stores/batchStore.js';

describe('BatchPanel', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    skipMock.mockReset().mockResolvedValue({ status: 'ok', data: {} });
    submitMock.mockReset();
    useBatchStore.setState({
      phase: 'filling',
      jobs: [
        { id: 'j1', title: 'Senior Frontend Engineer', company: 'Acme' },
        { id: 'j2', title: 'React Developer', company: 'Globex' },
        { id: 'j3', title: 'UI Engineer', company: 'Initech' },
      ],
      appIds: ['a1', 'a2', 'a3'],
      skippedByUser: [],
      error: null,
      minimized: false,
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useBatchStore.getState().dismiss();
  });

  it('shows ready, skipped (with reason) and waiting rows, and Skip opens the next one', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <BatchPanel />
        </QueryClientProvider>
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    const text = container.textContent ?? '';
    expect(text).toContain('Applying to 3 jobs');
    expect(text).toContain('Ready for you');
    expect(text).toContain('Skipped');
    expect(text).toContain('Waiting');
    expect(text).toContain('asks you to sign in first'); // login_wall reason shown on the skipped row

    const skipBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Skip');
    expect(skipBtn).toBeTruthy();
    await act(async () => skipBtn!.click());

    expect(skipMock).toHaveBeenCalledWith('a1');
    expect(useBatchStore.getState().skippedByUser).toContain('a1');
    expect(submitMock).not.toHaveBeenCalled();
  });
});
