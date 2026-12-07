// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CollegeCareers, loadCollegeDirectory, setCollegeCareersForTests } from '@kaarjoo/shared';

vi.mock('react-i18next', async () => {
  const en = (await import('../../../i18n/en.json')).default as Record<string, unknown>;
  const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), en);
  const t = (key: string, opts: Record<string, unknown> = {}) => {
    const pluralKey = typeof opts.count === 'number' ? `${key}_${opts.count === 1 ? 'one' : 'other'}` : undefined;
    const raw = (pluralKey && lookup(pluralKey)) ?? lookup(key) ?? key;
    return String(raw).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts[name] ?? ''));
  };
  return { initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

import { CollegeJobPagesDialog } from '../CollegeJobPagesDialog.js';

const flush = async () => {
  for (let i = 0; i < 8; i++) await act(async () => Promise.resolve());
};

describe('the job pages of every US college', () => {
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
    setCollegeCareersForTests(null);
  });

  it('lists the colleges with a link to each job page, read by the app or opened by the person', async () => {
    const dir = await loadCollegeDirectory();
    const tulsa = dir.colleges.find((c) => c.name === 'University of Tulsa')!;
    const other = dir.colleges.find((c) => c.state === 'OK' && c.id !== tulsa.id && !c.districtOffice)!;
    setCollegeCareersForTests(
      CollegeCareers.fromTsv(
        [
          `${tulsa.id}\toracle\thttps://example-tulsa.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1\texample-tulsa.fa.ocs.oraclecloud.com|CX_1`,
          `${other.id}\tpeopleadmin\thttps://jobs.example.edu/postings/search\t`,
        ].join('\n')
      )
    );
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <CollegeJobPagesDialog onClose={() => {}} />
        </QueryClientProvider>
      );
    });
    // Waits for the count, not just the words: on a slow runner the line first read "0 colleges in
    // the list" while the college directory was still loading (Windows CI, 2026-12-07).
    const listed = /\d,\d{3} colleges in the list/;
    for (let i = 0; i < 400 && !listed.test(container.textContent ?? ''); i++) await act(async () => new Promise((r) => setTimeout(r, 25)));
    await flush();
    expect(container.textContent).toMatch(/\d,\d{3} colleges in the list\. The app reads 1 of their job pages itself in each search; 1 more have a job page/);

    const search = container.querySelector('input[aria-label="Search by name or city"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(search, 'University of Tulsa');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    const row = [...container.querySelectorAll('li')].find((li) => li.textContent?.includes('University of Tulsa'))!;
    expect(row.textContent).toContain('read by the app');
    expect(row.querySelector('a')?.getAttribute('href')).toBe('https://example-tulsa.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1');
    expect(row.querySelector('a')?.textContent).toContain('Open job page');
  });
});
