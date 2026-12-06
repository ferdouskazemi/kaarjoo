import { describe, expect, it } from 'vitest';
import { initialScan, scanReducer, sourcesByKind, type ScanEvent } from '../searchScan.js';

// Made-up sources and employers: the animation shows only what the engine's events say.
const plan: ScanEvent = {
  type: 'plan',
  plan: {
    companyBoards: 7206,
    sources: [
      { id: 'insidehighered', name: 'Inside Higher Ed Careers', kind: 'academic' },
      { id: 'ucrecruit', name: 'UC Recruit', kind: 'academic', institutions: 10 },
      { id: 'academicworkday:usc/External', name: 'Example University', kind: 'university', institutions: 1 },
    ],
  },
};
const progress = (source: string, status: 'ok' | 'partial' | 'failed', companies: string[], done: number): ScanEvent => ({
  type: 'progress',
  progress: { source, status, done, total: 3, jobs: companies.map((company, i) => ({ id: `${source}_${i}`, company, location: 'Example City, CA' })) },
});

describe('the search animation state', () => {
  it('lists the planned sources, then marks each as it answers with its jobs and employers', () => {
    let s = scanReducer(initialScan(), plan);
    expect(s.phase).toBe('asking');
    expect(s.sources.map((x) => x.status)).toEqual(['waiting', 'waiting', 'waiting']);
    expect(s.companyBoards).toBe(7206);
    s = scanReducer(s, progress('ucrecruit', 'partial', ['Example College', 'example college ', 'Other University'], 1));
    s = scanReducer(s, progress('insidehighered', 'ok', ['Other University'], 2));
    s = scanReducer(s, progress('academicworkday:usc/External', 'failed', [], 3));
    expect(s.sources.map((x) => [x.id, x.status, x.jobs])).toEqual([
      ['insidehighered', 'ok', 1],
      ['ucrecruit', 'partial', 3],
      ['academicworkday:usc/External', 'failed', 0],
    ]);
    expect([s.sourcesDone, s.sourcesTotal, s.jobs]).toEqual([3, 3, 4]);
    expect(s.employers).toEqual(['example college', 'other university']); // the same employer counts once
    expect(sourcesByKind(s.sources)).toEqual({ academic: 2, university: 1, company: 0, board: 0 });
  });

  it('keeps an answer that arrived before the plan, and moves on to scoring and done', () => {
    let s = scanReducer(initialScan(), progress('ucrecruit', 'ok', ['Example College'], 1));
    expect(s.sources).toHaveLength(1);
    s = scanReducer(s, plan);
    expect(s.sources.find((x) => x.id === 'ucrecruit')).toMatchObject({ status: 'ok', jobs: 1 });
    expect(s.sources).toHaveLength(3);
    s = scanReducer(s, { type: 'rank', done: 5, total: 20 });
    expect(s).toMatchObject({ phase: 'scoring', scored: 5, scoreTotal: 20 });
    expect(scanReducer(s, { type: 'finish' }).phase).toBe('done');
  });
});
