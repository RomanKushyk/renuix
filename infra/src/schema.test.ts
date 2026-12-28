import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import {
  CoefficientSchema,
  HomeSchema,
  LabelSchema,
  NodeSchema,
  ReplacementSchema,
} from '@renuix/core';
import { sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { applyMigrations, grantRoles, type MigrationDb } from './migrate';
import { createOps, type OpsDb } from './ops';
import * as schema from './schema';
import { createSession, type SessionDb } from './sessions';

const FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));
const files = readdirSync(FOLDER).filter((f) => f.endsWith('.sql'));
const chunksOf = (sql: string) => sql.split('--> statement-breakpoint');
const chunks = files.flatMap((f) => chunksOf(readFileSync(join(FOLDER, f), 'utf8')));

const [ContainerSchema, ConsumableSchema] = NodeSchema.options;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STAMP = '2026-12-18T10:00:00.000Z-0000-00000000000000AA';

const sent: string[] = [];
const pg = new PGlite();
const db = drizzle(pg, { schema, logger: { logQuery: (q) => void sent.push(q.trim()) } });
// The migrator asks for a node-postgres database and calls `execute` alone, which PGlite's has too.
const migrationDb = db as unknown as MigrationDb;

const rewrite = (file: string, from: string | RegExp, to: string) => {
  const before = readFileSync(file, 'utf8');
  const after = before.replace(from, to);
  expect(after).not.toBe(before);
  writeFileSync(file, after);
};

/** Drizzle's errors wrap the driver's, which carries the SQLSTATE. */
const sqlState = async (query: PromiseLike<unknown>) => {
  try {
    await query;
    return 'accepted';
  } catch (err) {
    return (err as { cause?: { code?: string } }).cause?.code;
  }
};

let first: Awaited<ReturnType<typeof applyMigrations>>;
let transactions: number;
beforeAll(async () => {
  // Drizzle hands a transaction to the driver, past its own logger. Read here: Vitest clears a
  // spy's calls before each test.
  const transaction = vi.spyOn(pg, 'transaction');
  first = await applyMigrations(migrationDb, FOLDER);
  transactions = transaction.mock.calls.length;
});

describe('the migrations', () => {
  it('apply to an empty database, each statement in a transaction of its own', () => {
    expect(chunks.length).toBeGreaterThan(0);
    expect(first).toEqual({ applied: chunks.length });
    for (const chunk of chunks) expect(sent).toContain(chunk.trim());
    expect(transactions).toBe(0);
    expect(sent.filter((q) => /^(begin|start transaction|savepoint)\b/i.test(q))).toEqual([]);
  });

  it('apply nothing the second time', async () => {
    expect(await applyMigrations(migrationDb, FOLDER)).toEqual({ applied: 0 });
  });

  // One statement to a transaction is the whole rule: two DDL, or DDL beside DML, need two.
  it('hold one statement per chunk, counted by the PostgreSQL parser', async () => {
    const scratch = new PGlite();
    const count = async (sql: string) => (await scratch.exec(sql)).length;
    expect(await count('CREATE TABLE x (n int); INSERT INTO x VALUES (1)')).toBe(2);
    for (const chunk of chunks) expect(await count(chunk), chunk).toBe(1);
  });

  it('hold nothing Aurora DSQL refuses', () => {
    const adapter = createRequire(import.meta.url).resolve('@aws/aurora-dsql-drizzle');
    const cli = join(dirname(adapter), 'cli', 'index.js');
    for (const file of files) execFileSync(process.execPath, [cli, 'lint', join(FOLDER, file)]);
  });

  // The adapter goes by the timestamp and position alone: an edited statement is skipped, a
  // regenerated migration runs again, its drops included, and one taken out goes unnoticed.
  it.each<[string, (folder: string) => void]>([
    ['edited', (f) => rewrite(join(f, files[0]), '"currency" text', '"currency" uuid')],
    ['regenerated', (f) => rewrite(join(f, 'meta/_journal.json'), /"when": \d+/, '"when": 1')],
    ['cut short', (f) => rewrite(join(f, files[0]), /--> statement-breakpoint[^>]*$/, '')],
  ])('apply nothing when one that ran was %s', async (_, change) => {
    const folder = mkdtempSync(join(tmpdir(), 'renuix-migrations-'));
    cpSync(FOLDER, folder, { recursive: true });
    change(folder);
    sent.length = 0;
    await expect(applyMigrations(migrationDb, folder)).rejects.toThrow(/changed after it ran/);
    expect(sent.filter((q) => !/^select/i.test(q))).toEqual([]);
    rmSync(folder, { recursive: true });
  });

  // The adapter reports a failure and does not throw it, so a deploy would go green on one.
  it('fail the run when a statement is refused', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'renuix-migrations-'));
    const entry = { idx: 0, version: '7', when: 1, tag: '0000_two', breakpoints: true };
    mkdirSync(join(folder, 'meta'));
    writeFileSync(join(folder, 'meta/_journal.json'), JSON.stringify({ entries: [entry] }));
    writeFileSync(join(folder, '0000_two.sql'), 'CREATE TABLE a (n int); CREATE TABLE b (n int);');
    const empty = drizzle(new PGlite()) as unknown as MigrationDb;
    await expect(applyMigrations(empty, folder)).rejects.toThrow(/multiple SQL statements/);
    rmSync(folder, { recursive: true });
  });
});

