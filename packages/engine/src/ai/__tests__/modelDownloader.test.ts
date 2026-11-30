import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RangeUnsupportedError,
  SpeedMeter,
  chunksCoveredByPrefix,
  downloadSegmented,
  planChunks,
} from '../modelDownloader.js';

const TOTAL = 1000;
const CHUNK = 128;
const SOURCE = Buffer.from(Array.from({ length: TOTAL }, (_, i) => (i * 7 + 3) % 256));

/** Fake server that honours Range, optionally failing or refusing ranges. */
function makeFetch(opts: { failFirstForChunkStart?: number; noRanges?: boolean; log?: string[] } = {}) {
  const failedOnce = new Set<number>();
  return (async (_url: string, init?: RequestInit) => {
    const range = String((init?.headers as Record<string, string>)?.Range ?? '');
    opts.log?.push(range);
    if (opts.noRanges) return new Response(SOURCE, { status: 200 });
    const m = /bytes=(\d+)-(\d+)/.exec(range)!;
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (opts.failFirstForChunkStart === start && !failedOnce.has(start)) {
      failedOnce.add(start);
      // Send half the bytes then end the stream early.
      return new Response(SOURCE.subarray(start, start + Math.floor((end - start) / 2)), { status: 206 });
    }
    return new Response(SOURCE.subarray(start, end + 1), { status: 206 });
  }) as unknown as typeof fetch;
}

describe('modelDownloader', () => {
  let dir: string;
  let part: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-dl-'));
    part = path.join(dir, 'model.gguf.part');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('plans inclusive byte ranges covering the whole file', () => {
    const chunks = planChunks(TOTAL, CHUNK);
    expect(chunks[0]).toEqual({ index: 0, start: 0, end: 127 });
    expect(chunks.at(-1)).toEqual({ index: 7, start: 896, end: 999 });
    expect(chunksCoveredByPrefix(300, CHUNK)).toEqual([0, 1]);
  });

  it('assembles the exact file from parallel ranges and retries a broken chunk', async () => {
    const progress: number[] = [];
    await downloadSegmented({
      url: 'https://example.test/m.gguf',
      partPath: part,
      totalBytes: TOTAL,
      chunkSize: CHUNK,
      connections: 4,
      fetchImpl: makeFetch({ failFirstForChunkStart: 256 }),
      onProgress: (b) => progress.push(b),
    });
    expect(Buffer.compare(fs.readFileSync(part), SOURCE)).toBe(0);
    expect(progress.at(-1)).toBe(TOTAL);
    expect(fs.existsSync(`${part}.json`)).toBe(false);
  });

  it('resumes from saved chunk state without refetching finished chunks', async () => {
    fs.writeFileSync(part, Buffer.concat([SOURCE.subarray(0, 512), Buffer.alloc(TOTAL - 512)]));
    fs.writeFileSync(`${part}.json`, JSON.stringify({ version: 1, totalBytes: TOTAL, chunkSize: CHUNK, done: [0, 1, 2, 3] }));
    const log: string[] = [];
    await downloadSegmented({ url: 'u', partPath: part, totalBytes: TOTAL, chunkSize: CHUNK, fetchImpl: makeFetch({ log }) });
    expect(log.sort()).toEqual(['bytes=512-639', 'bytes=640-767', 'bytes=768-895', 'bytes=896-999'].sort());
    expect(Buffer.compare(fs.readFileSync(part), SOURCE)).toBe(0);
  });

  it('adopts a .part file left by the old single-connection downloader', async () => {
    fs.writeFileSync(part, SOURCE.subarray(0, 300));
    const log: string[] = [];
    await downloadSegmented({ url: 'u', partPath: part, totalBytes: TOTAL, chunkSize: CHUNK, fetchImpl: makeFetch({ log }) });
    expect(log).not.toContain('bytes=0-127');
    expect(log).not.toContain('bytes=128-255');
    expect(Buffer.compare(fs.readFileSync(part), SOURCE)).toBe(0);
  });

  it('reports servers without range support so the caller can fall back', async () => {
    await expect(
      downloadSegmented({ url: 'u', partPath: part, totalBytes: TOTAL, chunkSize: CHUNK, fetchImpl: makeFetch({ noRanges: true }) })
    ).rejects.toBeInstanceOf(RangeUnsupportedError);
  });

  it('keeps progress on abort so the next run resumes', async () => {
    const controller = new AbortController();
    let calls = 0;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls++;
      if (calls === 3) controller.abort();
      if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      return makeFetch()(url, init);
    }) as unknown as typeof fetch;
    await expect(
      downloadSegmented({ url: 'u', partPath: part, totalBytes: TOTAL, chunkSize: CHUNK, connections: 1, fetchImpl, signal: controller.signal })
    ).rejects.toThrow();
    const saved = JSON.parse(fs.readFileSync(`${part}.json`, 'utf-8'));
    expect(saved.done).toEqual([0, 1]);
  });

  it('measures recent speed over a sliding window', () => {
    const meter = new SpeedMeter(5000);
    meter.add(10_000_000, 0);
    meter.add(10_000_000, 1000);
    expect(meter.bytesPerSec(1000)).toBe(20_000_000);
    meter.add(1_000_000, 9000);
    expect(meter.bytesPerSec(9000)).toBeLessThan(2_000_000);
  });

  it('does not mistake a pre-sized .part left by an interrupted run for a finished download', async () => {
    // An interrupted run had already enlarged the file to full size (zeros) but saved no state.
    fs.writeFileSync(part, Buffer.alloc(TOTAL));
    const log: string[] = [];
    await downloadSegmented({ url: 'https://example.test/m.gguf', partPath: part, totalBytes: TOTAL, chunkSize: CHUNK, connections: 3, fetchImpl: makeFetch({ log }) });
    expect(log).toHaveLength(planChunks(TOTAL, CHUNK).length);
    expect(fs.readFileSync(part).equals(SOURCE)).toBe(true);
    expect(chunksCoveredByPrefix(TOTAL, CHUNK, TOTAL)).toEqual([]);
  });

  it('rejects bytes for a different range than requested and fetches the chunk again', async () => {
    let lied = false;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      const m = /bytes=(\d+)-(\d+)/.exec(String((init?.headers as Record<string, string>).Range))!;
      const [start, end] = [Number(m[1]), Number(m[2])];
      if (start === 384 && !lied) {
        lied = true; // a CDN answering with the start of the file instead
        return new Response(SOURCE.subarray(0, end - start + 1), { status: 206, headers: { 'Content-Range': `bytes 0-${end - start}/${TOTAL}` } });
      }
      return new Response(SOURCE.subarray(start, end + 1), { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${TOTAL}` } });
    }) as unknown as typeof fetch;
    await downloadSegmented({ url: 'https://example.test/m.gguf', partPath: part, totalBytes: TOTAL, chunkSize: CHUNK, connections: 2, fetchImpl });
    expect(lied).toBe(true);
    expect(fs.readFileSync(part).equals(SOURCE)).toBe(true);
  });
});
