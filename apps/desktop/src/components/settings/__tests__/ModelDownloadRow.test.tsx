// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async () => {
  const en = (await import('../../../i18n/en.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), en);
  const t = (key: string, opts: Record<string, unknown> = {}) =>
    String(lookup(key) ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts[name] ?? ''));
  return { initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

import { ModelDownloadRow } from '../ModelDownloadRow.js';
import type { ModelStatusDto } from '../../../bindings.js';

const model = (over: Partial<ModelStatusDto>): ModelStatusDto => ({
  id: 'qwen3-4b-instruct-q4',
  name: 'Qwen3 4B Instruct (Q4_K_M)',
  role: 'instruct',
  tier: 'lite',
  license: 'Apache-2.0',
  sha256: '',
  fileName: 'Qwen3-4B-Q4_K_M.gguf',
  modelsDir: '',
  localPath: '',
  installed: false,
  partialBytes: 0,
  bundledInApp: false,
  sizeBytes: 2_497_280_256,
  downloadUrl: '',
  minRamGb: 12,
  ...over,
});

// 2026-12-07: an 8 GB computer (the first Mac tester's) was offered Qwen3 4B as "recommended"; it
// made the engine hold 5.5 GB. Now a model that needs more memory than the computer has says so.
describe('a model row in Settings', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (m: ModelStatusDto, computerRamGb: number | undefined) =>
    act(() => {
      root.render(<ModelDownloadRow model={m} starting={false} recommended={false} computerRamGb={computerRamGb} otherBusy={false} onStart={() => {}} onPause={() => {}} />);
    });

  it('says when the computer has less memory than the model needs', () => {
    render(model({}), 8);
    expect(container.textContent).toContain('Needs 12 GB of memory; this computer has 8 GB');
  });

  it('says when a model that fits would be slow because the computer has no usable GPU', () => {
    act(() => {
      root.render(<ModelDownloadRow model={model({})} starting={false} recommended={false} computerRamGb={16} slowHere otherBusy={false} onStart={() => {}} onPause={() => {}} />);
    });
    expect(container.textContent).toContain('Slow on this computer: it has no graphics card the app can use');
    expect(container.textContent).not.toContain('Needs 12 GB');
  });

  it('says nothing where the model fits, or before the computer is known', () => {
    render(model({}), 16);
    expect(container.textContent).not.toContain('Needs');
    render(model({}), undefined);
    expect(container.textContent).not.toContain('Needs');
  });
});
