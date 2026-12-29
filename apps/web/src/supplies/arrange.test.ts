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
  HERE,
  arrange,
  arrangeLevel,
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

// A level of its own. Its places stand in an order that is neither that of their ids nor of their
// names, with one that is empty between two that are not.
const LIVING = id(0x100);
const CORNER = id(0x101);
const ALCOVE = id(0x102);
const BAY = id(0x103);
const NICHE = id(0x104);
const DRAWER = id(0x105);
const RACK = id(0x106);
const TRAY = id(0x107);
const C_OVER = id(0x120);
const D_SOON = id(0x121);
const D_NONE = id(0x122);
const AL_OK = id(0x123);
const T_OVER = id(0x124);
const L_OVER = id(0x125);
const L_OK = id(0x126);

// Share is as above. Overdue: C_OVER 150%, T_OVER 120%, L_OVER 110%    due soon: D_SOON 90%
// OK: L_OK 30%, AL_OK 20%    no data: D_NONE
// Corner holds C_OVER and a drawer with D_SOON and D_NONE; Bay holds a rack, and on it a tray, with
// T_OVER; Living itself holds L_OVER and L_OK.
const living = run(
  emptyHome(HOME),
  node(LIVING, 'room', HOME, 'Living'),
  node(CORNER, 'place', LIVING, 'Corner'),
  node(NICHE, 'place', LIVING, 'Niche'),
  node(ALCOVE, 'place', LIVING, 'Alcove'),
  node(BAY, 'place', LIVING, 'Bay'),
  node(DRAWER, 'place', CORNER, 'Drawer'),
  node(RACK, 'device', BAY, 'Rack'),
  node(TRAY, 'part', RACK, 'Tray'),
  consumable(C_OVER, CORNER, 'Corner, overdue', 100),
  consumable(D_SOON, DRAWER, 'Drawer, due soon', 100),
  consumable(D_NONE, DRAWER, 'Drawer, no data', 100),
  consumable(AL_OK, ALCOVE, 'Alcove, OK', 100),
  consumable(T_OVER, TRAY, 'Tray, overdue', 100),
  consumable(L_OVER, LIVING, 'Living, overdue', 100),
  consumable(L_OK, LIVING, 'Living, OK', 100),
  logReplaced(C_OVER, 150),
  logReplaced(D_SOON, 90),
  logReplaced(AL_OK, 20),
  logReplaced(T_OVER, 120),
  logReplaced(L_OVER, 110),
  logReplaced(L_OK, 30),
);

type Grouped = 'status' | 'place' | 'none';
const atLevel = (state: HomeState, by: Grouped, hold?: Hold, leaving?: Supply, root = LIVING) =>
  arrangeLevel(state, root, supplies(state, root, TODAY), by, hold, leaving);

