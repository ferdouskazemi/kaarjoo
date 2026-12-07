import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { getLlama, type Llama } from 'node-llama-cpp';
import manifestJson from './modelManifest.json' with { type: 'json' };
import { DEFAULT_CONNECTIONS, RangeUnsupportedError, SpeedMeter, downloadSegmented } from './modelDownloader.js';

export type ModelRole = 'instruct' | 'embedding';
export type ModelTier = 'lite' | 'standard' | 'pro';
export type GpuBackend = 'metal' | 'cuda' | 'vulkan' | 'cpu';

export interface ModelManifestEntry {
  id: string;
  name: string;
  role: ModelRole;
  tier: ModelTier;
  languages: string[];
  repo: string;
  fileName: string;
  downloadUrl: string;
  sizeBytes: number;
  sha256: string;
  license: string;
  minRamGb: number;
  contextSize: number;
  dimensions?: number;
}

export interface ModelRuntimeStatus extends ModelManifestEntry {
  modelsDir: string;
  localPath: string;
  installed: boolean;
  partialBytes: number;
  bundledInApp: false;
}

export interface AiHardwareReport {
  platform: string;
  arch: string;
  totalRamGb: number;
  cpuCores: number;
  gpuBackend: GpuBackend;
  vramTotalBytes: number;
  vramFreeBytes: number;
  recommendedTier: ModelTier;
}

export interface DownloadProgressEvent {
  modelId: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  bytesPerSec: number;
  status: 'downloading' | 'verifying' | 'completed' | 'error' | 'paused';
  /** Seconds left at the current speed; null while unknown. */
  etaSec?: number | null;
  /** Parallel connections in use (1 when the server does not support ranges). */
  connections?: number;
  error?: string;
}

export const MODEL_MANIFEST: ModelManifestEntry[] = manifestJson.models as ModelManifestEntry[];

/** How long the hardware report waits for the GPU before it says "CPU". */
const HARDWARE_DETECTION_TIMEOUT_MS = 20_000;

export function resolveModelsDirectory(): string {
  if (process.env.KAARJOO_MODELS_DIR) {
    return process.env.KAARJOO_MODELS_DIR;
  }
  if (process.env.KAARJOO_APP_DATA_DIR) {
    return path.join(process.env.KAARJOO_APP_DATA_DIR, 'models');
  }
  return path.join(os.homedir(), '.kaarjoo', 'models');
}

export function getModelManifestWithStatus(): ModelRuntimeStatus[] {
  const modelsDir = resolveModelsDirectory();
  return MODEL_MANIFEST.map((entry) => {
    const localPath = path.join(modelsDir, entry.fileName);
    const partPath = `${localPath}.part`;
    const installed = fs.existsSync(localPath) && fs.statSync(localPath).size === entry.sizeBytes;
    const partialBytes = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;

    return {
      ...entry,
      modelsDir,
      localPath,
      installed,
      partialBytes,
      bundledInApp: false,
    };
  });
}

/** The computer's memory in whole GB (an "8 GB" Mac reports 8). */
export function systemRamGb(): number {
  return Math.round(os.totalmem() / 2 ** 30);
}

const TIER_ORDER: Record<ModelTier, number> = { pro: 3, standard: 2, lite: 1 };

/** Most capable first: higher tier, then the larger file (Qwen3 4B over Qwen2.5 1.5B, both "lite"). */
function byCapability(a: { tier: ModelTier; sizeBytes: number }, b: { tier: ModelTier; sizeBytes: number }): number {
  return TIER_ORDER[b.tier] - TIER_ORDER[a.tier] || b.sizeBytes - a.sizeBytes;
}

/**
 * The model of a role the app should run on this computer. Only models whose `minRamGb` fits the
 * computer's memory are considered while one is installed: on an 8 GB machine Qwen3 4B made the
 * engine hold 5.5 GB beside the system and the app's window (measured 2026-12-07, the first Mac
 * tester has 8 GB), while Qwen2.5 1.5B held 2.1 GB and answered four times faster.
 *
 * Among those: with a usable GPU, the most capable; on the CPU only (no GPU llama.cpp can use, or
 * one remembered as failed), the smallest, whatever the memory. On GitHub's Intel Mac with 14 GB,
 * one answer took 40 s with Qwen2.5 1.5B and 122 s with Qwen3 4B (2026-12-07; owner decision the
 * same day: "a computer without a usable GPU always uses the small model"). With none that fits,
 * the smallest installed.
 */
