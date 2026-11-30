import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import faTranslation from './fa.json';
import enTranslation from './en.json';

export type SupportedLanguage = 'fa' | 'en';

/** localStorage key; preserved by the "wipe all data" flow in queries/index.ts. */
export const LANGUAGE_STORAGE_KEY = 'kaarjoo_lang';

/**
 * English is the default on first launch (owner's decision, 2026-11-30). Persian stays fully
 * supported: once the user switches language, that choice is remembered.
 */
export const DEFAULT_LANGUAGE: SupportedLanguage = 'en';

export function getInitialLanguage(): SupportedLanguage {
  try {
    const stored = globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY);
    if (stored === 'fa' || stored === 'en') return stored;
  } catch {
    // Storage can be unavailable (private mode, blocked site data); use the default.
  }
  return DEFAULT_LANGUAGE;
}

function applyDocumentDirection(lang: SupportedLanguage) {
  if (typeof document === 'undefined') return;
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  document.documentElement.lang = lang;
}

const initialLanguage = getInitialLanguage();

i18n.use(initReactI18next).init({
  resources: {
    fa: { translation: faTranslation },
    en: { translation: enTranslation },
  },
  lng: initialLanguage,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});
applyDocumentDirection(initialLanguage);

export function setAppLanguage(lang: SupportedLanguage) {
  i18n.changeLanguage(lang);
  applyDocumentDirection(lang);
  try {
    globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Non-fatal: the choice just won't survive a restart.
  }
}

export default i18n;
