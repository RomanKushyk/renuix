import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import type { Coefficient, Consumable } from './entities';
import { send, startClock, type Clock } from './hlc';
import { OpSchema, apply, emptyHome, type HomeState } from './ops';
import {
  appliesTo,
  coefficientsByName,
  effectiveInterval,
  isDueIn30Days,
  liveCoefficients,
  wear,
} from './wear';

const HOME = '0193e1a2-7b4c-7d8e-9f01-000000000001';

const hardWater: Coefficient = {
  id: '0193e1a2-7b4c-7d8e-9f01-0000000000a1',
  name: 'Hard water',
  factor: 0.7,
  scope: 'home',
};
const fourPeople: Coefficient = {
  id: '0193e1a2-7b4c-7d8e-9f01-0000000000a2',
  name: 'Four people',
  factor: 0.8,
  scope: 'item',
};

function consumable(days: number, coefficientIds?: string[]): Consumable {
  return {
    id: '0193e1a2-7b4c-7d8e-9f01-0000000000c1',
    kind: 'consumable',
    parentId: '0193e1a2-7b4c-7d8e-9f01-0000000000b1',
    name: 'Water filter cartridge',
    interval: { value: days, unit: 'days' },
    ...(coefficientIds && { coefficientIds }),
  };
}

// The PRD's example: a filter rated 180 days, hard water and four people.
const filter = consumable(180, [fourPeople.id]);
const coefficients = [hardWater, fourPeople];

/** The ISO date `days` after 2027-01-01. */
function dayAfterNewYear(days: number): string {
  return new Date(Date.UTC(2027, 0, 1 + days)).toISOString().slice(0, 10);
}

describe('effective interval (R-ITEM-4)', () => {
  it('multiplies the base by every applicable coefficient and lists how', () => {
    expect(effectiveInterval(filter, coefficients)).toEqual({
      base: 180,
      days: 100.8,
      factors: [
        { coefficientId: hardWater.id, name: 'Hard water', factor: 0.7 },
        { coefficientId: fourPeople.id, name: 'Four people', factor: 0.8 },
      ],
    });
  });

  it('applies a home-wide coefficient to every consumable, an item one only to its item', () => {
    const other = consumable(180);
    expect(effectiveInterval(filter, coefficients).factors.map((f) => f.name)).toEqual([
      'Hard water',
      'Four people',
    ]);
    expect(effectiveInterval(other, coefficients).factors.map((f) => f.name)).toEqual([
      'Hard water',
    ]);
    expect(effectiveInterval(other, coefficients).days).toBe(126);
  });

  it('lands on the whole day a product of decimals means', () => {
    const tenPercentLonger: Coefficient = { ...hardWater, factor: 1.1 };
    expect(effectiveInterval(consumable(100), [tenPercentLonger]).days).toBe(110);
    expect(effectiveInterval(consumable(90), [hardWater]).days).toBe(63);
  });
});

