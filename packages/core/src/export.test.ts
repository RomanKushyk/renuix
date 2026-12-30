import { describe, expect, it } from 'vitest';

import { homeFile } from './export';
import { send, startClock, type Clock } from './hlc';
import { OpSchema, apply, emptyHome, type Op } from './ops';
import { homeHistory, spares, spent, toFit } from './replacements';
import { children, isRemovedFromSpending, moveToIndex } from './tree';
import { liveCoefficients } from './wear';

const id = (n: number) => `0193e1a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const ID = {
  home: id(0),
  kitchen: id(1),
  hall: id(2),
  bedroom: id(3),
  den: id(4),
  study: id(5),
  garage: id(6),
  shelf: id(10),
  box: id(11),
  pantry: id(12),
  filter: id(20),
  towel: id(21),
  bulb: id(22),
  lamp: id(23),
  mug: id(24),
  kettle: id(25),
  tap: id(26),
  sponge: id(27),
  jam: id(28),
  emptyJar: id(29),
  printer: id(30),
  drillBit: id(31),
  ghost: id(32),
  hard: id(50),
  family: id(51),
  old: id(52),
};
const NOW = '2026-12-30T09:15:00.000Z';
const T = Date.parse('2026-12-17T10:00:00.000Z');
const REMOVE = { removedFromSpending: true };

type Plain = Record<string, unknown>;

let opCount = 0;
let clock: Clock = startClock('00000000000000A1');
let now = T;
const stamped = (body: Plain): Op => {
  now += 1000;
  const sent = send(clock, now);
  clock = sent.clock;
  const opId = `0193e1a2-0000-7000-9000-${String(++opCount).padStart(12, '0')}`;
  return OpSchema.parse({ id: opId, stamp: sent.stamp, ...body });
};

/** A home built the way a person builds one: the ops go in one after the other. */
function build() {
  let state = emptyHome(ID.home);
  const make = (...bodies: Plain[]) => {
    for (const body of bodies) {
      const result = apply(state, stamped(body));
      if (!result.ok) throw new Error(`refused: ${result.error}`);
      state = result.state;
    }
  };
  const node = (nodeId: string, kind: string, parentId: string, name: string, extra = {}) =>
    make({ op: 'node.create', node: { id: nodeId, kind, parentId, name, ...extra } });
  const item = (nodeId: string, parentId: string, name: string, extra = {}) =>
    node(nodeId, 'consumable', parentId, name, { interval: { value: 90, unit: 'days' }, ...extra });
  const log = (n: number, consumableId: string, date: string, extra: Plain = {}) =>
    make({
      op: 'replacement.log',
      replacement: { id: id(0x40 + n), consumableId, date, product: {}, ...extra },
    });
  const price = (amountMinor: number, currency = 'UAH') => ({ price: { amountMinor, currency } });
  const del = (nodeId: string, answer = {}) => make({ op: 'node.delete', nodeId, ...answer });
  const reorder = (nodeId: string, index: number) =>
    make({ ...moveToIndex(state, nodeId, index)! });

  make(
    {
      op: 'home.create',
      home: { id: ID.home, name: 'Flat', addressLabel: 'Lypova 5', currency: 'UAH' },
    },
    {
      op: 'coefficient.create',
      coefficient: { id: ID.hard, name: 'Hard water', factor: 0.8, scope: 'home' },
    },
    {
      op: 'coefficient.create',
      coefficient: { id: ID.family, name: 'Family', factor: 1.25, scope: 'item' },
    },
    {
      op: 'coefficient.create',
      coefficient: { id: ID.old, name: 'Old', factor: 2, scope: 'item' },
    },
    { op: 'coefficient.delete', coefficientId: ID.old },
  );

  // Created as Kitchen, Hall, Bedroom, and shown as Kitchen, Bedroom, Hall: the key of a move to the
  // middle begins with the stamp of the room before it.
  node(ID.kitchen, 'room', ID.home, 'Kitchen');
  node(ID.hall, 'room', ID.home, 'Hall');
  node(ID.bedroom, 'room', ID.home, 'Bedroom');
  reorder(ID.bedroom, 1);
  node(ID.shelf, 'place', ID.kitchen, 'Shelf');
  node(ID.box, 'place', ID.kitchen, 'Box');
  reorder(ID.box, 0);

  item(ID.filter, ID.shelf, 'Filter', {
    brand: 'Brita',
    productName: 'Maxtra Pro',
    partNumber: 'MXP-1',
    spareStock: 2,
    coefficientIds: [ID.family, ID.old],
  });
  item(ID.towel, ID.kitchen, 'Towel', { brand: 'Soft', ean: '5012345670003' });
  item(ID.mug, ID.kitchen, 'Mug', { brand: 'Mugco' });
  item(ID.lamp, ID.bedroom, 'Lamp', { spareStock: 5 });
  item(ID.bulb, ID.hall, 'Bulb', { spareStock: 0 });

  // The filter's last product is another than its own, and one spare was taken.
  log(1, ID.filter, '2026-03-01', {
    ...price(24990),
    tookSpare: true,
    product: { brand: 'Aquaphor', productName: 'B100-5' },
  });
  log(2, ID.filter, '2025-12-01', { ...price(1000, 'EUR'), product: { brand: 'Brita' } });
  log(3, ID.filter, '2026-06-01', price(9999));
  make({ op: 'replacement.delete', replacementId: id(0x43) });
  // A count after the first spare started again, and then one more was taken.
  log(5, ID.lamp, '2026-02-01', { ...price(500), tookSpare: true });
  make({ op: 'node.update', nodeId: ID.lamp, fields: { spareStock: 3 } });
  log(6, ID.lamp, '2026-04-01', { ...price(100, 'USD'), tookSpare: true });
  log(7, ID.mug, '2026-01-10', price(1234));
  del(ID.mug, REMOVE);
  make({ op: 'node.restore', nodeId: ID.mug });

  // Deleted, each in its own way.
  item(ID.kettle, ID.kitchen, 'Kettle');
  item(ID.tap, ID.kitchen, 'Tap');
  item(ID.sponge, ID.kitchen, 'Sponge');
  item(ID.ghost, ID.kitchen, 'Ghost');
  log(8, ID.kettle, '2026-02-10', price(1000));
  log(9, ID.tap, '2026-02-11', price(2500));
  log(10, ID.tap, '2026-02-12', price(300, 'EUR'));
  log(11, ID.ghost, '2026-02-13', price(777));
  make({ op: 'replacement.delete', replacementId: id(0x4b) });
  del(ID.kettle, REMOVE);
  del(ID.tap);
  del(ID.sponge);
  del(ID.ghost);

  // A room deleted with its prices taken out, and what is in it with it.
  node(ID.den, 'room', ID.home, 'Den');
  node(ID.pantry, 'place', ID.den, 'Pantry');
  item(ID.jam, ID.pantry, 'Jam');
  item(ID.emptyJar, ID.pantry, 'Empty jar');
  log(12, ID.jam, '2026-03-03', price(700));
  del(ID.den, REMOVE);

  // The item's answer stands when its room is deleted with none, and the room's when the item has none.
  node(ID.study, 'room', ID.home, 'Study');
  item(ID.printer, ID.study, 'Printer');
  log(13, ID.printer, '2026-03-04', price(8000));
  del(ID.printer, REMOVE);
  del(ID.study);
  node(ID.garage, 'room', ID.home, 'Garage');
  item(ID.drillBit, ID.garage, 'Drill bit');
  log(14, ID.drillBit, '2026-03-05', price(450));
  del(ID.drillBit);
  del(ID.garage, REMOVE);

  return state;
}

const rich = build();
const file = homeFile(rich, NOW)!;
const nodes = file.nodes as unknown as Plain[];
const nodeOf = (nodeId: string) => nodes.find((one) => one.id === nodeId);
const idsOf = (list: Plain[]) => list.map((one) => one.id);
const live = nodes.filter((one) => !one.deleted);
const gone = nodes.filter((one) => one.deleted);

describe('the file of a home (R-PLAT-6)', () => {
  it('holds the application, the version of its format, the day it was made and nothing else', () => {
    expect(Object.keys(file).sort()).toEqual(
      [
        'app',
        'coefficients',
        'exportedAt',
        'formatVersion',
        'home',
        'nodes',
        'replacements',
      ].sort(),
    );
    expect(file).toMatchObject({ app: 'Renuix', formatVersion: 1, exportedAt: NOW });
  });

  it('holds the home as its value: its name, address and currency, with no stamp', () => {
    expect(file.home).toStrictEqual({
      id: ID.home,
      name: 'Flat',
      addressLabel: 'Lypova 5',
      currency: 'UAH',
    });
  });

  it('is none until the home itself is there', () => {
    expect(homeFile(emptyHome(ID.home), NOW)).toBeNull();
  });

  it('holds the home alone of a home with nothing in it', () => {
    const state = emptyHome(ID.home);
    const made = apply(
      state,
      stamped({ op: 'home.create', home: { id: ID.home, name: 'Flat', currency: 'EUR' } }),
    );
    if (!made.ok) throw new Error(made.error);
    expect(homeFile(made.state, NOW)).toStrictEqual({
      app: 'Renuix',
      formatVersion: 1,
      exportedAt: NOW,
      home: { id: ID.home, name: 'Flat', currency: 'EUR' },
      nodes: [],
      replacements: [],
      coefficients: [],
    });
  });
});

describe('the rooms and items', () => {
  /** The live ones as the app shows them: each level in its own order, what is in it after it. */
  const walk = (parentId: string): string[] =>
    children(rich, parentId).flatMap(({ id: nodeId }) => [nodeId, ...walk(nodeId)]);

  it('come first, in the app’s order, each before what is in it', () => {
    expect(rich.nodes[ID.bedroom]?.value.sortKey).toMatch(/^~\d{4}-/);
    expect(idsOf(live)).toEqual(walk(ID.home));
    expect(live.map((one) => one.name)).toEqual([
      'Kitchen',
      'Box',
      'Shelf',
      'Filter',
      'Towel',
      'Mug',
      'Bedroom',
      'Lamp',
      'Hall',
      'Bulb',
    ]);
    expect(nodes.slice(0, live.length)).toEqual(live);
  });

  it('are plain values: no sort key and no stamp, also after a reorder', () => {
    const text = JSON.stringify(file);
    expect(text).not.toContain('sortKey');
    expect(text).not.toContain('stamps');
    expect(text).not.toMatch(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z-[0-9A-F]{4}-[0-9A-F]{16}/);
    expect(text).not.toContain('~');
  });

  it('have no mark of a delete, though one was deleted with its prices out and then restored', () => {
    expect(rich.nodes[ID.mug]?.value.removedFromSpending).toBe(true);
    for (const one of live) {
      expect(Object.hasOwn(one, 'deleted')).toBe(false);
      expect(Object.hasOwn(one, 'removedFromSpending')).toBe(false);
    }
    expect(idsOf(live)).toContain(ID.mug);
  });

  it('say the spares on hand, not the count the stamps would have to be read for', () => {
    expect(nodeOf(ID.filter)?.spareStock).toBe(1);
    expect(nodeOf(ID.lamp)?.spareStock).toBe(2);
    expect(nodeOf(ID.bulb)?.spareStock).toBe(0);
    expect(Object.hasOwn(nodeOf(ID.towel)!, 'spareStock')).toBe(false);
    for (const one of live.filter(({ kind }) => kind === 'consumable')) {
      expect(one.spareStock).toBe(spares(rich, one.id as string));
    }
  });

  it('say what to fit: the product the app shows, a field it does not have left out', () => {
    expect(rich.nodes[ID.filter]?.value).toMatchObject({ partNumber: 'MXP-1' });
    const filter = nodeOf(ID.filter)!;
    expect(filter).toMatchObject({ brand: 'Aquaphor', productName: 'B100-5' });
    expect(Object.hasOwn(filter, 'partNumber')).toBe(false);
    expect(Object.hasOwn(filter, 'ean')).toBe(false);
    const towel = nodeOf(ID.towel)!;
    expect(towel).toMatchObject({ brand: 'Soft', ean: '5012345670003' });
    expect(Object.hasOwn(towel, 'productName')).toBe(false);
    // The mug has a brand of its own, and what was last fitted has none.
    expect(rich.nodes[ID.mug]?.value).toMatchObject({ brand: 'Mugco' });
    expect(Object.hasOwn(nodeOf(ID.mug)!, 'brand')).toBe(false);

    for (const one of live.filter(({ kind }) => kind === 'consumable')) {
      const product = Object.fromEntries(
        ['brand', 'productName', 'partNumber', 'ean'].flatMap((key) =>
          Object.hasOwn(one, key) ? [[key, one[key]]] : [],
        ),
      );
      expect(product).toStrictEqual(toFit(rich, one.id as string));
    }
  });

  it('keep the coefficients that are not deleted', () => {
    expect(nodeOf(ID.filter)?.coefficientIds).toEqual([ID.family]);
  });
});

describe('what was deleted', () => {
  it('is only an item with replacements, and the levels it stood in, after the live ones', () => {
    expect(new Set(idsOf(gone))).toEqual(
      new Set([
        ID.kettle,
        ID.tap,
        ID.den,
        ID.pantry,
        ID.jam,
        ID.study,
        ID.printer,
        ID.garage,
        ID.drillBit,
      ]),
    );
    expect(nodes.slice(live.length)).toEqual(gone);
    for (const absent of [ID.sponge, ID.ghost, ID.emptyJar]) expect(nodeOf(absent)).toBeUndefined();
  });

  it('has each level once, each parent first, each marked as deleted', () => {
    const order = idsOf(gone);
    expect(new Set(order).size).toBe(order.length);
    for (const one of gone) {
      expect(one.deleted).toBe(true);
      const at = order.indexOf(one.parentId);
      if (at >= 0) expect(at).toBeLessThan(order.indexOf(one.id));
    }
    // A level deleted with it, and one that is only under what was deleted.
    expect(order.indexOf(ID.den)).toBeLessThan(order.indexOf(ID.pantry));
    expect(order.indexOf(ID.pantry)).toBeLessThan(order.indexOf(ID.jam));
    expect(nodeOf(ID.jam)?.deleted).toBe(true);
  });

  it('says where the prices were taken out of the spending, and says nothing where they were not', () => {
    for (const one of gone) {
      if (isRemovedFromSpending(rich, one.id as string)) expect(one.removedFromSpending).toBe(true);
      else expect(Object.hasOwn(one, 'removedFromSpending')).toBe(false);
    }
    const marked = gone.filter((one) => one.removedFromSpending).map((one) => one.id);
    expect(new Set(marked)).toEqual(
      new Set([ID.kettle, ID.den, ID.pantry, ID.jam, ID.printer, ID.garage, ID.drillBit]),
    );
    expect(Object.hasOwn(nodeOf(ID.tap)!, 'removedFromSpending')).toBe(false);
    expect(Object.hasOwn(nodeOf(ID.study)!, 'removedFromSpending')).toBe(false);
  });
});

describe('the replacements', () => {
  it('are those of the home’s history, in its order, as plain values', () => {
    expect(file.replacements).toStrictEqual(
      homeHistory(rich).map(({ replacement }) => replacement),
    );
    expect(file.replacements).toHaveLength(13 - 2);
  });

  it('leave out one that was deleted itself', () => {
    const ids = (file.replacements as unknown as Plain[]).map((one) => one.id);
    expect(ids).not.toContain(id(0x43));
    expect(ids).not.toContain(id(0x4b));
  });

  it('give the sums of the app when they are worked out from the file alone', () => {
    const removed = new Set(gone.filter((one) => one.removedFromSpending).map((one) => one.id));
    const fromFile: Record<string, number> = {};
    for (const { consumableId, price } of file.replacements) {
      expect(nodeOf(consumableId)).toBeDefined();
      if (!price || removed.has(consumableId)) continue;
      fromFile[price.currency] = (fromFile[price.currency] ?? 0) + price.amountMinor;
    }
    const fromState = Object.fromEntries(
      spent(rich, homeHistory(rich)).map(({ currency, amountMinor }) => [currency, amountMinor]),
    );
    expect(fromState).toEqual({ UAH: 29224, EUR: 1300, USD: 100 });
    expect(fromFile).toEqual(fromState);
  });
});

describe('the coefficients', () => {
  it('are those that are not deleted', () => {
    expect(file.coefficients).toStrictEqual(liveCoefficients(rich));
    expect(file.coefficients).toHaveLength(2);
  });
});

describe('the text of the file', () => {
  it('is JSON that reads back as the file', () => {
    expect(JSON.parse(JSON.stringify(file))).toStrictEqual(file);
  });
});
