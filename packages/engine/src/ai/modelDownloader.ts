import fs from 'node:fs';

/**
 * Parallel, resumable HTTP range downloader for large model files.
 *
 * The file is split into fixed-size chunks that several connections fetch at once and write
 * at their offsets in a pre-sized `.part` file. Finished chunk indices are saved next to it
 * (`<part>.json`) so a pause, crash or network drop resumes where it stopped. A `.part` file
 * left by the older single-connection downloader (contiguous bytes from 0) is adopted.
 */

export const DEFAULT_CHUNK_SIZE = 16 * 1024 * 1024;
export const DEFAULT_CONNECTIONS = 6;
const CHUNK_RETRIES = 4;
const STATE_SAVE_INTERVAL_MS = 1000;

export class RangeUnsupportedError extends Error {
  constructor() {
    super('Server does not support HTTP range requests');
    this.name = 'RangeUnsupportedError';
  }
}

export interface ChunkPlan {
  index: number;
  start: number;
  /** Inclusive end offset, as used in the HTTP Range header. */
  end: number;
}

export interface SegmentState {
  version: 1;
  totalBytes: number;
  chunkSize: number;
  done: number[];
}

export function planChunks(totalBytes: number, chunkSize: number): ChunkPlan[] {
  const chunks: ChunkPlan[] = [];
  for (let start = 0, index = 0; start < totalBytes; start += chunkSize, index++) {
    chunks.push({ index, start, end: Math.min(totalBytes, start + chunkSize) - 1 });
  }
  return chunks;
}

/**
 * Chunks fully covered by a contiguous `.part` written by the old sequential downloader. A file
 * that is already full size (or larger) is never adopted: without a state file it may be one
 * this downloader pre-sized and was interrupted on (mostly zeros), not a finished download.
 */
export function chunksCoveredByPrefix(prefixBytes: number, chunkSize: number, totalBytes = Infinity): number[] {
  if (prefixBytes >= totalBytes) return [];
  const full = Math.floor(Math.max(0, prefixBytes) / chunkSize);
  return Array.from({ length: full }, (_, i) => i);
}

/** Sliding-window throughput so the speed reacts to changes instead of averaging since start. */
export class SpeedMeter {
  private samples: Array<{ t: number; bytes: number }> = [];
  constructor(private readonly windowMs = 5000) {}

  add(bytes: number, now = Date.now()): void {
    this.samples.push({ t: now, bytes });
    const cutoff = now - this.windowMs;
    while (this.samples.length > 1 && this.samples[0].t < cutoff) this.samples.shift();
  }

  bytesPerSec(now = Date.now()): number {
    if (this.samples.length === 0) return 0;
    const span = Math.max(1000, now - this.samples[0].t);
    const total = this.samples.reduce((sum, s) => sum + s.bytes, 0);
    return Math.round((total / span) * 1000);
  }
}

export interface SegmentedDownloadOptions {
  url: string;
  partPath: string;
  totalBytes: number;
  connections?: number;
  chunkSize?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Called at most a few times per second with bytes on disk so far. */
  onProgress?: (downloadedBytes: number) => void;
}

function readState(statePath: string, totalBytes: number, chunkSize: number): SegmentState | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf-8')) as SegmentState;
    if (parsed.version === 1 && parsed.totalBytes === totalBytes && parsed.chunkSize === chunkSize && Array.isArray(parsed.done)) {
      return parsed;
    }
  } catch {
    // Missing or unreadable state: fall through to adopting/creating the part file.
  }
  return null;
}

