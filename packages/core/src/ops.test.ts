import { describe, expect, it, vi } from 'vitest';

import { isTooFarAhead, send, startClock, type Clock, type Stamp } from './hlc';
import { OpSchema, apply, emptyHome, parseOp, restamp, type HomeState, type Op } from './ops';
import { children, moveToIndex } from './tree';

const HOME = '0193e1a2-0000-7000-8000-000000000000';
const KITCHEN = '0193e1a2-0000-7000-8000-000000000001';
const SINK = '0193e1a2-0000-7000-8000-000000000002';
const FILTER = '0193e1a2-0000-7000-8000-000000000003';
const HALL = '0193e1a2-0000-7000-8000-000000000004';
const LOG_A = '0193e1a2-0000-7000-8000-00000000000a';
const LOG_B = '0193e1a2-0000-7000-8000-00000000000b';
const HARD_WATER = '0193e1a2-0000-7000-8000-00000000000c';
const GUESTS = '0193e1a2-0000-7000-8000-00000000000d';
const T = Date.parse('2026-12-16T10:00:00.000Z');

let opCount = 0;
const opId = () => `0193e1a2-0000-7000-9000-${String(++opCount).padStart(12, '0')}`;

/** One device: each op it writes takes the next stamp of its own clock. */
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

function run(state: HomeState, ...ops: Op[]): HomeState {
  return ops.reduce((s, op) => {
    const result = apply(s, op);
    if (!result.ok) throw new Error(`refused: ${result.error}`);
    return result.state;
  }, state);
}

const filter = {
  id: FILTER,
  kind: 'consumable',
  parentId: SINK,
  name: 'Water filter cartridge',
  interval: { value: 180, unit: 'days' },
};

const hardWater = { id: HARD_WATER, name: 'Hard water', factor: 0.7, scope: 'home' };

/** A kitchen with a hall, a sink in the kitchen, a filter under it, a replacement, a coefficient. */
const seeded = run(
  emptyHome(HOME),
  phone(T, {
    op: 'node.create',
    node: { id: KITCHEN, kind: 'room', parentId: HOME, name: 'Kitchen' },
  }),
  phone(T, { op: 'node.create', node: { id: HALL, kind: 'room', parentId: HOME, name: 'Hall' } }),
  phone(T, {
    op: 'node.create',
    node: { id: SINK, kind: 'place', parentId: KITCHEN, name: 'Sink' },
  }),
  phone(T, { op: 'node.create', node: filter }),
  phone(T, {
    op: 'replacement.log',
    replacement: {
      id: LOG_A,
      consumableId: FILTER,
      date: '2026-06-01',
      product: { brand: 'Brita' },
    },
  }),
  phone(T, {
    op: 'label.create',
    label: { token: 'sink', nodeId: SINK, printedOn: '2026-06-01' },
  }),
  phone(T, { op: 'coefficient.create', coefficient: hardWater }),
);

describe('apply: a replay changes nothing (R-NFR-2)', () => {
  const later = T + 60_000;
  const ops: [string, Op][] = [
    [
      'node.create',
      phone(later, {
        op: 'node.create',
        node: {
          id: '0193e1a2-0000-7000-8000-0000000000ff',
          kind: 'device',
          parentId: SINK,
          name: 'Tap',
        },
      }),
    ],
    [
      'node.update',
      phone(later, { op: 'node.update', nodeId: FILTER, fields: { brand: 'Brita' } }),
    ],
    ['node.move', phone(later, { op: 'node.move', nodeId: SINK, parentId: HALL })],
    ['node.delete', phone(later, { op: 'node.delete', nodeId: SINK })],
    ['node.restore', phone(later, { op: 'node.restore', nodeId: SINK })],
    [
      'replacement.log',
      phone(later, {
        op: 'replacement.log',
        replacement: { id: LOG_B, consumableId: FILTER, date: '2026-12-16', product: {} },
      }),
    ],
    [
      'replacement.edit',
      phone(later, {
        op: 'replacement.edit',
        replacementId: LOG_A,
        fields: { note: 'hard water' },
      }),
    ],
    ['replacement.delete', phone(later, { op: 'replacement.delete', replacementId: LOG_A })],
    ['replacement.restore', phone(later, { op: 'replacement.restore', replacementId: LOG_A })],
    [
      'label.create',
      phone(later, {
        op: 'label.create',
        label: { token: 'filter', nodeId: FILTER, printedOn: '2026-12-16' },
      }),
    ],
    ['label.point', phone(later, { op: 'label.point', token: 'sink', nodeId: HALL })],
    [
      'coefficient.create',
      phone(later, {
        op: 'coefficient.create',
        coefficient: { id: GUESTS, name: 'Guests', factor: 0.9, scope: 'item' },
      }),
    ],
    [
      'coefficient.update',
      phone(later, {
        op: 'coefficient.update',
        coefficientId: HARD_WATER,
        fields: { factor: 0.6 },
      }),
    ],
    ['coefficient.delete', phone(later, { op: 'coefficient.delete', coefficientId: HARD_WATER })],
    ['coefficient.restore', phone(later, { op: 'coefficient.restore', coefficientId: HARD_WATER })],
  ];

  it.each(ops)('%s applied twice equals applied once', (_, op) => {
    const once = run(seeded, op);
    expect(once).not.toEqual(seeded);
    expect(run(once, op)).toEqual(once);
  });
});

