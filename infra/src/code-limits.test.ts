import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, takeAccount, takeCode, type LimitDb } from './code-limits';
import { applyMigrations, type MigrationDb } from './migrate';
import { codeLimits } from './schema';

const FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.parse('2026-12-18T10:00:00.000Z');
const MIDNIGHT = Date.parse('2026-12-19T00:00:00.000Z');
const SECRET = 'the-client-secret';
const EMAIL = 'olena@example.com';
const OTHER = 'taras@example.com';
// Hundreds of requests, one after another.
const LONG = 30_000;

const inner = drizzle(new PGlite());
const db = inner as unknown as LimitDb;

let strangers: number;
beforeAll(() => applyMigrations(inner as unknown as MigrationDb, FOLDER));
beforeEach(async () => {
  strangers = 0;
  await inner.delete(codeLimits);
});

const at = (minute: number) => START + minute * MINUTE;
const rows = () => inner.select().from(codeLimits);
const names = async () => (await rows()).map((row) => row.name).sort();
const nextStranger = () => `person${strangers++}@example.com`;
const take = (email = EMAIL, now = START) => takeCode(db, SECRET, email, now);
/** The day's codes, each for an address of its own, so that only the day's limit is met. */
const spend = async (places: number, now = START) => {
  for (let n = 0; n < places; n++) expect(await take(nextStranger(), now)).toBeUndefined();
};