describe('an extreme stack of coefficients (R-ITEM-4)', () => {
  const stack = (...factors: number[]): Coefficient[] =>
    factors.map((factor, i) => ({ ...hardWater, id: `${hardWater.id.slice(0, -1)}${i}`, factor }));
  const read = (days: number, ...factors: number[]) =>
    effectiveInterval(consumable(days), stack(...factors));

  it.each([
    ['12.5%', [0.5, 0.5, 0.5], 22.5],
    ['225%', [1.5, 1.5], 405],
  ])('is used as it is at %s of the base', (_, factors, days) => {
    expect(read(180, ...factors).days).toBe(days);
  });

  it.each([
    ['under 25%', [0.5, 0.499], 'short'],
    ['over 200%', [1.6, 1.251], 'long'],
  ])('is marked %s of the base', (_, factors, unusual) => {
    expect(read(180, ...factors)).toMatchObject({ unusual });
  });

  it.each([
    ['25%', [0.5, 0.5], 45],
    ['200%', [1.6, 1.25], 360],
  ])('is not marked at exactly %s', (_, factors, days) => {
    const interval = read(180, ...factors);
    expect(interval.days).toBe(days);
    expect(interval).not.toHaveProperty('unusual');
  });

  it('never makes an interval shorter than a day, and says so beside the base and the factors', () => {
    expect(read(180, 0.5, 0.0000001)).toEqual({
      base: 180,
      days: 1,
      edge: 'min',
      unusual: 'short',
      factors: [
        { coefficientId: stack(1)[0]!.id, name: 'Hard water', factor: 0.5 },
        { coefficientId: stack(1, 1)[1]!.id, name: 'Hard water', factor: 0.0000001 },
      ],
    });
  });

  it('names no edge when the product is a day', () => {
    const interval = read(10, 0.1);
    expect(interval.days).toBe(1);
    expect(interval).not.toHaveProperty('edge');
  });

  // Two tens put the due date past year 9999, 400 of them overflow the product to Infinity.
  it.each([2, 400])('gives a due date that is a date for %i tens on the longest interval', (n) => {
    const since = '2027-01-01';
    const tens = stack(...Array<number>(n).fill(10));
    const { interval, dueOn, overdueOn } = wear(consumable(36_500), tens, since, since);
    expect(interval).toMatchObject({ base: 36_500, days: 36_500, edge: 'max' });
    expect(interval.factors).toHaveLength(n);
    expect(z.iso.date().safeParse(dueOn).success).toBe(true);
    expect(z.iso.date().safeParse(overdueOn).success).toBe(true);
    expect(dueOn).toBe(dayAfterNewYear(36_500));
  });

  it('names no edge when the product is the longest interval', () => {
    const interval = read(3_650, 10);
    expect(interval.days).toBe(36_500);
    expect(interval).not.toHaveProperty('edge');
  });

  it('is marked by the interval used, not by the product the edge replaced', () => {
    const interval = read(2, 0.1);
    expect(interval).toMatchObject({ days: 1, edge: 'min' });
    expect(interval).not.toHaveProperty('unusual');
  });

  it('gives a share that is a number on the day of the replacement', () => {
    const since = '2027-01-01';
    expect(wear(consumable(180), stack(0.0000001), since, since)).toMatchObject({
      share: 0,
      status: 'ok',
      dueOn: dayAfterNewYear(1),
      overdueOn: dayAfterNewYear(2),
    });
  });
});

