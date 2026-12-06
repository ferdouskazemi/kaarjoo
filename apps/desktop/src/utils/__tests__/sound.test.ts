import { afterEach, describe, expect, it } from 'vitest';
import { becameApplied, playApplied, playTick, playUploadSuccess, setSoundsEnabled, soundsEnabled, startScanSound, stopScanSound } from '../sound.js';

describe('interface sounds (2026-12-06)', () => {
  afterEach(() => setSoundsEnabled(true));

  it('are on by default and can be turned off in Settings', () => {
    expect(soundsEnabled()).toBe(true);
    setSoundsEnabled(false);
    expect(soundsEnabled()).toBe(false);
    setSoundsEnabled(true);
    expect(soundsEnabled()).toBe(true);
  });

  it('never throw where the browser has no audio (tests, a WebView without Web Audio)', () => {
    expect(() => {
      playUploadSuccess();
      playApplied();
      playTick();
      startScanSound();
      stopScanSound();
    }).not.toThrow();
  });

  it('chime when a job becomes applied, not when the list first loads or nothing changed', () => {
    const list = [
      { id: 'a', status: 'queued' },
      { id: 'b', status: 'applied' },
    ];
    expect(becameApplied(null, list)).toBe(false); // first list: the baseline
    const before = new Map(list.map((x) => [x.id, x.status] as const));
    expect(becameApplied(before, list)).toBe(false);
    expect(becameApplied(before, [{ id: 'a', status: 'submitted_verified' }, { id: 'b', status: 'applied' }])).toBe(true);
    expect(becameApplied(before, [...list, { id: 'c', status: 'applied' }])).toBe(true); // a new applied entry
    expect(becameApplied(before, [{ id: 'a', status: 'interview' }])).toBe(false); // not the Applied column
  });
});
