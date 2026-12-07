import { describe, expect, it } from 'vitest';
import { commandPaletteShortcut, isMacPlatform } from '../platform.js';

describe('platform labels', () => {
  it('shows ⌘K on a Mac, Intel or Apple Silicon', () => {
    expect(isMacPlatform({ platform: 'MacIntel', userAgent: '' })).toBe(true);
    expect(commandPaletteShortcut({ platform: 'MacIntel', userAgent: '' })).toBe('⌘K');
    // Some WebKit builds leave platform empty; the user agent still names the Mac.
    expect(commandPaletteShortcut({ platform: '', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15' })).toBe('⌘K');
  });

  it('shows Ctrl+K on Windows and when the system is unknown', () => {
    expect(commandPaletteShortcut({ platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).toBe('Ctrl+K');
    // Passed in explicitly: on a Mac, Node's own navigator says "MacIntel" (the Mac CI run, 2026-12-07).
    expect(isMacPlatform({ platform: '', userAgent: '' })).toBe(false);
  });
});
