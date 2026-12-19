import { useEffect, useSyncExternalStore } from 'react';
import { type Dict, dictionaries, type Language, languageOf } from './messages';

const subscribe = (changed: () => void) => {
  window.addEventListener('languagechange', changed);
  return () => window.removeEventListener('languagechange', changed);
};

/** The language the page speaks, for what `Intl` writes. */
export const useLanguage = (): Language =>
  useSyncExternalStore(subscribe, () => languageOf(navigator.languages));

/** The whole dictionary rather than a lookup by key, so a mistyped key does not compile. */
export function useT(): Dict {
  const language = useLanguage();
  // A screen reader picks its voice by this (WCAG 2.2, 3.1.1).
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return dictionaries[language];
}
