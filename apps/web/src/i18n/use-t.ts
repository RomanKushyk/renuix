import { useEffect, useSyncExternalStore } from 'react';
import { language as chosen, useChosen } from '../preferences';
import { type Dict, dictionaries, type Language, languageOf } from './messages';

const subscribe = (changed: () => void) => {
  window.addEventListener('languagechange', changed);
  return () => window.removeEventListener('languagechange', changed);
};

/** The language the page speaks, for what `Intl` writes. */
export function useLanguage(): Language {
  const browser = useSyncExternalStore(subscribe, () => languageOf(navigator.languages));
  return useChosen(chosen) ?? browser;
}

/** The whole dictionary rather than a lookup by key, so a mistyped key does not compile. */
export function useT(): Dict {
  const language = useLanguage();
  // A screen reader picks its voice by this (WCAG 2.2, 3.1.1). Written again with what it holds, it has
  // the whole page styled anew, and every part that is drawn comes here.
  useEffect(() => {
    const root = document.documentElement;
    if (root.lang !== language) root.lang = language;
  }, [language]);
  return dictionaries[language];
}
