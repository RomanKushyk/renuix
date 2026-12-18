import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMigrations, type MigrationDb } from './migrate';
import { sessions } from './schema';
import { createSession, endSession, readSession, type SessionDb } from './sessions';

const FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));
const DAY = 86_400_000;
const START = Date.parse('2026-12-18T10:00:00.000Z');
const USER = {
  userId: '00000000-0000-4000-8000-000000000001',
  email: 'olena@example.com',
  accessToken: 'the-access-token',
};

const inner = drizzle(new PGlite());
const db = inner as unknown as SessionDb;
let migrated = false;
beforeEach(async () => {
  if (!migrated) await applyMigrations(inner as unknown as MigrationDb, FOLDER);
  migrated = true;
  await inner.delete(sessions);
});

/** The database, refusing the first `times` calls of one kind as DSQL or a driver would. */
const refusing = (kind: keyof SessionDb, code: string, times = 1, on = db) => {
  let left = times;
  return new Proxy(on, {
    get: (target, key) => {
      if (key === kind && left-- > 0) {
        return () => {
          throw Object.assign(new Error('refused'), { code });
        };
      }
      return Reflect.get(target, key).bind(target);
    },
  });
};

describe('a session', () => {
  it('reads back for its id alone', async () => {
    const { id } = await createSession(db, USER, START);
    expect(await readSession(db, id, START)).toMatchObject(USER);
    expect(await readSession(db, `${id}x`, START)).toBeUndefined();
  });

  it('leaves neither its id nor the access token readable in the database', async () => {
    const { id } = await createSession(db, USER, START);
    const stored = JSON.stringify(await inner.select().from(sessions));
    expect(stored).not.toContain(id);
    expect(stored).not.toContain(USER.accessToken);
  });

  it('has 256 random bits for an id', async () => {
    const ids = await Promise.all([1, 2].map(() => createSession(db, USER, START)));
    expect(new Set(ids.map((s) => s.id)).size).toBe(2);
    for (const { id } of ids) expect(Buffer.from(id, 'base64url')).toHaveLength(32);
  });

  it('ends after 90 days unused', async () => {
    const { id, expiresAt } = await createSession(db, USER, START);
    expect(expiresAt.getTime()).toBe(START + 90 * DAY);
    expect(await readSession(db, id, START + 90 * DAY)).toBeUndefined();
  });

  it('is extended by use, and drops the access token then', async () => {
    const { id } = await createSession(db, USER, START);
    const read = await readSession(db, id, START + 89 * DAY);
    expect(read?.expiresAt.getTime()).toBe(START + 179 * DAY);
    expect((await readSession(db, id, START + 178 * DAY))?.accessToken).toBeUndefined();
  });

  it('ends a year after the sign-in, however much it is used', async () => {
    const { id } = await createSession(db, USER, START);
    for (let day = 80; day < 365; day += 80) {
      expect(await readSession(db, id, START + day * DAY)).toBeDefined();
    }
    expect((await readSession(db, id, START + 364 * DAY))?.expiresAt.getTime()).toBe(
      START + 365 * DAY,
    );
    expect(await readSession(db, id, START + 365 * DAY)).toBeUndefined();
  });

  // DSQL refuses the later of two writes to one row at its commit, and leaves the retry to us.
  it('outlives a write that lost to a concurrent one', async () => {
    const { id } = await createSession(refusing('transaction', '40001'), USER, START);
    const used = START + 2 * DAY;
    const read = await readSession(refusing('update', '40001'), id, used);
    expect(read?.expiresAt.getTime()).toBe(used + 90 * DAY);
    await endSession(refusing('delete', '40001'), id);
    expect(await readSession(db, id, used)).toBeUndefined();
  });

  it('starts even when the expired ones cannot be cleared', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { id } = await createSession(refusing('delete', '54000'), USER, START);
    expect(await readSession(db, id, START)).toBeDefined();
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it('takes the place of the earlier one, or leaves it alone', async () => {
    const earlier = await createSession(db, USER, START);
    // The second write of the two fails, inside the transaction or out of it.
    const failing = new Proxy(refusing('delete', '08006', 2), {
      get: (target, key) =>
        key === 'transaction'
          ? (run: (tx: SessionDb) => Promise<void>) =>
              db.transaction((tx) => run(refusing('delete', '08006', 1, tx as never)))
          : Reflect.get(target, key),
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(createSession(failing, USER, START, earlier.id)).rejects.toThrow();
    logged.mockRestore();
    expect(await readSession(db, earlier.id, START)).toBeDefined();
    expect(await inner.select().from(sessions)).toHaveLength(1);

    const next = await createSession(db, USER, START, earlier.id);
    expect(await readSession(db, earlier.id, START)).toBeUndefined();
    expect(await readSession(db, next.id, START)).toBeDefined();
  });

  it('is gone once ended, and the next sign-in clears the expired ones', async () => {
    const first = await createSession(db, USER, START);
    await endSession(db, first.id);
    expect(await readSession(db, first.id, START)).toBeUndefined();

    await createSession(db, USER, START);
    await createSession(db, USER, START + 91 * DAY);
    expect(await inner.select().from(sessions)).toHaveLength(1);
  });
});
