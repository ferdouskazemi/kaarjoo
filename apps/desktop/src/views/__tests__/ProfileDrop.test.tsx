// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 2026-12-05: files dragged from a folder onto the profile page opened the résumé picker and only
// one file could be sent. Now the dropped files themselves are read, every one of them.
let dropHandler: ((event: { payload: { type: string; paths?: string[] } }) => void) | null = null;
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async (cb: typeof dropHandler) => {
      dropHandler = cb;
      return () => (dropHandler = null);
    },
  }),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));

const importDropped = vi.fn();
const importResume = vi.fn();
vi.mock('../../bindings.js', () => ({
  commands: {
    profileGet: vi.fn().mockResolvedValue({ status: 'ok', data: null }),
    settingsGetAll: vi.fn().mockResolvedValue({ status: 'ok', data: {} }),
    profileImportDroppedFiles: (...a: unknown[]) => importDropped(...a),
    profileImportDocuments: vi.fn().mockResolvedValue({ status: 'ok', data: [] }),
    profileImportResume: (...a: unknown[]) => importResume(...a),
    profileClear: vi.fn().mockResolvedValue({ status: 'ok', data: null }),
    profileSave: vi.fn().mockResolvedValue({ status: 'ok', data: null }),
  },
}));

vi.mock('react-i18next', async () => {
  const en = (await import('../../i18n/en.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), en);
  const t = (key: string, opts: Record<string, unknown> = {}) => {
    const pluralKey = typeof opts.count === 'number' ? `${key}_${opts.count === 1 ? 'one' : 'other'}` : undefined;
    const raw = (pluralKey && lookup(pluralKey)) ?? lookup(key) ?? key;
    return String(raw).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts[name] ?? ''));
  };
  return { initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t, i18n: { language: 'en', dir: () => 'ltr' } }) };
});

import { ProfileView } from '../ProfileView.js';

const flush = async () => {
  for (let i = 0; i < 10; i++) await act(async () => Promise.resolve());
};

describe('files dropped on the profile page', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    importDropped.mockReset();
    importResume.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('reads every dropped file, opens no picker, and shows what each was read as', async () => {
    importDropped.mockResolvedValue({
      status: 'ok',
      data: [
        { fileName: '01-Example-CV.pdf', kind: 'resume', summary: null, error: null },
        { fileName: '07-Example-Certificate.png', kind: 'certificate', summary: 'Example Online Teaching, 2023', error: null },
      ],
    });
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ProfileView />
        </QueryClientProvider>
      );
    });
    await flush();
    expect(dropHandler).not.toBeNull();
    expect(container.textContent).toContain('Add several files at once');

    await act(async () => dropHandler!({ payload: { type: 'enter', paths: [] } }));
    await act(async () => dropHandler!({ payload: { type: 'drop', paths: ['C:\\docs\\01-Example-CV.pdf', 'C:\\docs\\07-Example-Certificate.png'] } }));
    await flush();

    expect(importDropped).toHaveBeenCalledWith(['C:\\docs\\01-Example-CV.pdf', 'C:\\docs\\07-Example-Certificate.png']);
    expect(importResume).not.toHaveBeenCalled(); // the single-file résumé picker is not opened
    expect(container.textContent).toContain('07-Example-Certificate.png');
    expect(container.textContent).toContain('Example Online Teaching, 2023');
  });
});
