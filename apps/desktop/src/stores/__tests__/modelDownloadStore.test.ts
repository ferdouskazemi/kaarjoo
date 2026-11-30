import { describe, expect, it } from 'vitest';
import { downloadPhase, formatBytes, formatEta } from '../modelDownloadStore.js';

const ev = (status: string) => ({
  modelId: 'm',
  downloadedBytes: 1,
  totalBytes: 2,
  percent: 50,
  bytesPerSec: 1,
  etaSec: 1,
  connections: 6,
  status,
  error: null,
});

describe('downloadPhase', () => {
  const base = { installed: false, starting: false, partialBytes: 0 };
  it('prefers installed, then live events, then the saved partial file', () => {
    expect(downloadPhase(ev('downloading'), { ...base, installed: true })).toBe('completed');
    expect(downloadPhase(ev('downloading'), base)).toBe('downloading');
    expect(downloadPhase(ev('verifying'), base)).toBe('verifying');
    expect(downloadPhase(undefined, { ...base, partialBytes: 10 })).toBe('paused');
    expect(downloadPhase(undefined, base)).toBe('idle');
  });

  it('shows starting right after a click, even over an old pause or error', () => {
    expect(downloadPhase(ev('paused'), { ...base, starting: true })).toBe('starting');
    expect(downloadPhase(undefined, { ...base, starting: true })).toBe('starting');
  });
});

describe('formatters', () => {
  const t = (k: string, o: Record<string, unknown> = {}) => `${k}:${JSON.stringify(o)}`;
  it('formats bytes in binary units', () => {
    expect(formatBytes(1536, 'en')).toBe('2 KB');
    expect(formatBytes(2.5 * 1024 ** 3, 'en')).toBe('2.50 GB');
  });
  it('formats ETA buckets', () => {
    expect(formatEta(null, t)).toBeNull();
    expect(formatEta(30, t)).toBe('settings.download.etaSeconds:{"n":30}');
    expect(formatEta(600, t)).toBe('settings.download.etaMinutes:{"n":10}');
    expect(formatEta(4800, t)).toBe('settings.download.etaHours:{"h":1,"m":20}');
  });
});
