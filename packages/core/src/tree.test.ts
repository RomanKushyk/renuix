import { describe, expect, it } from 'vitest';

import { send, startClock, type Clock } from './hlc';
import { OpSchema, apply, emptyHome, type HomeState, type Op } from './ops';
import { formatItemPath } from './index';
import { history } from './replacements';
import {
  breadcrumb,
  children,
  drillDown,
  isLive,
  moveToIndex,
  placesFor,
  positionOf,
  reorder,
} from './tree';

const id = (n: number) => `0193e1a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const HOME = id(0);
const KITCHEN = id(1);
const HALL = id(2);
const SINK = id(3);
const PURIFIER = id(4);
const STAGE = id(5);
const FILTER_A = id(6);
const FILTER_B = id(7);
const LOG_A = id(0xa);
const LOG_B = id(0xb);
const T = Date.parse('2026-12-17T10:00:00.000Z');

let opCount = 0;
const opId = () => `0193e1a2-0000-7000-9000-${String(++opCount).padStart(12, '0')}`;

function device(node: string) {
  let clock: Clock = startClock(node);
  return (now: number, body: Record<string, unknown>): Op => {
    const next = send(clock, now);
    clock = next.clock;
    return OpSchema.parse({ id: opId(), stamp: next.stamp, ...body });
  };
}

const phone = device('00000000000000A1');
const tablet = device('00000000000000B2');
// Fixtures built while tests are collected move the shared clocks on; a test whose result
// depends on which of its own ops is later takes devices with fresh clocks.
const freshPair = () => [device('00000000000000C3'), device('00000000000000D4')] as const;

function run(state: HomeState, ...ops: Op[]): HomeState {
  return ops.reduce((s, op) => {
    const result = apply(s, op);
    if (!result.ok) throw new Error(`refused: ${result.error}`);
    return result.state;
  }, state);
}

const refusal = (state: HomeState, op: Op) => {
  const result = apply(state, op);
  return result.ok ? null : result.error;
};

const node = (nodeId: string, kind: string, parentId: string, name: string, extra = {}) =>
  phone(T, { op: 'node.create', node: { id: nodeId, kind, parentId, name, ...extra } });
const filter = (nodeId: string, name: string) =>
  node(nodeId, 'consumable', PURIFIER, name, { interval: { value: 90, unit: 'days' } });
const log = (logId: string, consumableId: string) =>
  phone(T, {
    op: 'replacement.log',
    replacement: { id: logId, consumableId, date: '2026-06-01', product: {} },
  });
const label = (token: string, nodeId: string) =>
  phone(T, { op: 'label.create', label: { token, nodeId, printedOn: '2026-06-01' } });

/** Kitchen › Sink › Purifier › (Stage, Filter A, Filter B), a Hall, two logs and three labels. */
const seeded = run(
  emptyHome(HOME),
  node(KITCHEN, 'room', HOME, 'Kitchen'),
  node(HALL, 'room', HOME, 'Hall'),
  node(SINK, 'place', KITCHEN, 'Sink'),
  node(PURIFIER, 'device', SINK, 'Purifier'),
  node(STAGE, 'part', PURIFIER, 'Stage 2'),
  filter(FILTER_A, 'Sediment'),
  filter(FILTER_B, 'Carbon'),
  log(LOG_A, FILTER_A),
  log(LOG_B, FILTER_B),
  label('purifier', PURIFIER),
  label('sediment', FILTER_A),
  label('carbon', FILTER_B),
);

const ids = (state: HomeState, parentId: string) => children(state, parentId).map((n) => n.id);
const move = (now: number, nodeId: string, parentId: string, sortKey?: string) =>
  phone(now, { op: 'node.move', nodeId, parentId, ...(sortKey && { sortKey }) });

describe('a subtree move keeps history and labels (R-TREE-6)', () => {
  it('moves a device with two consumables under another room', () => {
    const moved = run(seeded, move(T + 1000, PURIFIER, HALL));
    expect(ids(moved, HALL)).toEqual([PURIFIER]);
    expect(ids(moved, SINK)).toEqual([]);
    expect(ids(moved, PURIFIER)).toEqual([STAGE, FILTER_A, FILTER_B]);
    expect(moved.replacements[LOG_A]?.value.consumableId).toBe(FILTER_A);
    expect(moved.replacements[LOG_B]?.value.consumableId).toBe(FILTER_B);
    expect(moved.labels.purifier?.value.nodeId).toBe(PURIFIER);
    expect(moved.labels.sediment?.value.nodeId).toBe(FILTER_A);
    expect(moved.labels.carbon?.value.nodeId).toBe(FILTER_B);
    for (const nodeId of [PURIFIER, FILTER_A, FILTER_B]) expect(isLive(moved, nodeId)).toBe(true);
  });
});

describe('a move never makes a node its own ancestor (R-TREE-1)', () => {
  it('refuses a move under the node itself', () => {
    expect(refusal(seeded, move(T + 1000, SINK, SINK))).toBe('nesting.ownParent');
  });

  it.each([
    ['its child', SINK, PURIFIER],
    ['its grandchild', SINK, STAGE],
    ['its great-grandchild, for a room', KITCHEN, STAGE],
  ])('refuses a move under %s', (_, nodeId, parentId) => {
    expect(refusal(seeded, move(T + 1000, nodeId, parentId))).toBe('nesting.ownDescendant');
  });

  it('refuses a move under its own descendant inside a deleted subtree', () => {
    const gone = run(seeded, phone(T + 1000, { op: 'node.delete', nodeId: KITCHEN }));
    expect(refusal(gone, move(T + 2000, SINK, PURIFIER))).toBe('nesting.ownDescendant');
  });

  it('refuses the second of two crossing moves, whichever arrives first', () => {
    const shelf = id(0xfb);
    const withShelf = run(seeded, node(shelf, 'place', HALL, 'Shelf'));
    const [p, t] = freshPair();
    const sinkUnderShelf = p(T + 60_000, { op: 'node.move', nodeId: SINK, parentId: shelf });
    const shelfUnderSink = t(T + 60_000, { op: 'node.move', nodeId: shelf, parentId: SINK });
    expect(refusal(run(withShelf, sinkUnderShelf), shelfUnderSink)).toBe('nesting.ownDescendant');
    expect(refusal(run(withShelf, shelfUnderSink), sinkUnderShelf)).toBe('nesting.ownDescendant');
  });

  it('stops walking a stored loop that apply never built', () => {
    const sink = seeded.nodes[SINK]!;
    const looped: HomeState = {
      ...seeded,
      nodes: { ...seeded.nodes, [SINK]: { ...sink, value: { ...sink.value, parentId: STAGE } } },
    };
    expect(isLive(looped, STAGE)).toBe(false);
    expect(isLive(run(looped, node(id(0xfa), 'place', STAGE, 'Tray')), id(0xfa))).toBe(false);
    expect(isLive(run(looped, move(T + 1000, SINK, HALL)), STAGE)).toBe(true);
  });
});

describe('siblings keep an explicit order (R-TREE-1)', () => {
  const BATH = id(8);
  const rooms = run(
    emptyHome(HOME),
    // Bath is stored first but has the largest id, so a tie read in storage order would fail.
    node(BATH, 'room', HOME, 'Bath', { sortKey: 'a2' }),
    node(KITCHEN, 'room', HOME, 'Kitchen', { sortKey: 'a0' }),
    node(HALL, 'room', HOME, 'Hall', { sortKey: 'a1' }),
  );

  it('reads siblings back in the order the moves gave them', () => {
    expect(ids(rooms, HOME)).toEqual([KITCHEN, HALL, BATH]);
    const reordered = run(
      rooms,
      move(T + 1000, BATH, HOME, 'Zz'),
      move(T + 2000, KITCHEN, HOME, 'a3'),
    );
    expect(ids(reordered, HOME)).toEqual([BATH, HALL, KITCHEN]);
  });

  it('breaks a tie by id and puts siblings without a key last', () => {
    const tied = run(rooms, move(T + 1000, BATH, HOME, 'a0'), move(T + 2000, HALL, HOME));
    expect(ids(tied, HOME)).toEqual([KITCHEN, BATH, HALL]);
  });
});

describe('a thing added or moved with no key lands last (R-TREE-6)', () => {
  // The newcomer has the smallest id, so a read by id would put it first.
  const [NEW, FIRST, SECOND, KEYED] = [0x30, 0x3f, 0x3e, 0x3d].map(id);
  const closet = run(
    seeded,
    node(FIRST, 'place', HALL, 'First'),
    node(SECOND, 'place', HALL, 'Second'),
    node(KEYED, 'place', HALL, 'Keyed', { sortKey: 'a0' }),
  );

  it('lists an added one after its siblings, with a key and without', () => {
    const added = run(closet, node(NEW, 'place', HALL, 'New'));
    expect(ids(added, HALL)).toEqual([KEYED, FIRST, SECOND, NEW]);
  });

  it('lists one moved in from another parent the same way, whenever it was added', () => {
    const before = run(seeded, node(NEW, 'place', KITCHEN, 'New'));
    const after = run(
      before,
      node(FIRST, 'place', HALL, 'First'),
      node(KEYED, 'place', HALL, 'Keyed', { sortKey: 'a0' }),
      move(T + 1000, NEW, HALL),
    );
    expect(ids(after, HALL)).toEqual([KEYED, FIRST, NEW]);
  });
});

describe('a reorder is one move op that lands where it says (R-TREE-1)', () => {
  const ROOMS = [0x4d, 0x4c, 0x4b, 0x4a].map(id);
  const PLACES = ['top', 'up', 'down', 'bottom'] as const;
  const mixes = [
    ['no sibling has a key', [undefined, undefined, undefined, undefined]],
    ['every sibling has one', ['a0', 'a1', 'a2', 'a3']],
    ['some have one', ['a0', 'a1', undefined, undefined]],
    ['some have the same one', ['a0', 'a0', 'a0', undefined]],
  ] as const;

  const homeOf = (keys: readonly (string | undefined)[]) =>
    run(
      emptyHome(HOME),
      ...ROOMS.map((room, i) => node(room, 'room', HOME, `Room ${i}`, { sortKey: keys[i] })),
    );
  /** The order with the room taken out and put in at `index`. */
  const placed = (order: string[], room: string, index: number) => {
    const rest = order.filter((other) => other !== room);
    return [...rest.slice(0, index), room, ...rest.slice(index)];
  };
  const target = { top: () => 0, up: (i: number) => i - 1, down: (i: number) => i + 1 };

  describe.each(mixes)('when %s', (_, keys) => {
    const home = homeOf(keys);
    const order = ids(home, HOME);
    const last = order.length - 1;

    it.each(PLACES)('moves each room %s, or gives nothing when it is there already', (to) => {
      order.forEach((room, i) => {
        const index = to === 'bottom' ? last : target[to](i);
        const body = reorder(home, room, to);
        if (index === i || index < 0 || index > last) return expect(body).toBeNull();
        expect(body).toMatchObject({ op: 'node.move', nodeId: room, parentId: HOME });
        expect(ids(run(home, phone(T, { ...body })), HOME)).toEqual(placed(order, room, index));
      });
    });

    it('drops each room at every other index', () => {
      for (const [i, room] of order.entries())
        for (const index of order.keys()) {
          const body = moveToIndex(home, room, index);
          if (index === i) expect(body).toBeNull();
          else
            expect(ids(run(home, phone(T, { ...body })), HOME)).toEqual(placed(order, room, index));
        }
    });
  });

  it('keeps what is added after a move to the bottom under it', () => {
    const home = homeOf(['a0', 'a1', undefined, undefined]);
    const moved = run(home, phone(T, { ...reorder(home, ROOMS[0]!, 'bottom') }));
    const added = run(moved, node(id(0x40), 'room', HOME, 'New'));
    expect(ids(added, HOME).slice(-2)).toEqual([ROOMS[0], id(0x40)]);
  });

  it('gives nothing for an index outside the list, or a node that is not live', () => {
    const home = homeOf(['a0', 'a1', undefined, undefined]);
    for (const index of [-1, 4, 0.5]) expect(moveToIndex(home, ROOMS[1]!, index)).toBeNull();
    const gone = run(home, phone(T, { op: 'node.delete', nodeId: ROOMS[1] }));
    for (const nodeId of [ROOMS[1]!, id(0xff), HOME])
      expect(reorder(gone, nodeId, 'top')).toBeNull();
  });
});

describe('places are ordered among places, items among items (R-TREE-1)', () => {
  // A room's headings are its places; the items straight in it are listed apart from them.
  const [PLACE_A, PLACE_B, ITEM_A, ITEM_B, ITEM_C] = [0x6a, 0x6b, 0x6c, 0x6d, 0x6e].map(id);
  const interval = { value: 90, unit: 'days' };
  const room = run(
    seeded,
    node(ITEM_A, 'consumable', HALL, 'Bulb', { interval }),
    node(PLACE_A, 'place', HALL, 'Shelf'),
    node(ITEM_B, 'consumable', HALL, 'Salt', { interval }),
    node(PLACE_B, 'device', HALL, 'Kettle'),
    node(ITEM_C, 'consumable', HALL, 'Soap', { interval }),
  );
  const ofKind = (state: HomeState, isItem: boolean) =>
    children(state, HALL)
      .filter((n) => (n.kind === 'consumable') === isItem)
      .map((n) => n.id);

  it('moves a place past the next place, whatever items stand between them', () => {
    const up = run(room, phone(T, { ...reorder(room, PLACE_B, 'up') }));
    expect(ofKind(up, false)).toEqual([PLACE_B, PLACE_A]);
    expect(ofKind(up, true)).toEqual([ITEM_A, ITEM_B, ITEM_C]);
    const down = run(room, phone(T, { ...reorder(room, ITEM_A, 'down') }));
    expect(ofKind(down, true)).toEqual([ITEM_B, ITEM_A, ITEM_C]);
    expect(ofKind(down, false)).toEqual([PLACE_A, PLACE_B]);
  });

  it('gives nothing past the first and the last place', () => {
    for (const to of ['top', 'up'] as const) expect(reorder(room, PLACE_A, to)).toBeNull();
    for (const to of ['down', 'bottom'] as const) expect(reorder(room, PLACE_B, to)).toBeNull();
  });

  it('says where a thing stands among its own, from 1', () => {
    expect(positionOf(room, PLACE_B)).toEqual({ position: 2, of: 2 });
    expect(positionOf(room, ITEM_B)).toEqual({ position: 2, of: 3 });
    expect(positionOf(room, KITCHEN)).toEqual({ position: 1, of: 2 });
    expect(positionOf(room, SINK)).toEqual({ position: 1, of: 1 });
  });

  it('follows a reorder and a delete, and is nothing for what is not live', () => {
    const six = run(
      emptyHome(HOME),
      ...[1, 2, 3, 4, 5, 6].map((n) => node(id(0x70 + n), 'room', HOME, `Room ${n}`)),
    );
    const moved = run(six, phone(T, { ...moveToIndex(six, id(0x76), 1) }));
    expect(positionOf(moved, id(0x76))).toEqual({ position: 2, of: 6 });
    const gone = run(moved, phone(T, { op: 'node.delete', nodeId: id(0x71) }));
    expect(positionOf(gone, id(0x76))).toEqual({ position: 1, of: 5 });
    for (const nodeId of [id(0x71), id(0xff), HOME]) expect(positionOf(gone, nodeId)).toBeNull();
  });
});

describe('the places a thing may be put in (R-TREE-6)', () => {
  const SHELF = id(0x7a);
  const home = run(seeded, node(SHELF, 'place', HALL, 'Shelf'));
  const offered = (state: HomeState, thing: Parameters<typeof placesFor>[1]) =>
    placesFor(state, thing).map(({ place, path }) => [place.id, path]);
  const everywhere = [
    [KITCHEN, []],
    [SINK, [KITCHEN]],
    [PURIFIER, [KITCHEN, SINK]],
    [STAGE, [KITCHEN, SINK, PURIFIER]],
    [HALL, []],
    [SHELF, [HALL]],
  ];

  it.each(['place', 'device', 'part', 'consumable'] as const)(
    "are, for a new %s, every room and place in the home's order, never an item",
    (kind) => expect(offered(home, { kind })).toEqual(everywhere),
  );

  it('are never the thing itself or what is inside it, and its own place is among them', () => {
    expect(offered(home, home.nodes[PURIFIER]!.value)).toEqual([
      [KITCHEN, []],
      [SINK, [KITCHEN]],
      [HALL, []],
      [SHELF, [HALL]],
    ]);
    expect(offered(home, home.nodes[FILTER_A]!.value)).toEqual(everywhere);
  });

  it('are never a deleted place or what is in it', () => {
    const gone = run(home, phone(T, { op: 'node.delete', nodeId: SINK }));
    expect(offered(gone, { kind: 'consumable' })).toEqual([
      [KITCHEN, []],
      [HALL, []],
      [SHELF, [HALL]],
    ]);
  });

  it('are none for a room, which stands in the home alone', () => {
    expect(offered(home, { kind: 'room' })).toEqual([]);
    expect(offered(home, home.nodes[HALL]!.value)).toEqual([]);
  });

  it('are all taken by a move', () => {
    const purifier = home.nodes[PURIFIER]!.value;
    for (const { place } of placesFor(home, purifier))
      expect(refusal(home, move(T + 60_000, PURIFIER, place.id))).toBeNull();
  });
});

describe('two replicas list siblings in the same order (R-TREE-1)', () => {
  const [A, B, C, D, E, F] = [0x5f, 0x5e, 0x5d, 0x5c, 0x5b, 0x5a].map(id);
  const home = run(
    emptyHome(HOME),
    ...[A, B, C, D].map((room) => node(room, 'room', HOME, `Room ${room}`)),
  );
  const orders = <T>(items: T[]): T[][] =>
    items.length < 2
      ? [items]
      : items.flatMap((item, i) =>
          orders(items.filter((_, j) => j !== i)).map((rest) => [item, ...rest]),
        );

  const room = (roomId: string) => ({ id: roomId, kind: 'room', parentId: HOME, name: 'New' });
  // Offline together, both put a room between A and B, and both add one.
  const offline = () => {
    const [p, t] = freshPair();
    const ops = [
      p(T + 60_000, { ...moveToIndex(home, C, 1) }),
      t(T + 60_000, { ...moveToIndex(home, D, 1) }),
      p(T + 61_000, { op: 'node.create', node: room(E) }),
      t(T + 62_000, { op: 'node.create', node: room(F) }),
    ];
    return { ops, merged: run(home, ...ops), p };
  };

  it('whatever order the ops arrive in', () => {
    const { ops } = offline();
    for (const order of orders(ops))
      expect(ids(run(home, ...order), HOME)).toEqual([A, D, C, B, E, F]);
  });

  it('and a room still goes between the two that got the same key', () => {
    const { merged, p } = offline();
    expect(merged.nodes[C]?.value.sortKey).toBe(merged.nodes[D]?.value.sortKey);
    const between = p(T + 120_000, { ...moveToIndex(merged, B, 2) });
    expect(ids(run(merged, between), HOME)).toEqual([A, D, B, C, E, F]);
  });
});

describe('only a room sits directly under a home (R-TREE-1)', () => {
  it.each(['place', 'device', 'part', 'consumable'])('refuses creating a %s there', (kind) => {
    const op = node(id(0xff), kind, HOME, 'Loose', {
      ...(kind === 'consumable' && { interval: { value: 30, unit: 'days' } }),
    });
    expect(refusal(seeded, op)).toBe('nesting.itemNeedsRoom');
  });

  it.each([SINK, PURIFIER, STAGE, FILTER_A])('refuses moving %s there', (nodeId) => {
    expect(refusal(seeded, move(T + 1000, nodeId, HOME))).toBe('nesting.itemNeedsRoom');
  });

  it('accepts a room there', () => {
    expect(ids(run(seeded, node(id(0xfe), 'room', HOME, 'Bath')), HOME)).toContain(id(0xfe));
  });
});

describe('a deleted subtree leaves nothing live pointing into it (R-TREE-1)', () => {
  const SUBTREE = [KITCHEN, SINK, PURIFIER, STAGE, FILTER_A, FILTER_B];
  const del = phone(T + 1000, { op: 'node.delete', nodeId: KITCHEN });
  const hallLabel = label('hall', HALL);
  const gone = run(seeded, hallLabel, del);

  /** Each replacement's and label's target, and whether the record resolves to a live node. */
  const targets = (state: HomeState) => [
    ...Object.values(state.replacements).map(
      (r) => [r.value.consumableId, !r.deleted && isLive(state, r.value.consumableId)] as const,
    ),
    ...Object.values(state.labels).map(
      (l) => [l.value.nodeId, !l.deleted && isLive(state, l.value.nodeId)] as const,
    ),
  ];

  it('leaves every node, replacement and label inside it dead, and the rest live', () => {
    for (const nodeId of SUBTREE) expect(isLive(gone, nodeId)).toBe(false);
    expect(ids(gone, HOME)).toEqual([HALL]);
    expect(targets(gone)).toHaveLength(6);
    for (const [target, live] of targets(gone)) expect(live).toBe(!SUBTREE.includes(target));
  });

  // Refusing these would make an offline write's fate depend on whether it reached the server
  // before the delete; kept, they return with the subtree (Op model and merge).
  it.each([
    [
      'a node created under it',
      node(id(0xfd), 'place', SINK, 'Shelf'),
      (s: HomeState) => s.nodes[id(0xfd)]?.value.id,
    ],
    [
      'a log on a consumable in it',
      log(id(0xc), FILTER_A),
      (s: HomeState) => s.replacements[id(0xc)]?.value.consumableId,
    ],
    [
      'a label on a node in it',
      label('stage', STAGE),
      (s: HomeState) => s.labels.stage?.value.nodeId,
    ],
    [
      'a label re-pointed into it',
      phone(T + 2000, { op: 'label.point', token: 'hall', nodeId: FILTER_B }),
      (s: HomeState) => s.labels.hall?.value.nodeId,
    ],
  ])('keeps %s, dead with it', (_, op, written) => {
    const after = run(gone, op);
    const target = written(after);
    expect(target).toBeDefined();
    expect(isLive(after, target!)).toBe(false);
    for (const [nodeId, live] of targets(after)) if (live) expect(SUBTREE).not.toContain(nodeId);
  });

  it('keeps a live node moved under it, dead with it', () => {
    const shelf = id(0xfc);
    const deleted = run(seeded, node(shelf, 'place', HALL, 'Shelf'), del);
    expect(isLive(run(deleted, move(T + 2000, shelf, SINK)), shelf)).toBe(false);
  });

  it('keeps an offline log that arrives after the delete, and brings it back with a rescue', () => {
    const [p, t] = freshPair();
    const offline = p(T + 60_000, {
      op: 'replacement.log',
      replacement: { id: id(0xd), consumableId: FILTER_A, date: '2026-12-17', product: {} },
    });
    const rescue = t(T + 120_000, { op: 'node.move', nodeId: PURIFIER, parentId: HALL });
    const orders = [
      [offline, rescue],
      [rescue, offline],
    ].map((ops) => run(gone, ...ops));
    expect(orders[1]).toEqual(orders[0]);
    expect(orders[0]?.replacements[id(0xd)]?.value.consumableId).toBe(FILTER_A);
    expect(isLive(orders[0]!, FILTER_A)).toBe(true);
  });

  it('keeps a device moved out of it by another device, children, history and labels included', () => {
    const rescue = tablet(T + 2000, { op: 'node.move', nodeId: PURIFIER, parentId: HALL });
    const after = run(gone, rescue);
    for (const nodeId of [PURIFIER, STAGE, FILTER_A, FILTER_B]) {
      expect(isLive(after, nodeId)).toBe(true);
    }
    expect(isLive(after, SINK)).toBe(false);
    expect(ids(after, PURIFIER)).toEqual([STAGE, FILTER_A, FILTER_B]);
    expect(after.labels.sediment?.value.nodeId).toBe(FILTER_A);
    expect(run(seeded, hallLabel, rescue, del)).toEqual(after);
  });
});

describe('a restore brings a deleted room back as it was (R-TREE-1)', () => {
  const del = (now: number, nodeId: string) => phone(now, { op: 'node.delete', nodeId });
  const restore = (now: number, nodeId: string) => phone(now, { op: 'node.restore', nodeId });

  it('returns its items, history and labels, and changes no other record', () => {
    const gone = run(seeded, del(T + 1000, KITCHEN));
    expect(ids(gone, HOME)).toEqual([HALL]);
    expect(history(gone, FILTER_A)).toEqual([]);

    const undo = restore(T + 2000, KITCHEN);
    const back = run(gone, undo);
    const removedFromSpending = gone.nodes[KITCHEN]!.stamps.deleted;
    expect(ids(back, HOME)).toEqual([KITCHEN, HALL]);
    expect(history(back, FILTER_A)).toEqual(history(seeded, FILTER_A));
    expect(isLive(back, back.labels.sediment!.value.nodeId)).toBe(true);
    const kitchen = seeded.nodes[KITCHEN]!;
    const stamps = { ...kitchen.stamps, removedFromSpending, deleted: undo.stamp };
    expect(back).toEqual({
      ...seeded,
      nodes: { ...seeded.nodes, [KITCHEN]: { ...kitchen, stamps } },
    });
  });

  it('leaves deleted an item that was deleted by itself before the room', () => {
    const before = run(seeded, del(T + 1000, FILTER_A));
    const back = run(before, del(T + 2000, KITCHEN), restore(T + 3000, KITCHEN));
    expect(ids(back, PURIFIER)).toEqual([STAGE, FILTER_B]);
  });
});

describe('labels are re-pointable (PRD Label)', () => {
  it('re-points a label to another live node, the later stamp winning in either order', () => {
    const [p, t] = freshPair();
    const toHall = p(T + 60_000, { op: 'label.point', token: 'purifier', nodeId: HALL });
    const toSink = t(T + 120_000, { op: 'label.point', token: 'purifier', nodeId: SINK });
    const a = run(seeded, toHall, toSink);
    expect(a).toEqual(run(seeded, toSink, toHall));
    expect(a.labels.purifier?.value.nodeId).toBe(SINK);
  });

  it('refuses re-pointing a label that does not exist', () => {
    const op = phone(T + 1000, { op: 'label.point', token: 'nope', nodeId: HALL });
    expect(refusal(seeded, op)).toBe('op.targetNotFound');
  });

  it('refuses a label that reuses a stored token for another node', () => {
    expect(refusal(seeded, label('purifier', HALL))).toBe('op.idTaken');
  });
});

describe('the breadcrumb walks up to the home (R-TREE-3)', () => {
  const [BEDROOM, CLOSET, NIGHTSTAND, WATER_FILTER, STAGE_2, CARTRIDGE] = [
    0x10, 0x11, 0x12, 0x13, 0x14, 0x15,
  ].map(id);
  const deep = run(
    emptyHome(HOME),
    node(BEDROOM, 'room', HOME, 'Bedroom'),
    node(CLOSET, 'place', BEDROOM, 'Closet'),
    node(NIGHTSTAND, 'place', CLOSET, 'Nightstand'),
    node(WATER_FILTER, 'device', NIGHTSTAND, 'Water filter'),
    node(STAGE_2, 'part', WATER_FILTER, 'Stage 2'),
    node(CARTRIDGE, 'consumable', STAGE_2, 'Cartridge', { interval: { value: 90, unit: 'days' } }),
  );
  const names = (path: string[] | null) =>
    path?.map((level) => (level === HOME ? 'Home' : (deep.nodes[level]?.value.name ?? '?')));

  it('derives the whole path from the deepest node, home first', () => {
    expect(formatItemPath(names(breadcrumb(deep, CARTRIDGE)) ?? [])).toBe(
      'Home › Bedroom › Closet › Nightstand › Water filter › Stage 2 › Cartridge',
    );
  });

  it('gives the home alone for the home', () => {
    expect(breadcrumb(deep, HOME)).toEqual([HOME]);
  });

  it('gives nothing for an unknown or deleted node', () => {
    const gone = run(deep, phone(T + 1000, { op: 'node.delete', nodeId: NIGHTSTAND }));
    expect(breadcrumb(deep, id(0xff))).toBeNull();
    expect(breadcrumb(gone, CARTRIDGE)).toBeNull();
  });
});

describe('a place, device or part with one child opens the child, a room never (R-TREE-4)', () => {
  const [BEDROOM, CLOSET, SHELF, DRAWER] = [0x20, 0x21, 0x22, 0x23].map(id);
  const home = run(
    emptyHome(HOME),
    node(BEDROOM, 'room', HOME, 'Bedroom'),
    node(CLOSET, 'place', BEDROOM, 'Closet'),
    node(SHELF, 'place', CLOSET, 'Shelf'),
    node(DRAWER, 'place', CLOSET, 'Drawer'),
  );

  const item = (nodeId: string, parentId: string, name: string) =>
    node(nodeId, 'consumable', parentId, name, { interval: { value: 30, unit: 'days' } });

  it('opens a room itself, with one place in it or one item', () => {
    expect(drillDown(home, BEDROOM)).toEqual({ levelId: BEDROOM, skipped: [] });
    const bulb = run(
      emptyHome(HOME),
      node(BEDROOM, 'room', HOME, 'Bedroom'),
      item(id(0x25), BEDROOM, 'Bulb'),
    );
    expect(drillDown(bulb, BEDROOM)).toEqual({ levelId: BEDROOM, skipped: [] });
  });

  it('stays on a home with one room', () => {
    expect(drillDown(home, HOME)).toEqual({ levelId: HOME, skipped: [] });
  });

  it('goes through a place, a device and a part down to a lone item, naming them in order', () => {
    const [HUMIDIFIER, FILTER, CARTRIDGE] = [0x26, 0x27, 0x28].map(id);
    const deep = run(
      emptyHome(HOME),
      node(BEDROOM, 'room', HOME, 'Bedroom'),
      node(CLOSET, 'place', BEDROOM, 'Closet'),
      node(HUMIDIFIER, 'device', CLOSET, 'Humidifier'),
      node(FILTER, 'part', HUMIDIFIER, 'Filter'),
      item(CARTRIDGE, FILTER, 'Cartridge'),
    );
    const skipped = [CLOSET, HUMIDIFIER, FILTER];
    expect(drillDown(deep, CLOSET)).toEqual({ levelId: CARTRIDGE, skipped });
    expect(breadcrumb(deep, CARTRIDGE)).toEqual([HOME, BEDROOM, ...skipped, CARTRIDGE]);
  });

  it('stays on a level with several children', () => {
    expect(drillDown(home, CLOSET)).toEqual({ levelId: CLOSET, skipped: [] });
  });

  it('opens a lone consumable and never goes past it', () => {
    expect(drillDown(seeded, STAGE)).toEqual({ levelId: STAGE, skipped: [] });
    const lone = run(seeded, item(id(0x24), STAGE, 'Membrane'));
    expect(drillDown(lone, STAGE)).toEqual({ levelId: id(0x24), skipped: [STAGE] });
    expect(drillDown(lone, id(0x24))).toEqual({ levelId: id(0x24), skipped: [] });
  });

  it('gives nothing for an unknown or deleted node', () => {
    const gone = run(home, phone(T + 1000, { op: 'node.delete', nodeId: CLOSET }));
    expect(drillDown(home, id(0xff))).toBeNull();
    expect(drillDown(gone, CLOSET)).toBeNull();
  });
});
