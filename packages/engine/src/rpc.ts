import {
  z,
  JsonRpcRequest,
  JsonRpcRequestSchema,
  JsonRpcResponse,
  RpcErrorCode,
  JSONRPC_VERSION,
} from '@kaarjoo/shared';

/**
 * Cuts the input stream into messages at "\n" only (a "\r" before it is dropped). node:readline
 * also ends a line at U+2028 and U+2029, which JSON leaves unescaped inside strings: one job
 * description with a U+2028 (an Inside Higher Ed posting, 2026-12-06) cut the ranking request in
 * two, the engine answered "parse error" without an id, and the app waited until its time limit.
 */
export class NewlineFramer {
  private buffer = '';

  public push(chunk: string): string[] {
    this.buffer += chunk;
    const lines: string[] = [];
    let start = 0;
    let end: number;
    while ((end = this.buffer.indexOf('\n', start)) !== -1) {
      lines.push(this.buffer.slice(start, end).replace(/\r$/, ''));
      start = end + 1;
    }
    this.buffer = this.buffer.slice(start);
    return lines;
  }

  /** What is left when the stream ends without a final "\n". */
  public flush(): string[] {
    const rest = this.buffer;
    this.buffer = '';
    return rest.trim() ? [rest] : [];
  }
}

/**
 * One message as one line. U+2028 and U+2029 are written as escapes, so a reader that splits
 * lines on them (node:readline) still gets the whole message; JSON reads both forms the same.
 */
export function toJsonLine(message: unknown): string {
  return JSON.stringify(message).replace(/[\u2028\u2029]/g, (c) => (c === '\u2028' ? '\\u2028' : '\\u2029')) + '\n';
}

/**
 * The id of a request that could not be read, when it can still be found before its params: the
 * caller then gets an error at once instead of waiting until its time limit.
 */
export function requestIdOf(line: string): string | number | null {
  const head = line.split('"params"')[0];
  const m = /"id"\s*:\s*(-?\d+|"(?:[^"\\]|\\.)*")/.exec(head);
  if (!m) return null;
  try {
    return JSON.parse(m[1]) as string | number;
  } catch {
    return null;
  }
}

export function stripNulls(value: unknown): unknown {
  if (value === null) return undefined;
  if (Array.isArray(value)) return value.map((v) => stripNulls(v));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== null) {
        out[k] = stripNulls(v);
      }
    }
    return out;
  }
  return value;
}

export class RpcError extends Error {
  constructor(
    public code: number,
    message: string,
    public data?: unknown
  ) {
    super(message);
    this.name = 'RpcError';
  }
}

export interface MethodConfig<TInput = any, TOutput = any> {
  inputSchema?: z.ZodType<TInput>;
  outputSchema?: z.ZodType<TOutput>;
  handler: (params: TInput, ctx?: { signal: AbortSignal }) => Promise<TOutput> | TOutput;
}

export type RpcRegistration<TInput = any, TOutput = any> =
  | MethodConfig<TInput, TOutput>
  | ((params: TInput, ctx?: { signal: AbortSignal }) => Promise<TOutput> | TOutput);

export class StdioRpcServer {
  private handlers = new Map<string, MethodConfig>();
  private inFlight = new Map<string | number, AbortController>();
  private onData: ((chunk: string) => void) | null = null;
  private onEnd: (() => void) | null = null;

  public register<TInput = any, TOutput = any>(
    method: string,
    registration: RpcRegistration<TInput, TOutput>
  ): void {
    if (typeof registration === 'function') {
      this.handlers.set(method, { handler: registration });
    } else {
      this.handlers.set(method, registration);
    }
  }