describe('apply: per-field last write wins (R-NFR-3)', () => {
  it('keeps edits to different fields of one node in either order', () => {
    const name = phone(T + 1000, {
      op: 'node.update',
      nodeId: FILTER,
      fields: { name: 'Cartridge' },
    });
    const brand = tablet(T + 2000, {
      op: 'node.update',
      nodeId: FILTER,
      fields: { brand: 'Brita' },
    });
    for (const state of [run(seeded, name, brand), run(seeded, brand, name)]) {
      expect(state.nodes[FILTER]?.value).toMatchObject({ name: 'Cartridge', brand: 'Brita' });
    }
    expect(run(seeded, name, brand)).toEqual(run(seeded, brand, name));
  });

  it('keeps the later stamp of two edits to one field in either arrival order', () => {
    const early = tablet(T + 1000, {
      op: 'node.update',
      nodeId: FILTER,
      fields: { name: 'Early' },
    });
    const late = phone(T + 2000, { op: 'node.update', nodeId: FILTER, fields: { name: 'Late' } });
    expect(run(seeded, early, late).nodes[FILTER]?.value.name).toBe('Late');
    expect(run(seeded, late, early).nodes[FILTER]?.value.name).toBe('Late');
  });

  it('clears an optional field with null', () => {
    const set = phone(T + 1000, { op: 'node.update', nodeId: FILTER, fields: { brand: 'Brita' } });
    const clear = phone(T + 2000, { op: 'node.update', nodeId: FILTER, fields: { brand: null } });
    expect(run(seeded, set, clear).nodes[FILTER]?.value).not.toHaveProperty('brand');
  });

  it('keeps a node deleted when another device edits it, in either order', () => {
    const del = phone(T + 1000, { op: 'node.delete', nodeId: FILTER });
    const edit = tablet(T + 2000, {
      op: 'node.update',
      nodeId: FILTER,
      fields: { name: 'Edited' },
    });
    const a = run(seeded, del, edit);
    expect(a).toEqual(run(seeded, edit, del));
    expect(a.nodes[FILTER]).toMatchObject({ deleted: true, value: { name: 'Edited' } });
  });

  it('moves parent and sort key as one, so a move that loses writes neither', () => {
    const early = tablet(T + 1000, {
      op: 'node.move',
      nodeId: SINK,
      parentId: KITCHEN,
      sortKey: 'a0',
    });
    const late = phone(T + 2000, { op: 'node.move', nodeId: SINK, parentId: HALL });
    const a = run(seeded, late, early);
    expect(a).toEqual(run(seeded, early, late));
    expect(a.nodes[SINK]?.value).toMatchObject({ parentId: HALL });
    expect(a.nodes[SINK]?.value).not.toHaveProperty('sortKey');
  });

  it('keeps the moved parent and its sort key against a later reorder from the old parent', () => {
    const move = phone(T + 1000, {
      op: 'node.move',
      nodeId: SINK,
      parentId: HALL,
      sortKey: 'h1',
    });
    const reorder = tablet(T + 2000, {
      op: 'node.update',
      nodeId: SINK,
      fields: { sortKey: 'k5' },
    });
    expect(apply(run(seeded, move), reorder)).toEqual({ ok: false, error: 'op.fieldNotWritable' });
  });

  it('reorders by a move to the same parent', () => {
    const reorder = phone(T + 1000, {
      op: 'node.move',
      nodeId: KITCHEN,
      parentId: HOME,
      sortKey: 'b0',
    });
    expect(run(seeded, reorder).nodes[KITCHEN]?.value).toMatchObject({
      parentId: HOME,
      sortKey: 'b0',
    });
  });

  it('treats an older move as a no-op even when its parent is gone since', () => {
    const toHall = phone(T + 1000, { op: 'node.move', nodeId: SINK, parentId: HALL });
    const back = phone(T + 2000, { op: 'node.move', nodeId: SINK, parentId: KITCHEN });
    const later = run(seeded, toHall, back, phone(T + 3000, { op: 'node.delete', nodeId: HALL }));
    expect(apply(later, toHall)).toEqual({ ok: true, state: later });
  });

  it('takes a home id in any case', () => {
    const room = phone(T, {
      op: 'node.create',
      node: { id: KITCHEN, kind: 'room', parentId: HOME, name: 'Kitchen' },
    });
    expect(apply(emptyHome(HOME.toUpperCase()), room).ok).toBe(true);
  });
});

describe.each([
  ['node', { nodeId: FILTER }, 'node.update', { name: 'Edited' }],
  ['replacement', { replacementId: LOG_A }, 'replacement.edit', { note: 'Edited' }],
  ['coefficient', { coefficientId: HARD_WATER }, 'coefficient.update', { name: 'Edited' }],
])('apply: a deleted %s comes back by a restore alone (R-NFR-3)', (kind, target, edit, fields) => {
  const isDeleted = (state: HomeState) =>
    ({
      node: state.nodes[FILTER],
      replacement: state.replacements[LOG_A],
      coefficient: state.coefficients[HARD_WATER],
    })[kind]?.deleted;
  // The fixtures above moved the shared clocks on, and here it matters whose op is later.
  const freshPair = () => [device('00000000000000C3'), device('00000000000000D4')] as const;

  it('stays deleted when another field is edited later', () => {
    const [p, t] = freshPair();
    const del = p(T + 1000, { op: `${kind}.delete`, ...target });
    const later = t(T + 2000, { op: edit, ...target, fields });
    expect(isDeleted(run(seeded, del, later))).toBe(true);
    expect(isDeleted(run(seeded, later, del))).toBe(true);
  });

  it.each([
    ['restore', 'delete', false],
    ['delete', 'restore', true],
  ])('ends as the later %s says, whichever device is heard first', (later, earlier, deleted) => {
    const [p, t] = freshPair();
    const first = p(T + 1000, { op: `${kind}.${earlier}`, ...target });
    const second = t(T + 2000, { op: `${kind}.${later}`, ...target });
    const state = run(seeded, first, second);
    expect(isDeleted(state)).toBe(deleted);
    expect(run(seeded, second, first)).toEqual(state);
  });
});

