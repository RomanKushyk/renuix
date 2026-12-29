import { useElementScrollRestoration } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

/** After a reload the lists come later than the router scrolls to where the page was, so it is
 *  scrolled there as they do, until the person moves it [Web stack]. */
export function useOldPlace() {
  const place = useElementScrollRestoration({ getElement: () => window });
  const top = useRef(place?.scrollY ?? 0);
  useEffect(() => {
    if (window.scrollY >= top.current) return;
    const until = new AbortController();
    const goBack = () => {
      if (!until.signal.aborted) window.scrollTo({ top: top.current });
    };
    const size = new ResizeObserver(() => {
      goBack();
      if (window.scrollY < top.current - 1) return;
      // The rows change their height once more, as the app's own font comes.
      void document.fonts.ready.then(() => {
        goBack();
        until.abort();
      });
    });
    until.signal.addEventListener('abort', () => size.disconnect());
    for (const moved of ['wheel', 'touchmove', 'pointerdown', 'keydown', 'popstate'])
      window.addEventListener(moved, () => until.abort(), { signal: until.signal, capture: true });
    size.observe(document.body);
    return () => until.abort();
  }, []);
}
