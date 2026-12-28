import { PGlite } from '@electric-sql/pglite';
import { OpSchema, restamp, send, startClock, type Clock } from '@renuix/core';
import { drizzle } from 'drizzle-orm/pglite';
import { fileURLToPath } from 'node:url';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiEvent } from './http';
import { applyMigrations, type MigrationDb } from './migrate';
import { createOps, type OpsDb } from './ops';
import * as schema from './schema';
import { createSession, type SessionDb } from './sessions';

const FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));
const NOW = Date.parse('2026-12-18T10:00:00.000Z');
const MINUTE = 60_000;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [OLENA, TARAS] = [id(901), id(902)];
const [HOME, KITCHEN, FILTER, LOG, SHELF, HALL, HARD_WATER] = [1, 2, 3, 4, 5, 6, 9].map(id);

const queries: string[] = [];
const inner = drizzle(new PGlite(), { logger: { logQuery: (q) => void queries.push(q) } });
const db = inner as unknown as OpsDb;
const api = createOps({ db, now: () => NOW });
const cookies: Record<string, string[]> = {};

const request = (event: Partial<ApiEvent> & { routeKey: string }, user?: string, on = api) =>
  on({
    headers: { 'x-csrf': '1', 'renuix-person': user },
    cookies: user ? cookies[user] : [],
    ...event,
  });
const answerOf = (res: { statusCode: number; body?: string }) => [
  res.statusCode,
  JSON.parse(res.body ?? 'null'),
];
const post = async (ops: unknown[], { user = OLENA, homeId = HOME, on = api } = {}) =>
  answerOf(
    await request({ routeKey: 'POST /mutations', body: JSON.stringify({ homeId, ops }) }, user, on),
  );
const read = async (path: string, { user = OLENA, homeId = HOME } = {}) =>
  answerOf(await request({ routeKey: `GET ${path}`, pathParameters: { homeId } }, user));

let clock: Clock;
let opCount = 0;
const op = (body: object, at = NOW) => {
  const next = send(clock, at);
  clock = next.clock;
  return { id: id(1000 + ++opCount), stamp: next.stamp, ...body };
};

const home = { id: HOME, name: 'Дім', addressLabel: 'Київ', currency: 'UAH' };
const kitchen = { id: KITCHEN, kind: 'room', parentId: HOME, name: 'Кухня', sortKey: 'a0' };
const hall = { id: HALL, kind: 'room', parentId: HOME, name: 'Hall' };
const shelf = { id: SHELF, kind: 'place', parentId: KITCHEN, name: 'Shelf' };
const filter = {
  id: FILTER,
  kind: 'consumable',
  parentId: KITCHEN,
  name: 'Filter',
  interval: { value: 180, unit: 'days' },
  brand: 'Ecosoft',
  ean: '4006381333931',
  spareStock: 2,
};
const log = {
  id: LOG,
  consumableId: FILTER,
  date: '2026-12-01',
  product: { brand: 'Ecosoft', ean: '4006381333931' },
  price: { amountMinor: 24900, currency: 'UAH' },
};
const hardWater = { id: HARD_WATER, name: 'Жорстка вода', factor: 0.7, scope: 'home' };
const create = (node: object, at?: number) => op({ op: 'node.create', node }, at);
const setUp = () => [
  op({ op: 'home.create', home }),
  create(kitchen),
  create(filter),
  op({ op: 'replacement.log', replacement: log }),
];
const accepted = (ops: { id: string }[]) => [200, { results: ops.map(({ id }) => ({ id })) }];
const valueOf = (entries: Record<string, { value: unknown }>, key: string) => entries[key]?.value;

const everything = async () => ({
  homes: await inner.select().from(schema.homes),
  members: await inner.select().from(schema.members),
  nodes: await inner.select().from(schema.nodes),
  consumables: await inner.select().from(schema.consumables),
  replacements: await inner.select().from(schema.replacements),
  labels: await inner.select().from(schema.labels),
  coefficients: await inner.select().from(schema.coefficients),
  applied: await inner.select().from(schema.appliedOps),
});

