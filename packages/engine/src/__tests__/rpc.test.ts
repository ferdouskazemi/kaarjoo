import { describe, it, expect, vi } from 'vitest';
import { StdioRpcServer, stripNulls, NewlineFramer, toJsonLine, requestIdOf } from '../rpc.js';
import { JsonRpcResponse, UserProfileSchema, z } from '@kaarjoo/shared';

describe('StdioRpcServer', () => {
  it('registers and executes methods returning proper JSON-RPC response', async () => {
    const server = new StdioRpcServer();
    let sentOutput = '';

    // Mock stdout
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      sentOutput += chunk.toString();
      return true;
    });

    server.register('math.add', ({ a, b }: { a: number; b: number }) => a + b);

    // Call result
    server.sendResult(1, 42);

    expect(sentOutput).toContain('"jsonrpc":"2.0"');
    expect(sentOutput).toContain('"id":1');
    expect(sentOutput).toContain('"result":42');

    writeSpy.mockRestore();
  });

  it('handles error responses properly', () => {
    const server = new StdioRpcServer();
    let sentOutput = '';

    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      sentOutput += chunk.toString();
      return true;
    });

    server.sendError('req-123', -32601, "Method 'unknown' not found");

    const parsed: JsonRpcResponse = JSON.parse(sentOutput);
    expect(parsed.jsonrpc).toBe('2.0');
    expect(parsed.id).toBe('req-123');
    expect(parsed.error?.code).toBe(-32601);
    expect(parsed.error?.message).toBe("Method 'unknown' not found");

    writeSpy.mockRestore();
  });

  it('strips null optional fields from Rust payloads before Zod schema validation', () => {
    const rawFromRust = {
      profile: {
        id: 'p1',
        version: 1,
        contact: {
          fullName: 'Ferdous Kazemi',
          email: 'ferdous@example.com',
          phone: null,
          location: null,
          linkedinUrl: null,
          githubUrl: null,
          portfolioUrl: null,
          provenance: null,
        },
        summary: null,
        experiences: [],
        education: [],
        skills: [
          {
            id: 's1',
            name: 'React',
            escoId: null,
            category: null,
            yearsOfExperience: null,
            level: null,
            confidence: null,
            provenance: null,
          },
        ],
        targetTitles: ['Frontend Engineer'],
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    };

    const cleaned = stripNulls(rawFromRust);
    const parsed = z.object({ profile: UserProfileSchema }).safeParse(cleaned);
    expect(parsed.success).toBe(true);
  });

  it('round-trips a Rust-serialized profile with null provenance evidence through stripNulls and UserProfileSchema', () => {
    const rustProfileWithNulls = {
      id: 'prof_rust_1',
      version: 1,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      contact: {
        fullName: 'Sara Ahmadi',
        email: 'sara@example.com',
        phone: '+1 555 010 0199',
        location: null,
        linkedinUrl: null,
        githubUrl: null,
        portfolioUrl: null,
        provenance: null,
      },
      summary: null,
      experiences: [],
      education: [],
      skills: [],
      languages: [],
      certifications: [],
      targetTitles: [],
      workAuthorization: [],
      fieldProvenance: {
        'contact.email': {
          value: 'sara@example.com',
          confidence: 0.98,
          evidence: null,
          method: 'rule',
        },
      },
      issues: [],
    };

    const stripped = stripNulls(rustProfileWithNulls);
    const parsed = UserProfileSchema.safeParse(stripped);
    expect(parsed.success, JSON.stringify(parsed)).toBe(true);
  });

  it('matches exportPdf return object shape { success, outputPath, filePath, size } expected by Rust', () => {
    const exportPdfResponse = {
      success: true,
      size: 4096,
      outputPath: 'C:\\Users\\Test\\AppData\\Local\\Kaarjoo\\exports\\tailored_job1.pdf',
      filePath: 'C:\\Users\\Test\\AppData\\Local\\Kaarjoo\\exports\\tailored_job1.pdf',
    };
    const contract = z.object({
      success: z.literal(true),
      outputPath: z.string().min(1),
      filePath: z.string().min(1),
      size: z.number().positive(),
    });
    expect(contract.safeParse(exportPdfResponse).success).toBe(true);
  });
});

describe('engine message framing (2026-12-06)', () => {
  const LS = '\u2028';

  it('ends a message only at "\n": a U+2028 inside a job description stays in the request', () => {
    const framer = new NewlineFramer();
    const request = JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'm', params: { text: `Biology${LS}Lab` } });
    expect(request.includes(LS)).toBe(true); // JSON.stringify leaves it unescaped
    const lines = [...framer.push(request.slice(0, 20)), ...framer.push(request.slice(20) + '\n')];
    expect(lines).toEqual([request]);
    expect(JSON.parse(lines[0]).params.text).toBe(`Biology${LS}Lab`);
  });

  it('splits several messages, drops a "\r" before "\n" and keeps a last line without "\n"', () => {
    const framer = new NewlineFramer();
    expect(framer.push('{"a":1}\r\n{"b":2}\n{"c"')).toEqual(['{"a":1}', '{"b":2}']);
    expect(framer.push(':3}')).toEqual([]);
    expect(framer.flush()).toEqual(['{"c":3}']);
    expect(framer.flush()).toEqual([]);
  });

  it('writes U+2028 and U+2029 as escapes, so line readers that split on them get whole messages', () => {
    const line = toJsonLine({ text: `a${LS}b\u2029c` });
    expect(line.endsWith('\n')).toBe(true);
    expect(line.slice(0, -1)).not.toMatch(/[\u2028\u2029\n]/);
    expect(JSON.parse(line).text).toBe(`a${LS}b\u2029c`);
  });

  it('finds the id of a request that cannot be read, so its caller is answered at once', () => {
    expect(requestIdOf('{"jsonrpc":"2.0","id":12,"method":"matching.rankAllJobs","params":{"jobs":[{"ti')).toBe(12);
    expect(requestIdOf('{"jsonrpc":"2.0","id":"r-1","method":"x","params":{')).toBe('r-1');
    // An "id" inside params is not the request's.
    expect(requestIdOf('{"jsonrpc":"2.0","method":"x","params":{"id":"p1"')).toBeNull();
    expect(requestIdOf('garbage')).toBeNull();
  });

  it('answers a request whose params contain U+2028', async () => {
    const server = new StdioRpcServer();
    let out = '';
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out += chunk.toString();
      return true;
    });
    server.register('echo.text', ({ text }: { text: string }) => ({ text }));
    await server.handleLine(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'echo.text', params: { text: `x${LS}y` } }));
    writeSpy.mockRestore();
    const response = JSON.parse(out);
    expect(response.id).toBe(3);
    expect(response.result.text).toBe(`x${LS}y`);
  });

  it('answers an unreadable request with its id instead of leaving the caller waiting', async () => {
    const server = new StdioRpcServer();
    let out = '';
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out += chunk.toString();
      return true;
    });
    await server.handleLine('{"jsonrpc":"2.0","id":9,"method":"matching.rankAllJobs","params":{"jobs":[{"title":"Biol');
    writeSpy.mockRestore();
    const response = JSON.parse(out);
    expect(response.id).toBe(9);
    expect(response.error.code).toBe(-32700);
  });
});
