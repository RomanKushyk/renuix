import {
  OpSchema,
  apply,
  emptyHome,
  send,
  startClock,
  supplies,
  type Clock,
  type HomeState,
  type Op,
  type Supply,
} from '@renuix/core';
import { describe, expect, it } from 'vitest';
import {
  arrange,
  countsOf,
  holdOf,
  successorOf,
  type Group,
  type Hold,
  type Narrowed,
} from './arrange';

const id = (n: number) => `0193e1a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const HOME = id(0);
// The rooms stand in the order they were made, which is neither the order of their ids nor of their
// names, and the garage has nothing in it.
const STUDY = id(1);
const BATH = id(2);
const ATTIC = id(3);
const GARAGE = id(4);
const SHELF = id(5);
// The ids run opposite to the urgency order, so id order cannot pass a test by accident.
const A_OVER = id(0x40);
const S_OVER = id(0x3f);
const A_SOON = id(0x3e);
const B_SOON = id(0x3d);
const B_OK = id(0x3c);
const S_OK = id(0x3b);
const A_NONE = id(0x3a);
const TODAY = '2027-05-01';
const T = Date.parse('2027-05-01T10:00:00.000Z');

let opCount = 0;
const opId = () => `0193e1a2-0000-7000-9000-${String(++opCount).padStart(12, '0')}`;
let logCount = 0;
const logId = () => id(0x1000 + ++logCount);

let clock: Clock = startClock('00000000000000E5');
const phone = (body: Record<string, unknown>): Op => {
  const next = send(clock, T);
  clock = next.clock;
  return OpSchema.parse({ id: opId(), stamp: next.stamp, ...body });
};
const run = (state: HomeState, ...ops: Op[]): HomeState =>
  ops.reduce((s, op) => {
    const result = apply(s, op);
    if (!result.ok) throw new Error(`refused: ${result.error}`);
    return result.state;
  }, state);

const daysBefore = (n: number) => new Date(Date.UTC(2027, 4, 1 - n)).toISOString().slice(0, 10);
const node = (nodeId: string, kind: string, parentId: string, name: string, extra = {}) =>
  phone({ op: 'node.create', node: { id: nodeId, kind, parentId, name, ...extra } });
const consumable = (nodeId: string, parentId: string, name: string, days: number, extra = {}) =>
  node(nodeId, 'consumable', parentId, name, { interval: { value: days, unit: 'days' }, ...extra });
const logReplaced = (consumableId: string, daysAgo: number) =>
  phone({
    op: 'replacement.log',
    replacement: { id: logId(), consumableId, date: daysBefore(daysAgo), product: {} },
  });

// Share is the days since the replacement over the interval, with no coefficients.
//   overdue: A_OVER 150%, S_OVER 130%    due soon: A_SOON 90%, B_SOON 85%
//   OK: B_OK 50% (no spare), S_OK 45%    no data: A_NONE
// Due within 30 days: A_SOON, B_SOON and S_OK, which is OK with a short interval.
const home = run(
  emptyHome(HOME),
  node(STUDY, 'room', HOME, 'Study'),
  node(ATTIC, 'room', HOME, 'Attic'),
  node(BATH, 'room', HOME, 'Bath'),
  node(GARAGE, 'room', HOME, 'Garage'),
  node(SHELF, 'place', ATTIC, 'Shelf'),
  consumable(S_OK, STUDY, 'Study, OK', 40),
  consumable(S_OVER, STUDY, 'Study, overdue', 100),
  consumable(A_NONE, ATTIC, 'Attic, no data', 100),
  consumable(A_SOON, SHELF, 'Attic, due soon', 100),
  consumable(A_OVER, ATTIC, 'Attic, overdue', 100),
  consumable(B_OK, BATH, 'Bath, OK', 100, { spareStock: 0 }),
  consumable(B_SOON, BATH, 'Bath, due soon', 100),
  logReplaced(S_OK, 18),
  logReplaced(S_OVER, 130),
  logReplaced(A_SOON, 90),
  logReplaced(A_OVER, 150),
  logReplaced(B_OK, 50),
  logReplaced(B_SOON, 85),
);

const all = (state: HomeState) => supplies(state, state.homeId, TODAY);
const arranged = (state: HomeState, narrowed: Partial<Narrowed> = {}, hold?: Hold) =>
  arrange(state, all(state), { show: 'all', by: 'status', ...narrowed }, TODAY, hold);
const counted = (state: HomeState, room?: string) => countsOf(state, all(state), room, TODAY);
const ids = (rows: readonly Supply[]) => rows.map((row) => row.consumable.id);
const flat = (groups: readonly Group[]) => groups.flatMap(({ rows }) => ids(rows));
/** What each group holds, as a person counts it. */
const shape = (groups: readonly Group[]) =>
  groups.map(({ key, rows, count, overdue }) => [key, ids(rows), count, overdue]);
const replaced = (state: HomeState, consumableId: string) =>
  run(state, logReplaced(consumableId, 0));

describe('arranged by status', () => {
  it('has a group for overdue, due soon, OK and no data, each with the most urgent first', () => {
    expect(shape(arranged(home))).toEqual([
      ['overdue', [A_OVER, S_OVER], 2, 2],
      ['dueSoon', [A_SOON, B_SOON], 2, 0],
      ['ok', [B_OK, S_OK], 2, 0],
      ['noData', [A_NONE], 1, 0],
    ]);
  });

  it('leaves out a group that has no rows', () => {
    expect(shape(arranged(home, { show: 'overdue' }))).toEqual([
      ['overdue', [A_OVER, S_OVER], 2, 2],
    ]);
    expect(shape(arranged(home, { show: 'in30days' }))).toEqual([
      ['dueSoon', [A_SOON, B_SOON], 2, 0],
      ['ok', [S_OK], 1, 0],
    ]);
  });
});

describe('arranged by room', () => {
  it('has a group for each room that has rows, in their own order, rows at any depth', () => {
    expect(shape(arranged(home, { by: 'room' }))).toEqual([
      [STUDY, [S_OVER, S_OK], 2, 1],
      [ATTIC, [A_OVER, A_SOON, A_NONE], 3, 1],
      [BATH, [B_SOON, B_OK], 2, 0],
    ]);
  });

  it.each([
    [
      'overdue',
      [
        [STUDY, [S_OVER], 1, 1],
        [ATTIC, [A_OVER], 1, 1],
      ],
    ],
    [
      'in30days',
      [
        [STUDY, [S_OK], 1, 0],
        [ATTIC, [A_SOON], 1, 0],
        [BATH, [B_SOON], 1, 0],
      ],
    ],
    ['noSpare', [[BATH, [B_OK], 1, 0]]],
  ] as const)('counts what is in sight under a room when only %s is shown', (show, expected) => {
    expect(shape(arranged(home, { show, by: 'room' }))).toEqual(expected);
  });
});

describe('not grouped', () => {
  it('is one group, "all", with every row, the most urgent first', () => {
    expect(shape(arranged(home, { by: 'none' }))).toEqual([
      ['all', [A_OVER, S_OVER, A_SOON, B_SOON, B_OK, S_OK, A_NONE], 7, 2],
    ]);
  });
});

describe('narrowed', () => {
  it.each([
    ['all', undefined, [A_OVER, S_OVER, A_SOON, B_SOON, B_OK, S_OK, A_NONE]],
    ['overdue', undefined, [A_OVER, S_OVER]],
    ['in30days', undefined, [A_SOON, B_SOON, S_OK]],
    ['noSpare', undefined, [B_OK]],
    ['all', ATTIC, [A_OVER, A_SOON, A_NONE]],
    ['in30days', BATH, [B_SOON]],
    ['noSpare', ATTIC, []],
    ['all', GARAGE, []],
  ] as const)('to show %s in room %s keeps %j', (show, room, expected) => {
    expect(flat(arranged(home, { show, by: 'none', ...(room && { room }) }))).toEqual(expected);
  });
});

describe('the four counts', () => {
  it.each([
    ['all rooms', undefined, { all: 7, overdue: 2, in30days: 3, noSpare: 1 }],
    ['the study', STUDY, { all: 2, overdue: 1, in30days: 1, noSpare: 0 }],
    ['the attic', ATTIC, { all: 3, overdue: 1, in30days: 1, noSpare: 0 }],
    ['the bath', BATH, { all: 2, overdue: 0, in30days: 1, noSpare: 1 }],
    ['a room with nothing in it', GARAGE, { all: 0, overdue: 0, in30days: 0, noSpare: 0 }],
  ])('follow %s, and a zero is kept as 0', (_, room, expected) => {
    expect(counted(home, room)).toEqual(expected);
  });

  it.each([undefined, STUDY, ATTIC, BATH, GARAGE])(
    'say how many rows a press shows, in room %s',
    (room) => {
      const counts = counted(home, room);
      for (const show of ['all', 'overdue', 'in30days', 'noSpare'] as const)
        expect(flat(arranged(home, { show, by: 'none', ...(room && { room }) }))).toHaveLength(
          counts[show],
        );
    },
  );
});

describe('the hold of a row', () => {
  it('names its group, the rows above it there, and all that are below it', () => {
    expect(holdOf(arranged(home), A_OVER)).toEqual({
      id: A_OVER,
      group: 'overdue',
      after: [],
      before: [S_OVER, A_SOON, B_SOON, B_OK, S_OK, A_NONE],
      dueOn: expect.any(String),
    });
    expect(holdOf(arranged(home), S_OVER)).toEqual({
      id: S_OVER,
      group: 'overdue',
      after: [A_OVER],
      before: [A_SOON, B_SOON, B_OK, S_OK, A_NONE],
      dueOn: expect.any(String),
    });
    expect(holdOf(arranged(home, { by: 'room' }), A_SOON)).toEqual({
      id: A_SOON,
      group: ATTIC,
      after: [A_OVER],
      before: [A_NONE, B_SOON, B_OK],
      dueOn: expect.any(String),
    });
    expect(holdOf(arranged(home, { by: 'none' }), B_OK)).toEqual({
      id: B_OK,
      group: 'all',
      after: [A_OVER, S_OVER, A_SOON, B_SOON],
      before: [S_OK, A_NONE],
      dueOn: expect.any(String),
    });
  });

  it('is none for an item that is not in sight', () => {
    expect(holdOf(arranged(home, { show: 'overdue' }), S_OK)).toBeUndefined();
  });
});

describe('a held row', () => {
  it('stays in its group and its place when a change would move it, and is nowhere else', () => {
    const hold = holdOf(arranged(home), S_OVER)!;
    const groups = arranged(replaced(home, S_OVER), {}, hold);
    // Study, overdue is OK at 0% now: it is not counted among the overdue, but it has not moved.
    expect(shape(groups).filter(([key]) => key !== 'ok')).toEqual([
      ['overdue', [A_OVER, S_OVER], 1, 1],
      ['dueSoon', [A_SOON, B_SOON], 2, 0],
      ['noData', [A_NONE], 1, 0],
    ]);
    expect(ids(groups.find(({ key }) => key === 'ok')!.rows)).toEqual([B_OK, S_OK]);
    expect(flat(groups).filter((one) => one === S_OVER)).toHaveLength(1);
  });

  it.each([
    ['right after the row that was above it', [A_OVER], [A_OVER, S_OK, S_OVER]],
    [
      'right after the last of those above it that is still there',
      [A_OVER, A_SOON],
      [A_OVER, S_OK, S_OVER],
    ],
    ['below every row, when it was below them all', [A_OVER, S_OVER], [A_OVER, S_OVER, S_OK]],
    ['first, when none of those above it is left', [A_SOON], [S_OK, A_OVER, S_OVER]],
    ['first, when nothing was above it', [], [S_OK, A_OVER, S_OVER]],
  ])('is put %s', (_, after, expected) => {
    // An item that is not overdue, held among the overdue as one that has just stopped being so.
    const groups = arranged(home, {}, { id: S_OK, group: 'overdue', after, before: [] });
    expect(ids(groups.find(({ key }) => key === 'overdue')!.rows)).toEqual(expected);
    expect(flat(groups).filter((one) => one === S_OK)).toHaveLength(1);
  });

  it('is counted in no group it does not belong to: a group of nothing else has none', () => {
    const both = replaced(replaced(home, A_OVER), S_OVER);
    const hold = { id: S_OVER, group: 'overdue', after: [A_OVER], before: [] };
    expect(shape(arranged(both, { show: 'overdue' }, hold))).toEqual([['overdue', [S_OVER], 0, 0]]);
  });

  it.each([
    [
      'its room',
      { by: 'room' },
      ATTIC,
      // A_OVER is OK at 0% now and would sort below A_SOON, but it belongs in the attic still.
      [ATTIC, [A_OVER, A_SOON, A_NONE], 3, 0],
    ],
    [
      'the one list',
      { by: 'none' },
      'all',
      ['all', [A_OVER, S_OVER, A_SOON, B_SOON, B_OK, S_OK, A_NONE], 7, 1],
    ],
  ] as const)(
    'stays first in %s, counted, where it belongs there',
    (_, narrowed, key, expected) => {
      const hold = holdOf(arranged(home, narrowed), A_OVER)!;
      const groups = arranged(replaced(home, A_OVER), narrowed, hold);
      expect(shape(groups.filter((group) => group.key === key))).toEqual([expected]);
    },
  );

  it.each([
    ['its room', { by: 'room' }, A_SOON, ATTIC, [A_OVER, A_SOON, A_NONE]],
    [
      'the one list',
      { by: 'none' },
      A_SOON,
      'all',
      [S_OVER, A_SOON, B_SOON, B_OK, S_OK, A_OVER, A_NONE],
    ],
  ] as const)(
    'does not follow a row over it that sinks in %s',
    (_, narrowed, open, key, expected) => {
      const hold = holdOf(arranged(home, narrowed), open)!;
      const groups = arranged(replaced(home, A_OVER), narrowed, hold);
      expect(ids(groups.find((group) => group.key === key)!.rows)).toEqual(expected);
    },
  );

  it('stays over a row that was below it and has risen into its group', () => {
    const before = replaced(home, A_OVER);
    const hold = holdOf(arranged(before), S_OVER)!;
    const groups = arranged(home, {}, hold);
    expect(ids(groups[0]!.rows)).toEqual([S_OVER, A_OVER]);
  });

  it('does nothing for an item that is gone', () => {
    const hold = holdOf(arranged(home), A_OVER)!;
    const gone = run(home, phone({ op: 'node.delete', nodeId: A_OVER }));
    expect(arranged(gone, {}, hold)).toEqual(arranged(gone));
  });
});

describe('the row that takes focus', () => {
  const next = (after: HomeState, itemId: string, narrowed: Partial<Narrowed> = {}) => {
    const hold = holdOf(arranged(home, narrowed), itemId)!;
    return successorOf(arranged(after, narrowed, hold), arranged(after, narrowed), hold);
  };
  const without = (itemId: string) => run(home, phone({ op: 'node.delete', nodeId: itemId }));

  it('is its own when it stays where it is', () => {
    expect(next(home, A_SOON)).toBe(A_SOON);
  });
  it('is its own when another row has moved', () => {
    expect(next(replaced(home, A_OVER), A_SOON, { by: 'room' })).toBe(A_SOON);
  });

  it.each([
    ['the next one in its group', A_SOON, {}, B_SOON],
    ['the next one, when it was the first of a group', B_OK, {}, S_OK],
    ['the first of the next group, when it was the last of its own', B_SOON, {}, B_OK],
    ['the first of the next room', S_OK, { by: 'room' }, A_OVER],
    ['the one before, when it was the last of all', A_NONE, {}, S_OK],
  ] as const)('is %s, when it was deleted', (_, itemId, narrowed, expected) => {
    expect(next(without(itemId), itemId, narrowed)).toBe(expected);
  });

  it('is none when no row is left', () => {
    expect(next(without(B_OK), B_OK, { show: 'noSpare' })).toBeUndefined();
  });
});