describe('the coefficients of a home (R-ITEM-4)', () => {
  const ROOM = '0193e1a2-7b4c-7d8e-9f01-0000000000b1';
  const FILTER = '0193e1a2-7b4c-7d8e-9f01-0000000000c1';
  const KETTLE = '0193e1a2-7b4c-7d8e-9f01-0000000000c2';
  const MISSING = '0193e1a2-7b4c-7d8e-9f01-0000000000a9';

  let clock: Clock = startClock('00000000000000A1');
  const run = (state: HomeState, ...bodies: object[]) =>
    bodies.reduce<HomeState>((s, body) => {
      const sent = send(clock, Date.parse('2027-01-01T10:00:00.000Z'));
      clock = sent.clock;
      const result = apply(s, OpSchema.parse({ id: MISSING, stamp: sent.stamp, ...body }));
      if (!result.ok) throw new Error(`refused: ${result.error}`);
      return result.state;
    }, state);
  const add = (coefficient: Coefficient) => ({ op: 'coefficient.create', coefficient });

  const bothItems = [
    { op: 'node.create', node: { id: ROOM, kind: 'room', parentId: HOME, name: 'Kitchen' } },
    ...[FILTER, KETTLE].map((id) => ({
      op: 'node.create',
      node: { ...consumable(180, [fourPeople.id]), id },
    })),
  ];
  const home = run(emptyHome(HOME), ...bothItems, add(hardWater), add(fourPeople));
  const intervals = (state: HomeState) =>
    [FILTER, KETTLE].map((id) =>
      effectiveInterval(state.nodes[id]!.value as Consumable, liveCoefficients(state)),
    );
  const days = (state: HomeState) => intervals(state).map((interval) => interval.days);

  it.each([
    ['home-wide', hardWater.id, 144],
    ['per-item', fourPeople.id, 126],
  ])('stop counting once deleted, %s, and count again once restored', (_, coefficientId, left) => {
    expect(days(home)).toEqual([100.8, 100.8]);
    const without = run(home, { op: 'coefficient.delete', coefficientId });
    expect(days(without)).toEqual([left, left]);
    const back = run(without, { op: 'coefficient.restore', coefficientId });
    expect(intervals(back)).toEqual(intervals(home));
  });

  it('leave out one that an item names and nobody has created', () => {
    const coefficientIds = [MISSING, fourPeople.id];
    const named = run(home, { op: 'node.update', nodeId: FILTER, fields: { coefficientIds } });
    expect(intervals(named)).toEqual(intervals(home));
  });

  it('are listed in one order, whichever arrived first', () => {
    const guests: Coefficient = { ...hardWater, id: MISSING, name: 'Guests' };
    const order = [hardWater, fourPeople, guests];
    for (const arrival of [order, [...order].reverse()])
      expect(liveCoefficients(run(emptyHome(HOME), ...arrival.map(add)))).toEqual(order);
  });

  const named = (...names: string[]) =>
    run(
      emptyHome(HOME),
      // The ids run against the names, so an order by id would show.
      ...names.map((name, i) => add({ ...hardWater, id: `${HOME.slice(0, -2)}${90 - i}`, name })),
    );
  const namesIn = (state: HomeState, language: string) =>
    coefficientsByName(state, language).map((c) => c.name);

  it("are listed by name in the reader's language", () => {
    const state = named('Їжа', 'Hard water', 'Ґрунт', 'Жорстка вода', 'Єнот', 'Гості', 'Іній');
    const cyrillic = ['Гості', 'Ґрунт', 'Єнот', 'Жорстка вода', 'Іній', 'Їжа'];
    expect(namesIn(state, 'uk')).toEqual([...cyrillic, 'Hard water']);
    expect(namesIn(state, 'en')[0]).toBe('Hard water');
  });

  it('are listed by name with a number read as a number, a deleted one left out', () => {
    const state = named('10 людей', 'спека', '2 людини', 'Гості');
    expect(namesIn(state, 'uk')).toEqual(['2 людини', '10 людей', 'Гості', 'спека']);
    const coefficientId = coefficientsByName(state, 'uk')[2]!.id;
    const without = run(state, { op: 'coefficient.delete', coefficientId });
    expect(namesIn(without, 'uk')).toEqual(['2 людини', '10 людей', 'спека']);
  });

  it('are listed by id when their names are the same, whichever arrived first', () => {
    const twins = [hardWater, { ...fourPeople, name: hardWater.name }];
    for (const arrival of [twins, [...twins].reverse()])
      expect(coefficientsByName(run(emptyHome(HOME), ...arrival.map(add)), 'uk')).toEqual(twins);
  });

  it('count the live items they apply to', () => {
    const plain = { op: 'node.create', node: { ...consumable(90), id: MISSING } };
    const three = run(home, plain);
    const counts = (state: HomeState) => [hardWater, fourPeople].map((c) => appliesTo(state, c.id));
    expect(counts(three)).toEqual([3, 2]);
    expect(counts(run(three, { op: 'node.delete', nodeId: KETTLE }))).toEqual([2, 1]);
    expect(counts(run(three, { op: 'node.delete', nodeId: ROOM }))).toEqual([0, 0]);
    const without = run(three, { op: 'coefficient.delete', coefficientId: fourPeople.id });
    expect(counts(without)).toEqual([3, 0]);
  });
});

describe('wear status (R-ITEM-5)', () => {
  const since = '2027-01-01';

  it.each([
    [79, 'ok'],
    [81, 'dueSoon'],
    [101, 'overdue'],
  ] as const)('reads day %i after the last replacement as %s', (day, status) => {
    expect(wear(filter, coefficients, since, dayAfterNewYear(day)).status).toBe(status);
  });

  it.each([80, 100])('reads exactly %i%% as due soon', (day) => {
    const result = wear(consumable(100), [], since, dayAfterNewYear(day));
    expect(result.share).toBe(day / 100);
    expect(result.status).toBe('dueSoon');
  });

  it('reads exactly 100% of a decimal product as due soon', () => {
    expect(wear(consumable(90), [hardWater], since, dayAfterNewYear(63)).status).toBe('dueSoon');
  });

  // In an earlier time zone, the person who logged it is already in that day.
  it("reads a replacement dated the reader's tomorrow as day 0", () => {
    const result = wear(consumable(100), [], dayAfterNewYear(1), since);
    expect(result).toMatchObject({ share: 0, status: 'ok', dueOn: dayAfterNewYear(101) });
  });

  it('reads No data with no last replacement and no install date', () => {
    const result = wear(filter, coefficients, undefined, '2027-06-01');
    expect(result.status).toBe('noData');
    expect(result).not.toHaveProperty('share');
    expect(result).not.toHaveProperty('dueOn');
    expect(result).not.toHaveProperty('overdueOn');
  });
});

