// Run by the deploy workflow after `sam deploy`, never by a route (Database schema).
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { drizzle, migrate, withRetry } from '@aws/aurora-dsql-drizzle';
import { sql, type SQL } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';

export type MigrationDb = Parameters<typeof migrate>[0];

/**
 * Throws, before anything is applied, when a statement that ran is no longer in the folder as it
 * was. The adapter goes by timestamp and position alone: it would skip an edit and deploy green,
 * and run a regenerated migration again, its drops included.
 */
async function refuseChanged(db: MigrationDb, migrationsFolder: string) {
  const query = <T extends Record<string, unknown>>(q: SQL) => withRetry(() => db.execute<T>(q));
  const tracking = await query(
    sql`SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'drizzle' AND table_name = '__drizzle_migrations'`,
  );
  if (tracking.rows.length === 0) return;
  const { rows } = await query<{ at: string; i: number; hash: string }>(
    sql`SELECT migration_folder_millis AS at, statement_index AS i, statement_hash AS hash
          FROM drizzle.__drizzle_migrations`,
  );
  const folder = new Map(
    readMigrationFiles({ migrationsFolder }).map((m) => [String(m.folderMillis), m.sql]),
  );
  for (const { at, i, hash } of rows) {
    const statement = folder.get(String(at))?.[i];
    const now = statement && createHash('sha256').update(statement.trim()).digest('hex');
    if (now !== hash) throw new Error(`migration ${at}, statement ${i} was changed after it ran`);
  }
}

/** Applies what is pending, and throws on a refusal: `migrate` itself only reports one. */
export async function applyMigrations(db: MigrationDb, migrationsFolder: string) {
  await refuseChanged(db, migrationsFolder);
  const result = await migrate(db, { migrationsFolder });
  if (!result.success) {
    const { migrationName, statementIndex, message } = result.error;
    throw new Error(`migration ${migrationName}, statement ${statementIndex}: ${message}`);
  }
  return { applied: result.appliedStatements };
}

export const handler = async () => {
  const db = drizzle({ connection: { host: process.env.DSQL_ENDPOINT!, user: 'admin' } });
  try {
    // The SQL is data the bundle cannot inline: the workflow copies the folder beside it.
    return await applyMigrations(db, join(process.env.LAMBDA_TASK_ROOT!, 'migrations'));
  } catch (err) {
    // The adapter's message names the step it was on; the reason is in `cause`, which Lambda drops.
    console.error(err);
    throw err;
  } finally {
    await db.$client.end();
  }
};
