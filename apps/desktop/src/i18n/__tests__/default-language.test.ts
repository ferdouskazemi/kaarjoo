import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LANGUAGE, LANGUAGE_STORAGE_KEY, getInitialLanguage } from '../index.js';

// Node's experimental global localStorage can shadow jsdom's, so use an explicit stub.
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    key: (i) => Array.from(data.keys())[i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

describe('initial UI language', () => {
  let storage: Storage;
  beforeEach(() => {
    storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('starts in English when the user has never chosen a language', () => {
    expect(DEFAULT_LANGUAGE).toBe('en');
    expect(getInitialLanguage()).toBe('en');
  });

  it('keeps an explicit Persian choice across restarts', () => {
    storage.setItem(LANGUAGE_STORAGE_KEY, 'fa');
    expect(getInitialLanguage()).toBe('fa');
  });

  it('ignores unknown stored values', () => {
    storage.setItem(LANGUAGE_STORAGE_KEY, 'de');
    expect(getInitialLanguage()).toBe('en');
  });
});