beforeAll(async () => {
  await applyMigrations(inner as unknown as MigrationDb, FOLDER);
  for (const [userId, email] of [
    [OLENA, 'olena@example.com'],
    [TARAS, 'taras@example.com'],
  ]) {
    const user = { userId, email, accessToken: 'token' };
    const session = await createSession(inner as unknown as SessionDb, user, NOW);
    cookies[userId] = [`__Host-Http-session=${session.id}`];
  }
});
beforeEach(async () => {
  clock = startClock('00000000000000A1');
  const { appliedOps, labels, coefficients, replacements, consumables } = schema;
  const { nodes, members, homes } = schema;
  const records = [labels, coefficients, replacements, consumables, nodes];
  for (const table of [appliedOps, ...records, members, homes]) await inner.delete(table);
});

describe('POST /mutations', () => {
  it('creates a home, a room, a consumable and its history, which read back unchanged', async () => {
    const ops = setUp();
    expect(await post(ops)).toEqual(accepted(ops));

    expect((await everything()).members).toEqual([{ userId: OLENA, homeId: HOME, role: 'owner' }]);
    const [, { homes }] = await read('/homes');
    expect(homes).toEqual({
      [HOME]: {
        value: home,
        deleted: false,
        stamps: Object.fromEntries([...Object.keys(home), 'deleted'].map((k) => [k, ops[0].stamp])),
      },
    });
    const [, { nodes }] = await read('/homes/{homeId}/nodes');
    expect(Object.keys(nodes)).toHaveLength(2);
    expect(valueOf(nodes, KITCHEN)).toEqual(kitchen);
    expect(valueOf(nodes, FILTER)).toEqual(filter);
    expect(nodes[FILTER].stamps.interval).toBe(ops[2].stamp);
    const [, { replacements }] = await read('/homes/{homeId}/replacements');
    expect(valueOf(replacements, LOG)).toEqual(log);
  });

  it('stores an edit, a cleared field, a move, a label and a delete', async () => {
    await post(setUp());
    const ops = [
      create(shelf),
      op({ op: 'node.update', nodeId: FILTER, fields: { brand: null, spareStock: 5 } }),
      op({ op: 'node.move', nodeId: FILTER, parentId: SHELF }),
      op({ op: 'label.create', label: { token: 't', nodeId: FILTER, printedOn: '2026-12-18' } }),
      op({ op: 'label.point', token: 't', nodeId: SHELF }),
      op({ op: 'replacement.delete', replacementId: LOG }),
    ];
    expect(await post(ops)).toEqual(accepted(ops));
    const [, { nodes }] = await read('/homes/{homeId}/nodes');
    const { brand: _, ...rest } = filter;
    expect(valueOf(nodes, FILTER)).toEqual({ ...rest, parentId: SHELF, spareStock: 5 });
    const [, { replacements }] = await read('/homes/{homeId}/replacements');
    expect(replacements[LOG]).toMatchObject({ value: log, deleted: true });
    expect((await everything()).labels).toMatchObject([{ token: 't', nodeId: SHELF }]);
  });

  // R-NFR-2.
  it('leaves one copy of each when the batch is posted twice', async () => {
    const ops = setUp();
    const first = await post(ops);
    const stored = await everything();
    expect(await post(ops)).toEqual(first);
    expect(await everything()).toEqual(stored);
  });

  it('restores a deleted room and a deleted replacement, once however often it is sent', async () => {
    await post(setUp());
    const deletes = [
      op({ op: 'node.delete', nodeId: KITCHEN }),
      op({ op: 'replacement.delete', replacementId: LOG }),
    ];
    await post(deletes);
    const gone = await everything();
    expect(gone.nodes.find((n) => n.id === KITCHEN)?.deleted).toBe(true);
    expect(gone.replacements[0].deleted).toBe(true);

    const restores = [
      op({ op: 'node.restore', nodeId: KITCHEN }),
      op({ op: 'replacement.restore', replacementId: LOG }),
    ];
    expect(await post(restores)).toEqual(accepted(restores));
    const [, { nodes }] = await read('/homes/{homeId}/nodes');
    expect(nodes[KITCHEN]).toMatchObject({ value: kitchen, deleted: false });
    const [, { replacements }] = await read('/homes/{homeId}/replacements');
    expect(replacements[LOG]).toMatchObject({ value: log, deleted: false });

    const stored = await everything();
    for (const again of [restores, deletes]) {
      expect(await post(again)).toEqual(accepted(again));
      expect(await everything()).toEqual(stored);
    }
  });

  // R-REPL-2.
  it('stores whether a delete took the prices out of the spending, once', async () => {
    await post(setUp());
    const answered = [
      op({ op: 'node.delete', nodeId: KITCHEN, removedFromSpending: true }),
      op({ op: 'node.delete', nodeId: FILTER }),
    ];
    expect(await post(answered)).toEqual(accepted(answered));
    const [, { nodes }] = await read('/homes/{homeId}/nodes');
    expect(nodes[KITCHEN]).toMatchObject({
      value: { ...kitchen, removedFromSpending: true },
      deleted: true,
      stamps: { removedFromSpending: answered[0].stamp, deleted: answered[0].stamp },
    });
    expect(nodes[FILTER].value).toEqual(filter);
    expect(nodes[FILTER].stamps.removedFromSpending).toBe(answered[1].stamp);

    const stored = await everything();
    expect(await post(answered)).toEqual(accepted(answered));
    expect(await everything()).toEqual(stored);

    const next = op({ op: 'node.delete', nodeId: KITCHEN });
    expect(await post([next])).toEqual(accepted([next]));
    const [, after] = await read('/homes/{homeId}/nodes');
    expect(after.nodes[KITCHEN].value).toEqual(kitchen);
  });

  it("stores a member's edit of the home once, and refuses anyone else's", async () => {
    const ops = setUp();
    await post(ops);
    const before = await everything();
    const fields = { name: 'Квартира', addressLabel: null, currency: 'EUR' };
    const edit = op({ op: 'home.update', fields });
    expect(await post([edit], { user: TARAS })).toEqual([403, { error: 'api.notAMember' }]);
    expect(await everything()).toEqual(before);

    expect(await post([edit])).toEqual(accepted([edit]));
    const stamps = Object.fromEntries(
      ['id', ...Object.keys(fields), 'deleted'].map((k) => [k, edit.stamp]),
    );
    expect(await read('/homes')).toEqual([
      200,
      {
        homes: {
          [HOME]: {
            value: { id: HOME, name: 'Квартира', currency: 'EUR' },
            deleted: false,
            stamps: { ...stamps, id: ops[0].stamp, deleted: ops[0].stamp },
          },
        },
      },
    ]);
    const stored = await everything();
    expect(stored.replacements).toEqual(before.replacements);
    expect(await post([edit])).toEqual(accepted([edit]));
    expect(await everything()).toEqual(stored);
  });

  // R-ITEM-4.
  it('stores a coefficient, its edit, its delete and its restore, each once', async () => {
    const stored = async () => {
      const [status, { coefficients }] = await read('/homes/{homeId}/coefficients');
      expect(status).toBe(200);
      return coefficients;
    };
    await post(setUp());
    expect(await stored()).toEqual({});

    const add = op({ op: 'coefficient.create', coefficient: hardWater });
    expect(await post([add])).toEqual(accepted([add]));
    const { id: _, ...fields } = hardWater;
    const stamps = Object.fromEntries(
      ['id', ...Object.keys(fields), 'deleted'].map((k) => [k, add.stamp]),
    );
    expect(await stored()).toEqual({
      [HARD_WATER]: { value: hardWater, deleted: false, stamps },
    });

    const target = { coefficientId: HARD_WATER };
    const edit = op({ op: 'coefficient.update', ...target, fields: { factor: 0.5 } });
    const remove = op({ op: 'coefficient.delete', ...target });
    expect(await post([edit, remove])).toEqual(accepted([edit, remove]));
    const gone = await stored();
    expect(gone[HARD_WATER]).toEqual({
      value: { ...hardWater, factor: 0.5 },
      deleted: true,
      stamps: { ...stamps, factor: edit.stamp, deleted: remove.stamp },
    });

    const restore = op({ op: 'coefficient.restore', ...target });
    expect(await post([restore])).toEqual(accepted([restore]));
    const back = await everything();
    expect(back.coefficients).toMatchObject([{ homeId: HOME, factor: 0.5, deleted: false }]);
    const all = [add, edit, remove, restore];
    expect(await post(all)).toEqual(accepted(all));
    expect(await everything()).toEqual(back);
  });

  it('applies an op once, whatever came after it, and one sent twice in a batch', async () => {
    const ops = setUp();
    await post([...ops, ops[1], op({ op: 'node.delete', nodeId: KITCHEN })]);
    const stored = await everything();
    expect(stored.applied).toHaveLength(5);
    expect(await post([ops[1]])).toEqual(accepted([ops[1]]));
    expect(await everything()).toEqual(stored);
  });

  it('refuses an op core refuses with its key, writes nothing of it, and goes on', async () => {
    await post(setUp());
    const before = await everything();
    const bad = create({ ...shelf, parentId: HOME });
    expect(await post([bad])).toEqual([
      200,
      { results: [{ id: bad.id, error: 'nesting.itemNeedsRoom' }] },
    ]);
    expect(await everything()).toEqual(before);

    const child = create({ ...shelf, id: id(7), parentId: SHELF });
    const apart = create(hall);
    const [, { results }] = await post([bad, child, { id: 'x', op: 'node.burn' }, apart]);
    expect(results).toEqual([
      { id: bad.id, error: 'nesting.itemNeedsRoom' },
      { id: child.id, error: 'op.parentNotFound' },
      { id: 'x', error: 'op.invalid' },
      { id: apart.id },
    ]);
    const after = await everything();
    expect(after.nodes.map((n) => n.id).sort()).toEqual([KITCHEN, FILTER, HALL].sort());
    expect(after.applied).toHaveLength(before.applied.length + 1);
  });

  it('refuses text PostgreSQL cannot store, not the batch it came in', async () => {
    await post(setUp());
    const [status, { results }] = await post([create({ ...hall, name: 'a\0' }), create(hall)]);
    expect([status, results[0].error, results[1].error]).toEqual([
      200,
      'op.unstorableText',
      undefined,
    ]);
  });

  it('refuses an op stamped more than five minutes ahead of its clock', async () => {
    await post(setUp());
    const before = await everything();
    const within = create(hall, NOW + 5 * MINUTE);
    const beyond = create(shelf, NOW + 5 * MINUTE + 1);
    expect(await post([beyond])).toEqual([
      200,
      { results: [{ id: beyond.id, error: 'op.stampAhead' }] },
    ]);
    expect(await everything()).toEqual(before);
    expect(await post([within])).toEqual(accepted([within]));
    expect((await everything()).nodes.map((n) => n.id)).toContain(HALL);
  });

  it('applies a refused op once when it comes again with its id and a new stamp', async () => {
    const ops = setUp();
    await post(ops);
    const ahead = create(hall, NOW + 60 * MINUTE);
    expect(await post([ahead])).toEqual([
      200,
      { results: [{ id: ahead.id, error: 'op.stampAhead' }] },
    ]);

    const waiting = [OpSchema.parse(ahead)];
    const again = restamp(clock, ops[3].stamp, waiting, NOW, '2026-12-18').ops;
    expect(again[0].id).toBe(ahead.id);
    expect(await post(again)).toEqual(accepted(again));
    const stored = await everything();
    expect(stored.nodes.find((n) => n.id === HALL)?.stamps.id).toBe(again[0].stamp);
    expect(stored.applied.filter((a) => a.id === ahead.id)).toHaveLength(1);

    expect(await post(again)).toEqual(accepted(again));
    expect(await everything()).toEqual(stored);
  });

  it('refuses a replacement dated on a day to come with its key, and goes on', async () => {
    await post(setUp());
    const date = '2027-12-18';
    const bad = [
      op({ op: 'replacement.log', replacement: { ...log, id: id(8), date } }),
      op({ op: 'replacement.edit', replacementId: LOG, fields: { date } }),
    ];
    const next = op({ op: 'replacement.edit', replacementId: LOG, fields: { note: 'Again' } });
    const refused = bad.map((o) => ({ id: o.id, error: 'date.inFuture' }));
    expect(await post([...bad, next])).toEqual([200, { results: [...refused, { id: next.id }] }]);
    const [, { replacements }] = await read('/homes/{homeId}/replacements');
    expect(Object.keys(replacements)).toEqual([LOG]);
    expect(valueOf(replacements, LOG)).toEqual({ ...log, note: 'Again' });
  });

  it('refuses a malformed creation with its key, as any other op', async () => {
    const bad = op({ op: 'home.create', home: { ...home, currency: 'uah' } });
    expect(await post([bad])).toEqual([200, { results: [{ id: bad.id, error: 'op.invalid' }] }]);
    expect((await everything()).homes).toEqual([]);
  });

  it('writes nothing into a home whose creation it refused', async () => {
    // Written in this order: one device's stamps never go back.
    const room = create(kitchen);
    const ahead = op({ op: 'home.create', home }, NOW + 6 * MINUTE);
    const [status, { results }] = await post([ahead, room]);
    expect([status, results.map((r: { error?: string }) => r.error)]).toEqual([
      200,
      ['op.stampAhead', 'op.homeNotFound'],
    ]);
    expect(Object.values(await everything()).flat()).toEqual([]);
  });

  // PGlite runs one transaction at a time, so the conflict itself is shown by scripts/api-check.ts.
  it('takes the home for itself before it reads it', async () => {
    await post(setUp());
    queries.length = 0;
    await post([create(hall)]);
    const taken = queries.findIndex((q) => /from "homes" .*for update$/.test(q));
    const loaded = queries.findIndex((q) => /from "nodes"/.test(q));
    expect(taken).toBeGreaterThan(-1);
    expect(taken).toBeLessThan(loaded);
  });

  // DSQL refuses the later of two overlapping batches at its commit.
  it('runs a batch that lost to another again, on what the other left', async () => {
    const place = (n: number) => create({ ...shelf, id: id(n) });
    await post([...setUp(), place(7), place(8)]);
    const other = op({ op: 'node.move', nodeId: id(7), parentId: id(8) });
    const mine = op({ op: 'node.move', nodeId: id(8), parentId: id(7) });
    let lost = false;
    const contended = new Proxy(db, {
      get: (target, key) => {
        if (key !== 'transaction' || lost) return Reflect.get(target, key).bind(target);
        return async (run: (tx: never) => Promise<unknown>) => {
          lost = true;
          const conflict = Object.assign(new Error('change conflicts'), { code: '40001' });
          const commit = inner.transaction(async (tx) => {
            await run(tx as never);
            throw conflict;
          });
          await commit.catch(() => {});
          await post([other]);
          throw conflict;
        };
      },
    });
    const on = createOps({ db: contended, now: () => NOW });
    expect(await post([mine], { on })).toEqual([
      200,
      { results: [{ id: mine.id, error: 'nesting.ownDescendant' }] },
    ]);
  });

  it.each<[string, unknown]>([
    ['no home', { ops: [{}] }],
    ['no ops', { homeId: HOME, ops: [] }],
    ['more ops than one transaction holds', { homeId: HOME, ops: Array(501).fill({}) }],
  ])('refuses a body with %s', async (_, body) => {
    const event = { routeKey: 'POST /mutations', body: JSON.stringify(body) };
    expect(answerOf(await request(event, OLENA))).toEqual([400, { error: 'api.requestInvalid' }]);
  });

  it('refuses a write without the header a foreign page cannot send', async () => {
    const body = JSON.stringify({ homeId: HOME, ops: setUp() });
    const res = await request({ routeKey: 'POST /mutations', headers: {}, body }, OLENA);
    expect(answerOf(res)).toEqual([400, { error: 'api.requestInvalid' }]);
    expect((await everything()).homes).toEqual([]);
  });
});

