import fs from 'node:fs';
import path from 'node:path';
import {
  getLlama,
  LlamaChatSession,
  NoBinaryFoundError,
  type GbnfJsonSchema,
  type Llama,
  type LlamaContext,
  type LlamaEmbeddingContext,
  type LlamaModel,
} from 'node-llama-cpp';
import {
  detectAiHardware,
  findInstalledModel,
  type AiHardwareReport,
  type ModelRuntimeStatus,
  type ModelTier,
} from './modelManifest.js';

type LlamaLoader = (options: { gpu: false | 'auto'; build: 'never' }) => Promise<Llama>;

/**
 * llama.cpp for running models on the CPU only, from the libraries the app carries, never built
 * from source (that needs developer tools and minutes, and on a Mac opens Apple's tools installer).
 * Apple Silicon has one library, built with Metal, and none for the CPU alone: asking for one found
 * nothing there (NoBinaryFoundError, first macOS CI run, 2026-12-07). Then the Metal library is used;
 * the callers load models with gpuLayers: 0, so they still run on the CPU.
 */
export async function getCpuOnlyLlama(load: LlamaLoader = (options) => getLlama(options)): Promise<Llama> {
  try {
    return await load({ gpu: false, build: 'never' });
  } catch (err) {
    // Its `name` stays "Error"; the class tells it apart.
    const noLibrary = (err as object | null)?.constructor?.name === 'NoBinaryFoundError' || err instanceof NoBinaryFoundError;
    if (!noLibrary) throw err;
    return await load({ gpu: 'auto', build: 'never' });
  }
}

export interface StructuredGenerationOptions<T> {
  systemPrompt: string;
  userPrompt: string;
  jsonSchema: GbnfJsonSchema<any>;
  preferredTier?: ModelTier;
  maxTokens?: number;
  temperature?: number;
  parseResult?: (raw: unknown) => T;
}

export interface StructuredGenerationOutput<T> {
  data: T;
  modelId: string;
  tier: ModelTier;
  tokensGenerated: number;
  durationMs: number;
  tokensPerSec: number;
}

// Defined before the class: `defaultLlamaRuntime` below is created while this module loads, and
// its `gpuFailed` initializer used to read GPU_FAILURE_MEMORY_MS before that const existed, so
// the remembered GPU failure was silently ignored in the app (2026-12-01).
/**
 * Where a GPU model-load failure is remembered, so later launches go straight to the CPU instead
 * of crashing the graphics driver again (Vulkan "device lost" seen on 2026-12-01).
 */
function gpuFailureFlagPath(): string | null {
  const dir = process.env.KAARJOO_APP_DATA_DIR?.trim();
  return dir ? path.join(dir, 'ai-gpu-failed.json') : null;
}

/** The GPU is tried again after this long, in case a driver update fixed it. */
const GPU_FAILURE_MEMORY_MS = 14 * 24 * 60 * 60 * 1000;

/** Starting the GPU backend (Vulkan, CUDA, Metal) longer than this counts as a GPU failure. */
const GPU_START_TIMEOUT_MS = 30_000;
/** Loading a model and its context on the GPU longer than this counts as a GPU failure. */
const GPU_LOAD_TIMEOUT_MS = 120_000;

/** The promise's value, or a rejection with `message` after `ms` (the promise itself is left to finish). */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
    timer.unref?.();
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

