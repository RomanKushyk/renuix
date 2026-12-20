import { describe, expect, it } from 'vitest';

import { send, startClock, type Clock } from './hlc';
import { OpSchema, apply, emptyHome, type HomeState, type Op } from './ops';
import {
  reminderSchedule,
  type DigestReminder,
  type OverdueReminder,
  type Reminder,
  type ScheduleInput,
} from './reminders';
import { replaced } from './replacements';
import { supplies } from './urgency';

const id = (n: number) => `0193e1a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const HOME = id(0);
const KITCHEN = id(1);
const KETTLE = id(2);
const USER = id(0x100);
const TODAY = '2027-05-01'; // a Saturday
const NOW = `${TODAY}T10:00`;
const T = Date.parse('2027-05-01T10:00:00.000Z');
// The digest is Monday 09:00, so the next one falls on 2027-05-03.
const INPUT: ScheduleInput = {
  now: NOW,
  digest: { weekday: 1, time: '09:00' },
  alertTime: '08:00',
  limit: 64,
};

let opCount = 0;
const opId = () => `0193e1a2-0000-7000-9000-${String(++opCount).padStart(12, '0')}`;
let logCount = 0;
// Replacement logs sit in 0x1001 and up, apart from the consumables' ids.
const logId = () => id(0x1000 + ++logCount);

function device(node: string) {
  let clock: Clock = startClock(node);
  const next = (now: number) => {
    const sent = send(clock, now);
    clock = sent.clock;
    return sent.stamp;
  };
  return {
    op: (now: number, body: Record<string, unknown>): Op =>
      OpSchema.parse({ id: opId(), stamp: next(now), ...body }),
    stamped: (now: number) => ({ id: opId(), stamp: next(now) }),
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

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);
const daysBefore = (n: number) => addDays(TODAY, -n);

const node = (nodeId: string, kind: string, parentId: string, name: string, extra = {}) =>
  phone.op(T, { op: 'node.create', node: { id: nodeId, kind, parentId, name, ...extra } });
const consumable = (nodeId: string, name: string) =>
  node(nodeId, 'consumable', KETTLE, name, { interval: { value: 100, unit: 'days' } });
const logReplaced = (consumableId: string, daysAgo: number) =>
  phone.op(T, {
    op: 'replacement.log',
    replacement: { id: logId(), consumableId, date: daysBefore(daysAgo), product: {} },
  });

const structure = [
  node(KITCHEN, 'room', HOME, 'Kitchen'),
  node(KETTLE, 'device', KITCHEN, 'Kettle'),
];
const build = (...ops: Op[]) => run(emptyHome(HOME), ...structure, ...ops);

/** A 100-day consumable replaced `daysAgo` days before TODAY: it turns overdue on day 101. */
const item = (consumableId: string, daysAgo: number) => [
  consumable(consumableId, `Filter ${consumableId.slice(-4)}`),
  logReplaced(consumableId, daysAgo),
];

const digestOf = (schedule: readonly Reminder[]) =>
  schedule.find((r): r is DigestReminder => r.kind === 'digest');

const statusOn = (state: HomeState, consumableId: string, date: string) =>
  supplies(state, HOME, [], date).find((s) => s.consumable.id === consumableId)?.wear.status;

// A turns overdue next week, B already is.
const A = id(0x10);
const B = id(0x11);
const aOps = item(A, 95);
const bOps = item(B, 120);
const state = build(...aOps, ...bOps);

describe('the digest (R-REM-3)', () => {
  // Their ids ascend with their age, so id order and urgency order differ.
  const C85 = id(0x20);
  const C88 = id(0x21);
  const C90 = id(0x22);
  const FRESH = id(0x23);

  it('groups three due-soon items into the one digest and gives none an alert before it turns overdue (R-REM-3)', () => {
    const three = build(...item(C85, 85), ...item(C88, 88), ...item(C90, 90));
    const schedule = reminderSchedule(three, [], INPUT);

    expect(schedule.filter((r) => r.kind === 'digest')).toHaveLength(1);
    expect(digestOf(schedule)).toEqual({
      kind: 'digest',
      id: `digest:${HOME}`,
      at: '2027-05-03T09:00',
      key: 'reminder.digest',
      consumableIds: [C90, C88, C85],
    });

    const alertAt = (consumableId: string) =>
      schedule.find((r) => r.id === `overdue:${consumableId}`)?.at;
    for (const [consumableId, day] of [
      [C85, '2027-05-17'],
      [C88, '2027-05-14'],
      [C90, '2027-05-12'],
    ] as const) {
      expect(alertAt(consumableId)).toBe(`${day}T08:00`);
      expect(statusOn(three, consumableId, addDays(day, -1))).toBe('dueSoon');
      expect(statusOn(three, consumableId, day)).toBe('overdue');
    }
  });

  it('leaves the digest out when nothing is due soon or overdue on its day', () => {
    expect(reminderSchedule(build(...item(FRESH, 10)), [], INPUT)).toEqual([
      expect.objectContaining({ kind: 'overdue' }),
    ]);
    expect(reminderSchedule(build(), [], INPUT)).toEqual([]);
  });

  it('lists what is due on the digest day, not what is due today', () => {
    const nearly = build(...item(FRESH, 78));
    expect(statusOn(nearly, FRESH, TODAY)).toBe('ok');
    expect(digestOf(reminderSchedule(nearly, [], INPUT))?.consumableIds).toEqual([FRESH]);
  });

  it.each([
    ['2027-05-03T08:59', 1, '2027-05-03T09:00'],
    ['2027-05-03T09:00', 1, '2027-05-10T09:00'],
    ['2027-05-01T10:00', 7, '2027-05-02T09:00'],
  ] as const)('at %s the next digest on weekday %i is %s', (now, weekday, at) => {
    const schedule = reminderSchedule(state, [], {
      ...INPUT,
      now,
      digest: { weekday, time: '09:00' },
    });
    expect(digestOf(schedule)?.at).toBe(at);
  });
});

describe('per-item alerts (R-REM-3)', () => {
  it('alerts an item turning overdue next week on its first overdue day and leaves an already overdue one to the digest', () => {
    const schedule = reminderSchedule(state, [], INPUT);

    // A is due 2027-05-06 (a 100-day interval), so it first reads overdue the day after.
    expect(schedule.find((r) => r.id === `overdue:${A}`)).toEqual({
      kind: 'overdue',
      id: `overdue:${A}`,
      at: '2027-05-07T08:00',
      key: 'reminder.overdue',
      consumableId: A,
    });
    expect(schedule.find((r) => r.id === `overdue:${B}`)).toBeUndefined();
    expect(digestOf(schedule)?.consumableIds).toEqual([B, A]);
  });

  it('alerts an item turning overdue today only while the alert time is still ahead', () => {
    const today = build(...item(id(0x30), 101));
    const ats = (now: string) => reminderSchedule(today, [], { ...INPUT, now }).map((r) => r.at);
    expect(ats('2027-05-01T07:59')).toContain('2027-05-01T08:00');
    expect(ats('2027-05-01T08:00').filter((at) => at.startsWith(TODAY))).toEqual([]);
  });
});

describe('the cap (R-REM-5)', () => {
  // Item k turns overdue on TODAY + k, and its id falls as k rises, so id order cannot pass.
  const ks = Array.from({ length: 100 }, (_, i) => i + 1);
  const itemId = (k: number) => id(0x3000 - k);
  const hundred = build(...ks.flatMap((k) => item(itemId(k), 101 - k)));

  it('keeps the 63 alerts that turn overdue soonest plus the digest under a cap of 64', () => {
    const schedule = reminderSchedule(hundred, [], { ...INPUT, limit: 64 });
    expect(schedule).toHaveLength(64);
    expect(schedule[0]?.kind).toBe('digest');
    const alerts = schedule.filter((r): r is OverdueReminder => r.kind === 'overdue');
    expect(alerts.map((r) => r.consumableId)).toEqual(ks.slice(0, 63).map(itemId));
  });

  it('schedules nothing under a cap of 0 and only the digest under a cap of 1', () => {
    expect(reminderSchedule(hundred, [], { ...INPUT, limit: 0 })).toEqual([]);
    expect(reminderSchedule(hundred, [], { ...INPUT, limit: 1 }).map((r) => r.kind)).toEqual([
      'digest',
    ]);
  });
});

describe('a reschedule replaces (R-REM-5)', () => {
  it('gives the same ids for the same state, so a reschedule replaces', () => {
    const swapped = build(...bOps, ...aOps);
    const schedule = reminderSchedule(state, [], INPUT);
    expect(reminderSchedule(swapped, [], INPUT)).toEqual(schedule);

    const ids = schedule.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([`digest:${HOME}`, `overdue:${A}`]);
    expect(
      reminderSchedule(state, [], { ...INPUT, now: '2027-05-01T11:00' }).map((r) => r.id),
    ).toEqual(ids);
  });

  it('moves an item’s alert to its new overdue day under the same id when Replaced is logged (#8)', () => {
    const entryOf = (s: HomeState) =>
      reminderSchedule(s, [], INPUT).filter((r) => r.id === `overdue:${A}`);
    const logged = replaced(state, {
      ...phone.stamped(T + 1000),
      replacementId: id(0x1800),
      consumableId: A,
      doneBy: USER,
      date: TODAY,
    });
    const after = run(state, logged);

    expect(entryOf(state).map((r) => r.at)).toEqual(['2027-05-07T08:00']);
    // 101 days after 2027-05-01.
    expect(entryOf(after).map((r) => r.at)).toEqual(['2027-08-10T08:00']);
    expect(digestOf(reminderSchedule(after, [], INPUT))?.consumableIds).toEqual([B]);
  });
});