describe('arranged by place, at a level', () => {
  it("has a group for each place directly in it, in core's order, with all that is inside it", () => {
    expect(shape(atLevel(living, 'place'))).toEqual([
      [CORNER, [C_OVER, D_SOON, D_NONE], 3, 1],
      [NICHE, [], 0, 0],
      [ALCOVE, [AL_OK], 1, 0],
      [BAY, [T_OVER], 1, 1],
      [HERE, [L_OVER, L_OK], 2, 1],
    ]);
  });

  it('keeps the group of a place with nothing in it, with no rows and a count of 0', () => {
    expect(shape(atLevel(living, 'place')).find(([key]) => key === NICHE)).toEqual([
      NICHE,
      [],
      0,
      0,
    ]);
  });

  it('follows the order the person gave the places', () => {
    const moved = run(
      living,
      phone({ op: 'node.move', nodeId: BAY, parentId: LIVING, sortKey: 'a' }),
    );
    expect(atLevel(moved, 'place').map(({ key }) => key)).toEqual([
      BAY,
      CORNER,
      NICHE,
      ALCOVE,
      HERE,
    ]);
  });

  it('puts what stands directly in the level last, under a key of its own', () => {
    expect(HERE).toBe('here');
    expect(atLevel(living, 'place').at(-1)?.key).toBe(HERE);
    expect(atLevel(living, 'place').map(({ key }) => key)).not.toContain(L_OVER);
  });

  it('has no such group when nothing stands directly in the level', () => {
    expect(shape(atLevel(living, 'place', undefined, undefined, BAY))).toEqual([
      [RACK, [T_OVER], 1, 1],
    ]);
  });

  it('is rooted at a level as at a room, and the paths begin below it', () => {
    const groups = atLevel(living, 'place', undefined, undefined, CORNER);
    expect(shape(groups)).toEqual([
      [DRAWER, [D_SOON, D_NONE], 2, 0],
      [HERE, [C_OVER], 1, 1],
    ]);
    expect(groups.flatMap(({ rows }) => rows.map(({ path }) => path))).toEqual([
      [DRAWER],
      [DRAWER],
      [],
    ]);
  });

  it('has no group at all for a level with nothing in it', () => {
    expect(atLevel(living, 'place', undefined, undefined, NICHE)).toEqual([]);
  });

  it('leaves out a place that was deleted, and what was in it', () => {
    const without = run(living, phone({ op: 'node.delete', nodeId: CORNER }));
    expect(atLevel(without, 'place').map(({ key }) => key)).toEqual([NICHE, ALCOVE, BAY, HERE]);
    expect(flat(atLevel(without, 'place'))).not.toContain(C_OVER);
  });
});

describe('arranged by status or not at all, at a level', () => {
  it('has a group for each status that has rows, the most urgent first', () => {
    expect(shape(atLevel(living, 'status'))).toEqual([
      ['overdue', [C_OVER, T_OVER, L_OVER], 3, 3],
      ['dueSoon', [D_SOON], 1, 0],
      ['ok', [L_OK, AL_OK], 2, 0],
      ['noData', [D_NONE], 1, 0],
    ]);
    expect(shape(atLevel(living, 'status', undefined, undefined, CORNER))).toEqual([
      ['overdue', [C_OVER], 1, 1],
      ['dueSoon', [D_SOON], 1, 0],
      ['noData', [D_NONE], 1, 0],
    ]);
  });

  it('is one group, "all", when it is not grouped', () => {
    expect(shape(atLevel(living, 'none'))).toEqual([
      ['all', [C_OVER, T_OVER, L_OVER, D_SOON, L_OK, AL_OK, D_NONE], 7, 3],
    ]);
  });

  it.each(['status', 'none'] as const)(
    'is what arrange gives with nothing narrowed, a held and a leaving row too, by %s',
    (by) => {
      const after = replaced(living, C_OVER);
      const rows = supplies(after, LIVING, TODAY);
      const hold = holdOf(atLevel(living, by), C_OVER)!;
      const row = { ...rows.find(({ consumable }) => consumable.id === C_OVER)! };
      const narrowed = { show: 'all', by } as const;
      expect(arrangeLevel(after, LIVING, rows, by)).toEqual(arrange(after, rows, narrowed, TODAY));
      expect(arrangeLevel(after, LIVING, rows, by, hold)).toEqual(
        arrange(after, rows, narrowed, TODAY, hold),
      );
      expect(arrangeLevel(after, LIVING, rows, by, hold, row)).toEqual(
        arrange(after, rows, narrowed, TODAY, hold, row),
      );
      // The hold is no empty gesture: it changes what the list is.
      expect(arrangeLevel(after, LIVING, rows, by, hold)).not.toEqual(
        arrangeLevel(after, LIVING, rows, by),
      );
    },
  );
});