describe('apply: a delete says whether the prices leave the spending (R-REPL-2)', () => {
  const answers = [true, false, undefined];
  const pairs = answers.flatMap((a) => answers.filter((b) => b !== a).map((b) => [a, b] as const));

  it.each(pairs)('ends as the later of two answers, %s then %s, in either order', (a, b) => {
    const p = device('00000000000000C3');
    const t = device('00000000000000D4');
    const del = (removedFromSpending?: boolean) => ({
      op: 'node.delete',
      nodeId: FILTER,
      ...(removedFromSpending !== undefined && { removedFromSpending }),
    });
    const first = p(T + 1000, del(a));
    const second = t(T + 2000, del(b));
    const state = run(seeded, first, second);
    expect(state.nodes[FILTER]?.deleted).toBe(true);
    expect(state.nodes[FILTER]?.value.removedFromSpending ?? false).toBe(b ?? false);
    expect(run(seeded, second, first)).toEqual(state);
    expect(run(state, first, second)).toEqual(state);
  });

  it('is not something an update can write', () => {
    for (const nodeId of [FILTER, KITCHEN]) {
      const fields = { removedFromSpending: true };
      const update = phone(T + 1000, { op: 'node.update', nodeId, fields });
      expect(apply(seeded, update)).toEqual({ ok: false, error: 'op.fieldNotWritable' });
    }
  });
});

describe('apply: coefficients (R-ITEM-4)', () => {
  const stored = (state: HomeState) => state.coefficients[HARD_WATER];

  it('are created, edited and deleted by op', () => {
    expect(stored(seeded)).toMatchObject({ value: hardWater, deleted: false });
    const fields = { name: 'Very hard water', factor: 0.5, scope: 'item' };
    const edited = run(
      seeded,
      phone(T + 1000, { op: 'coefficient.update', coefficientId: HARD_WATER, fields }),
    );
    expect(stored(edited)).toMatchObject({ value: { id: HARD_WATER, ...fields }, deleted: false });
    const gone = run(
      edited,
      phone(T + 2000, { op: 'coefficient.delete', coefficientId: HARD_WATER }),
    );
    expect(stored(gone)).toMatchObject({ value: { id: HARD_WATER, ...fields }, deleted: true });
  });

  it('merge edits from two devices per field, in either order', () => {
    const [p, t] = [device('00000000000000C3'), device('00000000000000D4')];
    const edit = (fields: object) => ({
      op: 'coefficient.update',
      coefficientId: HARD_WATER,
      fields,
    });
    const first = p(T + 1000, edit({ name: 'Well water', factor: 0.6 }));
    const second = t(T + 2000, edit({ factor: 0.5 }));
    const merged = run(seeded, first, second);
    expect(stored(merged)?.value).toEqual({ ...hardWater, name: 'Well water', factor: 0.5 });
    expect(run(seeded, second, first)).toEqual(merged);
  });

  it('may be named by an item before they exist, or without ever existing', () => {
    const coefficientIds = [GUESTS];
    const named = apply(
      seeded,
      phone(T + 1000, { op: 'node.update', nodeId: FILTER, fields: { coefficientIds } }),
    );
    expect(named).toMatchObject({
      ok: true,
      state: { nodes: { [FILTER]: { value: { coefficientIds } } } },
    });
  });

  it.each<[string, Record<string, unknown>, string]>([
    [
      'an edit of one that does not exist',
      { op: 'coefficient.update', coefficientId: GUESTS, fields: { factor: 0.5 } },
      'op.targetNotFound',
    ],
    [
      'a delete of one that does not exist',
      { op: 'coefficient.delete', coefficientId: GUESTS },
      'op.targetNotFound',
    ],
    [
      'a restore of one that does not exist',
      { op: 'coefficient.restore', coefficientId: GUESTS },
      'op.targetNotFound',
    ],
    [
      'an edit of the id',
      { op: 'coefficient.update', coefficientId: HARD_WATER, fields: { id: GUESTS } },
      'op.fieldNotWritable',
    ],
    [
      'a factor of zero',
      { op: 'coefficient.update', coefficientId: HARD_WATER, fields: { factor: 0 } },
      'op.invalidEntity',
    ],
    [
      'a create that reuses a stored id',
      { op: 'coefficient.create', coefficient: { ...hardWater, name: 'Guests' } },
      'op.idTaken',
    ],
  ])('refuse %s', (_, body, error) => {
    expect(apply(seeded, phone(T + 1000, body))).toEqual({ ok: false, error });
  });
});