export function findInstalledModel(
  role: ModelRole,
  preferredTier?: ModelTier,
  options: { ramGb?: number; cpuOnly?: boolean } = {}
): ModelRuntimeStatus | undefined {
  return pickInstalledModel(getModelManifestWithStatus(), role, preferredTier, options.ramGb ?? systemRamGb(), options.cpuOnly ?? false);
}

/** findInstalledModel's choice over a given list (tests pass their own). */
export function pickInstalledModel<T extends Pick<ModelRuntimeStatus, 'role' | 'installed' | 'tier' | 'sizeBytes' | 'minRamGb'>>(
  all: T[],
  role: ModelRole,
  preferredTier: ModelTier | undefined,
  ramGb: number,
  cpuOnly = false
): T | undefined {
  const smallest = (list: T[]) => [...list].sort((a, b) => a.sizeBytes - b.sizeBytes)[0];
  const statuses = all.filter((m) => m.role === role && m.installed);
  if (statuses.length === 0) return undefined;
  const fitting = statuses.filter((m) => m.minRamGb <= ramGb);
  if (fitting.length === 0) return smallest(statuses);

  // A requested tier narrows the choice when it is installed; size then decides within it (the
  // manifest lists Qwen3 4B before Qwen2.5 1.5B, both "lite", so the first match was always the 4B).
  const ofTier = preferredTier ? fitting.filter((m) => m.tier === preferredTier) : [];
  const candidates = ofTier.length > 0 ? ofTier : fitting;
  return cpuOnly ? smallest(candidates) : [...candidates].sort(byCapability)[0];
}

export async function detectAiHardware(existingLlama?: Llama): Promise<AiHardwareReport> {
  const totalRamGb = Math.round(os.totalmem() / (1024 * 1024 * 1024));
  const cpuCores = os.cpus().length;
  let gpuBackend: GpuBackend = 'cpu';
  let vramTotalBytes = 0;
  let vramFreeBytes = 0;

  let llama: Llama | undefined = existingLlama;
  let createdLocal = false;
  try {
    if (!llama) {
      // Never rebuilt from source (see llamaRuntime's ensureLlama), and not waited on for long: a
      // report that says "CPU" beats a settings screen that never loads.
      let timedOut = false;
      const starting = getLlama({ build: 'never' });
      // One that finishes after the time is up is released, not left holding the GPU.
      starting.then((late) => (timedOut ? late.dispose().catch(() => {}) : undefined), () => {});
      llama = await Promise.race([
        starting,
        new Promise<never>((_, reject) => {
          setTimeout(() => {
            timedOut = true;
            reject(new Error('GPU detection timed out'));
          }, HARDWARE_DETECTION_TIMEOUT_MS).unref?.();
        }),
      ]);
      createdLocal = true;
    }
    const rawGpu = String(llama.gpu || '').toLowerCase();
    if (rawGpu === 'metal' || rawGpu === 'cuda' || rawGpu === 'vulkan') {
      gpuBackend = rawGpu;
    }
    const vram = await llama.getVramState().catch(() => null);
    if (vram) {
      vramTotalBytes = vram.total || 0;
      vramFreeBytes = vram.free || 0;
    }
  } catch {
    gpuBackend = 'cpu';
  } finally {
    if (createdLocal && llama) {
      await llama.dispose().catch(() => {});
    }
  }

  const effectiveGb = Math.max(totalRamGb, Math.round(vramTotalBytes / (1024 * 1024 * 1024)));
  let recommendedTier: ModelTier = 'lite';
  if (effectiveGb >= 32) {
    recommendedTier = 'pro';
  } else if (effectiveGb >= 16 || gpuBackend === 'metal') {
    recommendedTier = 'standard';
  }

  return {
    platform: os.platform(),
    arch: os.arch(),
    totalRamGb,
    cpuCores,
    gpuBackend,
    vramTotalBytes,
    vramFreeBytes,
    recommendedTier,
  };
}

