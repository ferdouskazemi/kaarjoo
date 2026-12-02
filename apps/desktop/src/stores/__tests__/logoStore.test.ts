import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const jobsCompanyLogos = vi.fn();
vi.mock('../../bindings.js', () => ({ commands: { jobsCompanyLogos: (...a: unknown[]) => jobsCompanyLogos(...a) } }));

import { logoKey, resetLogoStore, useLogoStore } from '../logoStore.js';

const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('company logo store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    jobsCompanyLogos.mockReset();
    resetLogoStore();
  });
  afterEach(() => vi.useRealTimers());

  it('asks once per company, in batches of 12, and keeps the answers', async () => {
    jobsCompanyLogos.mockImplementation(async (items: Array<{ company: string }>) => ({
      status: 'ok',
      data: items.map((i) => ({ company: i.company, dataUrl: i.company === 'Acme' ? 'data:image/png;base64,AA==' : null, small: true })),
    }));
    const jobs = [{ company: 'Acme', canonicalUrl: 'https://jobs.lever.co/acme/1', companyLogoUrl: 'https://cdn.example/a.png' }, { company: 'acme ' }];
    for (let i = 0; i < 20; i++) jobs.push({ company: `Company ${i}` });
    useLogoStore.getState().request(jobs);
    await settle();
    expect(jobsCompanyLogos).toHaveBeenCalledTimes(2);
    expect(jobsCompanyLogos.mock.calls[0][0]).toHaveLength(12);
    expect(jobsCompanyLogos.mock.calls[0][0][0]).toEqual({
      company: 'Acme',
      canonicalUrl: 'https://jobs.lever.co/acme/1',
      applyUrl: null,
      atsType: null,
      logoUrl: 'https://cdn.example/a.png',
    });
    const logos = useLogoStore.getState().logos;
    expect(logos[logoKey('Acme')]).toEqual({ dataUrl: 'data:image/png;base64,AA==', small: true });
    expect(logos[logoKey('Company 3')]).toBeNull();

    useLogoStore.getState().request(jobs);
    await settle();
    expect(jobsCompanyLogos).toHaveBeenCalledTimes(2);
  });

  it('asks again later for a company that was still being looked up', async () => {
    jobsCompanyLogos
      .mockResolvedValueOnce({ status: 'ok', data: [{ company: 'Slow', dataUrl: null, pending: true }] })
      .mockResolvedValueOnce({ status: 'ok', data: [{ company: 'Slow', dataUrl: 'data:image/png;base64,AA==' }] });
    useLogoStore.getState().request([{ company: 'Slow' }]);
    await settle();
    expect(logoKey('Slow') in useLogoStore.getState().logos).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    await settle();
    expect(jobsCompanyLogos).toHaveBeenCalledTimes(2);
    expect(useLogoStore.getState().logos[logoKey('Slow')]?.dataUrl).toBe('data:image/png;base64,AA==');
  });
});
