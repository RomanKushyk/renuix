// `POST /mutations` and the reads of a home: core's ops, for its members alone (R-NFR-5).
import { drizzle, withRetry, type AwsDsqlDatabase } from '@aws/aurora-dsql-drizzle';
import { HomeSchema, apply, isTooFarAhead, parseOp } from '@renuix/core';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  TOO_LARGE,
  coefficientsOf,
  homesOf,
  isMember,
  loadHome,
  nodesOf,
  replacementsOf,
  saveHome,
} from './home-store';
import {
  CLEARED,
  answer,
  isForgeable,
  jsonIn,
  sessionIdIn,
  type ApiEvent,
  type ApiResult,
} from './http';
import { appliedOps, homes, members } from './schema';
import { rootCause, userOf } from './sessions';

export type OpsDb = Pick<AwsDsqlDatabase, 'select' | 'transaction'>;
type Tx = Parameters<Parameters<OpsDb['transaction']>[0]>[0];
type OpResult = { id?: string; error?: string };

/** Every refusal of a whole request; one op's refusal is in its result (Op model and merge). */
const REFUSALS = {
  'api.requestInvalid': 400,
  'auth.sessionExpired': 401,
  'auth.otherPerson': 403,
  'api.notAMember': 403,
  'api.batchTooLarge': 413,
  'api.unavailable': 500,
} as const;
class Refusal extends Error {
  constructor(readonly key: keyof typeof REFUSALS) {
    super(key);
  }
}

const HomeId = HomeSchema.shape.id;
// An op writes three rows at most, and DSQL takes 3,000 in one transaction.
const Batch = z.strictObject({ homeId: HomeId, ops: z.array(z.unknown()).min(1).max(500) });

const parsed = <T>(schema: z.ZodType<T>, read: () => unknown): T => {
  try {
    return schema.parse(read());
  } catch {
    throw new Refusal('api.requestInvalid');
  }
};

/** The id as the client wrote it, so it finds the op the result is for. */
const idIn = (input: unknown) => {
  const { data } = z.object({ id: z.string() }).safeParse(input);
  return data && { id: data.id };
};

/** Applies the batch in order. A refused op writes nothing, and the next one is still applied. */
async function mutate(tx: Tx, userId: string, batch: z.infer<typeof Batch>, now: number) {
  const { homeId } = batch;
  const inputs = batch.ops.map((input) => ({ input, ...parseOp(input) }));
  const member = await isMember(tx, userId, homeId);
  // Only a home nobody has yet is open to anyone, and only to the op that creates it.
  // Read off the raw op, so a creation core refuses is answered with its key.
  const creates = z.object({ op: z.literal('home.create') }).safeParse(batch.ops[0]).success;
  if (!member && !creates) throw new Refusal('api.notAMember');
  // One batch at a time: two moves that only together make a cycle touch different rows, and DSQL
  // would commit both. The later of two that hold this row fails its commit and runs again.
  if (member)
    await tx.select({ id: homes.id }).from(homes).where(eq(homes.id, homeId)).for('update');
  const before = await loadHome(tx, homeId);
  if (!member && before.home) throw new Refusal('api.notAMember');

  const ids = inputs.flatMap((i) => (i.ok ? [i.op.id] : []));
  const known = await tx
    .select({ id: appliedOps.id })
    .from(appliedOps)
    .where(and(eq(appliedOps.homeId, homeId), inArray(appliedOps.id, ids)));
  const replayed = new Set(known.map(({ id }) => id));
  const applied = new Set<string>();

  let state = before;
  const errorOf = (input: (typeof inputs)[number]): string | undefined => {
    if (!input.ok) return input.error;
    const { op } = input;
    if (replayed.has(op.id) || applied.has(op.id)) return undefined;
    if (isTooFarAhead(op.stamp, now)) return 'op.stampAhead';
    if (!state.home && op.op !== 'home.create') return 'op.homeNotFound';
    const result = apply(state, op);
    if (!result.ok) return result.error;
    state = result.state;
    applied.add(op.id);
    return undefined;
  };
  const results = inputs.map((input): OpResult => {
    const error = errorOf(input);
    return { ...idIn(input.input), ...(error && { error }) };
  });

  if (applied.size > 0) {
    await saveHome(tx, before, state);
    if (!member) await tx.insert(members).values({ userId, homeId, role: 'owner' });
    await tx.insert(appliedOps).values([...applied].map((id) => ({ homeId, id })));
  }
  return results;
}

export const createOps = ({ db, now }: { db: OpsDb; now: () => number }) => {
  /** The session's person, once the request names the same one: the cookie is every tab's (Auth). */
  const userIn = async (event: ApiEvent) => {
    const id = sessionIdIn(event);
    const userId = id && (await userOf(db, id, now()));
    if (!userId) throw new Refusal('auth.sessionExpired');
    const named = event.headers['renuix-person'];
    if (!named) throw new Refusal('api.requestInvalid');
    if (named !== userId) throw new Refusal('auth.otherPerson');
    return userId;
  };
  const ownHomeIn = async (event: ApiEvent) => {
    const userId = await userIn(event);
    const homeId = parsed(HomeId, () => event.pathParameters?.homeId);
    if (!(await withRetry(() => isMember(db, userId, homeId)))) throw new Refusal('api.notAMember');
    return homeId;
  };

  const routes: Record<string, (event: ApiEvent) => Promise<ApiResult>> = {
    'POST /mutations': async (event) => {
      const userId = await userIn(event);
      const batch = parsed(Batch, () => jsonIn(event));
      const run = () => db.transaction((tx) => mutate(tx, userId, batch, now()));
      const results = await withRetry(run).catch((err: unknown) => {
        // More than one transaction may write: the same ops pass in smaller batches.
        const { code } = rootCause(err) as { code?: string };
        throw code === TOO_LARGE ? new Refusal('api.batchTooLarge') : err;
      });
      return answer(200, { results });
    },
    'GET /homes': async (event) => {
      const userId = await userIn(event);
      return answer(200, { homes: await withRetry(() => homesOf(db, userId)) });
    },
    'GET /homes/{homeId}/nodes': async (event) => {
      const homeId = await ownHomeIn(event);
      return answer(200, { nodes: await withRetry(() => nodesOf(db, homeId)) });
    },
    'GET /homes/{homeId}/replacements': async (event) => {
      const homeId = await ownHomeIn(event);
      return answer(200, { replacements: await withRetry(() => replacementsOf(db, homeId)) });
    },
    'GET /homes/{homeId}/coefficients': async (event) => {
      const homeId = await ownHomeIn(event);
      return answer(200, { coefficients: await withRetry(() => coefficientsOf(db, homeId)) });
    },
  };

  return async (event: ApiEvent): Promise<ApiResult> => {
    try {
      if (isForgeable(event)) throw new Refusal('api.requestInvalid');
      return await routes[event.routeKey](event);
    } catch (err) {
      const { key } = err instanceof Refusal ? err : new Refusal('api.unavailable');
      if (!(err instanceof Refusal)) console.error(event.routeKey, rootCause(err));
      const cookies = key === 'auth.sessionExpired' ? CLEARED : undefined;
      return answer(REFUSALS[key], { error: key }, cookies);
    }
  };
};

export const handler = async (event: ApiEvent) => {
  const db = drizzle({ connection: { host: process.env.DSQL_ENDPOINT!, user: 'ops' } });
  try {
    return await createOps({ db, now: Date.now })(event);
  } finally {
    await db.$client.end();
  }
};