export async function computeFileSha256(
  filePath: string,
  onProgress?: (hashedBytes: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath, { highWaterMark: 4 * 1024 * 1024 });
    let hashed = 0;
    let lastEmit = 0;
    stream.on('data', (chunk) => {
      hash.update(chunk);
      hashed += chunk.length;
      const now = Date.now();
      if (onProgress && now - lastEmit > 250) {
        lastEmit = now;
        onProgress(hashed);
      }
    });
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });
}

/**
 * Resumable, SHA-256 verified downloader for GGUF weights from Hugging Face.
 */
export async function downloadModelWithResume(
  modelId: string,
  onProgress?: (ev: DownloadProgressEvent) => void,
  signal?: AbortSignal,
  options: { isRetryAfterMismatch?: boolean } = {}
): Promise<ModelRuntimeStatus> {
  const entry = MODEL_MANIFEST.find((m) => m.id === modelId);
  if (!entry) {
    throw new Error(`Unknown model id '${modelId}' in manifest`);
  }

  const modelsDir = resolveModelsDirectory();
  fs.mkdirSync(modelsDir, { recursive: true });

  const finalPath = path.join(modelsDir, entry.fileName);
  const partPath = `${finalPath}.part`;

  if (fs.existsSync(finalPath) && fs.statSync(finalPath).size === entry.sizeBytes) {
    const existingSha = await computeFileSha256(finalPath);
    if (existingSha === entry.sha256.toLowerCase()) {
      onProgress?.({
        modelId,
        downloadedBytes: entry.sizeBytes,
        totalBytes: entry.sizeBytes,
        percent: 100,
        bytesPerSec: 0,
        status: 'completed',
      });
      return {
        ...entry,
        modelsDir,
        localPath: finalPath,
        installed: true,
        partialBytes: 0,
        bundledInApp: false,
      };
    }
    fs.unlinkSync(finalPath);
  }

  // Fast path: several parallel range requests. Falls back to the single-connection loop below
  // only when the server ignores Range headers.
  const meter = new SpeedMeter();
  let lastReported = -1;
  const reportSegmented = (downloadedBytes: number) => {
    if (lastReported >= 0) meter.add(Math.max(0, downloadedBytes - lastReported));
    lastReported = downloadedBytes;
    const bytesPerSec = meter.bytesPerSec();
    onProgress?.({
      modelId,
      downloadedBytes,
      totalBytes: entry.sizeBytes,
      percent: Math.min(100, Math.round((downloadedBytes / entry.sizeBytes) * 1000) / 10),
      bytesPerSec,
      etaSec: bytesPerSec > 0 ? Math.round((entry.sizeBytes - downloadedBytes) / bytesPerSec) : null,
      connections: DEFAULT_CONNECTIONS,
      status: 'downloading',
    });
  };
  let useSequential = false;
  try {
    await downloadSegmented({
      url: entry.downloadUrl,
      partPath,
      totalBytes: entry.sizeBytes,
      signal,
      onProgress: reportSegmented,
    });
  } catch (err) {
    if (err instanceof RangeUnsupportedError) {
      useSequential = true;
      fs.rmSync(partPath, { force: true });
      fs.rmSync(`${partPath}.json`, { force: true });
    } else {
      const onDisk = Math.max(0, lastReported);
      const paused = signal?.aborted === true;
      onProgress?.({
        modelId,
        downloadedBytes: onDisk,
        totalBytes: entry.sizeBytes,
        percent: Math.round((onDisk / entry.sizeBytes) * 1000) / 10,
        bytesPerSec: 0,
        etaSec: null,
        status: paused ? 'paused' : 'error',
        error: paused ? undefined : err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }

  const maxAttempts = useSequential ? 5 : 0;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let existingBytes = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
    if (existingBytes > entry.sizeBytes) {
      fs.unlinkSync(partPath);
      existingBytes = 0;
    }

    if (existingBytes === entry.sizeBytes) {
      break;
    }

    const headers: Record<string, string> = {};
    if (existingBytes > 0) {
      headers.Range = `bytes=${existingBytes}-`;
    }

    try {
      const response = await fetch(entry.downloadUrl, { headers, signal });
      if (!response.ok && response.status !== 206) {
        throw new Error(`Failed to download ${entry.fileName}: HTTP ${response.status}`);
      }

      const isResumed = response.status === 206 && existingBytes > 0;
      if (!isResumed && existingBytes > 0) {
        // Server did not honor Range; restart cleanly
        fs.unlinkSync(partPath);
        existingBytes = 0;
      }

      const body = response.body;
      if (!body) {
        throw new Error('Response body is empty');
      }

      const writeStream = fs.createWriteStream(partPath, { flags: isResumed ? 'a' : 'w' });
      let downloadedBytes = existingBytes;
      const startedAt = Date.now();
      let lastEmit = 0;

      try {
        const reader = body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            await new Promise<void>((resolve, reject) => {
              writeStream.write(value, (err) => (err ? reject(err) : resolve()));
            });
            downloadedBytes += value.byteLength;

            const now = Date.now();
            if (now - lastEmit >= 250 || downloadedBytes === entry.sizeBytes) {
              lastEmit = now;
              const elapsedSec = Math.max(0.001, (now - startedAt) / 1000);
              const bytesPerSec = Math.round((downloadedBytes - existingBytes) / elapsedSec);
              const percent = Math.min(100, Math.round((downloadedBytes / entry.sizeBytes) * 1000) / 10);
              onProgress?.({
                modelId,
                downloadedBytes,
                totalBytes: entry.sizeBytes,
                percent,
                bytesPerSec,
                status: 'downloading',
              });
            }
          }
        }
      } finally {
        await new Promise<void>((resolve) => writeStream.end(resolve));
      }

      if (downloadedBytes >= entry.sizeBytes) {
        lastError = null;
        break;
      }
      lastError = new Error(
        `Download stream ended early (${downloadedBytes} / ${entry.sizeBytes} bytes)`
      );
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
    }

    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }

  const finalPartSize = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
  if (finalPartSize < entry.sizeBytes) {
    const errMsg =
      lastError instanceof Error
        ? lastError.message
        : `Incomplete download (${finalPartSize} / ${entry.sizeBytes} bytes)`;
    onProgress?.({
      modelId,
      downloadedBytes: finalPartSize,
      totalBytes: entry.sizeBytes,
      percent: Math.round((finalPartSize / entry.sizeBytes) * 1000) / 10,
      bytesPerSec: 0,
      status: 'error',
      error: errMsg,
    });
    throw new Error(errMsg);
  }

  onProgress?.({
    modelId,
    downloadedBytes: entry.sizeBytes,
    totalBytes: entry.sizeBytes,
    percent: 100,
    bytesPerSec: 0,
    status: 'verifying',
  });

  const actualSha = await computeFileSha256(partPath, (hashedBytes) =>
    onProgress?.({
      modelId,
      downloadedBytes: entry.sizeBytes,
      totalBytes: entry.sizeBytes,
      percent: Math.min(100, Math.round((hashedBytes / entry.sizeBytes) * 1000) / 10),
      bytesPerSec: 0,
      etaSec: null,
      status: 'verifying',
    })
  );
  if (actualSha !== entry.sha256.toLowerCase()) {
    fs.unlinkSync(partPath);
    fs.rmSync(`${partPath}.json`, { force: true });
    if (!options.isRetryAfterMismatch) {
      // A resumed download can carry damaged bytes from an earlier interrupted run; start once
      // more from nothing before reporting an error.
      console.warn(`[models] ${entry.fileName}: SHA-256 mismatch after download, downloading again from scratch`);
      return downloadModelWithResume(modelId, onProgress, signal, { ...options, isRetryAfterMismatch: true });
    }
    const errMsg = `SHA-256 mismatch for ${entry.fileName}: expected ${entry.sha256}, got ${actualSha}`;
    onProgress?.({
      modelId,
      downloadedBytes: finalPartSize,
      totalBytes: entry.sizeBytes,
      percent: 0,
      bytesPerSec: 0,
      status: 'error',
      error: errMsg,
    });
    throw new Error(errMsg);
  }

  fs.renameSync(partPath, finalPath);
  onProgress?.({
    modelId,
    downloadedBytes: entry.sizeBytes,
    totalBytes: entry.sizeBytes,
    percent: 100,
    bytesPerSec: 0,
    status: 'completed',
  });

  return {
    ...entry,
    modelsDir,
    localPath: finalPath,
    installed: true,
    partialBytes: 0,
    bundledInApp: false,
  };
}
