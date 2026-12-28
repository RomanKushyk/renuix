// One column per top-level field of core's entities, nested values whole as jsonb (Database schema).
// `schema.test.ts` holds it to the Zod shapes, so a field added to core fails here first.
import type { Consumable, Coefficient, Replacement, Stamp, TreeNode } from '@renuix/core';
import {
  bigint,
  boolean,
  date,
  doublePrecision,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/** Core's `Entry`: whether the record is deleted, and the stamp that last wrote each field. */
const record = () => ({
  deleted: boolean().notNull(),
  stamps: jsonb().$type<Readonly<Record<string, Stamp>>>().notNull(),
});

export const homes = pgTable('homes', {
  id: uuid().primaryKey(),
  name: text().notNull(),
  addressLabel: text('address_label'),
  currency: text().notNull(),
  ...record(),
});

// The parent is a home or a node, so no foreign key can name it: core checks it.
export const nodes = pgTable(
  'nodes',
  {
    homeId: uuid('home_id').notNull(),
    id: uuid().notNull(),
    parentId: uuid('parent_id').notNull(),
    kind: text().$type<TreeNode['kind']>().notNull(),
    name: text().notNull(),
    photo: text(),
    sortKey: text('sort_key'),
    removedFromSpending: boolean('removed_from_spending'),
    ...record(),
  },
  (t) => [
    primaryKey({ name: 'nodes_pk', columns: [t.homeId, t.id] }),
    foreignKey({ name: 'nodes_home_fk', columns: [t.homeId], foreignColumns: [homes.id] }),
  ],
);

/** What a consumable has beyond any node; the rest of it, its stamps included, is its node row. */
export const consumables = pgTable(
  'consumables',
  {
    homeId: uuid('home_id').notNull(),
    id: uuid().notNull(),
    interval: jsonb().$type<Consumable['interval']>().notNull(),
    brand: text(),
    productName: text('product_name'),
    partNumber: text('part_number'),
    ean: text(),
    buyLink: text('buy_link'),
    coefficientIds: jsonb('coefficient_ids').$type<string[]>(),
    // Core allows any safe integer, which a 32-bit column would refuse.
    spareStock: bigint('spare_stock', { mode: 'number' }),
  },
  (t) => [
    primaryKey({ name: 'consumables_pk', columns: [t.homeId, t.id] }),
    foreignKey({
      name: 'consumables_node_fk',
      columns: [t.homeId, t.id],
      foreignColumns: [nodes.homeId, nodes.id],
    }),
  ],
);

export const replacements = pgTable(
  'replacements',
  {
    homeId: uuid('home_id').notNull(),
    id: uuid().notNull(),
    consumableId: uuid('consumable_id').notNull(),
    date: date().notNull(),
    product: jsonb().$type<Replacement['product']>().notNull(),
    tookSpare: boolean('took_spare'),
    price: jsonb().$type<NonNullable<Replacement['price']>>(),
    doneBy: uuid('done_by'),
    note: text(),
    photo: text(),
    ...record(),
  },
  (t) => [
    primaryKey({ name: 'replacements_pk', columns: [t.homeId, t.id] }),
    foreignKey({
      name: 'replacements_consumable_fk',
      columns: [t.homeId, t.consumableId],
      foreignColumns: [consumables.homeId, consumables.id],
    }),
  ],
);

export const coefficients = pgTable(
  'coefficients',
  {
    homeId: uuid('home_id').notNull(),
    id: uuid().notNull(),
    name: text().notNull(),
    // The JavaScript number as it is: a numeric column would come back rounded to its scale.
    factor: doublePrecision().notNull(),
    scope: text().$type<Coefficient['scope']>().notNull(),
    ...record(),
  },
  (t) => [
    primaryKey({ name: 'coefficients_pk', columns: [t.homeId, t.id] }),
    foreignKey({ name: 'coefficients_home_fk', columns: [t.homeId], foreignColumns: [homes.id] }),
  ],
);

export const labels = pgTable(
  'labels',
  {
    homeId: uuid('home_id').notNull(),
    token: text().notNull(),
    nodeId: uuid('node_id').notNull(),
    printedOn: date('printed_on').notNull(),
    ...record(),
  },
  (t) => [
    primaryKey({ name: 'labels_pk', columns: [t.homeId, t.token] }),
    foreignKey({
      name: 'labels_node_fk',
      columns: [t.homeId, t.nodeId],
      foreignColumns: [nodes.homeId, nodes.id],
    }),
  ],
);

/**
 * Who may reach a home (R-NFR-5). The user leads the key, so a user's homes are one range; the role
 * is here before Family reads it, because DSQL cannot add a required column later.
 */
export const members = pgTable(
  'members',
  {
    userId: uuid('user_id').notNull(),
    homeId: uuid('home_id').notNull(),
    role: text().$type<'owner' | 'member'>().notNull(),
  },
  (t) => [
    primaryKey({ name: 'members_pk', columns: [t.userId, t.homeId] }),
    foreignKey({ name: 'members_home_fk', columns: [t.homeId], foreignColumns: [homes.id] }),
  ],
);

/** The ops already applied, by client-generated id, so a replay is refused by its key (R-NFR-2). */
export const appliedOps = pgTable(
  'applied_ops',
  {
    homeId: uuid('home_id').notNull(),
    id: uuid().notNull(),
    appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'applied_ops_pk', columns: [t.homeId, t.id] }),
    foreignKey({ name: 'applied_ops_home_fk', columns: [t.homeId], foreignColumns: [homes.id] }),
  ],
);

/** Who is signed in (Auth): the hash of the id the client holds, never the id. */
export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id').notNull(),
  email: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  /** Sealed (`sessions.ts`); erased when the session is next extended. */
  accessToken: text('access_token'),
});

/** A person's passkeys as Cognito holds them (Auth): what names one is kept, not the name. */
export const passkeys = pgTable(
  'passkeys',
  {
    userId: uuid('user_id').notNull(),
    /** The key's id, hashed: DSQL's primary key is shorter than an id may be. */
    idHash: text('id_hash').notNull(),
    credentialId: text('credential_id').notNull(),
    aaguid: uuid(),
    device: text(),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ name: 'passkeys_pk', columns: [t.userId, t.idHash] })],
);

/** How many places of a limit on emailed codes are taken, and when they are free again (Auth). */
export const codeLimits = pgTable('code_limits', {
  /** `codes`, `accounts`, or an address under a key of the relay's (`code-limits.ts`). */
  name: text().primaryKey(),
  used: integer().notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
});