describe('a held row, at a level', () => {
  const hold = (itemId: string) => holdOf(atLevel(living, 'place'), itemId)!;

  it('names its place as its group, the rows over it there, and all that are below it', () => {
    expect(hold(C_OVER)).toMatchObject({
      id: C_OVER,
      group: CORNER,
      after: [],
      before: [D_SOON, D_NONE, AL_OK, T_OVER, L_OVER, L_OK],
    });
    expect(hold(D_NONE)).toMatchObject({
      group: CORNER,
      after: [C_OVER, D_SOON],
      before: [AL_OK, T_OVER, L_OVER, L_OK],
    });
    expect(hold(L_OK)).toMatchObject({ group: HERE, after: [L_OVER], before: [] });
  });

  it('stays where it stood in its place when a change would move it, and is counted there', () => {
    const after = replaced(living, C_OVER);
    // C_OVER is OK at 0% now, and below D_SOON, but it has not moved.
    expect(ids(atLevel(after, 'place')[0]!.rows)).toEqual([D_SOON, C_OVER, D_NONE]);
    const groups = atLevel(after, 'place', hold(C_OVER));
    expect(shape(groups).filter(([key]) => key === CORNER)).toEqual([
      [CORNER, [C_OVER, D_SOON, D_NONE], 3, 0],
    ]);
    expect(flat(groups).filter((one) => one === C_OVER)).toHaveLength(1);
  });

  it('stays first among what stands directly in the level, counted, where it belongs there', () => {
    const groups = atLevel(replaced(living, L_OVER), 'place', hold(L_OVER));
    expect(shape(groups).filter(([key]) => key === HERE)).toEqual([[HERE, [L_OVER, L_OK], 2, 0]]);
  });

  it('does not follow a row over it that sinks', () => {
    const groups = atLevel(replaced(living, C_OVER), 'place', hold(D_SOON));
    expect(ids(groups.find(({ key }) => key === CORNER)!.rows)).toEqual([C_OVER, D_SOON, D_NONE]);
  });

  it('stands in its old place as well as its new one while it is leaving', () => {
    const after = replaced(living, C_OVER);
    const rows = supplies(after, LIVING, TODAY);
    const row = { ...rows.find(({ consumable }) => consumable.id === C_OVER)! };
    const group = arrangeLevel(after, LIVING, rows, 'place', hold(C_OVER), row).find(
      ({ key }) => key === CORNER,
    )!;
    expect(ids(group.rows)).toEqual([C_OVER, D_SOON, C_OVER, D_NONE]);
    expect(group.rows[0]).toBe(row);
    expect(group.rows[2]).not.toBe(row);
    expect([group.count, group.overdue]).toEqual([3, 0]);
  });

  it('stands where it belongs when the place it was held in is no longer here', () => {
    const moved = run(living, phone({ op: 'node.move', nodeId: CORNER, parentId: BAY }));
    const groups = atLevel(moved, 'place', hold(C_OVER));
    expect(groups).toEqual(atLevel(moved, 'place'));
    expect(ids(groups.find(({ key }) => key === BAY)!.rows)).toContain(C_OVER);
  });

  it('does nothing for an item that is gone', () => {
    const gone = run(living, phone({ op: 'node.delete', nodeId: C_OVER }));
    expect(atLevel(gone, 'place', hold(C_OVER))).toEqual(atLevel(gone, 'place'));
  });
});

describe('the row that takes focus, at a level', () => {
  const next = (after: HomeState, itemId: string, root = LIVING) => {
    const hold = holdOf(atLevel(living, 'place', undefined, undefined, root), itemId)!;
    return successorOf(
      atLevel(after, 'place', hold, undefined, root),
      atLevel(after, 'place', undefined, undefined, root),
      hold,
    );
  };
  const without = (itemId: string) => run(living, phone({ op: 'node.delete', nodeId: itemId }));

  it('is its own when it stays where it is', () => {
    expect(next(living, D_SOON)).toBe(D_SOON);
  });

  it.each([
    ['the next one in its place', D_SOON, D_NONE],
    ['the first of the next place that has one, past a place with nothing in it', D_NONE, AL_OK],
    [
      'the first of what stands in the level itself, when it was the last of the places',
      T_OVER,
      L_OVER,
    ],
    ['the one before, when it was the last of all', L_OK, L_OVER],
  ])('is %s, when it was deleted', (_, itemId, expected) => {
    expect(next(without(itemId), itemId)).toBe(expected);
  });

  it('is none when no row is left, though the place is kept', () => {
    expect(next(without(T_OVER), T_OVER, BAY)).toBeUndefined();
  });
});
