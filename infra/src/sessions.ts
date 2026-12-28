// Who is signed in (Auth). The client holds a random id, the table its hash, so neither a read of
// the database nor a backup of it signs anybody in.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { withRetry, type AwsDsqlDatabase } from '@aws/aurora-dsql-drizzle';
import { and, eq, gt, inArray, lte } from 'drizzle-orm';
import { sessions } from './schema';

export type SessionDb = Pick<AwsDsqlDatabase, 'select' | 'update' | 'delete' | 'transaction'>;

const DAY = 86_400_000;
const UNUSED = 90 * DAY;
export const LONGEST = 365 * DAY;

const hashOf = (id: string) => createHash('sha256').update(id).digest('base64url');

// The access token can register a passkey, so it is sealed under a key only the client's id gives.
const NONCE = 12;
const TAG = 16;
const keyOf = (id: string) => Buffer.from(hkdfSync('sha256', id, '', 'renuix access token', 32));
const seal = (id: string, token: string) => {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv('aes-256-gcm', keyOf(id), nonce, { authTagLength: TAG });
  const sealed = [nonce, cipher.update(token, 'utf8'), cipher.final(), cipher.getAuthTag()];
  return Buffer.concat(sealed).toString('base64url');
};
const unseal = (id: string, value: string) => {
  const bytes = Buffer.from(value, 'base64url');
  const nonce = bytes.subarray(0, NONCE);
  const decipher = createDecipheriv('aes-256-gcm', keyOf(id), nonce, { authTagLength: TAG });
  decipher.setAuthTag(bytes.subarray(-TAG));
  return decipher.update(bytes.subarray(NONCE, -TAG), undefined, 'utf8') + decipher.final('utf8');
};

/** The error under its wrappers: Drizzle's carries the query's values, an address among them. */
export const rootCause = (err: unknown): unknown =>
  err instanceof Error && err.cause ? rootCause(err.cause) : err;

/** Clears expired sessions, which nothing else does. A failure costs no sign-in. */
async function clearExpired(db: SessionDb, now: number) {
  const expired = db
    .select({ tokenHash: sessions.tokenHash })
    .from(sessions)
    .where(lte(sessions.expiresAt, new Date(now)))
    // DSQL caps the rows one transaction may change, and refuses the rest with it.
    .limit(1000);
  try {
    await withRetry(() => db.delete(sessions).where(inArray(sessions.tokenHash, expired)));
  } catch (err) {
    console.error('expired sessions were not cleared', rootCause(err));
  }
}

/** Starts a session in place of the client's earlier one, and clears the expired ones. */
export async function createSession(
  db: SessionDb,
  user: { userId: string; email: string; accessToken: string },
  now: number,
  earlier?: string,
) {
  await clearExpired(db, now);
  const id = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now + UNUSED);
  const row = {
    tokenHash: hashOf(id),
    userId: user.userId,
    email: user.email,
    createdAt: new Date(now),
    expiresAt,
    accessToken: seal(id, user.accessToken),
  };
  await withRetry(() =>
    db.transaction(async (tx) => {
      await tx.insert(sessions).values(row);
      if (earlier) await tx.delete(sessions).where(eq(sessions.tokenHash, hashOf(earlier)));
    }),
  );
  return { id, expiresAt };
}

/** The live session of an id, extended by this use; the write is made once a day at most. */
export async function readSession(db: SessionDb, id: string, now: number) {
  const own = eq(sessions.tokenHash, hashOf(id));
  const live = and(own, gt(sessions.expiresAt, new Date(now)));
  const [row] = await withRetry(() => db.select().from(sessions).where(live));
  if (!row) return undefined;
  let { accessToken, expiresAt } = row;
  const extended = Math.min(now + UNUSED, row.createdAt.getTime() + LONGEST);
  if (extended - expiresAt.getTime() >= DAY) {
    expiresAt = new Date(extended);
    // A day on, the token has long expired.
    accessToken = null;
    await withRetry(() => db.update(sessions).set({ expiresAt, accessToken }).where(own));
  }
  return {
    userId: row.userId,
    email: row.email,
    expiresAt,
    accessToken: accessToken === null ? undefined : unseal(id, accessToken),
  };
}

/** Who a live session belongs to. It neither extends the session nor reads the sealed token (Auth). */
export async function userOf(db: Pick<SessionDb, 'select'>, id: string, now: number) {
  const live = and(eq(sessions.tokenHash, hashOf(id)), gt(sessions.expiresAt, new Date(now)));
  const [row] = await withRetry(() =>
    db.select({ userId: sessions.userId }).from(sessions).where(live),
  );
  return row?.userId;
}

export async function endSession(db: SessionDb, id: string) {
  await withRetry(() => db.delete(sessions).where(eq(sessions.tokenHash, hashOf(id))));
}