describe('apply: replacements merge as a set (R-NFR-3)', () => {
  it('keeps two logs written offline on two devices, once each, in either order', () => {
    const fromPhone = phone(T + 1000, {
      op: 'replacement.log',
      replacement: { id: LOG_B, consumableId: FILTER, date: '2026-12-10', product: {} },
    });
    const fromTablet = tablet(T + 1000, {
      op: 'replacement.log',
      replacement: {
        id: '0193e1a2-0000-7000-8000-00000000000c',
        consumableId: FILTER,
        date: '2026-12-11',
        product: {},
      },
    });
    const a = run(seeded, fromPhone, fromTablet, fromPhone);
    const b = run(seeded, fromTablet, fromPhone, fromTablet);
    expect(a).toEqual(b);
    expect(Object.keys(a.replacements).sort()).toEqual([
      LOG_A,
      LOG_B,
      '0193e1a2-0000-7000-8000-00000000000c',
    ]);
  });
});

describe('apply: refusals carry keys', () => {
  const refused = (op: Op) => {
    const result = apply(seeded, op);
    return result.ok ? null : result.error;
  };

  it('refuses a room under a room with the nesting key', () => {
    const op = phone(T + 1000, {
      op: 'node.create',
      node: {
        id: '0193e1a2-0000-7000-8000-0000000000ee',
        kind: 'room',
        parentId: KITCHEN,
        name: 'Pantry',
      },
    });
    expect(refused(op)).toBe('nesting.roomOnlyUnderHome');
  });

  it('refuses moving a consumable straight under the home with the nesting key', () => {
    expect(refused(phone(T + 1000, { op: 'node.move', nodeId: FILTER, parentId: HOME }))).toBe(
      'nesting.itemNeedsRoom',
    );
  });

  it('refuses a parent that does not exist', () => {
    const missing = '0193e1a2-0000-7000-8000-0000000000dc';
    const move = phone(T + 1000, { op: 'node.move', nodeId: SINK, parentId: missing });
    expect(refused(move)).toBe('op.parentNotFound');
  });

  it.each([
    ['node.delete', 'nodeId'],
    ['node.restore', 'nodeId'],
    ['replacement.restore', 'replacementId'],
  ])('refuses a %s of a record that does not exist', (op, key) => {
    const missing = { op, [key]: '0193e1a2-0000-7000-8000-0000000000dd' };
    expect(refused(phone(T + 1000, missing))).toBe('op.targetNotFound');
  });

  it('refuses a replacement logged against a node that is not a consumable', () => {
    const op = phone(T + 1000, {
      op: 'replacement.log',
      replacement: { id: LOG_B, consumableId: SINK, date: '2026-12-16', product: {} },
    });
    expect(refused(op)).toBe('op.targetNotFound');
  });

  it.each([
    ['a consumable field on a place', SINK, { interval: { value: 30, unit: 'days' } }],
    ['the kind', FILTER, { kind: 'part' }],
    ['the parent, which only a move writes', FILTER, { parentId: HALL }],
  ])('refuses an update that writes %s', (_, nodeId, fields) => {
    expect(refused(phone(T + 1000, { op: 'node.update', nodeId, fields }))).toBe(
      'op.fieldNotWritable',
    );
  });

  it('refuses an update that breaks an entity rule with its key', () => {
    const op = phone(T + 1000, {
      op: 'node.update',
      nodeId: FILTER,
      fields: { interval: { value: 100, unit: 'litres' } },
    });
    expect(refused(op)).toBe('interval.unitNotSupported');
  });

  it('refuses clearing a required field', () => {
    expect(
      refused(phone(T + 1000, { op: 'node.update', nodeId: FILTER, fields: { name: null } })),
    ).toBe('op.invalidEntity');
  });

  it('refuses a create that reuses a stored id for another node', () => {
    const op = phone(T + 1000, {
      op: 'node.create',
      node: { id: SINK, kind: 'room', parentId: HOME, name: 'Sink' },
    });
    expect(refused(op)).toBe('op.idTaken');
  });

  it('refuses a node that takes the home id', () => {
    const op = phone(T + 1000, {
      op: 'node.create',
      node: { id: HOME, kind: 'place', parentId: KITCHEN, name: 'Shelf' },
    });
    expect(refused(op)).toBe('op.idTaken');
  });

  it('refuses a log that reuses a stored id for another entry', () => {
    const op = phone(T + 1000, {
      op: 'replacement.log',
      replacement: { id: LOG_A, consumableId: FILTER, date: '2026-12-16', product: {} },
    });
    expect(refused(op)).toBe('op.idTaken');
  });

  it('leaves the state untouched when it refuses', () => {
    const before = JSON.parse(JSON.stringify(seeded)) as unknown;
    apply(seeded, phone(T + 1000, { op: 'node.move', nodeId: FILTER, parentId: HOME }));
    expect(seeded).toEqual(before);
  });
});

