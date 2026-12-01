export type LogLineLevel = 'error' | 'warn' | 'info' | 'debug' | 'other';
export type LogLevelFilter = 'all' | 'problems';

const LEVEL_RX = /\s(ERROR|WARN|INFO|DEBUG|TRACE)\s/;

/** Level of a `tracing` fmt line such as `2026-11-30T04:30:57Z  WARN kaarjoo_lib::engine: ...`. */
export function classifyLogLine(line: string): LogLineLevel {
  const m = LEVEL_RX.exec(line);
  if (!m) return 'other';
  switch (m[1]) {
    case 'ERROR':
      return 'error';
    case 'WARN':
      return 'warn';
    case 'INFO':
      return 'info';
    default:
      return 'debug';
  }
}

export function filterLogLines(lines: string[], level: LogLevelFilter, query: string): string[] {
  const q = query.trim().toLowerCase();
  return lines.filter((line) => {
    if (level === 'problems') {
      const lv = classifyLogLine(line);
      if (lv !== 'error' && lv !== 'warn') return false;
    }
    return q === '' || line.toLowerCase().includes(q);
  });
}
