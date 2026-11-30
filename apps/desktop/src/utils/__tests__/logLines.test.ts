import { describe, expect, it } from 'vitest';
import { classifyLogLine, filterLogLines } from '../logLines.js';

const lines = [
  '2026-11-30T04:30:41Z  INFO kaarjoo_lib::engine: RPC ok method=application.execute id=7 duration_ms=812',
  '2026-11-30T04:30:53Z  WARN kaarjoo_lib::engine: [engine stderr] No interactive form fields found',
  '2026-11-30T04:31:02Z ERROR kaarjoo_lib::engine: RPC error method=jobs.search',
  'continuation line without a level',
];

describe('log line helpers', () => {
  it('classifies tracing levels', () => {
    expect(lines.map(classifyLogLine)).toEqual(['info', 'warn', 'error', 'other']);
  });

  it('keeps only warnings and errors in problems mode', () => {
    expect(filterLogLines(lines, 'problems', '')).toEqual([lines[1], lines[2]]);
  });

  it('searches case-insensitively within the chosen level', () => {
    expect(filterLogLines(lines, 'all', 'APPLICATION.EXECUTE')).toEqual([lines[0]]);
    expect(filterLogLines(lines, 'problems', 'jobs.search')).toEqual([lines[2]]);
  });
});
