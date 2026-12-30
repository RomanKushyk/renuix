import { useCallback, useSyncExternalStore } from 'react';

const from = (px: number) => `(width >= ${px / 16}rem)`;

/** Whether the window is at least this wide, in px at the browser's usual text size: a breakpoint
 *  follows the text [Foundations]. */
export const isWindowFrom = (px: number) => window.matchMedia(from(px)).matches;

/** The same for a component, which is drawn anew when it changes. */
export function useWindowFrom(px: number) {
  const query = from(px);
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
