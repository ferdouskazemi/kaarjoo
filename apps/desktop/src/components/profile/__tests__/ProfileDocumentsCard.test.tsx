// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async () => {
  const en = (await import('../../../i18n/en.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown => key.split('.').reduce<unknown>((n, p) => (n && typeof n === 'object' ? (n as Record<string, unknown>)[p] : undefined), en);
  const t = (key: string, o: Record<string, unknown> = {}) => String(lookup(key) ?? key).replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(o[k] ?? ''));
  return { initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

// Made-up documents.
const store: Record<string, string> = {};
vi.mock('../../../bindings.js', () => ({
  commands: {
    profileGet: vi.fn().mockResolvedValue({ status: 'ok', data: { id: 'p1', contact: { fullName: 'Robert Hayes' }, experiences: [], education: [] } }),
    settingsGetAll: vi.fn(async () => ({ status: 'ok', data: { ...store } })),
    settingsSet: vi.fn(async (k: string, v: string) => {
      store[k] = v;
      return { status: 'ok', data: null };
    }),
  },
}));

import { ProfileDocumentsCard } from '../ProfileDocumentsCard.js';

const flush = async () => {
  for (let i = 0; i < 6; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};

describe('ProfileDocumentsCard', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    store['profile.documents'] = JSON.stringify({
      credentials: [
        { id: 'c1', kind: 'certificate', name: 'Certified Welding Inspector (CWI)', issuer: 'Example Welding Institute', holder: 'Robert Hayes', issued: '2019-03', expires: '2028-03', credentialId: 'CWI-1902847', source: 'document', documentId: 'd1' },
        { id: 'c2', kind: 'certificate', name: 'OSHA 30-Hour Construction Safety', holder: 'John Miller', source: 'document', documentId: 'd2' },
      ],
      documents: [
        { id: 'd1', fileName: 'cwi.png', filePath: 'C:/x/d1.png', kind: 'certificate', summary: 'Certified Welding Inspector (CWI)' },
        { id: 'd3', fileName: 'transcript.pdf', filePath: 'C:/x/d3.pdf', kind: 'transcript', summary: '8 courses' },
      ],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('lists credentials and files, flags someone else\'s certificate, and lets the user confirm it', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => root.render(<QueryClientProvider client={qc}><ProfileDocumentsCard /></QueryClientProvider>));
    await flush();
    const text = container.textContent ?? '';
    expect(text).toContain('Certified Welding Inspector (CWI)');
    expect(text).toContain('Example Welding Institute · issued 2019-03 · expires 2028-03 · #CWI-1902847');
    expect(text).toContain('Issued to John Miller, not Robert Hayes: not used for matching.');
    expect(text).toContain('transcript.pdf');
    const confirm = [...container.querySelectorAll('button')].find((b) => b.textContent === 'It is mine')!;
    await act(async () => confirm.click());
    await flush();
    expect(JSON.parse(store['profile.documents']).credentials[1].confirmed).toBe(true);
  });
});
