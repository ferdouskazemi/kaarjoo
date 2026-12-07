/**
 * The computer the app runs on, for labels that differ by system. On a Mac the command palette is
 * opened with ⌘K, and the label said "Ctrl+K" (2026-12-07, Mac build).
 */
export function isMacPlatform(nav: Pick<Navigator, 'platform' | 'userAgent'> | undefined = globalThis.navigator): boolean {
  if (!nav) return false;
  return /Mac|iPhone|iPad/i.test(nav.platform || nav.userAgent || '');
}

/** The shortcut that opens the command palette, as the keyboard shows it. */
export function commandPaletteShortcut(nav?: Pick<Navigator, 'platform' | 'userAgent'>): string {
  return isMacPlatform(nav) ? '⌘K' : 'Ctrl+K';
}
