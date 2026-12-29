import { type HomeState, isLive } from '@renuix/core';
import { layout } from '@renuix/theme';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { type ReactNode, createContext, useContext, useEffect, useRef, useState } from 'react';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import type { Showable } from '../parts/undo-message';
import { useWindowFrom } from '../parts/window';

/** What a save put somewhere. */
interface Landed {
  readonly kind: Showable['kind'];
  readonly id: string;
  readonly name: string;
  /** None for a coefficient, which stands in the library. */
  readonly parentId?: string;
}

interface Marked {
  readonly id: string;
  /** Whether it is the sidebar's row, and not that of the screen. */
  readonly isAside: boolean;
  /** Shown from elsewhere, so its row is scrolled to and takes the focus. */
  readonly isShown: boolean;
  /** Said to a screen reader alone, when no message says it. */
  readonly words?: string;
}

const Land = createContext<(landed: Landed) => void>(() => {});
const Mark = createContext<Marked | undefined>(undefined);
/** Tells where a saved thing went: its row is marked, or a message shows the way to it. */
export const useLand = () => useContext(Land);

/** Longer than the mark takes, its wait included. */
const MARKED = 3000;

/** The row of the screen before that of the sidebar, which only a wide window has. */
function rowOf(id: string, isWide: boolean) {
  const row = (where: string) =>
    document.querySelector<HTMLElement>(`${where} [data-nodes~="${id}"]`);
  return row('main') ?? (isWide ? row('[data-rooms]') : null);
}

/** Whether all of it is seen: not under the tabs, nor scrolled away in the sidebar's list. */
function isInSight(row: HTMLElement) {
  const { top, bottom } = row.getBoundingClientRect();
  const list = row.closest('[data-rooms]')?.getBoundingClientRect();
  const tabs = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0;
  return (
    top >= Math.max(0, list?.top ?? 0) &&
    bottom <= Math.min(window.innerHeight - tabs, list?.bottom ?? Infinity)
  );
}

/** Holds the mark for every screen, since Show opens another one [Web stack]. */
export function WithLanding({
  show,
  changed,
  children,
}: {
  show: (message: Showable, holds: (state: HomeState) => boolean) => void;
  changed: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const { homeId } = useMyHome().state;
  const isWide = useWindowFrom(layout.wideFrom);
  const isDocked = useWindowFrom(layout.dockedFrom);
  const navigate = useNavigate();
  const router = useRouter();
  const [mark, setMark] = useState<Marked>();
  useEffect(() => {
    if (!mark) return;
    const timer = setTimeout(() => setMark(undefined), MARKED);
    return () => clearTimeout(timer);
  }, [mark]);

  function goTo({ id, parentId }: Landed) {
    setMark({ id, isAside: false, isShown: true });
    if (parentId === undefined)
      return void navigate({ to: '/home/coefficients', resetScroll: false });
    void navigate(
      parentId === homeId
        ? { to: '/rooms', resetScroll: false }
        : {
            to: '/rooms/$nodeId',
            params: { nodeId: parentId },
            search: { by: 'place' },
            resetScroll: false,
          },
    );
  }

  const land = (landed: Landed) =>
    // Once it is drawn.
    void requestAnimationFrame(() => {
      const { kind, id, name, parentId } = landed;
      const row = rowOf(id, isWide);
      // The card of an item lies over the list where it has no place beside it.
      const { item }: { item?: string } = router.state.location.search;
      const isCovered = !isDocked && item !== undefined;
      if (row && !isCovered && isInSight(row)) {
        changed();
        const isAside = row.closest('main') === null;
        return setMark({ id, isAside, isShown: false, words: t.undo[kind](name) });
      }
      show({ kind, name, show: () => goTo(landed) }, (state) =>
        parentId === undefined
          ? state.coefficients[id]?.deleted === false
          : isLive(state, id) && state.nodes[id]!.value.parentId === parentId,
      );
    });

  return (
    <Land value={land}>
      <Mark value={mark}>{children}</Mark>
      {/* `aria-live` too: the sheet hides all without it until it has left. */}
      <p role="status" aria-live="polite" className="sr-only">
        {mark?.words}
      </p>
    </Land>
  );
}

/** The mark of a row that stands for `ids`: what the row wears, its link or button, and the veil in it. */
export function useMark(ids: readonly string[], isAside = false) {
  const mark = useContext(Mark);
  const veil = useRef<HTMLSpanElement>(null);
  const isMarked = mark !== undefined && mark.isAside === isAside && ids.includes(mark.id);
  const isShown = isMarked && mark.isShown;
  useEffect(() => {
    if (!isShown) return;
    const row = veil.current!.closest('[data-nodes]')!;
    row.scrollIntoView({ block: 'center' });
    row.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true });
  }, [isShown]);
  return {
    row: { 'data-nodes': ids.join(' ') },
    // A change of screen gives the focus to it, not to the title (src/app.tsx).
    link: { 'data-takes-focus': isShown || undefined },
    veil: isMarked && <span ref={veil} aria-hidden className="mark-part" />,
  };
}