// T begins 17.12 at UTC+14, the first place a day comes to; at UTC-12 it is still 15.12.
describe('apply: a replacement dated on a day that has not come', () => {
  const logOn = (date: string, at = T) =>
    phone(at, {
      op: 'replacement.log',
      replacement: { id: LOG_B, consumableId: FILTER, date, product: {} },
    });
  const editTo = (fields: Record<string, unknown>, at = T + 1000, write = phone) =>
    write(at, { op: 'replacement.edit', replacementId: LOG_A, fields });
  const refusal = { ok: false, error: 'date.inFuture' };

  it('is refused, logged or edited so (R-REPL-1, R-REPL-3)', () => {
    for (const date of ['2026-12-18', '2027-12-16']) {
      expect(apply(seeded, logOn(date))).toEqual(refusal);
      expect(apply(seeded, editTo({ date }))).toEqual(refusal);
    }
    const aMomentEarlier = editTo({ date: '2026-12-17' }, T - 1, device('00000000000000C3'));
    expect(apply(seeded, aMomentEarlier)).toEqual(refusal);
  });

  it.each([
    ["is today's at UTC+14", '2026-12-17'],
    ["is today's at UTC-12", '2026-12-15'],
    ['is earlier', '2020-02-29'],
  ])('is not a date that %s (R-REPL-5)', (_, date) => {
    expect(run(seeded, logOn(date)).replacements[LOG_B]?.value.date).toBe(date);
    expect(run(seeded, editTo({ date })).replacements[LOG_A]?.value.date).toBe(date);
  });

  it('keeps its other fields open to edits when it is already stored', () => {
    const entry = seeded.replacements[LOG_A]!;
    const value = { ...entry.value, date: '2027-12-16' };
    const stored = { ...seeded, replacements: { [LOG_A]: { ...entry, value } } };
    const noted = run(stored, editTo({ note: 'hard water' }));
    expect(noted.replacements[LOG_A]?.value).toEqual({ ...value, note: 'hard water' });
    const corrected = run(stored, editTo({ date: '2026-12-16' }));
    expect(corrected.replacements[LOG_A]?.value.date).toBe('2026-12-16');
  });

  it('is refused whether or not a later edit came first', () => {
    const early = editTo({ date: '2027-12-16', note: 'early' }, T + 1000, tablet);
    const late = editTo({ date: '2026-12-10' }, T + 2000);
    expect(apply(seeded, early)).toEqual(refusal);
    expect(apply(run(seeded, late), early)).toEqual(refusal);
  });

  it.each(['2027-13-45', null, 20271216])('is not %s, which is no date', (date) => {
    expect(apply(seeded, editTo({ date }))).toEqual({ ok: false, error: 'op.invalidEntity' });
  });
});

