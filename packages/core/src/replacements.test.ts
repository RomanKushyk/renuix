import { describe, expect, it } from 'vitest';

import type { Consumable } from './entities';
import { send, startClock, type Clock } from './hlc';
import { OpSchema, apply, emptyHome, type HomeState, type Op } from './ops';
import {
  hasNoSpare,
  history,
  homeHistory,
  lastReplacedOn,
  replaced,
  spares,
  spent,
  toFit,
  undoReplaced,
} from './replacements';
import { isWithin } from './tree';
import { wear } from './wear';

const id = (n: number) => `0193e1a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const HOME = id(0);
const KITCHEN = id(1);
const SHELF = id(2);
const FILTER = id(3);
const UNTRACKED = id(4);
const EMPTY = id(5);
const USER = id(0x100);
const LOG = id(0xa);
const LOG_2 = id(0xb);
const PRIOR = id(0xc);
const TODAY = '2026-12-17';
const T = Date.parse('2026-12-17T10:00:00.000Z');

let opCount = 0;
const opId = () => `0193e1a2-0000-7000-9000-${String(++opCount).padStart(12, '0')}`;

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
    // The id and stamp a builder in `replacements.ts` takes.
    stamped: (now: number) => ({ id: opId(), stamp: next(now) }),
  };
}

const phone = device('00000000000000A1');
// Two devices whose clocks start level: a test that compares their ops takes a fresh pair.
const freshPair = () => [device('00000000000000C3'), device('00000000000000D4')] as const;

function run(state: HomeState, ...ops: Op[]): HomeState {
  return ops.reduce((s, op) => {
    const result = apply(s, OpSchema.parse(op));
    if (!result.ok) throw new Error(`refused: ${result.error}`);
    return result.state;
  }, state);
}

const node = (nodeId: string, kind: string, parentId: string, name: string, extra = {}) =>
  phone.op(T, { op: 'node.create', node: { id: nodeId, kind, parentId, name, ...extra } });
const consumable = (nodeId: string, extra = {}) =>
  node(nodeId, 'consumable', SHELF, 'Water filter cartridge', {
    interval: { value: 180, unit: 'days' },
    ...extra,
  });

/** Kitchen › Shelf › a Brita filter with two spares, one with no stock count, one with none left. */
const seeded = run(
  emptyHome(HOME),
  node(KITCHEN, 'room', HOME, 'Kitchen'),
  node(SHELF, 'place', KITCHEN, 'Shelf'),
  consumable(FILTER, {
    brand: 'Brita',
    productName: 'Maxtra Pro',
    partNumber: 'MXP-1',
    spareStock: 2,
  }),
  consumable(UNTRACKED),
  consumable(EMPTY, { spareStock: 0 }),
);

const filterOf = (state: HomeState): Consumable => {
  const entry = state.nodes[FILTER];
  if (entry?.value.kind !== 'consumable') throw new Error('the filter is not a consumable');
  return entry.value;
};

/** Logs Replaced on `consumableId` as the phone would: built from `state`, stamped at `now`. */
const replacedOn = (
  state: HomeState,
  now: number,
  consumableId: string,
  extra: { replacementId?: string; date?: string; takeSpare?: boolean } = {},
) =>
  replaced(state, {
    ...phone.stamped(now),
    replacementId: LOG,
    consumableId,
    doneBy: USER,
    date: TODAY,
    ...extra,
  });

describe('replaced: one tap logs today, what to fit and the user (R-REPL-1, R-ITEM-6)', () => {
  it('logs today, the consumable as it is now and the user, and takes one spare', () => {
    const after = run(seeded, replacedOn(seeded, T + 1000, FILTER));
    const [entry] = history(after, FILTER);
    expect(entry?.date).toBe(TODAY);
    expect(entry?.doneBy).toBe(USER);
    expect(entry?.product).toEqual({
      brand: 'Brita',
      productName: 'Maxtra Pro',
      partNumber: 'MXP-1',
    });
    expect(entry?.tookSpare).toBe(true);
    expect(spares(seeded, FILTER)).toBe(2);
    expect(spares(after, FILTER)).toBe(1);
  });

  it('copies the product of the last replacement, not the consumable fields', () => {
    const withPrior = run(
      seeded,
      phone.op(T + 1000, {
        op: 'replacement.log',
        replacement: {
          id: PRIOR,
          consumableId: FILTER,
          date: '2026-10-01',
          product: { brand: 'Aquaphor', productName: 'B100-5' },
        },
      }),
    );
    const after = run(withPrior, replacedOn(withPrior, T + 2000, FILTER, { replacementId: LOG_2 }));
    expect(history(after, FILTER)[0]?.product).toEqual({
      brand: 'Aquaphor',
      productName: 'B100-5',
    });
  });

  it('keeps both spares taken by two devices that logged Replaced offline', () => {
    const [a, b] = freshPair();
    const logA = replaced(seeded, {
      ...a.stamped(T + 1000),
      replacementId: LOG,
      consumableId: FILTER,
      doneBy: USER,
      date: TODAY,
    });
    const logB = replaced(seeded, {
      ...b.stamped(T + 1000),
      replacementId: LOG_2,
      consumableId: FILTER,
      doneBy: USER,
      date: TODAY,
    });
    expect(spares(run(seeded, logA, logB), FILTER)).toBe(0);
    expect(spares(run(seeded, logB, logA), FILTER)).toBe(0);
  });
});

describe('what to fit is the last product fitted, or the one chosen since (R-ITEM-5, R-REPL-1, R-REPL-3)', () => {
  const OLD = { brand: 'Brita', productName: 'Maxtra Pro', partNumber: 'MXP-1' };
  const NEW = { brand: 'Aquaphor', productName: 'Modern', partNumber: 'B200' };
  const OTHER = { brand: 'Barrier', productName: 'Standard' };
  const change = (now: number, fields: object) =>
    phone.op(now, { op: 'node.update', nodeId: FILTER, fields });
  const correct = (now: number, replacementId: string, product: object) =>
    phone.op(now, { op: 'replacement.edit', replacementId, fields: { product } });
  const logOther = (now: number, date: string) =>
    phone.op(now, {
      op: 'replacement.log',
      replacement: { id: LOG_2, consumableId: FILTER, date, product: OTHER },
    });

  const logged = run(seeded, replacedOn(seeded, T + 1000, FILTER, { date: '2026-12-01' }));
  const changed = run(logged, change(T + 2000, NEW));

  it('is the product the item was changed to, and the next Replaced logs it', () => {
    expect(toFit(logged, FILTER)).toEqual(OLD);
    expect(toFit(changed, FILTER)).toEqual(NEW);
    const next = run(changed, replacedOn(changed, T + 3000, FILTER, { replacementId: LOG_2 }));
    expect(history(next, FILTER).map(({ product }) => product)).toEqual([NEW, OLD]);
  });

  it.each(['brand', 'productName', 'partNumber'])('counts a change to the %s alone', (field) => {
    const one = run(logged, change(T + 2000, { [field]: 'New' }));
    expect(toFit(one, FILTER)).toEqual({ ...OLD, [field]: 'New' });
  });

  it('is empty once the product is cleared', () => {
    const cleared = { brand: null, productName: null, partNumber: null };
    expect(toFit(run(logged, change(T + 2000, cleared)), FILTER)).toEqual({});
  });

  it('is what a newer replacement was logged with, until that one is deleted', () => {
    const other = run(changed, logOther(T + 3000, TODAY));
    expect(toFit(other, FILTER)).toEqual(OTHER);
    const undone = phone.op(T + 4000, { op: 'replacement.delete', replacementId: LOG_2 });
    expect(toFit(run(other, undone), FILTER)).toEqual(NEW);
  });

  it('is what a newer replacement was changed to', () => {
    const next = run(changed, replacedOn(changed, T + 3000, FILTER, { replacementId: LOG_2 }));
    expect(toFit(run(next, correct(T + 4000, LOG_2, OTHER)), FILTER)).toEqual(OTHER);
  });

  it('stays when an older replacement is corrected', () => {
    const next = run(logged, replacedOn(logged, T + 2000, FILTER, { replacementId: LOG_2 }));
    expect(toFit(run(next, correct(T + 3000, LOG, OTHER)), FILTER)).toEqual(OLD);
  });

  it('stays when a replacement logged before the item was changed is corrected', () => {
    const corrected = run(changed, correct(T + 3000, LOG, OTHER));
    expect(history(corrected, FILTER)[0]?.product).toEqual(OTHER);
    expect(toFit(corrected, FILTER)).toEqual(NEW);
  });

  it('is that of the newest date, not of the last one logged', () => {
    expect(toFit(run(logged, logOther(T + 2000, '2026-11-01')), FILTER)).toEqual(OLD);
  });

  it('stays when a replacement from before the change is logged after it', () => {
    const late = run(changed, logOther(T + 3000, '2026-12-05'));
    expect(history(late, FILTER)[0]?.product).toEqual(OTHER);
    expect(toFit(late, FILTER)).toEqual(NEW);

    const older = run(changed, logOther(T + 3000, '2026-11-01'));
    const fields = { date: '2026-10-01' };
    const redated = phone.op(T + 4000, { op: 'replacement.edit', replacementId: LOG, fields });
    expect(toFit(run(older, redated), FILTER)).toEqual(NEW);
  });

  it("is a replacement's of the same day where that day ends after UTC's", () => {
    // 20:00 and 21:00 on 17 December in New York.
    const evening = Date.parse('2026-12-18T01:00:00.000Z');
    const state = run(logged, change(evening, NEW), logOther(evening + 3_600_000, TODAY));
    expect(toFit(state, FILTER)).toEqual(OTHER);
  });

  it('is the product the item was changed to later on the day of a replacement', () => {
    const today = run(seeded, replacedOn(seeded, T + 1000, FILTER), change(T + 2000, NEW));
    expect(toFit(today, FILTER)).toEqual(NEW);
    expect(toFit(run(today, correct(T + 3000, LOG, OTHER)), FILTER)).toEqual(NEW);
  });

  it("stays when the item's other fields are changed", () => {
    const other = run(logged, correct(T + 2000, LOG, OTHER));
    const renamed = run(other, change(T + 3000, { name: 'Cartridge', spareStock: 5 }));
    expect(toFit(renamed, FILTER)).toEqual(OTHER);
  });

  it('is empty with no product and no replacements, and Replaced logs that', () => {
    expect(toFit(seeded, UNTRACKED)).toEqual({});
    const after = run(seeded, replacedOn(seeded, T + 1000, UNTRACKED));
    expect(history(after, UNTRACKED)[0]?.product).toEqual({});
  });
});

describe('a replacement keeps the barcode of what was fitted (R-QR-9)', () => {
  const CODED = id(8);
  const BRITA = { brand: 'Brita', ean: '5012345670003' };
  const coded = run(seeded, consumable(CODED, BRITA));
  const logged = run(coded, replacedOn(coded, T + 1000, CODED));
  const next = (state: HomeState) =>
    run(state, replacedOn(state, T + 3000, CODED, { replacementId: LOG_2 }));
  const productsIn = (state: HomeState) => history(state, CODED).map(({ product }) => product);

  it('is logged by Replaced, and by the next one', () => {
    expect(productsIn(logged)).toEqual([BRITA]);
    expect(productsIn(next(logged))).toEqual([BRITA, BRITA]);
  });

  it('is the one the item was given since', () => {
    const fields = { ean: '96385074' };
    const changed = run(logged, phone.op(T + 2000, { op: 'node.update', nodeId: CODED, fields }));
    expect(productsIn(next(changed))).toEqual([{ ...BRITA, ...fields }, BRITA]);
  });

  it('goes when another product was fitted and has none', () => {
    expect(productsIn(logged)).toEqual([BRITA]);
    const fields = { product: { brand: 'Aquaphor' } };
    const edited = run(
      logged,
      phone.op(T + 2000, { op: 'replacement.edit', replacementId: LOG, fields }),
    );
    expect(productsIn(edited)).toEqual([{ brand: 'Aquaphor' }]);
    expect(productsIn(next(edited))).toEqual([{ brand: 'Aquaphor' }, { brand: 'Aquaphor' }]);
  });
});

describe('undo restores the state before, spares included (R-REPL-2)', () => {
  const log = replacedOn(seeded, T + 1000, FILTER);
  const logged = run(seeded, log);
  const after = run(logged, undoReplaced(log, phone.stamped(T + 2000)));

  it('puts back the history, the last date, the spares and the nodes', () => {
    expect(spares(logged, FILTER)).toBe(1);
    expect(history(after, FILTER)).toEqual(history(seeded, FILTER));
    expect(lastReplacedOn(after, FILTER)).toBe(lastReplacedOn(seeded, FILTER));
    expect(spares(after, FILTER)).toBe(spares(seeded, FILTER));
    expect(spares(after, FILTER)).toBe(2);
    expect(after.nodes).toEqual(seeded.nodes);
  });

  it('marks the entry deleted instead of erasing it, so a late replay cannot bring it back', () => {
    expect(after.replacements[LOG]?.deleted).toBe(true);
    const replayed = run(after, log);
    expect(history(replayed, FILTER)).toEqual(history(seeded, FILTER));
    expect(spares(replayed, FILTER)).toBe(2);
  });
});

describe('a deleted replacement can be restored (R-REPL-2)', () => {
  it('puts back the history, the wear and the spares as they were before the delete', () => {
    const prior = run(
      seeded,
      replacedOn(seeded, T + 1000, FILTER, {
        replacementId: PRIOR,
        date: '2026-11-01',
        takeSpare: false,
      }),
    );
    const before = run(prior, replacedOn(prior, T + 2000, FILTER));
    const gone = run(before, phone.op(T + 3000, { op: 'replacement.delete', replacementId: LOG }));
    const back = run(gone, phone.op(T + 4000, { op: 'replacement.restore', replacementId: LOG }));

    const wearIn = (state: HomeState) =>
      wear(filterOf(state), [], lastReplacedOn(state, FILTER), TODAY);
    expect([wearIn(before).share, spares(before, FILTER)]).toEqual([0, 1]);
    expect(wearIn(gone).share).toBeCloseTo(46 / 180);
    expect(spares(gone, FILTER)).toBe(2);
    expect(wearIn(back)).toEqual(wearIn(before));
    expect(spares(back, FILTER)).toBe(1);
    expect(history(back, FILTER)).toEqual(history(before, FILTER));
  });
});

describe('a backdated replacement drives wear from its day (R-REPL-5)', () => {
  const backdated = run(seeded, replacedOn(seeded, T + 1000, FILTER, { date: '2026-11-01' }));

  it('measures wear from the backdated day', () => {
    const since = lastReplacedOn(backdated, FILTER);
    expect(since).toBe('2026-11-01');
    const result = wear(filterOf(backdated), [], since, TODAY);
    // 30 days of November and 16 of December make 46 days; 180 days after 1 November is 30 April.
    expect(result.share).toBeCloseTo(46 / 180);
    expect(result.dueOn).toBe('2027-04-30');
  });

  it('keeps the newest date as the last one when an older one is logged later', () => {
    const older = run(
      backdated,
      replacedOn(backdated, T + 2000, FILTER, { replacementId: LOG_2, date: '2026-10-01' }),
    );
    expect(lastReplacedOn(older, FILTER)).toBe('2026-11-01');
    expect(history(older, FILTER).map((entry) => entry.date)).toEqual(['2026-11-01', '2026-10-01']);
  });

  it('sets the last-replaced date of setup without taking a spare', () => {
    const setup = run(
      seeded,
      replacedOn(seeded, T + 1000, FILTER, { date: '2026-11-01', takeSpare: false }),
    );
    expect(history(setup, FILTER)[0]?.tookSpare).toBe(false);
    expect(lastReplacedOn(setup, FILTER)).toBe('2026-11-01');
    expect(spares(setup, FILTER)).toBe(2);
  });
});

describe('editing a replacement keeps one entry (R-REPL-3)', () => {
  it('changes the price in place', () => {
    const logged = run(seeded, replacedOn(seeded, T + 1000, FILTER));
    const edited = run(
      logged,
      phone.op(T + 2000, {
        op: 'replacement.edit',
        replacementId: LOG,
        fields: { price: { amountMinor: 45000, currency: 'UAH' } },
      }),
    );
    expect(history(edited, FILTER)).toHaveLength(1);
    expect(history(edited, FILTER)[0]?.price).toEqual({ amountMinor: 45000, currency: 'UAH' });
    expect(Object.keys(edited.replacements)).toHaveLength(1);
  });
});

describe('history is read for a live consumable only (R-REPL-4)', () => {
  it('lists nothing once the consumable is deleted', () => {
    const logged = run(seeded, replacedOn(seeded, T + 1000, FILTER));
    const gone = run(logged, phone.op(T + 2000, { op: 'node.delete', nodeId: SHELF }));
    expect(history(gone, FILTER)).toEqual([]);
    expect(lastReplacedOn(gone, FILTER)).toBeUndefined();
  });

  it('raises no spare warning for a deleted consumable', () => {
    const gone = run(seeded, phone.op(T + 1000, { op: 'node.delete', nodeId: SHELF }));
    expect(spares(gone, EMPTY)).toBeUndefined();
    expect(hasNoSpare(gone, EMPTY)).toBe(false);
  });
});

describe('no spare for the next change (R-ITEM-6)', () => {
  it('flags a consumable whose last spare was taken', () => {
    const oneLeft = run(
      seeded,
      phone.op(T + 1000, { op: 'node.update', nodeId: FILTER, fields: { spareStock: 1 } }),
    );
    expect(hasNoSpare(oneLeft, FILTER)).toBe(false);
    const after = run(oneLeft, replacedOn(oneLeft, T + 2000, FILTER));
    expect(spares(after, FILTER)).toBe(0);
    expect(hasNoSpare(after, FILTER)).toBe(true);
  });

  it('flags a consumable counted at zero and takes no spare it does not have', () => {
    expect(hasNoSpare(seeded, EMPTY)).toBe(true);
    const after = run(seeded, replacedOn(seeded, T + 1000, EMPTY));
    expect(history(after, EMPTY)[0]?.tookSpare).toBe(false);
    expect(spares(after, EMPTY)).toBe(0);
  });

  it('raises no warning for a consumable whose stock is not tracked', () => {
    expect(spares(seeded, UNTRACKED)).toBeUndefined();
    expect(hasNoSpare(seeded, UNTRACKED)).toBe(false);
    const after = run(seeded, replacedOn(seeded, T + 1000, UNTRACKED));
    expect(spares(after, UNTRACKED)).toBeUndefined();
    expect(hasNoSpare(after, UNTRACKED)).toBe(false);
  });

  it('counts from a new stock count made after a replacement', () => {
    const logged = run(seeded, replacedOn(seeded, T + 1000, FILTER));
    const recounted = run(
      logged,
      phone.op(T + 2000, { op: 'node.update', nodeId: FILTER, fields: { spareStock: 3 } }),
    );
    expect(spares(recounted, FILTER)).toBe(3);
  });
});

describe('the history and the spending of the whole home (R-REPL-2, R-REPL-4)', () => {
  const HALL = id(6);
  const LAMP = id(7);
  const uah = (amountMinor: number) => ({ amountMinor, currency: 'UAH' });
  const eur = (amountMinor: number) => ({ amountMinor, currency: 'EUR' });
  const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });
  const logOf = (replacementId: string, consumableId: string, date: string, price?: object) => ({
    op: 'replacement.log',
    replacement: { id: replacementId, consumableId, date, product: {}, ...(price && { price }) },
  });
  const paid = (replacementId: string, consumableId: string, date: string, price?: object) =>
    phone.op(T + 1000, logOf(replacementId, consumableId, date, price));
  const del = (now: number, nodeId: string, answer = {}) =>
    phone.op(now, { op: 'node.delete', nodeId, ...answer });
  const restore = (now: number, nodeId: string) => phone.op(now, { op: 'node.restore', nodeId });
  const REMOVE = { removedFromSpending: true };

  /** The filter and the item with no stock count are in the kitchen, the lamp is in the hall. */
  const lived = run(
    seeded,
    phone.op(T, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } }),
    node(HALL, 'room', HOME, 'Hall'),
    node(LAMP, 'consumable', HALL, 'Bulb', { interval: { value: 365, unit: 'days' } }),
    paid(id(0x20), FILTER, '2026-03-01', uah(24990)),
    paid(id(0x21), LAMP, '2026-12-01', uah(5010)),
    paid(id(0x22), UNTRACKED, '2026-06-01', uah(10000)),
    paid(id(0x23), FILTER, '2026-09-01'),
  );
  const total = (state: HomeState) => spent(state, homeHistory(state));
  const goneIn = (state: HomeState) =>
    homeHistory(state).map(({ replacement, gone }) => [replacement.id, gone]);

  it('lists every replacement, newest first, and marks those whose item is gone', () => {
    const inOrder = [id(0x21), id(0x23), id(0x22), id(0x20)];
    expect(goneIn(lived)).toEqual(inOrder.map((replacementId) => [replacementId, false]));

    const itemGone = run(lived, del(T + 2000, FILTER));
    expect(goneIn(itemGone)).toEqual([
      [id(0x21), false],
      [id(0x23), true],
      [id(0x22), false],
      [id(0x20), true],
    ]);
    const roomGone = run(lived, del(T + 2000, KITCHEN));
    expect(goneIn(roomGone)).toEqual([
      [id(0x21), false],
      [id(0x23), true],
      [id(0x22), true],
      [id(0x20), true],
    ]);
  });

  it('puts the later logged of one day first, and leaves out one deleted by itself', () => {
    const later = run(lived, paid(id(0x24), FILTER, '2026-12-01'));
    expect(goneIn(later).slice(0, 2)).toEqual([
      [id(0x24), false],
      [id(0x21), false],
    ]);
    const without = run(
      later,
      phone.op(T + 2000, { op: 'replacement.delete', replacementId: id(0x21) }),
    );
    expect(goneIn(without)).not.toContainEqual([id(0x21), false]);
    expect(total(without)).toEqual([uah(34990)]);
  });

  it('counts the prices of a deleted item unless the delete took them out', () => {
    expect(total(lived)).toEqual([uah(40000)]);
    expect(total(run(lived, del(T + 2000, FILTER)))).toEqual([uah(40000)]);
    const kept = del(T + 2000, FILTER, { removedFromSpending: false });
    expect(total(run(lived, kept))).toEqual([uah(40000)]);

    const removed = run(lived, del(T + 2000, FILTER, REMOVE));
    expect(total(removed)).toEqual([uah(15010)]);
    expect(homeHistory(removed).map(({ counts }) => counts)).toEqual([true, false, true, false]);
  });

  it('holds the answer for a replacement that arrives after the delete', () => {
    const [a, b] = freshPair();
    const offline = a.op(T + 60_000, logOf(id(0x25), FILTER, '2026-12-10', uah(700)));
    for (const [answer, sum] of [
      [{}, 40700],
      [REMOVE, 15010],
    ] as const) {
      const gone = b.op(T + 30_000, { op: 'node.delete', nodeId: FILTER, ...answer });
      const after = run(lived, gone, offline);
      expect(goneIn(after)[0]).toEqual([id(0x25), true]);
      expect(total(after)).toEqual([uah(sum)]);
    }
  });

  it('takes out everything under a deleted room, and a restore brings it all back', () => {
    const gone = run(lived, del(T + 2000, KITCHEN, REMOVE));
    expect(total(gone)).toEqual([uah(5010)]);

    const back = run(gone, restore(T + 3000, KITCHEN));
    expect(homeHistory(back)).toEqual(homeHistory(lived));
    expect(total(back)).toEqual(total(lived));

    // The next delete asks again: the answer before the restore is not carried over.
    expect(total(run(back, del(T + 4000, KITCHEN)))).toEqual(total(lived));
  });

  it('keeps the answer of an item deleted by itself when its room is deleted or restored', () => {
    const item = run(lived, del(T + 2000, FILTER, REMOVE));
    const both = run(item, del(T + 3000, KITCHEN));
    expect(total(both)).toEqual([uah(15010)]);
    expect(total(run(both, restore(T + 4000, KITCHEN)))).toEqual([uah(15010)]);

    const kept = run(lived, del(T + 2000, FILTER), del(T + 3000, KITCHEN, REMOVE));
    expect(total(kept)).toEqual([uah(5010)]);
  });

  it('counts an item again once it is moved out of the deleted room', () => {
    const gone = run(lived, del(T + 2000, KITCHEN, REMOVE));
    const rescue = phone.op(T + 3000, { op: 'node.move', nodeId: FILTER, parentId: HALL });
    expect(total(run(gone, rescue))).toEqual([uah(30000)]);
  });

  it("sums each currency by itself, exactly, the home's first", () => {
    const mixed = run(
      lived,
      paid(id(0x26), LAMP, '2026-11-01', usd(1)),
      paid(id(0x27), LAMP, '2026-11-02', eur(10)),
      paid(id(0x28), LAMP, '2026-11-03', eur(20)),
      // 0.1 + 0.2, which is not 0.3 in fractions of a hryvnia.
      paid(id(0x29), LAMP, '2026-11-04', uah(10)),
      paid(id(0x2a), LAMP, '2026-11-05', uah(20)),
    );
    expect(total(mixed)).toEqual([uah(40030), eur(30), usd(1)]);
  });

  it('gives no sum when no row has a price, and a zero when what was paid is zero', () => {
    expect(spent(lived, [])).toEqual([]);
    const unpriced = homeHistory(lived).filter(({ replacement }) => !replacement.price);
    expect(unpriced).toHaveLength(1);
    expect(spent(lived, unpriced)).toEqual([]);
    const free = run(seeded, paid(id(0x2b), FILTER, '2026-11-01', uah(0)));
    expect(total(free)).toEqual([uah(0)]);
  });

  it("gives the question's own figure: what the answer takes out", () => {
    const inKitchen = homeHistory(lived).filter(({ replacement }) =>
      isWithin(lived, replacement.consumableId, KITCHEN),
    );
    expect(spent(lived, inKitchen)).toEqual([uah(34990)]);
    expect(total(run(lived, del(T + 2000, KITCHEN, REMOVE)))).toEqual([uah(40000 - 34990)]);
  });

  describe('narrowed', () => {
    const lastYear = run(lived, paid(id(0x2c), FILTER, '2025-12-31', uah(300)));
    type Narrow = Parameters<typeof homeHistory>[1];
    const rows = (state: HomeState, by: Narrow) =>
      homeHistory(state, by).map(({ replacement }) => replacement.id);

    it('by year, by room and by item, newest first', () => {
      expect(rows(lastYear, { year: 2026 })).toEqual([0x21, 0x23, 0x22, 0x20].map(id));
      expect(rows(lastYear, { year: 2025 })).toEqual([id(0x2c)]);
      expect(rows(lastYear, { year: 2024 })).toEqual([]);
      expect(rows(lastYear, { roomId: KITCHEN })).toEqual([0x23, 0x22, 0x20, 0x2c].map(id));
      expect(rows(lastYear, { roomId: HALL })).toEqual([id(0x21)]);
      expect(rows(lastYear, { consumableId: FILTER })).toEqual([0x23, 0x20, 0x2c].map(id));
    });

    it('by several at once, and by none', () => {
      const by = { year: 2026, roomId: KITCHEN, consumableId: FILTER };
      expect(rows(lastYear, by)).toEqual([0x23, 0x20].map(id));
      expect(rows(lastYear, { ...by, roomId: HALL })).toEqual([]);
      expect(homeHistory(lastYear, {})).toEqual(homeHistory(lastYear));
      expect(spent(lastYear, homeHistory(lastYear, by))).toEqual([uah(24990)]);
    });

    it('by the room of a deleted item, or by a deleted room', () => {
      for (const nodeId of [FILTER, SHELF, KITCHEN]) {
        const gone = run(lastYear, del(T + 2000, nodeId));
        expect(rows(gone, { roomId: KITCHEN })).toEqual(rows(lastYear, { roomId: KITCHEN }));
        expect(homeHistory(gone).map(({ roomId }) => roomId)).toEqual([
          HALL,
          KITCHEN,
          KITCHEN,
          KITCHEN,
          KITCHEN,
        ]);
      }
    });

    it('by the room an item was moved to, its history with it (R-TREE-6)', () => {
      const move = phone.op(T + 2000, { op: 'node.move', nodeId: FILTER, parentId: HALL });
      const moved = run(lastYear, move);
      expect(rows(moved, { roomId: HALL })).toEqual([0x21, 0x23, 0x20, 0x2c].map(id));
      expect(rows(moved, { roomId: KITCHEN })).toEqual([id(0x22)]);
    });
  });
});
