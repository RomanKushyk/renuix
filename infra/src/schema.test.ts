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
import { applyMigrations, grantRelay, type MigrationDb } from './migrate';
import * as schema from './schema';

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
    coefficients: [...columnsOf(CoefficientSchema.shape), ...required('deleted', 'stamps')],
    labels: [...columnsOf(LabelSchema.shape), ...RECORD],
    applied_ops: required('home_id', 'id', 'applied_at'),
    sessions: [
      ...required('token_hash', 'user_id', 'email', 'created_at', 'expires_at'),
      ['access_token', true] as const,
    ],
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
  it('leads every key of a household with the home, and cascades nothing', async () => {
    const { rows } = await pg.query<{ def: string }>(
      `SELECT conrelid::regclass || ' ' || pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE connamespace = 'public'::regnamespace AND contype IN ('p', 'f') ORDER BY 1`,
    );
    expect(rows.map((r) => r.def)).toEqual([
      'applied_ops FOREIGN KEY (home_id) REFERENCES homes(id)',
      'applied_ops PRIMARY KEY (home_id, id)',
      'coefficients FOREIGN KEY (home_id) REFERENCES homes(id)',
      'coefficients PRIMARY KEY (home_id, id)',
      'consumables FOREIGN KEY (home_id, id) REFERENCES nodes(home_id, id)',
      'consumables PRIMARY KEY (home_id, id)',
      'homes PRIMARY KEY (id)',
      'labels FOREIGN KEY (home_id, node_id) REFERENCES nodes(home_id, id)',
      'labels PRIMARY KEY (home_id, token)',
      'nodes FOREIGN KEY (home_id) REFERENCES homes(id)',
      'nodes PRIMARY KEY (home_id, id)',
      'replacements FOREIGN KEY (home_id, consumable_id) REFERENCES consumables(home_id, id)',
      'replacements PRIMARY KEY (home_id, id)',
      'sessions PRIMARY KEY (token_hash)',
    ]);
  });

  const home = { id: id(1), name: 'Дім', addressLabel: 'Київ', currency: 'UAH', locale: 'uk' };
  const node = { id: id(2), parentId: id(1), name: 'Filter', photo: 'p.jpg', sortKey: 'a0' };
  const consumable = {
    ...node,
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
    homeId: id(1),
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

    const k = { ...whole(CoefficientSchema, coefficient), ...record };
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
    ];
    for (const orphan of orphans) expect(await sqlState(orphan)).toBe('23503');
  });
});

describe("the relay's database role", () => {
  it('reaches the sessions and no household table, and is granted once', async () => {
    // PGlite has neither DSQL's mapping table nor its AWS IAM GRANT, which are stood in for.
    await pg.exec(
      'CREATE SCHEMA sys; CREATE TABLE sys.iam_pg_role_mappings (arn text, pg_role_name text)',
    );
    const ARN = 'arn:aws:iam::000000000000:role/relay';
    const granted: string[] = [];
    const dsql = {
      execute: async (query: SQL) => {
        const { sql: text } = new PgDialect().sqlToQuery(query);
        if (!text.startsWith('AWS IAM GRANT')) return db.execute(query);
        granted.push(text);
        await pg.query('INSERT INTO sys.iam_pg_role_mappings VALUES ($1, $2)', [ARN, 'relay']);
      },
    } as unknown as MigrationDb;
    await grantRelay(dsql, ARN);
    await grantRelay(dsql, ARN);
    expect(granted).toEqual([`AWS IAM GRANT relay TO '${ARN}'`]);

    await pg.exec('SET ROLE relay');
    const reach = (table: string) => sqlState(db.execute(sql.raw(`SELECT 1 FROM ${table}`)));
    expect(await reach('sessions')).toBe('accepted');
    expect(await reach('homes')).toBe('42501');
    await pg.exec('RESET ROLE');
  });
});
