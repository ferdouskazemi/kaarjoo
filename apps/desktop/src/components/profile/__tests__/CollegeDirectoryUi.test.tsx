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
  const t = (key: string, opts: Record<string, unknown> = {}) => String(lookup(key) ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts[name] ?? ''));
  return { initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

const store: Record<string, string> = {};
vi.mock('../../../bindings.js', () => ({
  commands: {
    settingsGetAll: vi.fn(async () => ({ status: 'ok', data: { ...store } })),
    settingsSet: vi.fn(async (key: string, value: string) => {
      store[key] = value;
      return { status: 'ok', data: null };
    }),
  },
}));

import { HomeDistanceSetting } from '../HomeDistanceSetting.js';
import { BrowsePortalsCard } from '../BrowsePortalsCard.js';

const flush = async () => {
  for (let i = 0; i < 10; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};
/** Waits until the page shows `text` (the college list loads on first use, slower under load). */
const waitForText = async (container: HTMLElement, text: string, ms = 8000) => {
  const end = Date.now() + ms;
  while (!(container.textContent ?? '').includes(text) && Date.now() < end) await act(async () => await new Promise((r) => setTimeout(r, 25)));
};
function typeInto(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('college directory in the app', () => {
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
  const render = async (el: React.ReactElement) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => root.render(<QueryClientProvider client={qc}>{el}</QueryClientProvider>));
    await flush();
  };

  it('places a home ZIP code with the bundled list and saves it', async () => {
    await render(<HomeDistanceSetting />);
    const zip = container.querySelector('#academic-home-zip') as HTMLInputElement;
    typeInto(zip, '91106');
    await waitForText(container, 'Home placed at ZIP 91106');
    expect(container.textContent).toContain('Home placed at ZIP 91106');
    await act(async () => {
      zip.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    await flush();
    expect(JSON.parse(store['pref.academic.home'])).toEqual({ zip: '91106', speedMph: 35 });
  });

  it('finds a college by name and links its own website', async () => {
    await render(<BrowsePortalsCard />);
    typeInto(container.querySelector('input') as HTMLInputElement, 'Pasadena City');
    await waitForText(container, 'Pasadena City College');
    expect(container.textContent).toContain('Pasadena City College');
    expect(container.textContent).toContain('Community college');
    expect([...container.querySelectorAll('a')].some((a) => a.getAttribute('href') === 'https://pasadena.edu')).toBe(true);
  });
});