function writeState(statePath: string, state: SegmentState): void {
  const tmp = `${statePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, statePath);
}

export async function downloadSegmented(opts: SegmentedDownloadOptions): Promise<void> {
  const chunkSize = opts.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const connections = Math.max(1, opts.connections ?? DEFAULT_CONNECTIONS);
  const fetchImpl = opts.fetchImpl ?? fetch;
  const statePath = `${opts.partPath}.json`;
  const chunks = planChunks(opts.totalBytes, chunkSize);

  let state = readState(statePath, opts.totalBytes, chunkSize);
  if (!state) {
    const legacyPrefix = fs.existsSync(opts.partPath) ? fs.statSync(opts.partPath).size : 0;
    state = {
      version: 1,
      totalBytes: opts.totalBytes,
      chunkSize,
      done: chunksCoveredByPrefix(legacyPrefix, chunkSize, opts.totalBytes),
    };
  }
  const done = new Set(state.done);

  if (!fs.existsSync(opts.partPath)) fs.writeFileSync(opts.partPath, '');
  // Record the state before the file is pre-sized, so an interrupted run never leaves a
  // full-size .part without it (which a later run could mistake for finished data).
  writeState(statePath, { ...state, done: [...done].sort((a, b) => a - b) });
  const handle = await fs.promises.open(opts.partPath, 'r+');
  try {
    const { size } = await handle.stat();
    if (size !== opts.totalBytes) await handle.truncate(opts.totalBytes);

    const chunkBytes = (c: ChunkPlan) => c.end - c.start + 1;
    let downloaded = chunks.filter((c) => done.has(c.index)).reduce((sum, c) => sum + chunkBytes(c), 0);
    const pending = chunks.filter((c) => !done.has(c.index));
    let lastSave = 0;
    let lastEmit = 0;
    const save = (force = false) => {
      const now = Date.now();
      if (!force && now - lastSave < STATE_SAVE_INTERVAL_MS) return;
      lastSave = now;
      writeState(statePath, { ...state!, done: [...done].sort((a, b) => a - b) });
    };
    const emit = (force = false) => {
      const now = Date.now();
      if (!force && now - lastEmit < 250) return;
      lastEmit = now;
      opts.onProgress?.(downloaded);
    };
    emit(true);

    const fetchChunk = async (chunk: ChunkPlan): Promise<void> => {
      let lastError: unknown;
      for (let attempt = 1; attempt <= CHUNK_RETRIES; attempt++) {
        let received = 0;
        try {
          const res = await fetchImpl(opts.url, {
            headers: { Range: `bytes=${chunk.start}-${chunk.end}` },
            signal: opts.signal,
          });
          if (res.status === 200) throw new RangeUnsupportedError();
          if (res.status !== 206 || !res.body) throw new Error(`HTTP ${res.status} for bytes ${chunk.start}-${chunk.end}`);
          // The bytes must be exactly the range asked for, or they would land at the wrong offset.
          const contentRange = res.headers.get('content-range');
          const served = contentRange ? /bytes\s+(\d+)-(\d+)\/(\d+|\*)/i.exec(contentRange) : null;
          if (contentRange && (!served || Number(served[1]) !== chunk.start || Number(served[2]) !== chunk.end)) {
            throw new Error(`Server sent ${contentRange} for bytes ${chunk.start}-${chunk.end}`);
          }
          const reader = res.body.getReader();
          while (true) {
            const { done: finished, value } = await reader.read();
            if (finished) break;
            if (!value || value.byteLength === 0) continue;
            const room = chunkBytes(chunk) - received;
            const slice = value.byteLength > room ? value.subarray(0, room) : value;
            await handle.write(slice, 0, slice.byteLength, chunk.start + received);
            received += slice.byteLength;
            downloaded += slice.byteLength;
            emit();
          }
          if (received !== chunkBytes(chunk)) {
            throw new Error(`Chunk ${chunk.index} ended early (${received}/${chunkBytes(chunk)} bytes)`);
          }
          done.add(chunk.index);
          save();
          return;
        } catch (err) {
          downloaded -= received;
          if (err instanceof RangeUnsupportedError || opts.signal?.aborted) throw err;
          lastError = err;
          await new Promise((r) => setTimeout(r, attempt * 750));
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    };

    let failure: unknown = null;
    const worker = async () => {
      while (pending.length > 0 && !failure) {
        const chunk = pending.shift()!;
        try {
          await fetchChunk(chunk);
        } catch (err) {
          failure = failure ?? err;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(connections, pending.length || 1) }, worker));
    save(true);
    emit(true);
    if (failure) throw failure;
    if (done.size !== chunks.length) throw new Error(`Incomplete download (${done.size}/${chunks.length} chunks)`);
  } finally {
    await handle.close();
  }
  fs.rmSync(statePath, { force: true });
}
