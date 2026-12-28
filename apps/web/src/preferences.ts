import { useSyncExternalStore } from 'react';
import { dictionaries, type Language } from './i18n/messages';

// What a person chose on this device, until then the browser's own [Language]. public/theme.js reads
// the theme as well, before the first paint; preferences.test.tsx holds the two together.
const listeners = new Set<() => void>();

function preference<Value extends string>(key: string, values: readonly Value[]) {
  /** Chosen, but the browser would not keep it: it lasts as long as the page. */
  let unkept: Value | null | undefined;
  return {
    get(): Value | null {
      if (unkept !== undefined) return unkept;
      try {
        const stored = localStorage.getItem(key);
        return values.find((value) => value === stored) ?? null;
      } catch {
        // A browser told to keep nothing throws here.
        return null;
      }
    },
    /** Null goes back to what the browser says. */
    choose(value: Value | null) {
      unkept = undefined;
      try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      } catch {
        unkept = value;
      }
      listeners.forEach((changed) => changed());
    },
  };
}

export const language = preference('renuix.language', Object.keys(dictionaries) as Language[]);
export const theme = preference('renuix.theme', ['light', 'dark']);
/** A passkey was offered in this browser, which happens once [Sign-in and settings]. */
export const passkeyOffered = preference('renuix.passkey-offered', ['yes']);

/** `storage` comes from the other tabs alone. */
function subscribe(changed: () => void) {
  listeners.add(changed);
  window.addEventListener('storage', changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener('storage', changed);
  };
}
export const useChosen = <Value>({ get }: { get: () => Value }) =>
  useSyncExternalStore(subscribe, get);
