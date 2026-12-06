import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (ev: { payload: unknown }) => void>();
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, cb: (ev: { payload: unknown }) => void) => {
    handlers.set(name, cb);
    return () => handlers.delete(name);
  }),
}));

let finishDiscovery: (value: unknown) => void = () => {};
vi.mock('../../bindings.js', () => ({
  commands: {
    pipelineStartDiscovery: vi.fn(() => new Promise((resolve) => (finishDiscovery = resolve))),
    pipelineCancel: vi.fn(async () => ({ status: 'ok', data: null })),
  },
}));

import { usePipelineStore } from '../pipelineStore.js';

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
const job = (id: string, company: string, title = 'Frontend Developer') => ({
  id,
  title,
  company,
  canonicalUrl: `https://boards.example/${id}`,
  applyUrl: `https://boards.example/${id}`,
  atsType: 'greenhouse',
});

describe('live discovery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    handlers.clear();
    usePipelineStore.setState({ isRunning: false, status: 'idle', liveJobs: [], liveProgress: null, discoveredJobs: [] });
  });
  afterEach(() => vi.useRealTimers());

  it('shows jobs one by one as each job board answers, then their scores', async () => {
    const run = usePipelineStore.getState().startDiscoveryStage({ profile: {} as never, demoMode: false, onInvalidate: async () => {} });
    await settle();
    expect(usePipelineStore.getState().status).toBe('discovering');

    handlers.get('engine:jobs:searchProgress')!({
      payload: { source: 'greenhouse:acme', status: 'ok', done: 1, total: 4, jobs: [job('a', 'Acme'), job('b', 'Beta'), job('a2', 'Acme')] },
    });
    // Same company and title twice (another city) is shown once.
    expect(usePipelineStore.getState().liveJobs).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(120);
    expect(usePipelineStore.getState().liveJobs.map((j) => j.id)).toEqual(['a']);
    await vi.advanceTimersByTimeAsync(120);
    expect(usePipelineStore.getState().liveJobs.map((j) => j.id)).toEqual(['b', 'a']);
    expect(usePipelineStore.getState().liveProgress).toMatchObject({ phase: 'searching', sourcesDone: 1, sourcesTotal: 4 });

    handlers.get('engine:matching:rankProgress')!({ payload: { done: 10, total: 2 } });
    expect(usePipelineStore.getState().liveProgress?.phase).toBe('scoring');

    finishDiscovery({
      status: 'ok',
      data: [
        { ...job('a', 'Acme'), canonicalUrl: 'https://boards.example/a', matchScore: 81.6, location: null },
        { ...job('b', 'Beta'), canonicalUrl: 'https://boards.example/b', matchScore: 40, location: null },
      ],
    });
    await vi.advanceTimersByTimeAsync(1500);
    await run;
    const state = usePipelineStore.getState();
    expect(state.status).toBe('discovered');
    expect(state.liveProgress?.phase).toBe('done');
    expect(Object.fromEntries(state.liveJobs.map((j) => [j.id, j.matchScore]))).toEqual({ a: 82, b: 40 });
    expect(handlers.size).toBe(0); // stopped listening
  });
});