// The server's clock reads T throughout; `isTooFarAhead` at T is its refusal.
describe('restamp: a device whose clock ran fast', () => {
  const PHONE = '00000000000000A1';
  const TABLET = '00000000000000B2';
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const refused = (ops: { stamp: Stamp }[]) => ops.map(({ stamp }) => isTooFarAhead(stamp, T));

  /** Three ops in the queue's order, their ids in another, and the clock that wrote them. */
  function write(from: Clock, now: number) {
    let clock = from;
    const ops = ['c', 'a', 'b'].map((id) => {
      const sent = send(clock, now);
      clock = sent.clock;
      return { id, stamp: sent.stamp, op: 'node.delete' as const, nodeId: id };
    });
    return { clock, ops };
  }
  const stampsOf = (ops: { stamp: Stamp }[]) => ops.map(({ stamp }) => stamp);
  const contentOf = (ops: { stamp: Stamp }[]) => ops.map(({ stamp: _, ...rest }) => rest);

  it('is heard again once its time is corrected, and so is what it writes next', () => {
    const fast = write(startClock(PHONE), T + HOUR);
    expect(refused(fast.ops)).toEqual([true, true, true]);

    const again = restamp(fast.clock, null, fast.ops, T, '2026-12-16');
    expect(refused(again.ops)).toEqual([false, false, false]);
    const { stamp } = send(again.clock, T);
    expect(isTooFarAhead(stamp, T)).toBe(false);
    expect(stamp > again.ops[2].stamp).toBe(true);
  });

  it('keeps the order of a queue only the end of which was refused', () => {
    const near = write(startClock(PHONE), T + 4 * MINUTE);
    const ops = [...near.ops, ...write(near.clock, T + HOUR).ops];
    const again = restamp(near.clock, null, ops, T, '2026-12-16');
    const stamps = stampsOf(again.ops);
    expect([...stamps].sort()).toEqual(stamps);
    expect(stamps.every((stamp) => stamp.endsWith(PHONE))).toBe(true);
  });

  it('keeps the order and the ids of its ops, and repeats no stamp the server has stored', () => {
    const stored = write(startClock(PHONE), T + 4 * MINUTE);
    expect(refused(stored.ops)).toEqual([false, false, false]);
    const fast = write(stored.clock, T + HOUR);

    // The very millisecond the stored stamps took.
    const again = restamp(fast.clock, stored.ops[2].stamp, fast.ops, T + 4 * MINUTE, '2026-12-16');
    expect(contentOf(again.ops)).toEqual(contentOf(fast.ops));
    const stamps = [...stampsOf(stored.ops), ...stampsOf(again.ops)];
    expect([...stamps].sort()).toEqual(stamps);
    expect(new Set(stamps).size).toBe(stamps.length);
  });

  it('writes after the latest stamp it has seen from another device', () => {
    const seen = send(startClock(TABLET), T + 4 * MINUTE).stamp;
    const fast = write(startClock(PHONE), T + HOUR);
    const again = restamp(fast.clock, seen, fast.ops, T, '2026-12-16');
    expect(again.ops.every(({ stamp }) => stamp > seen)).toBe(true);
    expect(refused(again.ops)).toEqual([false, false, false]);
  });

  it('is refused again while its clock is still fast, and loses no op', () => {
    const fast = write(startClock(PHONE), T + HOUR);
    const still = restamp(fast.clock, null, fast.ops, T + HOUR, '2026-12-16');
    expect(refused(still.ops)).toEqual([true, true, true]);
    expect(contentOf(still.ops)).toEqual(contentOf(fast.ops));

    const again = restamp(still.clock, null, still.ops, T, '2026-12-16');
    expect(refused(again.ops)).toEqual([false, false, false]);
    expect(contentOf(again.ops)).toEqual(contentOf(fast.ops));
  });

  it('keeps every reorder made among what the fast clock placed, and what is added next is last', () => {
    const room = (n: number) => `0193e1a2-0000-7000-8000-0000000000e${n}`;
    const create = (n: number) => ({
      op: 'node.create',
      node: { id: room(n), kind: 'room', parentId: HOME, name: `Room ${n}` },
    });
    const order = (state: HomeState) => children(state, HOME).map(({ id }) => id);
    const server = [1, 2].map((n) => phone(T, create(n)));
    const stored = run(emptyHome(HOME), ...server);

    for (const from of [0, 1, 2, 3, 4])
      for (const to of [0, 1, 2, 3]) {
        let clock = startClock(TABLET);
        let state = stored;
        const waiting: Op[] = [];
        const write = (body: object | null) => {
          if (!body) return;
          const sent = send(clock, T + HOUR);
          clock = sent.clock;
          waiting.push(OpSchema.parse({ id: opId(), stamp: sent.stamp, ...body }));
          state = run(state, waiting.at(-1)!);
        };
        [3, 4, 5].forEach((n) => write(create(n)));
        write(moveToIndex(state, order(state)[from], to));
        // Into the same gap, and then beside a key made there.
        write(moveToIndex(state, order(state)[4], to));
        write(moveToIndex(state, order(state)[4], to + 1));

        const seen = server[1].stamp;
        const still = restamp(clock, seen, waiting, T + HOUR, '2026-12-16');
        const again = restamp(still.clock, seen, still.ops, T, '2026-12-16');
        const recovered = run(stored, ...again.ops);
        expect(order(recovered)).toEqual(order(state));
        const next = OpSchema.parse({
          id: opId(),
          stamp: send(again.clock, T + MINUTE).stamp,
          ...create(6),
        });
        expect(order(run(recovered, next)).at(-1)).toBe(room(6));
      }
  });

  it('keeps a reorder beside the thing it follows, whatever other devices stored meanwhile', () => {
    const room = (n: number) => `0193e1a2-0000-7000-8000-0000000000e${n}`;
    const create = (n: number) => ({
      op: 'node.create',
      node: { id: room(n), kind: 'room', parentId: HOME, name: `Room ${n}` },
    });
    const order = (state: HomeState) => children(state, HOME).map(({ id }) => id);
    const other = device(TABLET);
    let clock = startClock(PHONE);
    let stored = run(emptyHome(HOME), other(T, create(1)));
    let state = stored;
    const waiting: Op[] = [];
    const write = (now: number, body: object | null) => {
      const sent = send(clock, now);
      clock = sent.clock;
      waiting.push(OpSchema.parse({ id: opId(), stamp: sent.stamp, ...body }));
      state = run(state, waiting.at(-1)!);
    };
    [2, 3, 4].forEach((n) => write(T + HOUR, create(n)));
    write(T + HOUR, moveToIndex(state, room(4), 2));
    expect(order(state)).toEqual([1, 2, 4, 3].map(room));

    // Two hours on, later than the refused stamps, another device's rooms are stored and heard of.
    const heard = [7, 8].map((n) => other(T + 2 * HOUR, create(n)));
    stored = run(stored, ...heard);
    const late = restamp(clock, heard[1].stamp, waiting, T + 2 * HOUR, '2026-12-16');
    expect(order(run(stored, ...late.ops))).toEqual([1, 7, 8, 2, 4, 3].map(room));

    state = run(state, ...heard);
    write(T + 3 * HOUR, moveToIndex(state, room(3), 4));
    expect(order(state)).toEqual([1, 2, 4, 7, 3, 8].map(room));
    const last = restamp(clock, heard[1].stamp, waiting, T + 2 * HOUR, '2026-12-16');
    expect(order(run(stored, ...last.ops))).toEqual([1, 7, 3, 8, 2, 4].map(room));
  });

  it('has the dates it wrote that have not come set to the corrected today', () => {
    const fast = device(PHONE);
    const aYearFast = (body: object) => fast(T + 365 * 86_400_000, { ...body });
    const logs = (dates: string[]) =>
      dates.map((date) => ({
        op: 'replacement.log',
        replacement: { id: LOG_B, consumableId: FILTER, date, product: { brand: 'Brita' } },
      }));
    const edits = (all: object[]) =>
      all.map((fields) => ({ op: 'replacement.edit', replacementId: LOG_A, fields }));
    const note = 'hard water';

    const waiting = [
      ...logs(['2027-12-16', '2026-12-16', '2026-12-15', '2026-11-01']),
      ...edits([{ date: '2027-12-16', note }, { date: '2026-11-01' }, { note }]),
    ].map(aYearFast);
    // The person's own day, west of UTC, where T is already 16.12.
    const { ops } = restamp(startClock(PHONE), null, waiting, T, '2026-12-15');
    expect(ops.map(({ id: _, stamp: __, ...body }) => body)).toEqual([
      ...logs(['2026-12-15', '2026-12-15', '2026-12-15', '2026-11-01']),
      ...edits([{ date: '2026-12-15', note }, { date: '2026-11-01' }, { note }]),
    ]);
  });
});

