import { type Replacement, type Supply, history, isLive } from '@renuix/core';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useToday } from '../format';
import { useChangeNotes } from '../home/change-notes';
import { errorOf, isReadable, isRefused, useReadAgain } from '../home/not-read';
import type { useMyHome } from '../home/use-home';
import {
  ChangeReplacement,
  SetFirstDate,
  nameBehind,
  nameOnCard,
  rowLeft,
} from '../item/change-replacement';
import { ItemCard, type Shown } from '../item/item-card';
import { useReplaced } from '../item/use-replaced';
import { ChangeError, useLate } from '../parts/states';
import type { LevelSearch } from '../rooms/level';
import { ChangeNode } from '../rooms/node-form';
import { useOpenForm } from '../shell/forms';
import { type Group, type Hold, holdOf, successorOf } from './arrange';
import type { SuppliesSearch } from './supplies';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The item was opened from its list, so the entry before this one is that list. */
    opened?: true;
  }
}

/** What takes the place of Change once today's replacement is gone. */
const replacedButton = () => document.querySelector<HTMLElement>('[data-foot] button');

export const title = () => document.querySelector<HTMLElement>('main h1');

/** The address of a list, with an item open in it or none. */
export type ListAddress = (
  item?: string,
) =>
  | { to: '/supplies'; search: SuppliesSearch }
  | { to: '/rooms/$nodeId'; params: { nodeId: string }; search: LevelSearch };

/** A link that opens an item over its list. Another item takes the entry of the open card, so one Back
 *  closes either [Web stack]. */
export const toItem = (address: ListAddress, itemId: string, isCardOpen: boolean) => ({
  ...address(itemId),
  state: isCardOpen ? (true as const) : { opened: true as const },
  replace: isCardOpen,
  resetScroll: false,
});

/** What the card has to show; undefined when there is to be none [Item card, States]. */
function shownOf(
  { state, reads, offline }: ReturnType<typeof useMyHome>,
  itemId: string,
  isLate: boolean,
): Shown | undefined {
  if (isRefused(reads)) return undefined;
  if (isReadable(reads)) {
    const isThere = state.nodes[itemId]?.value.kind === 'consumable' && isLive(state, itemId);
    return isThere ? { kind: 'item', state } : { kind: 'gone' };
  }
  const error = errorOf(reads);
  // Without a connection there is no answer to expect, and the list says so.
  if (offline && (!error || error === 'api.unavailable')) return undefined;
  if (error) return { kind: 'failed', error };
  return isLate ? { kind: 'loading' } : undefined;
}
const isSame = (a: Shown | undefined, b: Shown | undefined) =>
  a?.kind === b?.kind &&
  (a?.kind !== 'item' || b?.kind !== 'item' || a.state === b.state) &&
  (a?.kind !== 'failed' || b?.kind !== 'failed' || a.error === b.error);

/** The item in the address: its card, and its row, which keeps its place until the card is closed. */
export function useOpenItem({
  home,
  all,
  item,
  list,
  arranged,
  address,
}: {
  home: ReturnType<typeof useMyHome>;
  all: readonly Supply[];
  /** The one the address names. It may stand elsewhere in the home, and be in no row. */
  item: string | undefined;
  /** What the list is narrowed to and grouped by: in another one no row is held. */
  list: string;
  arranged: (hold?: Hold, leaving?: Supply) => Group[];
  address: ListAddress;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const { reads } = home;
  const open = all.find(({ consumable }) => consumable.id === item)?.consumable;

  const [held, setHeld] = useState<{ item?: string; list?: string; hold?: Hold }>({});
  const [leaving, setLeaving] = useState<{ hold: Hold; row: Supply }>();
  const [successor, setSuccessor] = useState<string>();
  // A form over the card outlives it when the item is deleted, and was given what follows long before.
  const following = useRef<string>(undefined);
  useEffect(() => {
    following.current = successor;
  }, [successor]);
  const rowOf = (id: string | undefined) =>
    document.querySelector<HTMLElement>(`main [data-item="${id}"]`) ?? title();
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
  const isLate = useLate();
  // Deleted here, it closes, and only what another device deleted is told of. A level that leaves with
  // it holds the home as it was: two ways off one page would end on the wrong one.
  const isLeaving = home.deletedHere(home.state, item) !== undefined;
  const shown = item === undefined || isLeaving ? undefined : shownOf(home, item, isLate);
  const [last, setLast] = useState<{ item: string; shown: Shown }>();
  if (item !== undefined && shown && (last?.item !== item || !isSame(last.shown, shown)))
    setLast({ item, shown });

  const today = useToday();
  const noteOn = useChangeNotes(home);
  const againAfter = useReadAgain(home);
  const { replace, failed } = useReplaced(home);

  const openForm = useOpenForm();
  const change = (replacement: Replacement, instead: () => HTMLElement | null) =>
    openForm(
      <ChangeReplacement
        replacement={replacement}
        returnTo={(opener) => opener ?? instead() ?? nameBehind()}
      />,
    );
  function changeRow(replacement: Replacement) {
    const rows = history(home.state, replacement.consumableId).map(({ id }) => id);
    change(replacement, () => rowLeft(rows, replacement.id));
  }

  // Back takes a moment, and a second press meanwhile would go back once more.
  const isClosing = useRef(false);
  useEffect(() => {
    isClosing.current = false;
  }, [item]);
  function close() {
    if (!router.state.location.state.opened)
      return void navigate({ ...address(), replace: true, resetScroll: false });
    if (isClosing.current) return;
    isClosing.current = true;
    router.history.back();
  }
  const leave = useEffectEvent(close);
  useEffect(() => {
    if (isLeaving) leave();
  }, [isLeaving, item]);

  return {
    open: open?.id,
    groups: leaving ? arranged(leaving.hold, leaving.row) : arranged(held.hold),
    leaving: leaving && { row: leaving.row, onGone: () => setLeaving(undefined) },
    isShown: shown !== undefined,
    card: last && (
      <ItemCard
        key={last.item}
        itemId={last.item}
        shown={last.shown}
        open={shown !== undefined}
        today={today}
        note={
          noteOn(last.item) ??
          (failed?.itemId === last.item && (
            <ChangeError change={failed.change} error={failed.error} onStep={failed.again} />
          ))
        }
        onEdit={() =>
          openForm(
            <ChangeNode
              node={home.state.nodes[last.item]!.value}
              returnTo={(opener) => opener ?? nameOnCard() ?? rowOf(following.current)}
            />,
          )
        }
        onReplaced={(name, onUndone) => replace(last.item, name, onUndone)}
        onChange={(replacement) => change(replacement, replacedButton)}
        onSetDate={() => openForm(<SetFirstDate itemId={last.item} />)}
        onOpen={changeRow}
        onAgain={last.shown.kind === 'failed' ? againAfter(last.shown.error) : undefined}
        onClose={close}
        returnTo={() => rowOf(successor)}
      />
    ),
  };
}
