import {
  children,
  hasNoSpare,
  isDueIn30Days,
  type HomeState,
  type Supply,
  type WearStatus,
} from '@renuix/core';

export type Show = 'all' | 'overdue' | 'in30days' | 'noSpare';
export type By = 'status' | 'room' | 'none';

/** What the list is narrowed to, and how it is grouped: what its address says. */
export interface Narrowed {
  readonly show: Show;
  readonly room?: string;
  readonly by: By;
}

export interface Group {
  /** A status, the id of a room, or `all`. */
  readonly key: string;
  readonly rows: readonly Supply[];
  /** Of the rows that belong here now: a held one may not. */
  readonly count: number;
  readonly overdue: number;
}

/** Where a row stood when its item was opened: it stays there until that is closed
 *  [Supplies and rooms, After Replaced]. */
export interface Hold {
  readonly id: string;
  readonly group: string;
  /** The rows over it in its group, from the top down. */
  readonly after: readonly string[];
  /** All that were under it, in its group and in those below. */
  readonly before: readonly string[];
  /** When it was due, which only a change of its own moves. */
  readonly dueOn?: string;
}

const isShown: Record<Show, (state: HomeState, supply: Supply, today: string) => boolean> = {
  all: () => true,
  overdue: (_, { wear }) => wear.status === 'overdue',
  in30days: (_, { wear }, today) => isDueIn30Days(wear, today),
  noSpare: (state, { consumable }) => hasNoSpare(state, consumable.id),
};
const isIn = (room: string | undefined, { path }: Supply) => room === undefined || path[0] === room;

/** What a press on each of the four would show, in the room the list is narrowed to. */
export function countsOf(
  state: HomeState,
  all: readonly Supply[],
  room: string | undefined,
  today: string,
): Record<Show, number> {
  const count = (show: Show) =>
    all.filter((supply) => isIn(room, supply) && isShown[show](state, supply, today)).length;
  return {
    all: count('all'),
    overdue: count('overdue'),
    in30days: count('in30days'),
    noSpare: count('noSpare'),
  };
}

const KEY_OF: Record<By, (supply: Supply) => string> = {
  status: ({ wear }) => wear.status,
  room: ({ path }) => path[0]!,
  none: () => 'all',
};
const URGENCY: readonly WearStatus[] = ['overdue', 'dueSoon', 'ok', 'noData'];

/** Where a held row goes among the others: with the fewest of them on the wrong side of it, since one
 *  that was over it may have sunk, and it is not to follow. */
function placeOf({ after, before }: Hold, others: readonly Supply[]) {
  const ids = others.map(({ consumable }) => consumable.id);
  const wrong = [...ids, ''].map(
    (_, at) =>
      ids.slice(at).filter((id) => after.includes(id)).length +
      ids.slice(0, at).filter((id) => before.includes(id)).length,
  );
  return wrong.indexOf(Math.min(...wrong));
}

/**
 * The groups in sight, `all` being core's `supplies` of the home, whose order each keeps. The held
 * row stands where it was and nowhere else. One that is `leaving` stands there as well as in its new
 * place, for as long as it takes to close up.
 */
export function arrange(
  state: HomeState,
  all: readonly Supply[],
  { show, room, by }: Narrowed,
  today: string,
  hold?: Hold,
  leaving?: Supply,
): Group[] {
  const keys: readonly string[] = {
    status: () => URGENCY,
    room: () => children(state, state.homeId).map(({ id }) => id),
    none: () => ['all'],
  }[by]();
  const shown = all.filter((supply) => isIn(room, supply) && isShown[show](state, supply, today));
  const held = hold && (leaving ?? all.find(({ consumable }) => consumable.id === hold.id));

  return keys
    .map((key) => {
      const own = shown.filter((supply) => KEY_OF[by](supply) === key);
      const others = leaving ? own : own.filter((supply) => supply !== held);
      return {
        key,
        rows:
          held && hold?.group === key ? others.toSpliced(placeOf(hold, others), 0, held) : others,
        count: own.length,
        overdue: own.filter(({ wear }) => wear.status === 'overdue').length,
      };
    })
    .filter(({ rows }) => rows.length > 0);
}

const inOrder = (groups: readonly Group[]) =>
  groups.flatMap(({ key, rows }) =>
    rows.map(({ consumable, wear }) => ({ key, id: consumable.id, dueOn: wear.dueOn })),
  );

/** Where an item's row stands; undefined when it is not in sight. */
export function holdOf(groups: readonly Group[], itemId: string): Hold | undefined {
  const rows = inOrder(groups);
  const at = rows.findIndex(({ id }) => id === itemId);
  const own = rows[at];
  if (!own) return undefined;
  return {
    id: itemId,
    group: own.key,
    after: rows.slice(0, at).flatMap(({ key, id }) => (key === own.key ? id : [])),
    before: rows.slice(at + 1).map(({ id }) => id),
    dueOn: own.dueOn,
  };
}

/** The row that takes focus when a held one is let go: itself when it stays where it is, or the one
 *  that takes its place, or the one before it; undefined when none is left. */
export function successorOf(
  held: readonly Group[],
  free: readonly Group[],
  { id: itemId, group, before: under, dueOn }: Hold,
): string | undefined {
  const before = inOrder(held);
  const after = inOrder(free);
  const at = before.findIndex(({ id }) => id === itemId);
  // It is no longer in the home.
  if (at < 0) return (before.find(({ id }) => under.includes(id)) ?? before.at(-1))?.id;
  const own = after.findIndex(({ id }) => id === itemId);
  // Others may have changed places around it, and that is no move of its own.
  if (after[own]?.key === group && (own === at || after[own].dueOn === dueOn)) return itemId;
  return (before[at + 1] ?? before[at - 1])?.id;
}
