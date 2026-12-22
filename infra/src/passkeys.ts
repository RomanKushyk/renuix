// A person's passkeys, listed beside Cognito's own list, which it gives only with a live access
// token (Auth). Cognito's is the one that signs in, so this one follows it.
import { createHash } from 'node:crypto';
import { withRetry, type AwsDsqlDatabase } from '@aws/aurora-dsql-drizzle';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { passkeys } from './schema';

export type PasskeyDb = Pick<AwsDsqlDatabase, 'select' | 'insert' | 'delete'>;

/** Who keeps a key, by the AAGUID of its authenticator. One not here is named after the device. */
const PROVIDERS: Readonly<Record<string, string>> = {
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Google Password Manager',
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'Apple Passwords',
  'dd4ec289-e01d-41c9-bb89-70fa845d4bf2': 'iCloud Keychain',
  '08987058-cadc-4b81-b6e1-30de50dcbe96': 'Windows Hello',
  '9ddd1817-af5a-4672-a2b9-3e3dd95000a9': 'Windows Hello',
  '6028b017-b1d4-4c02-b4b3-afcdafc96bb2': 'Windows Hello',
  'd3452668-01fd-4c12-926c-83a4204853aa': 'Microsoft Password Manager',
  '53414d53-554e-4700-0000-000000000000': 'Samsung Pass',
  'bada5566-a7aa-401f-bd96-45619a55120d': '1Password',
  'd548826e-79b4-db40-a3d8-11116f7e8349': 'Bitwarden',
  '531126d6-e717-415c-9320-3d9aa6981239': 'Dashlane',
  '0ea242b4-43c4-4a1b-8b17-dd6d0b6baec6': 'Keeper',
  'b78a0a55-6ef8-d246-a042-ba0f6d55050c': 'LastPass',
  'b84e4048-15dc-4dd0-8640-f4f60813c8af': 'NordPass',
  '50726f74-6f6e-5061-7373-50726f746f6e': 'Proton Pass',
  'f3809540-7f14-49c1-a8b3-8f813b225541': 'Enpass',
  'fdb141b2-5d84-443e-8a35-4698c205a502': 'KeePassXC',
  'eaecdef2-1c31-5634-8639-f1cbd9c00a08': 'KeePassDX',
};

// Names that need no translation. Android and ChromeOS also say Linux, so they come before it.
const DEVICES = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/CrOS/, 'ChromeOS'],
  [/Windows/, 'Windows'],
  [/Macintosh/, 'Mac'],
  [/Linux/, 'Linux'],
] as const;
export const deviceOf = (agent = '') => DEVICES.find(([system]) => system.test(agent))?.[1] ?? null;

const Registration = z.object({ response: z.object({ authenticatorData: z.string() }) });
/** The AAGUID a registration carries, at its fixed place (WebAuthn §6.5.1); all zeros is none. */
export const aaguidOf = (credential: unknown) => {
  const sent = Registration.safeParse(credential);
  if (!sent.success) return null;
  const { authenticatorData } = sent.data.response;
  const aaguid = Buffer.from(authenticatorData, 'base64url').subarray(37, 53);
  return aaguid.length === 16 && aaguid.some((byte) => byte !== 0) ? aaguid.toString('hex') : null;
};

// A key's id may be longer than DSQL lets a primary key be.
const hashOf = (id: string) => createHash('sha256').update(id).digest('base64url');
const rowOf = (userId: string, id: string, addedAt: Date) => ({
  userId,
  idHash: hashOf(id),
  credentialId: id,
  addedAt,
});
const those = (userId: string, ids: string[]) =>
  and(eq(passkeys.userId, userId), inArray(passkeys.idHash, ids.map(hashOf)));

/** A person's keys, the oldest first. One with no name is named by the client, in its language. */
export async function listPasskeys(db: PasskeyDb, userId: string) {
  const own = eq(passkeys.userId, userId);
  const rows = await withRetry(() =>
    db.select().from(passkeys).where(own).orderBy(asc(passkeys.addedAt)),
  );
  return rows.map(({ credentialId, aaguid, device, addedAt }) => ({
    id: credentialId,
    name: (aaguid && PROVIDERS[aaguid]) || device,
    addedAt,
  }));
}

/** Lists a key just registered. A sign-in may have listed it already, without what names it. */
export async function addPasskey(
  db: PasskeyDb,
  userId: string,
  key: { id: string; aaguid: string | null; device: string | null },
  now: number,
) {
  const { aaguid, device } = key;
  await withRetry(() =>
    db
      .insert(passkeys)
      .values({ ...rowOf(userId, key.id, new Date(now)), aaguid, device })
      .onConflictDoUpdate({
        target: [passkeys.userId, passkeys.idHash],
        set: { aaguid, device },
      }),
  );
}

export async function hasPasskey(db: PasskeyDb, userId: string, id: string) {
  const rows = await withRetry(() =>
    db
      .select({ id: passkeys.idHash })
      .from(passkeys)
      .where(those(userId, [id])),
  );
  return rows.length > 0;
}

export async function removePasskeys(db: PasskeyDb, userId: string, ids: string[]) {
  await withRetry(() => db.delete(passkeys).where(those(userId, ids)));
}

/**
 * Makes the list Cognito's: drops what it no longer has, adds what only it has. Our list is read
 * before Cognito's, so a key registered in between is not taken for one that is gone.
 */
export async function followCognito(
  db: PasskeyDb,
  userId: string,
  cognitos: () => Promise<{ id: string; addedAt: Date }[]>,
) {
  const listed = new Set((await listPasskeys(db, userId)).map((key) => key.id));
  const held = await cognitos();
  const kept = new Set(held.map((key) => key.id));
  const gone = [...listed].filter((id) => !kept.has(id));
  if (gone.length > 0) await removePasskeys(db, userId, gone);
  const added = held.filter((key) => !listed.has(key.id));
  if (added.length === 0) return;
  const rows = added.map((key) => rowOf(userId, key.id, key.addedAt));
  await withRetry(() => db.insert(passkeys).values(rows).onConflictDoNothing());
}