describe('apply: the home', () => {
  const home = { id: HOME, name: 'Дім', currency: 'UAH' };

  it('is created by an op, and a replay changes nothing', () => {
    const op = phone(T, { op: 'home.create', home });
    const state = run(emptyHome(HOME), op);
    expect(state.home).toMatchObject({ value: home, deleted: false });
    expect(state.home?.stamps.name).toBe(op.stamp);
    expect(apply(state, op)).toEqual({ ok: true, state });
  });

  it('is created once, and only under its own id', () => {
    const state = run(emptyHome(HOME), phone(T, { op: 'home.create', home }));
    const again = phone(T + 1000, { op: 'home.create', home: { ...home, name: 'Other' } });
    expect(apply(state, again)).toEqual({ ok: false, error: 'op.idTaken' });
    const other = phone(T, { op: 'home.create', home: { ...home, id: KITCHEN } });
    expect(apply(emptyHome(HOME), other)).toEqual({ ok: false, error: 'op.targetNotFound' });
  });

  describe('is edited by an op', () => {
    // The shared clocks have moved on, and here it matters whose op is later.
    const freshPair = () => [device('00000000000000C3'), device('00000000000000D4')] as const;
    const [create] = freshPair();
    const created = run(seeded, create(T, { op: 'home.create', home }));
    const edit = (fields: object) => ({ op: 'home.update', fields });

    it('that changes its name, address label and currency, and clears the address label', () => {
      const [p] = freshPair();
      const fields = { name: 'Квартира', addressLabel: 'Львів', currency: 'EUR' };
      const change = p(T + 1000, edit(fields));
      const edited = run(created, change);
      expect(edited.home).toMatchObject({ value: { id: HOME, ...fields }, deleted: false });
      expect(run(edited, change)).toEqual(edited);

      const cleared = run(edited, p(T + 2000, edit({ addressLabel: null })));
      expect(cleared.home?.value).toEqual({ id: HOME, name: 'Квартира', currency: 'EUR' });
    });

    // R-NFR-3.
    it('merged per field, in either order', () => {
      const [p, t] = freshPair();
      const first = p(T + 1000, edit({ name: 'Early', addressLabel: 'Львів' }));
      const second = t(T + 2000, edit({ name: 'Late', currency: 'EUR' }));
      const merged = run(created, first, second);
      expect(merged.home?.value).toEqual({
        id: HOME,
        name: 'Late',
        addressLabel: 'Львів',
        currency: 'EUR',
      });
      expect(run(created, second, first)).toEqual(merged);
    });

    it('that leaves every price in the history as it was', () => {
      const [p] = freshPair();
      const price = { amountMinor: 24900, currency: 'UAH' };
      const priced = run(
        created,
        p(T + 1000, { op: 'replacement.edit', replacementId: LOG_A, fields: { price } }),
      );
      const after = run(priced, p(T + 2000, edit({ currency: 'EUR' })));
      expect(after.home?.value.currency).toBe('EUR');
      expect(after.replacements[LOG_A]?.value.price).toEqual(price);
      expect(after.replacements).toEqual(priced.replacements);
    });

    it.each<[string, HomeState, object, string]>([
      ['its id', created, { id: KITCHEN }, 'op.fieldNotWritable'],
      ['an empty name', created, { name: '' }, 'op.invalidEntity'],
      ['a blank name', created, { name: '  ' }, 'op.invalidEntity'],
      ['a home not created yet', seeded, { name: 'Дім' }, 'op.targetNotFound'],
    ])('that is refused for %s', (_, state, fields, error) => {
      const [p] = freshPair();
      expect(apply(state, p(T + 1000, edit(fields)))).toEqual({ ok: false, error });
    });
  });
});

