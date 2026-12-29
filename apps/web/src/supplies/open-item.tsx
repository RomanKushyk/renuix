import type { Supply } from '@renuix/core';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { isReadable } from '../home/not-read';
import type { useMyHome } from '../home/use-home';
import { Sheet } from '../parts/sheet';
import type { LevelSearch } from '../rooms/level';
import { type Group, type Hold, holdOf, successorOf } from './arrange';
import type { SuppliesSearch } from './supplies';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The item was opened from its list, so the entry before this one is that list. */
    opened?: true;
  }
}

export const title = () => document.querySelector<HTMLElement>('main h1');

/** The address of a list, with an item open in it or none. */
export type ListAddress = (
  item?: string,
) =>
  | { to: '/supplies'; search: SuppliesSearch }
  | { to: '/rooms/$nodeId'; params: { nodeId: string }; search: LevelSearch };

/** A link that opens an item over its list. Another item takes the entry of the open one, so one Back
 *  closes either [Web stack]. */
export const toItem = (address: ListAddress, itemId: string, open: string | undefined) => ({
  ...address(itemId),
  state: open ? (true as const) : { opened: true as const },
  replace: open !== undefined,
  resetScroll: false,
});

/** The item in the address: its card, and its row, which keeps its place until the card is closed. */
export function useOpenItem({
  reads,
  all,
  item,
  list,
  arranged,
  address,
}: {
  reads: ReturnType<typeof useMyHome>['reads'];
  all: readonly Supply[];
  /** The one the address names, which may not be in the list. */
  item: string | undefined;
  /** What the list is narrowed to and grouped by: in another one no row is held. */
  list: string;
  arranged: (hold?: Hold, leaving?: Supply) => Group[];
  address: ListAddress;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const open = all.find(({ consumable }) => consumable.id === item)?.consumable;

  const [held, setHeld] = useState<{ item?: string; list?: string; hold?: Hold }>({});
  const [leaving, setLeaving] = useState<{ hold: Hold; row: Supply }>();
  const [successor, setSuccessor] = useState<string>();
  if (isReadable(reads) && (held.item !== open?.id || held.list !== list)) {
    const free = arranged();
    const { hold } = held;
    setSuccessor(held.item);
    if (hold && held.list === list) {
      const next = successorOf(arranged(hold), free, hold);
      const row = all.find(({ consumable }) => consumable.id === hold.id);
      setSuccessor(next);
      // A copy, to be told from the row that already stands in its new place.
      setLeaving(row && next !== hold.id ? { hold, row: { ...row } } : undefined);
    } else setLeaving(undefined);
    setHeld({ item: open?.id, list, hold: open && holdOf(free, open.id) });
  }

  // Closed, the card is still drawn with what it held, or it has no way to leave [Shared parts].
  const [last, setLast] = useState(open);
  if (open && open !== last) setLast(open);

  // Back takes a moment, and a second press meanwhile would go back once more.
  const isClosing = useRef(false);
  useEffect(() => {
    isClosing.current = false;
  }, [open?.id]);
  function close() {
    if (!router.state.location.state.opened)
      return void navigate({ ...address(), replace: true, resetScroll: false });
    if (isClosing.current) return;
    isClosing.current = true;
    router.history.back();
  }

  return {
    open: open?.id,
    groups: leaving ? arranged(leaving.hold, leaving.row) : arranged(held.hold),
    leaving: leaving && { row: leaving.row, onGone: () => setLeaving(undefined) },
    // What it holds comes with the item card (#85).
    card: last && (
      <Sheet
        key={last.id}
        holds="item"
        open={open !== undefined}
        title={last.name}
        onClose={close}
        returnTo={() =>
          document.querySelector<HTMLElement>(`main [data-item="${successor}"]`) ?? title()
        }
      >
        {null}
      </Sheet>
    ),
  };
}
