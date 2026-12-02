// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApplicationRecord } from '@kaarjoo/shared';

vi.mock('react-i18next', async () => {
  const en = (await import('../../../i18n/en.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), en);
  const t = (key: string, opts: Record<string, unknown> = {}) =>
    String(lookup(key) ?? opts.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts[name] ?? ''));
  return { initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t, i18n: { language: 'en', dir: () => 'ltr' } }) };
});

import { KanbanBoard } from '../KanbanBoard.js';

const app = (id: string, status: string, extra: Partial<ApplicationRecord> = {}): ApplicationRecord =>
  ({
    id,
    jobId: `job_${id}`,
    profileId: 'p1',
    company: `Company ${id}`,
    jobTitle: `Role ${id}`,
    atsType: 'greenhouse',
    applyUrl: 'https://example.com/apply',
    status,
    mode: 'review',
    stopReason: 'none',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    ...extra,
  }) as unknown as ApplicationRecord;

describe('KanbanBoard', () => {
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

  it('shows five columns, why an item needs you, and lets you mark it as sent', async () => {
    const onMove = vi.fn();
    const apps = [
      app('a', 'queued'),
      app('b', 'needs_user', { stopReason: 'submit_unverified' as never, stopMessage: 'Submit was clicked but no confirmation appeared. The form shows: Resume/CV is required' }),
      app('c', 'applied'),
      app('d', 'interview'),
      app('e', 'rejected'),
    ];
    act(() => root.render(<KanbanBoard applications={apps} onSelectApplication={() => {}} onMoveStatus={onMove} />));
    const column = (id: string) => container.querySelector(`[data-testid="kanban-column-${id}"]`)!;
    expect([...container.querySelectorAll('[data-testid^="kanban-column-"]')].map((c) => c.getAttribute('data-testid'))).toEqual([
      'kanban-column-todo',
      'kanban-column-action',
      'kanban-column-applied',
      'kanban-column-interview',
      'kanban-column-closed',
    ]);
    expect(column('action').textContent).toContain('Company b');
    expect(column('action').textContent).toContain('Resume/CV is required');
    expect(column('closed').textContent).toContain('Rejected');

    const select = container.querySelector('[data-testid="kanban-card-b"] select') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['', 'applied', 'withdrawn']);
    await act(async () => {
      select.value = 'applied';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onMove).toHaveBeenCalledWith('b', 'applied');
  });
});