describe('parseOp', () => {
  const room = (name: string) => ({
    id: opId(),
    stamp: '2026-12-16T10:00:00.000Z-0000-00000000000000A1',
    op: 'node.create',
    node: { id: KITCHEN, kind: 'room', parentId: HOME, name },
  });

  it('gives the op, or the key of what is wrong with it', () => {
    const input = room('Kitchen');
    expect(parseOp(input)).toEqual({ ok: true, op: input });
    expect(parseOp({ ...input, op: 'node.rename' })).toEqual({ ok: false, error: 'op.invalid' });
    const litres = { ...filter, interval: { value: 1, unit: 'litres' } };
    expect(parseOp({ ...input, node: litres })).toEqual({
      ok: false,
      error: 'interval.unitNotSupported',
    });
  });

  // The language is each person's own [Language], so a home has nowhere to keep one.
  it('refuses a home that carries a language as an unknown field', () => {
    const { id, stamp } = room('');
    const home = { id: HOME, name: 'Дім', currency: 'UAH' };
    expect(parseOp({ id, stamp, op: 'home.create', home }).ok).toBe(true);
    const input = { id, stamp, op: 'home.create', home: { ...home, locale: 'uk' } };
    expect(parseOp(input)).toEqual({ ok: false, error: 'op.invalid' });
    expect(OpSchema.safeParse(input).error?.issues).toMatchObject([
      { code: 'unrecognized_keys', keys: ['locale'], path: ['home'] },
    ]);
  });

  // PostgreSQL stores neither, so the phone must not queue what the server can never take.
  it.each([
    ['a NUL', 'a\0b'],
    ['half an emoji', '\ud83d'],
  ])('refuses text that holds %s, however deep', (_, text) => {
    const refusal = { ok: false, error: 'op.unstorableText' };
    expect(parseOp(room(text))).toEqual(refusal);
    const { id, stamp } = room('');
    const fields = { product: { brand: text } };
    const edit = { id, stamp, op: 'replacement.edit', replacementId: LOG_A, fields };
    expect(parseOp(edit)).toEqual(refusal);
    expect(parseOp(room('Кухня 🚰')).ok).toBe(true);
  });

  // One such value would fail every batch it is in, and the phone's queue would stop there.
  it('refuses a date, a size, a token and a depth the database cannot hold', () => {
    const { id, stamp } = room('');
    const errorOf = (body: object) => {
      const parsed = parseOp({ id, stamp, ...body });
      return parsed.ok ? undefined : parsed.error;
    };
    const logOn = (date: string) =>
      errorOf({
        op: 'replacement.log',
        replacement: { id: LOG_A, consumableId: FILTER, date, product: {} },
      });
    expect([logOn('0000-01-01'), logOn('0001-01-01')]).toEqual(['date.yearZero', undefined]);
    const labelled = (token: string) =>
      errorOf({ op: 'label.create', label: { token, nodeId: FILTER, printedOn: '2026-12-16' } });
    expect([labelled('t'.repeat(256)), labelled('t'.repeat(255))]).toEqual([
      'op.invalid',
      undefined,
    ]);
    expect(parseOp(room('a'.repeat(100_000)))).toEqual({ ok: false, error: 'op.tooLarge' });
    let deep: unknown = 1;
    for (let i = 0; i < 20_000; i++) deep = [deep];
    expect(errorOf({ op: 'node.update', nodeId: SINK, fields: { name: deep } })).toBe(
      'op.tooLarge',
    );
  });

  describe('tells a text by its field', () => {
    const LIMIT = 64 * 1024;
    const told = (op: object) =>
      OpSchema.safeParse(op).error?.issues.map(({ message, path }) => [message, path.join('.')]);
    const { id, stamp } = room('');
    const create = (fields: object) => ({
      id,
      stamp,
      op: 'node.create',
      node: { ...filter, ...fields },
    });
    const edit = (fields: object) => ({
      id,
      stamp,
      op: 'replacement.edit',
      replacementId: LOG_A,
      fields,
    });

    it('when it cannot be stored, each field that has one', () => {
      expect(told(create({ name: 'a\0', brand: 'Brita', productName: '\ud83d' }))).toEqual([
        ['op.unstorableText', 'node.name'],
        ['op.unstorableText', 'node.productName'],
      ]);
      expect(told(edit({ product: { brand: 'a\0' }, note: 'b\0' }))).toEqual([
        ['op.unstorableText', 'fields.product.brand'],
        ['op.unstorableText', 'fields.note'],
      ]);
    });

    it('when it is too long, at the limit of the op', () => {
      const room = LIMIT - JSON.stringify(create({ brand: '' })).length;
      expect(told(create({ brand: 'x'.repeat(room) }))).toBeUndefined();
      expect(told(create({ brand: 'x'.repeat(room + 1) }))).toEqual([
        ['op.tooLarge', 'node.brand'],
      ]);
    });

    it('when several are too long together, the one that takes the most', () => {
      const [long, longer] = ['x'.repeat(40_000), 'x'.repeat(40_001)];
      expect(told(create({ brand: long, productName: longer }))).toEqual([
        ['op.tooLarge', 'node.productName'],
      ]);
      // A line break takes two characters of the op.
      expect(told(edit({ note: '\n'.repeat(30_000), product: { brand: long } }))).toEqual([
        ['op.tooLarge', 'fields.note'],
      ]);
    });

    // The server checks every op of a batch before it knows who sent it.
    it('when it is too long, reading each text once however many there are', () => {
      const op = edit({ note: 'x'.repeat(LIMIT), others: Array(1000).fill('') });
      const size = JSON.stringify(op).length;
      const stringify = vi.spyOn(JSON, 'stringify');
      const errors = told(op);
      const read = stringify.mock.results.reduce((sum, { value }) => sum + value.length, 0);
      stringify.mockRestore();
      expect(errors).toEqual([['op.tooLarge', 'fields.note']]);
      expect(read).toBeLessThan(3 * size);
    });
  });

  // Cognito's user ids are shaped like a UUID, but their variant bits are not RFC 9562's.
  it('takes a replacement done by a user Cognito numbered', () => {
    const { id, stamp } = room('');
    const doneBy = 'C0AC59EC-a0b1-7029-5d3e-2f1b7c9d8e10';
    const replacement = {
      id: LOG_A,
      consumableId: FILTER,
      date: '2026-12-16',
      product: {},
      doneBy,
    };
    expect(parseOp({ id, stamp, op: 'replacement.log', replacement })).toMatchObject({
      ok: true,
      op: { replacement: { doneBy: doneBy.toLowerCase() } },
    });
  });
});
