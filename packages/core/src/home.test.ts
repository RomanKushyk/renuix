import { describe, expect, it } from 'vitest';

import {
  OpSchema,
  apply,
  breadcrumb,
  emptyHome,
  formatItemPath,
  lastReplacedOn,
  reminderSchedule,
  replaced,
  send,
  startClock,
  supplies,
  wear,
  type Clock,
  type Coefficient,
  type Consumable,
  type HomeState,
  type Op,
} from './index';

// One home end to end through the public API: built by ops, read back by the derived views.
const id = (n: number) => `0193e1a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const HOME = id(0);
const KITCHEN = id(1);
const CABINET = id(2);
const FILTER = id(3);
const CARTRIDGE = id(4);
const FRIDGE_FILTER = id(5);
const HARD_WATER = id(6);
const USER = id(0x100);
const TODAY = '2027-05-01'; // a Saturday
const T = Date.parse('2027-05-01T10:00:00.000Z');

const COEFFICIENTS: Coefficient[] = [
  { id: HARD_WATER, homeId: HOME, name: 'Hard water', factor: 0.5, scope: 'item' },
];

let opCount = 0;
let clock: Clock = startClock('00000000000000E5');
function stamped() {
  const sent = send(clock, T);
  clock = sent.clock;
  return {
    id: `0193e1a2-0000-7000-9000-${String(++opCount).padStart(12, '0')}`,
    stamp: sent.stamp,
  };
}
const op = (body: Record<string, unknown>): Op => OpSchema.parse({ ...stamped(), ...body });

function run(state: HomeState, ...ops: Op[]): HomeState {
  return ops.reduce((s, o) => {
    const result = apply(s, o);
    if (!result.ok) throw new Error(`refused: ${result.error}`);
    return result.state;
  }, state);
}

const node = (fields: Record<string, unknown>) => op({ op: 'node.create', node: fields });

describe('a home built through ops', () => {
  const built = run(
    emptyHome(HOME),
    node({ id: KITCHEN, parentId: HOME, kind: 'room', name: 'Kitchen' }),
    node({ id: CABINET, parentId: KITCHEN, kind: 'place', name: 'Sink cabinet' }),
    node({ id: FILTER, parentId: CABINET, kind: 'device', name: 'Water filter' }),
    node({
      id: CARTRIDGE,
      parentId: FILTER,
      kind: 'consumable',
      name: 'Cartridge',
      interval: { value: 180, unit: 'days' },
      coefficientIds: [HARD_WATER],
      brand: 'Aquaphor',
      partNumber: 'B510-03',
    }),
    node({
      id: FRIDGE_FILTER,
      parentId: KITCHEN,
      kind: 'consumable',
      name: 'Fridge filter',
      interval: { value: 180, unit: 'days' },
    }),
  );
  // 75 days before TODAY, against 180 days halved by hard water: 75 / 90 reads due soon.
  const state = run(
    built,
    replaced(built, {
      ...stamped(),
      replacementId: id(0x1001),
      consumableId: CARTRIDGE,
      doneBy: USER,
      date: '2027-02-15',
    }),
  );
  const cartridge = state.nodes[CARTRIDGE]!.value as Consumable;

  it('reads back the path from the home down', () => {
    const names = breadcrumb(state, CARTRIDGE)!
      .slice(1)
      .map((nodeId) => state.nodes[nodeId]!.value.name);
    expect(formatItemPath(names)).toBe('Kitchen › Sink cabinet › Water filter › Cartridge');
  });

  it('derives wear from the logged replacement and the coefficient', () => {
    const since = lastReplacedOn(state, CARTRIDGE);
    expect(since).toBe('2027-02-15');
    expect(wear(cartridge, COEFFICIENTS, since, TODAY)).toMatchObject({
      interval: { base: 180, days: 90 },
      status: 'dueSoon',
      dueOn: '2027-05-16',
      overdueOn: '2027-05-17',
    });
  });

  it('puts the due-soon cartridge above the one with no data', () => {
    const order = supplies(state, HOME, COEFFICIENTS, TODAY).map((s) => [
      s.consumable.id,
      s.wear.status,
    ]);
    expect(order).toEqual([
      [CARTRIDGE, 'dueSoon'],
      [FRIDGE_FILTER, 'noData'],
    ]);
  });

  it('schedules the digest and the overdue alert', () => {
    const schedule = reminderSchedule(state, COEFFICIENTS, {
      now: `${TODAY}T10:00`,
      digest: { weekday: 1, time: '09:00' },
      alertTime: '08:00',
      limit: 64,
    });
    expect(schedule).toEqual([
      {
        kind: 'digest',
        id: `digest:${HOME}`,
        at: '2027-05-03T09:00',
        key: 'reminder.digest',
        consumableIds: [CARTRIDGE],
      },
      {
        kind: 'overdue',
        id: `overdue:${CARTRIDGE}`,
        at: '2027-05-17T08:00',
        key: 'reminder.overdue',
        consumableId: CARTRIDGE,
      },
    ]);
  });
});
