import { useCallback, useSyncExternalStore } from 'react';

/** Whether the window is at least this wide, in px at the browser's usual text size: a breakpoint
 *  follows the text [Foundations]. */
export function useWindowFrom(px: number) {
  const query = `(width >= ${px / 16}rem)`;
  const subscribe = useCallback(
    (changed: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