  /**
   * @param onInputClosed called once the app's end of stdin has closed (the app quit, crashed or
   *   was force-quit), after any last request is handed to its handler.
   */
  public start(onInputClosed?: () => void): void {
    const framer = new NewlineFramer();
    // A character split across two chunks is joined before decoding (setEncoding uses a decoder).
    process.stdin.setEncoding('utf8');
    this.onData = (chunk: string) => {
      for (const line of framer.push(chunk)) void this.handleLine(line);
    };
    this.onEnd = () => {
      for (const line of framer.flush()) void this.handleLine(line);
      onInputClosed?.();
    };
    process.stdin.on('data', this.onData);
    process.stdin.on('end', this.onEnd);

    // Notify ready
    this.sendNotification('engine.ready', {
      timestamp: Date.now(),
      pid: process.pid,
      version: '0.1.0',
    });
  }

  /** One request line: parsed, checked against its method's schema, run, answered. */
  public async handleLine(line: string): Promise<void> {
    const trimmed = line.trim();
    if (!trimmed) return;

    let request: JsonRpcRequest;
    try {
      const parsed = JSON.parse(trimmed);
      request = JsonRpcRequestSchema.parse(parsed);
    } catch (err: any) {
      this.sendError(requestIdOf(trimmed), RpcErrorCode.ParseError, `Invalid JSON-RPC request: ${err.message}`);
      return;
    }

    if (request.method === '$/cancelRequest') {
      const targetId = (request.params as any)?.id;
      if (targetId !== undefined && targetId !== null) {
        this.inFlight.get(targetId)?.abort();
      }
      if (request.id !== undefined && request.id !== null) {
        this.sendResult(request.id, { cancelled: true });
      }
      return;
    }

    const entry = this.handlers.get(request.method);
    if (!entry) {
      this.sendError(request.id, RpcErrorCode.MethodNotFound, `Method '${request.method}' not found`);
      return;
    }

    let params = stripNulls(request.params);
    if (entry.inputSchema) {
      const parseResult = entry.inputSchema.safeParse(params);
      if (!parseResult.success) {
        const detail = parseResult.error.issues
          .map((i: any) => `${i.path.join('.') || 'root'}: ${i.message}`)
          .join('; ');
        this.sendError(
          request.id,
          RpcErrorCode.InvalidParams,
          `Invalid parameters for method '${request.method}': ${detail}`,
          parseResult.error.format()
        );
        return;
      }
      params = parseResult.data;
    }

    const controller = new AbortController();
    if (request.id !== undefined && request.id !== null) {
      this.inFlight.set(request.id, controller);
    }

    try {
      const result = await entry.handler(params, { signal: controller.signal });
      if (controller.signal.aborted) {
        this.sendError(request.id, -32800, `Request '${request.method}' was cancelled`);
        return;
      }
      if (entry.outputSchema) {
        const outParse = entry.outputSchema.safeParse(result);
        if (!outParse.success) {
          console.error(`[RPC Warning] Output schema validation mismatch for '${request.method}':`, outParse.error.issues);
        }
      }
      this.sendResult(request.id, result);
    } catch (err: any) {
      const code = typeof err?.code === 'number' ? err.code : RpcErrorCode.InternalError;
      this.sendError(request.id, code, err?.message || 'Internal handler error', err?.data);
    } finally {
      if (request.id !== undefined && request.id !== null) {
        this.inFlight.delete(request.id);
      }
    }
  }

  public sendResult(id: any, result: any): void {
    const response: JsonRpcResponse = {
      jsonrpc: JSONRPC_VERSION,
      id,
      result: result ?? null,
    };
    process.stdout.write(toJsonLine(response));
  }

  public sendError(id: any, code: number, message: string, data?: any): void {
    const response: JsonRpcResponse = {
      jsonrpc: JSONRPC_VERSION,
      id,
      error: { code, message, data },
    };
    process.stdout.write(toJsonLine(response));
  }

  public sendNotification(method: string, params?: any): void {
    const notification = {
      jsonrpc: JSONRPC_VERSION,
      method,
      params,
    };
    process.stdout.write(toJsonLine(notification));
  }

  public stop(): void {
    if (this.onData) process.stdin.off('data', this.onData);
    if (this.onEnd) process.stdin.off('end', this.onEnd);
    this.onData = null;
    this.onEnd = null;
  }
}
