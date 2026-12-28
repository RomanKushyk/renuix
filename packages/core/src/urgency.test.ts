import { describe, expect, it } from 'vitest';

import { send, startClock, type Clock } from './hlc';
import { OpSchema, apply, emptyHome, type HomeState, type Op } from './ops';
import { nearestDue, roomBadge, supplies } from './urgency';

const id = (n: number) => `0193e1a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const HOME = id(0);
const KITCHEN = id(1);
const HALL = id(2);
const BATH = id(3);
const SINK = id(4);
const PURIFIER = id(5);
const STAGE = id(6);
const HOOD = id(7);
const FAN = id(8);
const TODAY = '2027-05-01';
const T = Date.parse('2027-05-01T10:00:00.000Z');

let opCount = 0;
const opId = () => `0193e1a2-0000-7000-9000-${String(++opCount).padStart(12, '0')}`;
let logCount = 0;
const logId = () => id(0x1000 + ++logCount);

function device(node: string) {
  let clock: Clock = startClock(node);
  return (now: number, body: Record<string, unknown>): Op => {
    const next = send(clock, now);
    clock = next.clock;
    return OpSchema.parse({ id: opId(), stamp: next.stamp, ...body });
  };
}

const phone = device('00000000000000E5');

function run(state: HomeState, ...ops: Op[]): HomeState {
  return ops.reduce((s, op) => {
    const result = apply(s, op);
    if (!result.ok) throw new Error(`refused: ${result.error}`);
    return result.state;
  }, state);
}

const daysBefore = (n: number) => new Date(Date.UTC(2027, 4, 1 - n)).toISOString().slice(0, 10);

const node = (nodeId: string, kind: string, parentId: string, name: string, extra = {}) =>
  phone(T, { op: 'node.create', node: { id: nodeId, kind, parentId, name, ...extra } });
const consumable = (nodeId: string, parentId: string, name: string, days = 100) =>
  node(nodeId, 'consumable', parentId, name, { interval: { value: days, unit: 'days' } });
const logReplaced = (consumableId: string, daysAgo: number) =>
  phone(T, {
    op: 'replacement.log',
    replacement: { id: logId(), consumableId, date: daysBefore(daysAgo), product: {} },
  });

// With no coefficients, a 100-day interval makes share = days since the replacement / 100.
describe('urgency order (R-FIND-1)', () => {
  // The expected order is the reverse of the id order and of the walk order.
  const OK = id(0x10);
  const SOON = id(0x20);
  const OVER = id(0x30);
  const KETTLE = id(0x40);
  const BOILER = id(0x41);
  const DRYER = id(0x42);

  it('lists an overdue, a due-soon and an OK item from three rooms in that order', () => {
    const state = run(
      emptyHome(HOME),
      node(KITCHEN, 'room', HOME, 'Kitchen'),
      node(HALL, 'room', HOME, 'Hall'),
      node(BATH, 'room', HOME, 'Bath'),
      node(KETTLE, 'device', KITCHEN, 'Kettle'),
      node(BOILER, 'device', HALL, 'Boiler'),
      node(DRYER, 'device', BATH, 'Dryer'),
      consumable(OK, KETTLE, 'Descaler'),
      consumable(SOON, BOILER, 'Anode'),
      consumable(OVER, DRYER, 'Lint filter'),
      logReplaced(OK, 10),
      logReplaced(SOON, 90),
      logReplaced(OVER, 120),
    );
    expect(supplies(state, HOME, TODAY).map((s) => [s.consumable.id, s.wear.status])).toEqual([
      [OVER, 'overdue'],
      [SOON, 'dueSoon'],
      [OK, 'ok'],
    ]);
  });

  it('orders two overdue items by how far past 100% they are', () => {
    const LAUNDRY = id(0x50);
    const WASHER = id(0x51);
    const A = id(0x60);
    const B = id(0x61);
    const state = run(
      emptyHome(HOME),
      node(LAUNDRY, 'room', HOME, 'Laundry'),
      node(WASHER, 'device', LAUNDRY, 'Washer'),
      // A is 30 days past due at 130%, B only 10 days past due at 200%: share puts B first,
      // where days past due, id order and the walk order all put A first.
      consumable(A, WASHER, 'Drum seal', 100),
      consumable(B, WASHER, 'Pump filter', 10),
      logReplaced(A, 130),
      logReplaced(B, 20),
    );
    expect(supplies(state, LAUNDRY, TODAY).map((s) => s.consumable.id)).toEqual([B, A]);
  });
});

// Kitchen › Sink › Purifier › Stage 2 › Cartridge is four levels below the room. The consumable
// ids run opposite to the expected order, so id order cannot pass a test by accident.
const AERATOR = id(0x10);
const TOWEL = id(0x11);
const SALT = id(0x12);
const TAP = id(0x13);
const CARTRIDGE = id(0x14);
const GREASE = id(0x15);
const FAN_FILTER = id(0x16);

const house = run(
  emptyHome(HOME),
  node(KITCHEN, 'room', HOME, 'Kitchen'),
  node(HALL, 'room', HOME, 'Hall'),
  node(BATH, 'room', HOME, 'Bath'),
  node(SINK, 'place', KITCHEN, 'Sink'),
  node(PURIFIER, 'device', SINK, 'Purifier'),
  node(STAGE, 'part', PURIFIER, 'Stage 2'),
  node(HOOD, 'device', HALL, 'Hood'),
  node(FAN, 'device', BATH, 'Fan'),
  consumable(CARTRIDGE, STAGE, 'Cartridge'),
  consumable(TAP, SINK, 'Tap filter'),
  consumable(SALT, SINK, 'Softener salt'),
  consumable(AERATOR, SINK, 'Aerator'),
  consumable(TOWEL, KITCHEN, 'Hand towel roll'),
  consumable(GREASE, HOOD, 'Grease filter'),
  consumable(FAN_FILTER, FAN, 'Fan filter'),
  logReplaced(CARTRIDGE, 120),
  logReplaced(TAP, 90),
  logReplaced(SALT, 10),
  logReplaced(TOWEL, 5),
  logReplaced(GREASE, 90),
  logReplaced(FAN_FILTER, 10),
);

describe('room badges (R-TREE-2)', () => {
  it('counts the items of a room, the overdue and the due-soon ones, at any depth', () => {
    expect(roomBadge(house, KITCHEN, TODAY)).toEqual({ items: 5, overdue: 1, dueSoon: 1 });
    expect(roomBadge(house, HALL, TODAY)).toEqual({ items: 1, overdue: 0, dueSoon: 1 });
    expect(roomBadge(house, BATH, TODAY)).toEqual({ items: 1, overdue: 0, dueSoon: 0 });
  });

  it('leaves out what was deleted, by itself or with the place it is in', () => {
    const without = (nodeId: string) => run(house, phone(T, { op: 'node.delete', nodeId }));
    expect(roomBadge(without(TOWEL), KITCHEN, TODAY).items).toBe(4);
    expect(roomBadge(without(PURIFIER), KITCHEN, TODAY)).toEqual({
      items: 4,
      overdue: 0,
      dueSoon: 1,
    });
    expect(roomBadge(without(SINK), KITCHEN, TODAY).items).toBe(1);
  });
});

describe('a room lists its consumables flat (R-TREE-5)', () => {
  it('gives each consumable its path from the room, most urgent first', () => {
    // OK items follow the larger share (salt 0.1, towel 0.05); no data goes last.
    expect(supplies(house, KITCHEN, TODAY).map((s) => [s.consumable.id, s.path])).toEqual([
      [CARTRIDGE, [SINK, PURIFIER, STAGE]],
      [TAP, [SINK]],
      [SALT, [SINK]],
      [TOWEL, []],
      [AERATOR, [SINK]],
    ]);
  });

  it('gives a consumable the whole path from the home when listing the home', () => {
    const cartridge = supplies(house, HOME, TODAY).find((s) => s.consumable.id === CARTRIDGE);
    expect(cartridge?.path).toEqual([KITCHEN, SINK, PURIFIER, STAGE]);
  });
});

describe('the nearest replacement', () => {
  // The ids run opposite to the expected pick, and the walk order, the status and the share all
  // point at the other item, so only the date can pass. Each is asked of both orders of the list.
  const LATE = id(0x70);
  const NEAR = id(0x71);
  const UNDATED = id(0x72);
  const LESS_WORN = id(0x80);
  const MORE_WORN = id(0x81);

  const listed = (...ops: Op[]) =>
    supplies(run(emptyHome(HOME), node(KITCHEN, 'room', HOME, 'Kitchen'), ...ops), HOME, TODAY);
  const bothWays = <Item>(list: readonly Item[]) => [list, [...list].reverse()];

  it('gives the item that is due first, whatever its status or how worn it is', () => {
    const list = listed(
      consumable(LATE, KITCHEN, 'Late', 400),
      consumable(NEAR, KITCHEN, 'Near', 20),
      consumable(UNDATED, KITCHEN, 'Undated'),
      logReplaced(LATE, 330),
      logReplaced(NEAR, 5),
    );
    // Late is due soon at 82% and Near is OK at 25%, yet Near is due in 15 days and Late in 70.
    expect(list.map((s) => s.wear.status)).toEqual(['dueSoon', 'ok', 'noData']);
    for (const order of bothWays(list)) expect(nearestDue(order)?.consumable.id).toBe(NEAR);
  });

  it('gives the more worn of two that are due on one day', () => {
    const list = listed(
      consumable(LESS_WORN, KITCHEN, 'Less worn', 100),
      consumable(MORE_WORN, KITCHEN, 'More worn', 200),
      logReplaced(LESS_WORN, 40),
      logReplaced(MORE_WORN, 140),
    );
    expect(new Set(list.map((s) => s.wear.dueOn)).size).toBe(1);
    for (const order of bothWays(list)) expect(nearestDue(order)?.consumable.id).toBe(MORE_WORN);
  });

  it('gives none when no item has a date', () => {
    expect(nearestDue(listed(consumable(UNDATED, KITCHEN, 'Undated')))).toBeUndefined();
    expect(nearestDue([])).toBeUndefined();
  });
});
