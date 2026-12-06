import { describe, expect, it } from 'vitest';
import { isNewJob, newJobsCutoff, parseFirstSeen } from '../jobFreshness.js';

describe('new jobs from the latest search', () => {
  it("reads SQLite's UTC timestamps and ISO dates", () => {
    expect(parseFirstSeen('2026-12-02 08:00:00')).toBe(Date.parse('2026-12-02T08:00:00Z'));
    expect(parseFirstSeen('2026-12-02T08:00:00.000Z')).toBe(Date.parse('2026-12-02T08:00:00Z'));
    expect(parseFirstSeen('soon')).toBeNull();
    expect(parseFirstSeen(null)).toBeNull();
  });

  it('marks only the jobs first seen by the latest search', () => {
    const seen = ['2026-11-20 10:00:00', '2026-12-02 08:00:00', '2026-12-02 08:01:30', null];
    const cutoff = newJobsCutoff(seen);
    expect(seen.map((s) => isNewJob(s, cutoff))).toEqual([false, true, true, false]);
  });

  it('marks nothing when every job came from the same search', () => {
    const cutoff = newJobsCutoff(['2026-12-02 08:00:00', '2026-12-02 08:00:40']);
    expect(cutoff).toBeNull();
    expect(isNewJob('2026-12-02 08:00:40', cutoff)).toBe(false);
  });
});
