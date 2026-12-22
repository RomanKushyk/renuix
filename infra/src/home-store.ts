// A home's rows as core's state and back (Database schema). Core decides; this only stores.
import type { AwsDsqlDatabase } from '@aws/aurora-dsql-drizzle';
import type {
  Coefficient,
  Entry,
  Home,
  HomeState,
  Label,
  Replacement,
  TreeNode,
} from '@renuix/core';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { coefficients, consumables, homes, labels, members, nodes, replacements } from './schema';

type Reader = Pick<AwsDsqlDatabase, 'select'>;
type Writer = Pick<AwsDsqlDatabase, 'insert'>;
type Records<T> = Readonly<Record<string, Entry<T>>>;

type Row = { deleted: boolean; stamps: Entry<unknown>['stamps']; homeId?: string };
/** An empty column is a field the entity leaves out, so core never meets a null. */
function entryOf<T>({ deleted, stamps, homeId: _, ...columns }: Row): Entry<T> {
  const value = Object.fromEntries(Object.entries(columns).filter(([, v]) => v !== null));
  return { value: value as T, deleted, stamps };
}

export async function isMember(db: Reader, userId: string, homeId: string) {
  const own = and(eq(members.userId, userId), eq(members.homeId, homeId));
  return (await db.select({ homeId: members.homeId }).from(members).where(own)).length > 0;
}

export async function homesOf(db: Reader, userId: string): Promise<Records<Home>> {
  const rows = await db
    .select({ home: homes })
    .from(members)
    .innerJoin(homes, eq(homes.id, members.homeId))
    .where(eq(members.userId, userId));
  return Object.fromEntries(rows.map(({ home }) => [home.id, entryOf<Home>(home)]));
}

export async function nodesOf(db: Reader, homeId: string): Promise<Records<TreeNode>> {
  const rows = await db
    .select({ node: nodes, own: consumables })
    .from(nodes)
    .leftJoin(consumables, and(eq(consumables.homeId, nodes.homeId), eq(consumables.id, nodes.id)))
    .where(eq(nodes.homeId, homeId));
  return Object.fromEntries(
    rows.map(({ node, own }) => [node.id, entryOf<TreeNode>({ ...node, ...own })]),
  );
}

export async function replacementsOf(db: Reader, homeId: string): Promise<Records<Replacement>> {
  const rows = await db.select().from(replacements).where(eq(replacements.homeId, homeId));
  return Object.fromEntries(rows.map((row) => [row.id, entryOf<Replacement>(row)]));
}

export async function coefficientsOf(db: Reader, homeId: string): Promise<Records<Coefficient>> {
  const rows = await db.select().from(coefficients).where(eq(coefficients.homeId, homeId));
  return Object.fromEntries(rows.map((row) => [row.id, entryOf<Coefficient>(row)]));
}

export async function loadHome(db: Reader, homeId: string): Promise<HomeState> {
  const [home] = await db.select().from(homes).where(eq(homes.id, homeId));
  const tokens = await db.select().from(labels).where(eq(labels.homeId, homeId));
  return {
    homeId,
    home: home ? entryOf<Home>(home) : null,
    nodes: await nodesOf(db, homeId),
    replacements: await replacementsOf(db, homeId),
    labels: Object.fromEntries(tokens.map((row) => [row.token, entryOf<Label>(row)])),
    coefficients: await coefficientsOf(db, homeId),
  };
}

const KEYS = new Set(['home_id', 'id', 'token']);
/** Inserts the rows, or takes their place; a field the entity leaves out empties its column. */
async function put<T extends PgTable>(db: Writer, table: T, rows: T['$inferInsert'][]) {
  if (rows.length === 0) return;
  const columns = getTableColumns(table);
  const target = Object.values(columns).filter((c) => c.primary || KEYS.has(c.name));
  const set = Object.fromEntries(
    Object.entries(columns)
      .filter(([, c]) => !target.includes(c))
      .map(([key, c]) => [key, sql.raw(`excluded."${c.name}"`)]),
  );
  await db
    .insert(table)
    .values(rows)
    .onConflictDoUpdate({ target, set: set as never });
}

/** SQLSTATE of DSQL's size limits. */
export const TOO_LARGE = '54000';
// DSQL takes 10 MiB in one transaction, and in one statement, where it may just drop the
// connection. Measured here, with room for the rest of the statement, so the answer is certain.
const MAX_BYTES = 8 * 1024 * 1024;

/** Writes what differs between two states of one home, a record before those that point at it. */
export async function saveHome(db: Writer, before: HomeState, after: HomeState) {
  const { homeId } = after;
  // Core replaces an entry it writes and keeps the rest, so the same object is the same record.
  const changed = <T extends object>(was: Records<T>, is: Records<T>) =>
    Object.entries(is)
      .filter(([key, entry]) => was[key] !== entry)
      .map(([, { value, deleted, stamps }]) => ({ ...value, deleted, stamps, homeId }));

  const written = changed(before.nodes, after.nodes);
  const logged = changed(before.replacements, after.replacements);
  const labelled = changed(before.labels, after.labels);
  const factored = changed(before.coefficients, after.coefficients);
  if (Buffer.byteLength(JSON.stringify([written, logged, labelled, factored])) > MAX_BYTES) {
    throw Object.assign(new Error('the batch writes too much'), { code: TOO_LARGE });
  }

  if (after.home && after.home !== before.home) {
    const { value, deleted, stamps } = after.home;
    await put(db, homes, [{ ...value, deleted, stamps }]);
  }
  await put(db, nodes, written);
  await put(
    db,
    consumables,
    written.filter((node) => node.kind === 'consumable'),
  );
  await put(db, replacements, logged);
  await put(db, labels, labelled);
  await put(db, coefficients, factored);
}