/** The database, refusing the first `times` calls of one kind as DSQL would a write that lost. */
const refusing = (kind: keyof LimitDb, times: number, code = '40001') => {
  let left = times;
  return new Proxy(db, {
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

describe('the limits', () => {
  // R-NFR-9: what a script left running may cost depends on these.
  it('are five codes an hour for an address, 500 codes and 300 new accounts a day', () => {
    expect(LIMITS).toEqual({ address: 5, codes: 500, accounts: 300 });
  });
});

describe('the codes for one address', () => {
  it('lets five through, and the sixth waits an hour from the last one let through', async () => {
    for (const minute of [0, 56, 57, 58, 59]) {
      expect(await take(EMAIL, at(minute)), `minute ${minute}`).toBeUndefined();
    }
    // A request that is refused does not push the end of the wait further.
    for (const minute of [61, 118]) {
      expect(await take(EMAIL, at(minute)), `minute ${minute}`).toBe('address');
    }
    expect(await take(EMAIL, at(119))).toBeUndefined();
  });

  it('counts five again in the hour after', async () => {
    for (const minute of [0, 1, 2, 3, 4]) await take(EMAIL, at(minute));
    for (const minute of [64, 65, 66, 67, 68]) {
      expect(await take(EMAIL, at(minute)), `minute ${minute}`).toBeUndefined();
    }
    expect(await take(EMAIL, at(69))).toBe('address');
  });

  it('refuses one address and leaves another alone', async () => {
    for (let n = 0; n < LIMITS.address; n++) await take(EMAIL);
    expect(await take(EMAIL)).toBe('address');
    expect(await take(OTHER)).toBeUndefined();
  });

  it(
    'asks the address first, and a request it refuses takes none of the day',
    async () => {
      for (let n = 0; n < LIMITS.address; n++) await take(EMAIL);
      for (let n = 0; n < 10; n++) expect(await take(EMAIL)).toBe('address');
      // Every place of the day but the five, which are the address's.
      await spend(LIMITS.codes - LIMITS.address);
      expect(await take(EMAIL)).toBe('address');
      expect(await take(nextStranger())).toBe('day');
    },
    LONG,
  );
});

describe('the codes for everybody', () => {
  it(
    'are 500 in a UTC day, for a known address as for a new one, and start again at midnight',
    async () => {
      await take(EMAIL);
      await spend(LIMITS.codes - 1);
      // EMAIL has places of its own left: the day is what refuses it.
      expect(await take(EMAIL, START + 1)).toBe('day');
      expect(await take(nextStranger(), MIDNIGHT - 1)).toBe('day');
      expect(await take(nextStranger(), MIDNIGHT)).toBeUndefined();
      expect(await take(nextStranger(), MIDNIGHT + 1)).toBeUndefined();
      expect(await take(EMAIL, MIDNIGHT + 2)).toBeUndefined();
    },
    LONG,
  );

  // A request may lose a write before midnight and try again after another has begun the new day.
  it('keep the new day begun when a request from the day before comes late', async () => {
    await take(OTHER, MIDNIGHT);
    await take(EMAIL, MIDNIGHT - 1);
    const day = (await rows()).find((row) => row.name === 'codes');
    expect(day).toMatchObject({ used: 2, endsAt: new Date(MIDNIGHT + 24 * HOUR) });
  });

  // Else someone who kept trying would be shut out for an hour more once the day is over.
  it(
    'take none of the places of an address they refuse',
    async () => {
      await spend(LIMITS.codes);
      for (let n = 0; n <= LIMITS.address; n++) {
        expect(await take(EMAIL, MIDNIGHT - MINUTE)).toBe('day');
      }
      for (let n = 0; n < LIMITS.address; n++) {
        expect(await take(EMAIL, MIDNIGHT)).toBeUndefined();
      }
    },
    LONG,
  );
});

describe('the new accounts', () => {
  it(
    'are 300 in a UTC day, and start again at midnight',
    async () => {
      for (let n = 0; n < LIMITS.accounts; n++) {
        expect(await takeAccount(db, START), `place ${n}`).toBe(true);
      }
      expect(await takeAccount(db, START + 1)).toBe(false);
      expect(await takeAccount(db, MIDNIGHT - 1)).toBe(false);
      expect(await takeAccount(db, MIDNIGHT)).toBe(true);
      expect(await takeAccount(db, MIDNIGHT + 1)).toBe(true);
    },
    LONG,
  );

  it(
    'are counted apart from the codes',
    async () => {
      for (let n = 0; n < LIMITS.accounts; n++) await takeAccount(db, START);
      expect(await take()).toBeUndefined();
    },
    LONG,
  );
});

// Two requests at the same moment must not both find the last place free.
describe('requests at the same moment', () => {
  const taken = (outcomes: unknown[]) => outcomes.filter((outcome) => outcome === undefined);

  it('take only the places an address has left', async () => {
    const used = 2;
    const left = LIMITS.address - used;
    for (let n = 0; n < used; n++) await take();
    const outcomes = await Promise.all(Array.from({ length: 8 }, () => take()));
    expect(taken(outcomes)).toHaveLength(left);
    expect(outcomes.filter((outcome) => outcome === 'address')).toHaveLength(8 - left);
    // The ones refused took none of the day's, which has no more than the five.
    expect(Math.max(...(await rows()).map((row) => row.used))).toBe(LIMITS.address);
  });

  it(
    'take only the places the day has',
    async () => {
      const count = LIMITS.codes + 20;
      const outcomes = await Promise.all(Array.from({ length: count }, () => take(nextStranger())));
      expect(taken(outcomes)).toHaveLength(LIMITS.codes);
      expect(outcomes.filter((outcome) => outcome === 'day')).toHaveLength(20);
    },
    LONG,
  );

  it(
    'take only the accounts the day has',
    async () => {
      const count = LIMITS.accounts + 20;
      const outcomes = await Promise.all(
        Array.from({ length: count }, () => takeAccount(db, START)),
      );
      expect(outcomes.filter(Boolean)).toHaveLength(LIMITS.accounts);
    },
    LONG,
  );

  // DSQL refuses the later of two writes to one row at its commit, and leaves the retry to us. Up
  // to five requests of a burst can meet on the day's row.
  it.each([
    ['a code', 'transaction', (flaky: LimitDb) => takeCode(flaky, SECRET, EMAIL, START), undefined],
    ['an account', 'insert', (flaky: LimitDb) => takeAccount(flaky, START), true],
  ] as const)(
    'still take %s after losing a write to another four times',
    async (_, kind, run, result) => {
      expect(await run(refusing(kind, 4))).toBe(result);
    },
  );
});

// R-NFR-6: an address is guessable, so its plain hash would give it away as well.
describe('what is kept', () => {
  it('shows neither the address nor its plain hash', async () => {
    await take(EMAIL);
    const stored = JSON.stringify(await rows());
    expect((await rows()).length).toBeGreaterThan(0);
    const hashes = (['hex', 'base64', 'base64url'] as const).map((encoding) =>
      createHash('sha256').update(EMAIL).digest(encoding),
    );
    for (const shown of [EMAIL, 'olena', 'example.com', ...hashes]) {
      expect(stored).not.toContain(shown);
    }
  });

  it('names an address under a key of its own, the same way every time', async () => {
    await takeCode(db, 'one', EMAIL, START);
    const first = await names();
    await inner.delete(codeLimits);
    await takeCode(db, 'two', EMAIL, START);
    expect(await names()).not.toEqual(first);
    await inner.delete(codeLimits);
    await takeCode(db, 'one', EMAIL, START);
    expect(await names()).toEqual(first);
  });

  it('is gone once its period has passed, as soon as another address asks', async () => {
    await take(EMAIL, START);
    const mine = (await rows()).find((row) => row.endsAt.getTime() === START + HOUR);
    expect(mine).toBeDefined();
    await take(OTHER, START + HOUR);
    const left = await rows();
    expect(left.map((row) => row.name)).not.toContain(mine!.name);
    expect(left.filter((row) => row.endsAt.getTime() <= START + HOUR)).toEqual([]);
    expect(left.length).toBeGreaterThan(0);
  });

  it("is gone when the day's has passed, the codes' count and the accounts' alike", async () => {
    await take(EMAIL, START);
    await takeAccount(db, START);
    await take(OTHER, MIDNIGHT);
    const left = await rows();
    expect(left.filter((row) => row.endsAt.getTime() <= MIDNIGHT)).toEqual([]);
    expect(left.length).toBeGreaterThan(0);
  });

  it('gives a place even when the rows that ended cannot be cleared', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await take(EMAIL, START);
    expect(
      await takeCode(refusing('delete', 1, '54000'), SECRET, OTHER, START + HOUR),
    ).toBeUndefined();
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
    expect((await rows()).length).toBeGreaterThan(0);
  });
});