// R-NFR-5.
describe('a home', () => {
  const READS = ['nodes', 'replacements', 'coefficients'].map((read) => `/homes/{homeId}/${read}`);

  it("is closed to everyone but its members, with one answer for another's and for none", async () => {
    await post(setUp());
    const before = await everything();
    const taras = { user: TARAS };
    for (const homeId of [HOME, id(99)]) {
      const refused = [403, { error: 'api.notAMember' }];
      expect(await post([create(hall)], { ...taras, homeId })).toEqual(refused);
      for (const path of READS) expect(await read(path, { ...taras, homeId })).toEqual(refused);
    }
    const taken = op({ op: 'home.create', home });
    expect((await post([taken], taras))[0]).toBe(403);
    expect(await read('/homes', taras)).toEqual([200, { homes: {} }]);
    expect(await everything()).toEqual(before);
  });

  it('is not reached through an id of another', async () => {
    await post(setUp());
    const own = op({ op: 'home.create', home: { ...home, id: id(50) } });
    const theft = op({ op: 'node.delete', nodeId: KITCHEN });
    const [, { results }] = await post([own, theft], { user: TARAS, homeId: id(50) });
    expect(results).toEqual([{ id: own.id }, { id: theft.id, error: 'op.targetNotFound' }]);
    const [, { nodes }] = await read('/homes/{homeId}/nodes');
    expect(nodes[KITCHEN].deleted).toBe(false);
  });

  it("keeps its records apart from another's with the same ids", async () => {
    const label = op({
      op: 'label.create',
      label: { token: 't', nodeId: FILTER, printedOn: '2026-12-18' },
    });
    const mine = [...setUp(), label, op({ op: 'coefficient.create', coefficient: hardWater })];
    expect(await post(mine)).toEqual(accepted(mine));

    const theirs = { user: TARAS, homeId: id(50) };
    clock = startClock('00000000000000B2');
    const ops = [
      op({ op: 'home.create', home: { ...home, id: id(50) } }),
      create({ ...kitchen, parentId: id(50), name: 'Theirs' }),
      create({ ...filter, brand: 'Theirs' }),
      op({ op: 'replacement.log', replacement: { ...log, note: 'Theirs' } }),
      op({ op: 'label.create', label: { token: 't', nodeId: KITCHEN, printedOn: '2026-12-18' } }),
      op({ op: 'coefficient.create', coefficient: { ...hardWater, name: 'Theirs' } }),
    ].map((o, i) => ({ ...o, id: mine[i].id }));
    expect(await post(ops, theirs)).toEqual(accepted(ops));

    for (const [who, name, brand, note, water] of [
      [{}, kitchen.name, filter.brand, undefined, hardWater.name],
      [theirs, 'Theirs', 'Theirs', 'Theirs', 'Theirs'],
    ] as const) {
      const [, { nodes }] = await read(READS[0], who);
      expect(Object.keys(nodes)).toHaveLength(2);
      expect(nodes[KITCHEN].value.name).toBe(name);
      expect(nodes[FILTER].value.brand).toBe(brand);
      const [, { replacements }] = await read(READS[1], who);
      expect(replacements[LOG].value.note).toBe(note);
      const [, { coefficients }] = await read(READS[2], who);
      expect(coefficients[HARD_WATER].value.name).toBe(water);
    }
    expect((await everything()).labels).toHaveLength(2);
  });

  it('is closed once the session has expired', async () => {
    await post(setUp());
    const later = createOps({ db, now: () => NOW + 90 * 24 * 60 * MINUTE });
    const res = await request({ routeKey: 'GET /homes' }, OLENA, later);
    expect(answerOf(res)).toEqual([401, { error: 'auth.sessionExpired' }]);
    expect(res.cookies).toBeUndefined();
  });

  // A late answer would clear a cookie another tab has just been given (Auth).
  it('asks for a session, and writes no cookie when the one sent names none', async () => {
    const unknown = [`__Host-Http-session=${'a'.repeat(43)}`];
    for (const routeKey of ['POST /mutations', 'GET /homes', ...READS.map((p) => `GET ${p}`)]) {
      for (const sent of [[], unknown]) {
        const res = await request({ routeKey, pathParameters: { homeId: HOME }, cookies: sent });
        expect(answerOf(res), routeKey).toEqual([401, { error: 'auth.sessionExpired' }]);
        expect(res.cookies, routeKey).toBeUndefined();
      }
    }
  });

  describe('asked for in the name of someone', () => {
    /** Every route, with the session of Taras and whatever name the request carries. */
    const askAll = async (named?: string) => {
      const headers = { 'x-csrf': '1', 'renuix-person': named };
      const batches = [[op({ op: 'home.create', home: { ...home, id: id(50) } })], [create(hall)]];
      const writes = batches.map((ops, i) => ({
        routeKey: 'POST /mutations',
        body: JSON.stringify({ homeId: i === 0 ? id(50) : HOME, ops }),
      }));
      const reads = ['/homes', ...READS].map((path) => ({ routeKey: `GET ${path}` }));
      const answers = [];
      for (const event of [...writes, ...reads])
        answers.push(await request({ ...event, headers, pathParameters: { homeId: HOME } }, TARAS));
      return answers;
    };

    it.each([
      ["other than the session's person", OLENA, 403, 'auth.otherPerson'],
      ['who is not said', undefined, 400, 'api.requestInvalid'],
    ])('%s, is refused, and the session stays', async (_, named, status, error) => {
      await post(setUp());
      const before = await everything();
      for (const res of await askAll(named)) {
        expect(answerOf(res)).toEqual([status, { error }]);
        expect(res.cookies).toBeUndefined();
      }
      expect(await everything()).toEqual(before);
    });
  });

  it('refuses an id that is not one', async () => {
    const res = await read(READS[0], { homeId: 'mine' });
    expect(res).toEqual([400, { error: 'api.requestInvalid' }]);
  });
});

