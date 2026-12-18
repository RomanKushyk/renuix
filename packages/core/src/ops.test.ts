import { describe, expect, it } from 'vitest';

import { send, startClock, type Clock } from './hlc';
import { OpSchema, apply, emptyHome, parseOp, type HomeState, type Op } from './ops';

const HOME = '0193e1a2-0000-7000-8000-000000000000';
const KITCHEN = '0193e1a2-0000-7000-8000-000000000001';
const SINK = '0193e1a2-0000-7000-8000-000000000002';
const FILTER = '0193e1a2-0000-7000-8000-000000000003';
const HALL = '0193e1a2-0000-7000-8000-000000000004';
const LOG_A = '0193e1a2-0000-7000-8000-00000000000a';
const LOG_B = '0193e1a2-0000-7000-8000-00000000000b';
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

/** A kitchen with a hall, a sink in the kitchen, a filter under the sink, and one replacement. */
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
    [
      'label.create',
      phone(later, {
        op: 'label.create',
        label: { token: 'filter', nodeId: FILTER, printedOn: '2026-12-16' },
      }),
    ],
    ['label.point', phone(later, { op: 'label.point', token: 'sink', nodeId: HALL })],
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

  it('refuses an op on a node that does not exist', () => {
    const op = phone(T + 1000, {
      op: 'node.delete',
      nodeId: '0193e1a2-0000-7000-8000-0000000000dd',
    });
    expect(refused(op)).toBe('op.targetNotFound');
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

describe('apply: the home', () => {
  const home = { id: HOME, name: 'Дім', currency: 'UAH', locale: 'uk' };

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