describe('due date', () => {
  it('is the first day wear reaches 100%: replaced 01.01.2027, due 12.04.2027', () => {
    expect(wear(filter, coefficients, '2027-01-01', '2027-01-01').dueOn).toBe('2027-04-12');
  });

  it('is day 110 for 100 days stretched by 1.1', () => {
    const tenPercentLonger: Coefficient = { ...hardWater, factor: 1.1 };
    expect(wear(consumable(100), [tenPercentLonger], '2027-01-01', '2027-01-01').dueOn).toBe(
      dayAfterNewYear(110),
    );
  });

  it('reads overdue from the day after dueOn for a whole-day interval', () => {
    const since = '2027-01-01';
    const result = wear(consumable(100), [], since, since);
    expect(result.dueOn).toBe(dayAfterNewYear(100));
    expect(result.overdueOn).toBe(dayAfterNewYear(101));
    expect(wear(consumable(100), [], since, dayAfterNewYear(100)).status).toBe('dueSoon');
    expect(wear(consumable(100), [], since, dayAfterNewYear(101)).status).toBe('overdue');
  });

  it('reads overdue on dueOn itself for a decimal interval', () => {
    const since = '2027-01-01';
    const result = wear(filter, coefficients, since, since);
    expect(result.dueOn).toBe('2027-04-12');
    expect(result.overdueOn).toBe('2027-04-12');
    expect(wear(filter, coefficients, since, '2027-04-12').status).toBe('overdue');
  });
});

describe('days overdue', () => {
  const since = '2027-01-01';
  const read = (day: number) => wear(consumable(100), [], since, dayAfterNewYear(day));

  it('counts from overdueOn, that day included', () => {
    expect(read(101).overdueBy).toBe(1);
    expect(read(102).overdueBy).toBe(2);
    expect(wear(filter, coefficients, since, '2027-04-12').overdueBy).toBe(1);
    expect(wear(consumable(365), [], '2023-07-27', '2026-12-19').overdueBy).toBe(876);
  });

  it('is absent until then, and with no data', () => {
    expect(read(100)).not.toHaveProperty('overdueBy');
    expect(wear(filter, [], undefined, since)).not.toHaveProperty('overdueBy');
  });
});

describe('due in 30 days (R-ITEM-6)', () => {
  const today = dayAfterNewYear(0);
  /** An item of `days`, replaced `ago` days before today. */
  const read = (days: number, ago: number) =>
    isDueIn30Days(wear(consumable(days), [], dayAfterNewYear(-ago), today), today);

  it('holds from today to the thirtieth day, both included', () => {
    expect(read(100, 100)).toBe(true);
    expect(read(100, 70)).toBe(true);
    expect(read(100, 69)).toBe(false);
  });

  it('takes in an item with a short interval that is still OK', () => {
    expect(wear(consumable(30), [], today, today).status).toBe('ok');
    expect(read(30, 0)).toBe(true);
  });

  it('leaves out an overdue item and one with no data', () => {
    expect(read(100, 101)).toBe(false);
    // 90 × 0.7 × 0.7 = 44.1: overdue on the very day it is due.
    const coldWater = { ...hardWater, id: fourPeople.id };
    const decimal = wear(consumable(90), [hardWater, coldWater], dayAfterNewYear(-45), today);
    expect(decimal).toMatchObject({ status: 'overdue', dueOn: today });
    expect(isDueIn30Days(decimal, today)).toBe(false);
    expect(isDueIn30Days(wear(consumable(100), [], undefined, today), today)).toBe(false);
  });
});
