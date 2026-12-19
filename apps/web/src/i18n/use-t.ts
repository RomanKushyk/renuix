import { useEffect, useSyncExternalStore } from 'react';
import { type Dict, dictionaries, languageOf } from './messages';

const subscribe = (changed: () => void) => {
  window.addEventListener('languagechange', changed);
  return () => window.removeEventListener('languagechange', changed);
};

/** The whole dictionary rather than a lookup by key, so a mistyped key does not compile. */
export function useT(): Dict {
  const language = useSyncExternalStore(subscribe, () => languageOf(navigator.languages));
  // A screen reader picks its voice by this (WCAG 2.2, 3.1.1).
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return dictionaries[language];
}