function gpuFailureRemembered(): boolean {
  const file = gpuFailureFlagPath();
  if (!file || !fs.existsSync(file)) return false;
  try {
    const at = Date.parse(String((JSON.parse(fs.readFileSync(file, 'utf8')) as { at?: unknown }).at));
    return Number.isFinite(at) && Date.now() - at < GPU_FAILURE_MEMORY_MS;
  } catch (err) {
    console.warn(`[ai] Could not read the remembered GPU failure; trying the GPU again: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

function rememberGpuFailure(err: unknown): void {
  const file = gpuFailureFlagPath();
  if (!file) return;
  try {
    fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), error: err instanceof Error ? err.message : String(err) }));
  } catch (writeErr) {
    console.warn('[ai] Could not remember the GPU failure:', writeErr instanceof Error ? writeErr.message : String(writeErr));
  }
}

/**
 * JSON cut off mid-way ('{"experiences":[{...},{...},{"title":"Eng'): cut after the last finished
 * element and close what is still open. undefined when nothing complete is left.
 */
export function repairTruncatedJson(text: string): unknown | undefined {
  const cuts: Array<{ at: number; open: string[] }> = [];
  const open: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === String.fromCharCode(92)) escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') open.push('}');
    else if (ch === '[') open.push(']');
    else if (ch === '}' || ch === ']') {
      open.pop();
      cuts.push({ at: i + 1, open: [...open] });
    }
  }
  for (let k = cuts.length - 1; k >= 0; k--) {
    const candidate = text.slice(0, cuts[k].at) + [...cuts[k].open].reverse().join('');
    try {
      return JSON.parse(candidate);
    } catch {
      // Try an earlier cut.
    }
  }
  return undefined;
}

export class LocalLlamaRuntime {
  private llama: Llama | null = null;
  /** A llama.cpp instance without GPU, used once the GPU failed to load a model. */
  private cpuLlama: Llama | null = null;
  /** Set once the GPU failed to load a model; remembered across launches (gpuFailureFlagPath). */
  private gpuFailed = gpuFailureRemembered();
  /** A model call did not answer in time this session: the models are not used again until restart. */
  private hung = false;
  /** The instance that loaded the current instruct model (grammars must be created with it). */
  private instructLlama: Llama | null = null;
  private instructModel: LlamaModel | null = null;
  private instructContext: LlamaContext | null = null;
  private activeInstructMeta: ModelRuntimeStatus | null = null;

  private embeddingModel: LlamaModel | null = null;
  private embeddingContext: LlamaEmbeddingContext | null = null;
  private activeEmbeddingMeta: ModelRuntimeStatus | null = null;

  private idleTimer: NodeJS.Timeout | null = null;
  /**
   * One model call at a time per model: the context has a single sequence, so a second call
   * while one runs failed with "No sequences left" (2026-12-01: résumé reading during job
   * ranking fell back to the rules). Calls now wait their turn.
   */
  private instructQueue: Promise<unknown> = Promise.resolve();
  private embeddingQueue: Promise<unknown> = Promise.resolve();

  /** Model calls running or waiting; the idle unload waits until this is 0. */
  private activeCalls = 0;

  private inTurn<T>(queue: 'instruct' | 'embedding', fn: () => Promise<T>): Promise<T> {
    const prev = queue === 'instruct' ? this.instructQueue : this.embeddingQueue;
    this.activeCalls++;
    const tracked = () =>
      fn().finally(() => {
        this.activeCalls--;
        this.resetIdleTimer();
      });
    const run = prev.then(tracked, tracked);
    const settled = run.catch(() => undefined);
    if (queue === 'instruct') this.instructQueue = settled;
    else this.embeddingQueue = settled;
    return run;
  }
  private idleTimeoutMs = 5 * 60 * 1000; // 5 minutes idle auto-unload
  private lastMetrics: { modelId: string; tokensPerSec: number; durationMs: number; updatedAt: string } | null = null;

  public setIdleTimeoutMs(ms: number): void {
    this.idleTimeoutMs = Math.max(1000, ms);
    this.resetIdleTimer();
  }

  private resetIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.idleTimeoutMs > 0 && (this.instructModel || this.embeddingModel)) {
      this.idleTimer = setTimeout(() => {
        // A long answer on the CPU can outlast the idle time: unloading then disposed the model
        // mid-answer ("Object is disposed", 2026-12-02, reading the owner's résumé).
        if (this.activeCalls > 0) {
          this.resetIdleTimer();
          return;
        }
        void this.unloadAll();
      }, this.idleTimeoutMs);
      this.idleTimer.unref?.();
    }
  }

  private async ensureLlama(): Promise<Llama> {
    // A GPU remembered as failed is not touched at all (starting it again could hang the driver).
    if (this.gpuFailed) return this.ensureCpuLlama();
    if (!this.llama) {
      try {
        // build: 'never': node-llama-cpp's default rebuilds llama.cpp from source when the shipped
        // library does not load (it downloads the source and needs developer tools; on a Mac it opens
        // Apple's tools installer). It only turns that off inside Electron, not in this Tauri app;
        // a Mac CI run spent over 30 s in it (2026-12-07).
        this.llama = await withTimeout(getLlama({ build: 'never' }), GPU_START_TIMEOUT_MS, `Starting the GPU took longer than ${GPU_START_TIMEOUT_MS / 1000} s`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // A GPU that hangs is remembered, so the next start does not touch it; a library that did
        // not load is not a hang: the CPU library is tried at once, this time and the next.
        if (message.startsWith('Starting the GPU')) {
          this.gpuFailed = true;
          rememberGpuFailure(err);
        }
        console.warn(`[ai] ${message}; running models on the CPU instead.`);
        return this.ensureCpuLlama();
      }
    }
    return this.llama;
  }

  private async ensureCpuLlama(): Promise<Llama> {
    if (!this.cpuLlama) this.cpuLlama = await getCpuOnlyLlama();
    return this.cpuLlama;
  }

  public isInstructModelAvailable(preferredTier?: ModelTier): boolean {
    if (this.hung) return false;
    return Boolean(findInstalledModel('instruct', preferredTier));
  }

  /**
   * A model call that did not answer in time (a GPU driver that hangs): the models are left alone
   * for the rest of this session, so rankings use the rules at once, and the GPU is remembered as
   * failed, so the next start runs the models on the CPU.
   */
  public markHung(reason: string): void {
    if (this.hung) return;
    this.hung = true;
    if (!this.gpuFailed) {
      this.gpuFailed = true;
      rememberGpuFailure(new Error(reason));
    }
    console.warn(`[ai] ${reason}; the local models are not used again until the app restarts.`);
  }

  /**
   * True when models run on the CPU (no usable GPU, or the GPU failed and is remembered as
   * failed). A model call then takes seconds, so callers skip optional uses of the model.
   */
  public async usesCpuOnly(): Promise<boolean> {
    if (this.gpuFailed) return true;
    try {
      return (await this.ensureLlama()).gpu === false;
    } catch {
      return true;
    }
  }

  /** The instruct model in use, or the one that would be loaded now. */
  public instructModelInfo(): { id: string; sizeBytes: number } | undefined {
    const meta = this.activeInstructMeta ?? findInstalledModel('instruct', undefined, { cpuOnly: this.knownCpuOnly() });
    return meta ? { id: meta.id, sizeBytes: meta.sizeBytes } : undefined;
  }

  /** CPU only as far as known without starting llama.cpp (a remembered failure, or a started CPU build). */
  private knownCpuOnly(): boolean {
    return this.gpuFailed || this.llama?.gpu === false;
  }

  public isEmbeddingModelAvailable(): boolean {
    if (this.hung) return false;
    return Boolean(findInstalledModel('embedding'));
  }

  /**
   * Loads a model and creates its context on the GPU. If that fails for any reason (not enough
   * video memory, or a driver error such as Vulkan "device lost", whose message is only "Failed
   * to load model"), it loads the model on the CPU with a separate GPU-free instance and keeps
   * using the CPU for the rest of the session. A CPU failure is reported as is.
   */
  private async loadWithCpuFallback<C>(
    llama: Llama,
    modelPath: string,
    createContext: (model: LlamaModel) => Promise<C>
  ): Promise<{ model: LlamaModel; context: C; llama: Llama }> {
    if (!this.gpuFailed) {
      let model: LlamaModel | null = null;
      try {
        // A GPU that hangs instead of failing (seen 2026-12-05: the ranking waited over ten
        // minutes) counts as failed after GPU_LOAD_TIMEOUT_MS; the late load, if any, is dropped.
        return await withTimeout(
          (async () => {
            model = await llama.loadModel({ modelPath });
            return { model, context: await createContext(model), llama };
          })(),
          GPU_LOAD_TIMEOUT_MS,
          `Loading on the GPU took longer than ${GPU_LOAD_TIMEOUT_MS / 1000} s`
        );
      } catch (err) {
        // The model, if it loaded before the failure (TypeScript cannot see the assignment above).
        await (model as LlamaModel | null)?.dispose().catch(() => {});
        this.gpuFailed = true;
        rememberGpuFailure(err);
        console.warn(
          `[ai] Loading on the GPU failed (${err instanceof Error ? err.message : String(err)}); running models on the CPU instead.`
        );
      }
    }
    if (!this.cpuLlama) this.cpuLlama = await getCpuOnlyLlama();
    const cpuModel = await this.cpuLlama.loadModel({ modelPath, gpuLayers: 0 });
    return { model: cpuModel, context: await createContext(cpuModel), llama: this.cpuLlama };
  }

  /**
   * After a GPU failure the report says "cpu", as the models run: before, it started the GPU again to
   * look (which can hang the driver) and reported it as usable, so Settings recommended the large
   * model while the runtime ran the small one on the CPU.
   */
  public async getHardwareReport(): Promise<AiHardwareReport> {
    if (this.gpuFailed) return detectAiHardware(await this.ensureCpuLlama());
    return detectAiHardware(this.llama ?? undefined);
  }

  public getRuntimeDiagnostics() {
    return {
      instructLoaded: Boolean(this.instructModel),
      activeInstructModelId: this.activeInstructMeta?.id ?? null,
      embeddingLoaded: Boolean(this.embeddingModel),
      activeEmbeddingModelId: this.activeEmbeddingMeta?.id ?? null,
      idleTimeoutMs: this.idleTimeoutMs,
      lastMetrics: this.lastMetrics,
    };
  }

  /** In-flight loads, so requests arriving together share one model load. */
  private instructLoading: Promise<{ llama: Llama; context: LlamaContext; meta: ModelRuntimeStatus }> | null = null;
  private embeddingLoading: Promise<{ embeddingContext: LlamaEmbeddingContext; meta: ModelRuntimeStatus }> | null = null;

  private ensureInstructSession(preferredTier?: ModelTier): Promise<{
    llama: Llama;
    context: LlamaContext;
    meta: ModelRuntimeStatus;
  }> {
    if (!this.instructLoading) {
      this.instructLoading = this.loadInstructSession(preferredTier).finally(() => {
        this.instructLoading = null;
      });
    }
    return this.instructLoading;
  }

  private async loadInstructSession(preferredTier?: ModelTier): Promise<{
    llama: Llama;
    context: LlamaContext;
    meta: ModelRuntimeStatus;
  }> {
    if (!findInstalledModel('instruct', preferredTier)) {
      throw new Error('NO_INSTRUCT_MODEL_INSTALLED');
    }
    // llama.cpp first: whether a GPU is usable decides which model is loaded (the CPU gets the smallest).
    const llama = await this.ensureLlama();
    const meta = findInstalledModel('instruct', preferredTier, { cpuOnly: this.gpuFailed || llama.gpu === false })!;

    if (this.instructModel && this.instructContext && this.activeInstructMeta?.id === meta.id) {
      this.resetIdleTimer();
      // Grammars must come from the instance that loaded the model (GPU or the CPU fallback).
      return { llama: this.instructLlama ?? llama, context: this.instructContext, meta };
    }

    await this.unloadInstruct();

    const loaded = await this.loadWithCpuFallback(llama, meta.localPath, (model) =>
      model.createContext({ contextSize: Math.min(meta.contextSize, 8192) })
    );
    this.instructModel = loaded.model;
    this.instructContext = loaded.context;
    this.instructLlama = loaded.llama;
    this.activeInstructMeta = meta;
    this.resetIdleTimer();

    return { llama: loaded.llama, context: this.instructContext, meta };
  }

  private ensureEmbeddingContext(): Promise<{
    embeddingContext: LlamaEmbeddingContext;
    meta: ModelRuntimeStatus;
  }> {
    if (!this.embeddingLoading) {
      this.embeddingLoading = this.loadEmbeddingContext().finally(() => {
        this.embeddingLoading = null;
      });
    }
    return this.embeddingLoading;
  }

  private async loadEmbeddingContext(): Promise<{
    embeddingContext: LlamaEmbeddingContext;
    meta: ModelRuntimeStatus;
  }> {
    const meta = findInstalledModel('embedding');
    if (!meta) {
      throw new Error('NO_EMBEDDING_MODEL_INSTALLED');
    }

    const llama = await this.ensureLlama();
    if (this.embeddingModel && this.embeddingContext && this.activeEmbeddingMeta?.id === meta.id) {
      this.resetIdleTimer();
      return { embeddingContext: this.embeddingContext, meta };
    }

    await this.unloadEmbedding();

    const loaded = await this.loadWithCpuFallback(llama, meta.localPath, (model) => model.createEmbeddingContext());
    this.embeddingModel = loaded.model;
    this.embeddingContext = loaded.context;
    this.activeEmbeddingMeta = meta;
    this.resetIdleTimer();

    return { embeddingContext: this.embeddingContext, meta };
  }

  public generateStructured<T>(options: StructuredGenerationOptions<T>): Promise<StructuredGenerationOutput<T>> {
    return this.inTurn('instruct', () => this.generateStructuredNow(options));
  }

  private async generateStructuredNow<T>(options: StructuredGenerationOptions<T>): Promise<StructuredGenerationOutput<T>> {
    const { llama, context, meta } = await this.ensureInstructSession(options.preferredTier);
    const grammar = await llama.createGrammarForJsonSchema(options.jsonSchema as any);
    const sequence = context.getSequence();
    const session = new LlamaChatSession({
      contextSequence: sequence,
      systemPrompt: options.systemPrompt,
    });

    const start = performance.now();
    let rawResponse = '';
    try {
      rawResponse = await session.prompt(options.userPrompt, {
        grammar,
        maxTokens: options.maxTokens ?? 1024,
        temperature: options.temperature ?? 0.1,
      });
    } finally {
      session.dispose({ disposeSequence: true });
      this.resetIdleTimer();
    }

    const durationMs = Math.max(1, performance.now() - start);
    let parsedJson: unknown;
    try {
      parsedJson = grammar.parse(rawResponse);
    } catch (err) {
      // An answer cut off at maxTokens: keep every entry that was finished (2026-12-02: a table
      // résumé lost its whole AI reading this way).
      const repaired = repairTruncatedJson(rawResponse);
      if (repaired === undefined) throw err;
      parsedJson = repaired;
    }
    const data = options.parseResult ? options.parseResult(parsedJson) : (parsedJson as T);

    // Approximate token count cleanly using ~4 chars/token if exact tokenizer count isn't requested
    const tokensGenerated = Math.max(1, Math.round(rawResponse.length / 3.8));
    const tokensPerSec = Math.round((tokensGenerated / (durationMs / 1000)) * 10) / 10;

    this.lastMetrics = {
      modelId: meta.id,
      tokensPerSec,
      durationMs: Math.round(durationMs),
      updatedAt: new Date().toISOString(),
    };

    return {
      data,
      modelId: meta.id,
      tier: meta.tier,
      tokensGenerated,
      durationMs: Math.round(durationMs),
      tokensPerSec,
    };
  }

  public embedText(text: string): Promise<{ vector: Float32Array; modelId: string }> {
    return this.inTurn('embedding', () => this.embedTextNow(text));
  }

  private async embedTextNow(text: string): Promise<{ vector: Float32Array; modelId: string }> {
    const { embeddingContext, meta } = await this.ensureEmbeddingContext();
    try {
      const embedding = await embeddingContext.getEmbeddingFor(text);
      const vector = Float32Array.from(embedding.vector);
      return { vector, modelId: meta.id };
    } finally {
      this.resetIdleTimer();
    }
  }

  public async unloadInstruct(): Promise<void> {
    if (this.instructContext) {
      await this.instructContext.dispose().catch(() => {});
      this.instructContext = null;
    }
    if (this.instructModel) {
      await this.instructModel.dispose().catch(() => {});
      this.instructModel = null;
    }
    this.instructLlama = null;
    this.activeInstructMeta = null;
  }

  public async unloadEmbedding(): Promise<void> {
    if (this.embeddingContext) {
      await this.embeddingContext.dispose().catch(() => {});
      this.embeddingContext = null;
    }
    if (this.embeddingModel) {
      await this.embeddingModel.dispose().catch(() => {});
      this.embeddingModel = null;
    }
    this.activeEmbeddingMeta = null;
  }

  public async unloadAll(): Promise<void> {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    await this.unloadInstruct();
    await this.unloadEmbedding();
    if (this.llama) {
      await this.llama.dispose().catch(() => {});
      this.llama = null;
    }
    if (this.cpuLlama) {
      await this.cpuLlama.dispose().catch(() => {});
      this.cpuLlama = null;
    }
  }
}

export const defaultLlamaRuntime = new LocalLlamaRuntime();
