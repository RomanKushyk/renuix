// What holds a script back from the emailed codes (Auth): how many one address may ask for, how
// many go out in a day, and how many of them may open an account.
import { createHmac } from 'node:crypto';
import { withRetry, type AwsDsqlDatabase } from '@aws/aurora-dsql-drizzle';
import { inArray, lt, lte, or, sql } from 'drizzle-orm';
import { codeLimits } from './schema';
import { keyFor } from './seal';
import { rootCause } from './sessions';

export type LimitDb = Pick<AwsDsqlDatabase, 'select' | 'insert' | 'delete' | 'transaction'>;

export const LIMITS = { address: 5, codes: 500, accounts: 300 };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The end of the UTC day. */
const midnightAfter = (now: number) => (Math.floor(now / DAY) + 1) * DAY;

// Every request writes the day's row, and DSQL refuses all but one of those that meet on it; the
// route lets five through at once. Many more would wait longer than the function may run.
const RETRIES = { maxRetries: 5 };

/**
 * Takes one of a limit's places, in one statement, so two requests cannot both take the last. A
 * refusal writes nothing, and so does not put the end off.
 */
async function take(
  db: Pick<LimitDb, 'insert'>,
  name: string,
  limit: number,
  now: number,
  end: number,
) {
  const endsAt = new Date(end);
  const isOver = lte(codeLimits.endsAt, new Date(now));
  const taken = await db
    .insert(codeLimits)
    .values({ name, used: 1, endsAt })
    .onConflictDoUpdate({
      target: codeLimits.name,
      set: {
        used: sql`CASE WHEN ${isOver} THEN 1 ELSE ${codeLimits.used} + 1 END`,
        // Never back: a request that began before midnight may be written after the new day's first.
        endsAt: sql`GREATEST(${codeLimits.endsAt}, excluded.ends_at)`,
      },
      setWhere: or(isOver, lt(codeLimits.used, limit)),
    })
    .returning({ used: codeLimits.used });
  return taken.length > 0;
}

/** Clears the rows whose period has passed, which nothing else does. A failure costs no sign-in. */
async function clearEnded(db: LimitDb, now: number) {
  const ended = db
    .select({ name: codeLimits.name })
    .from(codeLimits)
    .where(lte(codeLimits.endsAt, new Date(now)))
    // DSQL caps the rows one transaction may change, and refuses the rest with it.
    .limit(1000);
  try {
    await withRetry(() => db.delete(codeLimits).where(inArray(codeLimits.name, ended)));
  } catch (err) {
    console.error('ended limits were not cleared', rootCause(err));
  }
}

class Full extends Error {
  constructor(readonly limit: 'address' | 'day') {
    super(limit);
  }
}

/**
 * Takes a place for one code, or says which limit has none left. Both are taken or neither: a
 * request the day refuses must not use up the address's own.
 */
export async function takeCode(db: LimitDb, secret: string, email: string, now: number) {
  await clearEnded(db, now);
  // An address can be guessed, and its plain hash with it.
  const key = keyFor(secret, 'renuix code limit');
  const name = createHmac('sha256', key).update(email).digest('base64url');
  try {
    await withRetry(
      () =>
        db.transaction(async (tx) => {
          // The hour starts again with each code: one counted from the first would let five more
          // through right after it, nine within minutes.
          if (!(await take(tx, name, LIMITS.address, now, now + HOUR))) throw new Full('address');
          if (!(await take(tx, 'codes', LIMITS.codes, now, midnightAfter(now)))) {
            throw new Full('day');
          }
        }),
      RETRIES,
    );
  } catch (err) {
    if (err instanceof Full) return err.limit;
    throw err;
  }
}

/** Takes a place among the day's new accounts, when there is one. */
export const takeAccount = (db: LimitDb, now: number) =>
  withRetry(() => take(db, 'accounts', LIMITS.accounts, now, midnightAfter(now)), RETRIES);
