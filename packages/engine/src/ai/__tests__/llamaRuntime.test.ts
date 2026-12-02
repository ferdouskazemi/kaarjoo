import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Regression for 2026-12-01: Qwen3 4B on a Vulkan GPU failed with only "Failed to load model"
 * (driver "device lost"), so no model ever ran. Now any GPU failure falls back to a GPU-free
 * llama.cpp instance, grammars come from that same instance, and the failure is remembered.
 */

const fakeLlama = (name: string, failLoad: boolean) => {
  const grammar = { parse: (raw: string) => JSON.parse(raw) };
  return {
    name,
    loadModel: vi.fn(async () => {
      if (failLoad) throw new Error('Failed to load model');
      return {
        dispose: vi.fn(async () => {}),
        createContext: vi.fn(async () => ({
          ...((contextDisposed = false), {}),
          getSequence: () => {
            if (sequenceInUse) throw new Error('No sequences left');
            sequenceInUse = true;
            return {};
          },
          dispose: vi.fn(async () => {
            contextDisposed = true;
          }),
        })),
        createEmbeddingContext: vi.fn(async () => ({ getEmbeddingFor: async () => ({ vector: [1, 0] }), dispose: vi.fn(async () => {}) })),
      };
    }),
    createGrammarForJsonSchema: vi.fn(async () => grammar),
    dispose: vi.fn(async () => {}),
  };
};

let gpu: ReturnType<typeof fakeLlama>;
let cpu: ReturnType<typeof fakeLlama>;

// One sequence per context, like node-llama-cpp's default: a second getSequence() while one is
// in use throws "No sequences left".
let sequenceInUse = false;
// How long a fake answer takes, and whether the context was disposed while it ran.
let promptDelayMs = 20;
let contextDisposed = false;

vi.mock('node-llama-cpp', () => ({
  getLlama: vi.fn(async (opts?: { gpu?: boolean }) => (opts?.gpu === false ? cpu : gpu)),
  LlamaChatSession: class {
    prompt = async () => {
      await new Promise((r) => setTimeout(r, promptDelayMs));
      if (contextDisposed) throw new Error('Object is disposed');
      return '{"index":"1"}';
    };
    dispose() {
      sequenceInUse = false;
    }
  },
}));

vi.mock('../modelManifest.js', () => ({
  findInstalledModel: (role: string) => ({ id: `fake-${role}`, role, tier: 'small', localPath: `/models/${role}.gguf`, contextSize: 4096 }),
  detectAiHardware: async () => ({}),
}));

describe('LocalLlamaRuntime GPU fallback', () => {
  let dataDir: string;
  const prevDir = process.env.KAARJOO_APP_DATA_DIR;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-gpu-'));
    process.env.KAARJOO_APP_DATA_DIR = dataDir;
    gpu = fakeLlama('gpu', true);
    cpu = fakeLlama('cpu', false);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (prevDir === undefined) delete process.env.KAARJOO_APP_DATA_DIR;
    else process.env.KAARJOO_APP_DATA_DIR = prevDir;
  });

  it('runs the model on the CPU when the GPU fails with a generic error, using the CPU instance for grammars', async () => {
    const { LocalLlamaRuntime } = await import('../llamaRuntime.js');
    const runtime = new LocalLlamaRuntime();
    const out = await runtime.generateStructured<{ index: string }>({ systemPrompt: 's', userPrompt: 'u', jsonSchema: { type: 'object' } as never });
    expect(out.data).toEqual({ index: '1' });
    expect(gpu.loadModel).toHaveBeenCalledTimes(1);
    expect(cpu.loadModel).toHaveBeenCalledWith({ modelPath: '/models/instruct.gguf', gpuLayers: 0 });
    expect(cpu.createGrammarForJsonSchema).toHaveBeenCalled();
    expect(gpu.createGrammarForJsonSchema).not.toHaveBeenCalled();
    // Embeddings in the same session go straight to the CPU.
    await runtime.embedText('hello');
    expect(gpu.loadModel).toHaveBeenCalledTimes(1);
    expect(cpu.loadModel).toHaveBeenCalledTimes(2);
    await runtime.unloadAll();
  });

  it('remembers the GPU failure for the next launch, and tries the GPU again after two weeks', async () => {
    const { LocalLlamaRuntime } = await import('../llamaRuntime.js');
    await new LocalLlamaRuntime().embedText('first launch');
    const flag = path.join(dataDir, 'ai-gpu-failed.json');
    expect(fs.existsSync(flag)).toBe(true);

    gpu = fakeLlama('gpu', true);
    await new LocalLlamaRuntime().embedText('second launch');
    expect(gpu.loadModel).not.toHaveBeenCalled();

    fs.writeFileSync(flag, JSON.stringify({ at: new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString() }));
    gpu = fakeLlama('gpu', false);
    await new LocalLlamaRuntime().embedText('after a driver update');
    expect(gpu.loadModel).toHaveBeenCalledTimes(1);
  });

  it('lets model calls wait their turn instead of failing with "No sequences left"', async () => {
    // Regression for 2026-12-01: reading a résumé while jobs were being ranked failed.
    const { LocalLlamaRuntime } = await import('../llamaRuntime.js');
    const runtime = new LocalLlamaRuntime();
    const ask = () => runtime.generateStructured<{ index: string }>({ systemPrompt: 's', userPrompt: 'u', jsonSchema: { type: 'object' } as never });
    const results = await Promise.all([ask(), ask(), ask()]);
    expect(results.map((r) => r.data)).toEqual([{ index: '1' }, { index: '1' }, { index: '1' }]);
    await runtime.unloadAll();
  });

  it('the shared runtime the app uses remembers a GPU failure from an earlier launch', async () => {
    // Regression for 2026-12-01: `defaultLlamaRuntime` is created while the module loads and
    // read a constant defined further down (a TDZ error), so the app retried the broken GPU.
    fs.writeFileSync(path.join(dataDir, 'ai-gpu-failed.json'), JSON.stringify({ at: new Date().toISOString() }));
    vi.resetModules();
    const { defaultLlamaRuntime } = await import('../llamaRuntime.js');
    expect(await defaultLlamaRuntime.usesCpuOnly()).toBe(true);
    await defaultLlamaRuntime.embedText('hello');
    expect(gpu.loadModel).not.toHaveBeenCalled();
  });

  it('does not unload the model while an answer is still being written', async () => {
    // Regression for 2026-12-02: a long answer on the CPU outlasted the idle time, the model was
    // unloaded mid-answer ("Object is disposed") and the résumé was read by the rules only.
    const { LocalLlamaRuntime } = await import('../llamaRuntime.js');
    const runtime = new LocalLlamaRuntime();
    runtime.setIdleTimeoutMs(1000);
    promptDelayMs = 1600;
    try {
      const out = await runtime.generateStructured<{ index: string }>({ systemPrompt: 's', userPrompt: 'u', jsonSchema: { type: 'object' } as never });
      expect(out.data).toEqual({ index: '1' });
    } finally {
      promptDelayMs = 20;
      await runtime.unloadAll();
    }
  }, 10000);
});