describe('the schema', () => {
  const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  type Shape = Record<string, { isOptional(): boolean }>;
  const columnsOf = (shape: Shape) =>
    Object.entries(shape).map(([key, field]) => [snake(key), field.isOptional()] as const);
  const required = (...names: string[]) => names.map((name) => [name, false] as const);
  const RECORD = required('home_id', 'deleted', 'stamps');
  const containerKeys = new Set(Object.keys(ContainerSchema.shape));

  // Column to whether it may be null. The consumable's shared fields sit on its `nodes` row.
  const expected = {
    homes: [...columnsOf(HomeSchema.shape), ...required('deleted', 'stamps')],
    nodes: [...columnsOf(ContainerSchema.shape), ...RECORD],
    consumables: [
      ...columnsOf(ConsumableSchema.shape).filter(
        (_, i) => !containerKeys.has(Object.keys(ConsumableSchema.shape)[i]),
      ),
      ...required('home_id', 'id'),
    ],
    replacements: [...columnsOf(ReplacementSchema.shape), ...RECORD],
    coefficients: [...columnsOf(CoefficientSchema.shape), ...RECORD],
    labels: [...columnsOf(LabelSchema.shape), ...RECORD],
    applied_ops: required('home_id', 'id', 'applied_at'),
    members: required('user_id', 'home_id', 'role'),
    sessions: [
      ...required('token_hash', 'user_id', 'email', 'created_at', 'expires_at'),
      ['access_token', true] as const,
    ],
    passkeys: [
      ...required('user_id', 'id_hash', 'credential_id', 'added_at'),
      ['aaguid', true] as const,
      ['device', true] as const,
    ],
    code_limits: required('name', 'used', 'ends_at'),
  };

  it("matches core's entities field for field", async () => {
    const { rows } = await pg.query<{ t: string; c: string; nullable: boolean }>(
      `SELECT table_name AS t, column_name AS c, is_nullable = 'YES' AS nullable
         FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    const actual: Record<string, Record<string, boolean>> = {};
    for (const { t, c, nullable } of rows) (actual[t] ??= {})[c] = nullable;
    expect(actual).toEqual(
      Object.fromEntries(
        Object.entries(expected).map(([t, cols]) => [t, Object.fromEntries(cols)]),
      ),
    );
  });

  // DSQL never changes a primary key, and a cascade would delete what core only marks.
  it("leads a household's keys with the home, a member's with the user, and cascades nothing", async () => {
    const { rows } = await pg.query<{ def: string }>(
      `SELECT conrelid::regclass || ' ' || pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE connamespace = 'public'::regnamespace AND contype IN ('p', 'f') ORDER BY 1`,
    );
    expect(rows.map((r) => r.def)).toEqual([
      'applied_ops FOREIGN KEY (home_id) REFERENCES homes(id)',
      'applied_ops PRIMARY KEY (home_id, id)',
      'code_limits PRIMARY KEY (name)',
      'coefficients FOREIGN KEY (home_id) REFERENCES homes(id)',
      'coefficients PRIMARY KEY (home_id, id)',
      'consumables FOREIGN KEY (home_id, id) REFERENCES nodes(home_id, id)',
      'consumables PRIMARY KEY (home_id, id)',
      'homes PRIMARY KEY (id)',
      'labels FOREIGN KEY (home_id, node_id) REFERENCES nodes(home_id, id)',
      'labels PRIMARY KEY (home_id, token)',
      'members FOREIGN KEY (home_id) REFERENCES homes(id)',
      'members PRIMARY KEY (user_id, home_id)',
      'nodes FOREIGN KEY (home_id) REFERENCES homes(id)',
      'nodes PRIMARY KEY (home_id, id)',
      'passkeys PRIMARY KEY (user_id, id_hash)',
      'replacements FOREIGN KEY (home_id, consumable_id) REFERENCES consumables(home_id, id)',
      'replacements PRIMARY KEY (home_id, id)',
      'sessions PRIMARY KEY (token_hash)',
    ]);
  });

  // The counts are small, and the end of a period is an exact moment.
  it('keeps the limits as a name, a count and a moment in time', async () => {
    const { rows } = await pg.query<{ c: string; type: string }>(
      `SELECT column_name AS c, data_type AS type FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'code_limits'`,
    );
    expect(Object.fromEntries(rows.map(({ c, type }) => [c, type]))).toEqual({
      name: 'text',
      used: 'integer',
      ends_at: 'timestamp with time zone',
    });
  });

  const home = { id: id(1), name: 'Дім', addressLabel: 'Київ', currency: 'UAH' };
  const node = { id: id(2), parentId: id(1), name: 'Filter', photo: 'p.jpg', sortKey: 'a0' };
  const consumable = {
    ...node,
    removedFromSpending: true,
    kind: 'consumable',
    interval: { value: 90, unit: 'days' },
    brand: 'Ecosoft',
    productName: 'Sediment',
    partNumber: 'CRV2510',
    ean: '4006381333931',
    buyLink: 'https://example.com/part',
    coefficientIds: [id(5)],
    // The largest core accepts.
    spareStock: Number.MAX_SAFE_INTEGER,
  };
  const replacement = {
    id: id(3),
    consumableId: id(2),
    date: '2026-12-18',
    product: { brand: 'Ecosoft', productName: 'Sediment', partNumber: 'CRV2510' },
    tookSpare: true,
    price: { amountMinor: 24900, currency: 'UAH' },
    doneBy: id(9),
    note: 'flushed',
    photo: 'r.jpg',
  };
  const coefficient = {
    id: id(5),
    name: 'Hard water',
    factor: 0.1 + 0.2,
    scope: 'home',
  };
  const label = { token: 'tok', nodeId: id(2), printedOn: '2026-12-18' };
  const record = { deleted: false, stamps: { id: STAMP } };

  it('gives every field of every entity back unchanged', async () => {
    // Every key present, so no field is skipped by being absent on both sides.
    const whole = <T extends object>(s: { shape: object; parse(v: unknown): T }, v: object): T => {
      expect(Object.keys(v).sort()).toEqual(Object.keys(s.shape).sort());
      return s.parse(v);
    };
    const h = { ...whole(HomeSchema, home), ...record };
    await db.insert(schema.homes).values(h);
    expect(await db.select().from(schema.homes)).toEqual([h]);

    const c = whole(ConsumableSchema, consumable);
    await db.insert(schema.nodes).values({ ...c, ...record, homeId: id(1) });
    await db.insert(schema.consumables).values({ ...c, homeId: id(1) });
    const [n] = await db.select().from(schema.nodes);
    const [own] = await db.select().from(schema.consumables);
    expect({ ...n, ...own }).toEqual({ ...c, ...record, homeId: id(1) });

    const r = { ...whole(ReplacementSchema, replacement), ...record, homeId: id(1) };
    await db.insert(schema.replacements).values(r);
    expect(await db.select().from(schema.replacements)).toEqual([r]);

    const k = { ...whole(CoefficientSchema, coefficient), ...record, homeId: id(1) };
    await db.insert(schema.coefficients).values(k);
    expect(await db.select().from(schema.coefficients)).toEqual([k]);

    const l = { ...whole(LabelSchema, label), ...record, homeId: id(1) };
    await db.insert(schema.labels).values(l);
    expect(await db.select().from(schema.labels)).toEqual([l]);
  });

  it('rejects a second insert of the same op id', async () => {
    const op = { homeId: id(1), id: id(7) };
    expect(await sqlState(db.insert(schema.appliedOps).values(op))).toBe('accepted');
    expect(await sqlState(db.insert(schema.appliedOps).values(op))).toBe('23505');
  });

  // Runs after the round trip: home 1 exists, and node 2 is its only consumable.
  it('refuses a row that points at nothing', async () => {
    const lost = { homeId: id(1), ...record };
    const orphans = [
      db
        .insert(schema.nodes)
        .values({ ...node, ...record, id: id(8), kind: 'room', homeId: id(99) }),
      db.insert(schema.consumables).values({
        homeId: id(1),
        id: id(98),
        interval: { value: 1, unit: 'days' },
      }),
      db.insert(schema.replacements).values({
        ...lost,
        id: id(8),
        consumableId: id(98),
        date: '2026-12-18',
        product: {},
      }),
      db.insert(schema.labels).values({ ...lost, ...label, token: 'other', nodeId: id(98) }),
      db.insert(schema.coefficients).values({
        ...record,
        id: id(8),
        homeId: id(99),
        name: 'x',
        factor: 1,
        scope: 'home',
      }),
      db.insert(schema.appliedOps).values({ homeId: id(99), id: id(8) }),
      db.insert(schema.members).values({ userId: id(9), homeId: id(99), role: 'owner' }),
    ];
    for (const orphan of orphans) expect(await sqlState(orphan)).toBe('23503');
  });
});

describe('the database roles', () => {
  const RELAY = 'arn:aws:iam::000000000000:role/relay';
  const OPS = 'arn:aws:iam::000000000000:role/ops';
  const granted: string[] = [];
  beforeAll(async () => {
    // PGlite has neither DSQL's mapping table nor its AWS IAM GRANT, which are stood in for.
    await pg.exec(
      'CREATE SCHEMA sys; CREATE TABLE sys.iam_pg_role_mappings (arn text, pg_role_name text)',
    );
    const dsql = {
      execute: async (query: SQL) => {
        const { sql: text } = new PgDialect().sqlToQuery(query);
        const grant = /^AWS IAM GRANT (\w+) TO '(.+)'$/.exec(text);
        if (!grant) return db.execute(query);
        granted.push(text);
        await pg.query('INSERT INTO sys.iam_pg_role_mappings VALUES ($1, $2)', [
          grant[2],
          grant[1],
        ]);
      },
    } as unknown as MigrationDb;
    await grantRoles(dsql, { relay: RELAY, ops: OPS });
    await grantRoles(dsql, { relay: RELAY, ops: OPS });
  });

  const reachOf = async (role: string, statement: string) => {
    await pg.exec(`SET ROLE ${role}`);
    const state = await sqlState(db.execute(sql.raw(statement)));
    await pg.exec('RESET ROLE');
    return state;
  };

  it('are each mapped to their function once', () => {
    expect(granted).toEqual([`AWS IAM GRANT relay TO '${RELAY}'`, `AWS IAM GRANT ops TO '${OPS}'`]);
  });

  // What the relay does to the limits on codes, and what the ops function must not.
  const LIMITS_REACH = [
    "INSERT INTO code_limits (name, used, ends_at) VALUES ('probe', 1, now())",
    'SELECT 1 FROM code_limits',
    'UPDATE code_limits SET used = 2',
    'DELETE FROM code_limits',
  ];

  it('let the relay reach the sessions, the passkeys and the limits, and no household table', async () => {
    for (const table of ['sessions', 'passkeys']) {
      expect(await reachOf('relay', `DELETE FROM ${table}`), table).toBe('accepted');
    }
    for (const statement of LIMITS_REACH) {
      expect(await reachOf('relay', statement), statement).toBe('accepted');
    }
    const household = ['homes', 'members', 'nodes', 'applied_ops'];
    for (const table of [...household, 'consumables', 'replacements', 'coefficients', 'labels']) {
      expect(await reachOf('relay', `SELECT 1 FROM ${table}`), table).toBe('42501');
    }
  });

  // A hole in the ops function must not start a session, nor delete what core only marks.
  it('let the ops function read a session, not write one, and delete nothing', async () => {
    expect(await reachOf('ops', 'SELECT user_id FROM sessions')).toBe('accepted');
    for (const column of ['email', 'access_token']) {
      expect(await reachOf('ops', `SELECT ${column} FROM sessions`), column).toBe('42501');
    }
    expect(await reachOf('ops', 'SELECT 1 FROM passkeys')).toBe('42501');
    expect(await reachOf('ops', 'SELECT 1 FROM homes FOR UPDATE')).toBe('accepted');
    expect(await reachOf('ops', "UPDATE sessions SET email = 'x'")).toBe('42501');
    expect(await reachOf('ops', "UPDATE members SET role = 'owner'")).toBe('42501');
    const household = ['homes', 'members', 'nodes', 'replacements', 'coefficients', 'applied_ops'];
    for (const table of ['sessions', ...household]) {
      expect(await reachOf('ops', `DELETE FROM ${table}`), table).toBe('42501');
    }
  });

  // The limits are the relay's: the ops function neither reads nor writes them.
  it('keep the ops function out of the limits', async () => {
    for (const statement of LIMITS_REACH) {
      expect(await reachOf('ops', statement), statement).toBe('42501');
    }
  });

  // Every other test of the ops function runs as the database's owner, which no grant holds back.
  it('let the ops function write every record of a home and read it back', async () => {
    const at = Date.parse('2026-12-18T10:00:00.000Z');
    const user = { userId: id(9), email: 'olena@example.com', accessToken: 'token' };
    const session = await createSession(db as unknown as SessionDb, user, at);
    const call = createOps({ db: db as unknown as OpsDb, now: () => at });
    const homeId = id(70);
    const node = { id: id(71), kind: 'room', parentId: homeId, name: 'Кухня' };
    const part = { ...node, id: id(72), kind: 'consumable', parentId: id(71) };
    const hardWater = { id: id(74), name: 'Hard water', factor: 0.7, scope: 'home' };
    const ops = [
      { op: 'home.create', home: { id: homeId, name: 'Дім', currency: 'UAH' } },
      { op: 'node.create', node },
      { op: 'node.create', node: { ...part, interval: { value: 90, unit: 'days' } } },
      {
        op: 'replacement.log',
        replacement: { id: id(73), consumableId: id(72), date: '2026-12-18', product: {} },
      },
      { op: 'label.create', label: { token: 't', nodeId: id(72), printedOn: '2026-12-18' } },
      { op: 'coefficient.create', coefficient: hardWater },
    ].map((body, i) => ({ id: id(80 + i), stamp: STAMP, ...body }));
    const LATER = STAMP.replace('-0000-', '-0001-');
    const later = [
      { op: 'node.update', nodeId: id(72), fields: { name: 'Filter' } },
      { op: 'coefficient.update', coefficientId: id(74), fields: { factor: 0.6 } },
    ].map((body, i) => ({ id: id(90 + i), stamp: LATER, ...body }));

    const event = {
      headers: { 'x-csrf': '1', 'renuix-person': user.userId },
      cookies: [`__Host-Http-session=${session.id}`],
      pathParameters: { homeId },
    };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await pg.exec('SET ROLE ops');
    const results = [];
    for (const batch of [ops, later]) {
      const body = JSON.stringify({ homeId, ops: batch });
      results.push(await call({ ...event, routeKey: 'POST /mutations', body }));
    }
    const paths = ['nodes', 'replacements', 'coefficients'].map(
      (read) => `/homes/{homeId}/${read}`,
    );
    for (const path of ['/homes', ...paths]) {
      results.push(await call({ ...event, routeKey: `GET ${path}` }));
    }
    await pg.exec('RESET ROLE');
    expect(logged.mock.calls).toEqual([]);
    logged.mockRestore();
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200, 200]);
    for (const { body } of results.slice(0, 2)) expect(body).not.toContain('error');
    expect(JSON.parse(results[5].body!)).toEqual({
      coefficients: {
        [hardWater.id]: {
          value: { ...hardWater, factor: 0.6 },
          deleted: false,
          stamps: { id: STAMP, name: STAMP, factor: LATER, scope: STAMP, deleted: STAMP },
        },
      },
    });
  });
});
