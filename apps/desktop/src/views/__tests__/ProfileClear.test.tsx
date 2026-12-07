// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The test environment has no device storage; the stores that save to it get an in-memory one.
vi.hoisted(() => {
  if (typeof globalThis.localStorage?.setItem !== 'function') {
    const data = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, String(v)),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: (i: number) => Array.from(data.keys())[i] ?? null,
        get length() {
          return data.size;
        },
      },
    });
  }
});

// 2026-12-06: "Clear Profile" is a fresh start (it also removes the jobs found for the profile and
// the chosen career track), so it asks first; Cancel changes nothing.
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
const profileClear = vi.fn();
const savedProfile = {
  id: 'p1', version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  contact: { fullName: 'Example Person', email: 'person@example.com', phone: null, location: null, linkedinUrl: null, githubUrl: null, portfolioUrl: null, provenance: null },
  summary: null, experiences: [], education: [], skills: [], languages: [], certifications: [], workAuthorization: [], targetTitles: ['Front-End Developer'], issues: [],
};
vi.mock('../../bindings.js', () => ({
  commands: {
    profileGet: vi.fn(async () => ({ status: 'ok', data: savedProfile })),
    settingsGetAll: vi.fn().mockResolvedValue({ status: 'ok', data: {} }),
    profileImportDroppedFiles: (...a: unknown[]) => importDropped(...a),
    profileImportDocuments: vi.fn().mockResolvedValue({ status: 'ok', data: [] }),
    profileImportResume: (...a: unknown[]) => importResume(...a),
    profileClear: (...a: unknown[]) => profileClear(...a),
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

describe('Clear Profile', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    profileClear.mockReset();
    profileClear.mockResolvedValue({ status: 'ok', data: null });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  // The question opens in a dialog rendered into <body>, so buttons are looked up there.
  const button = (label: string) => Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');

  it('asks before clearing, and Cancel keeps everything', async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ProfileView />
        </QueryClientProvider>
      );
    });
    // The saved profile loads first; then its header shows the button.
    await vi.waitFor(
      async () => {
        await act(async () => Promise.resolve());
        expect(button('Clear Profile')).toBeDefined();
      },
      { timeout: 5000, interval: 50 }
    );
    const clear = button('Clear Profile');
    await act(async () => clear!.click());
    // 2026-12-07: the question was an inline box in the 48px top bar; its wrapped text went under
    // the window edge and the steps bar, out of reach. It is a modal dialog outside the view now.
    const open = dialog();
    expect(open).not.toBeNull();
    expect(container.contains(open)).toBe(false);
    expect(open!.getAttribute('aria-label')).toBe('Clear the profile for a fresh start?');
    expect(open!.textContent).toContain('the jobs found for it and the chosen career track are removed');
    expect(document.activeElement?.textContent?.trim()).toBe('Cancel');
    expect(profileClear).not.toHaveBeenCalled();

    await act(async () => button('Cancel')!.click());
    expect(profileClear).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    expect(document.body.textContent).not.toContain('the jobs found for it');

    // Esc closes it too, without clearing.
    await act(async () => button('Clear Profile')!.click());
    expect(dialog()).not.toBeNull();
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(dialog()).toBeNull();
    expect(profileClear).not.toHaveBeenCalled();

    await act(async () => button('Clear Profile')!.click());
    await act(async () => button('Clear')!.click());
    await flush();
    expect(profileClear).toHaveBeenCalledTimes(1);
  });
});