/** The API on a database whose every transaction fails, as Drizzle reports it. */
const failingWith = (cause: Error) => {
  const broken = new Proxy(db, {
    get: (target, key) => {
      if (key !== 'transaction') return Reflect.get(target, key).bind(target);
      return () => Promise.reject(new Error('Дім', { cause }));
    },
  });
  return createOps({ db: broken, now: () => NOW });
};

// A small edit rewrites its whole record, so what a batch writes does not show in its own size.
it('tells the client to split a batch that would write too much, and takes its halves', async () => {
  await post(setUp());
  const logs = Array.from({ length: 150 }, (_, i) =>
    op({
      op: 'replacement.log',
      replacement: { ...log, id: id(2000 + i), note: 'n'.repeat(60_000) },
    }),
  );
  for (const part of [logs.slice(0, 75), logs.slice(75)]) {
    expect(await post(part)).toEqual(accepted(part));
  }
  const edits = logs.map((_, i) =>
    op({ op: 'replacement.edit', replacementId: id(2000 + i), fields: { tookSpare: true } }),
  );
  expect(JSON.stringify(edits).length).toBeLessThan(64 * 1024);
  expect(await post(edits)).toEqual([413, { error: 'api.batchTooLarge' }]);
  const spares = async () => (await everything()).replacements.filter((r) => r.tookSpare).length;
  expect(await spares()).toBe(0);
  for (const part of [edits.slice(0, 75), edits.slice(75)]) {
    expect(await post(part)).toEqual(accepted(part));
  }
  expect(await spares()).toBe(150);
});

it('says the same when DSQL itself finds it too large', async () => {
  const limit = Object.assign(new Error('transaction size limit 10mb exceeded'), { code: '54000' });
  const on = failingWith(limit);
  expect(await post(setUp(), { on })).toEqual([413, { error: 'api.batchTooLarge' }]);
});

it('answers a fault with a key, and logs it without the values of its query', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const on = failingWith(new Error('no disk'));
  expect(await post(setUp(), { on })).toEqual([500, { error: 'api.unavailable' }]);
  expect(String(logged.mock.calls[0])).toContain('no disk');
  expect(String(logged.mock.calls[0])).not.toContain('Дім');
  logged.mockRestore();
});
