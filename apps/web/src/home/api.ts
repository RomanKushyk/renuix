import type { Op } from '@renuix/core';

/** Why a request brought nothing: the API's own key, or `api.unavailable` when it did not answer. */
export class ApiError extends Error {
  constructor(
    readonly key: string,
    readonly status?: number,
    /** Given up after the longest silence, so the line may be too slow for what was sent. */
    readonly isSilent = false,
  ) {
    super(key);
  }
}

/** A server that does not answer is tried this often before anything is said, as TanStack Query does. */
export const SILENT_RETRIES = 3;

// API Gateway gives an integration 30 seconds and no more, so a later answer cannot come. Without
// this a request on a dead connection holds up every one behind it.
const LONGEST_SILENCE = 30_000;

// A request sent before a sign-in is answered that the session has expired, and that answer, coming
// after it, would be taken for the new session's [Auth]. So while a sign-in is checked none is open.
let checks = 0;
const open = new Set<AbortController>();
async function alone<T>(check: () => Promise<T>): Promise<T> {
  open.forEach((connection) => connection.abort());
  checks += 1;
  try {
    return await check();
  } finally {
    checks -= 1;
  }
}

/** What waits for the session: refused while one is being made, and then asked again as ever. */
async function ask(path: string, init?: RequestInit) {
  if (checks > 0) throw new ApiError('api.unavailable');
  const connection = new AbortController();
  open.add(connection);
  try {
    return await request(path, init, connection);
  } finally {
    open.delete(connection);
  }
}

/** Only the API's own words count: a proxy's page or the gateway's bare 429 is no answer from it. */
async function request(
  path: string,
  init?: RequestInit,
  connection = new AbortController(),
): Promise<Record<string, unknown>> {
  let status = 0;
  let body: unknown;
  let isSilent = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hear = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      isSilent = true;
      connection.abort();
    }, LONGEST_SILENCE);
  };
  try {
    hear();
    const response = await fetch(path, { ...init, signal: connection.signal });
    status = response.status;
    // Done, with nothing to say.
    if (status === 204) return {};
    // Counted from the last piece: a large home on a slow line takes longer, a dead one says nothing.
    const pieces = new TransformStream<Uint8Array, Uint8Array>({
      transform(piece, out) {
        hear();
        out.enqueue(piece);
      },
    });
    body = await new Response(response.body?.pipeThrough(pieces)).json();
  } catch {
    // The gateway refuses a body past its size before the API sees it, in words of its own.
    if (status !== 413) throw new ApiError('api.unavailable', undefined, isSilent);
  } finally {
    clearTimeout(timer);
  }
  const answer = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (status === 200) return answer;
  if (typeof answer.error === 'string') throw new ApiError(answer.error);
  throw new ApiError(status === 413 ? 'api.batchTooLarge' : 'api.unavailable', status);
}

const posted = (body: object, headers?: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-csrf': '1', ...headers },
  body: JSON.stringify(body),
});

export interface Person {
  readonly userId: string;
  readonly email: string;
}
function personIn({ userId, email }: Record<string, unknown>): Person {
  if (typeof userId !== 'string' || typeof email !== 'string')
    throw new ApiError('api.unavailable');
  return { userId, email };
}

/** What the relay has to say. Its own word for a server that did not manage it is no answer, too. */
async function askRelay(path: string) {
  try {
    return await ask(`/auth/${path}`);
  } catch (error) {
    const isDown = error instanceof ApiError && error.key === 'auth.unavailable';
    throw isDown ? new ApiError('api.unavailable') : error;
  }
}

/** Who is signed in; the answer also moves the session's end [Auth]. */
export const readSession = async () => personIn(await askRelay('session'));

/** One step of signing in or out, or of a change of the passkeys. The gateway's own throttle has no key: it answers before the relay does. */
async function signInStep(path: string, body: object) {
  try {
    return await request(`/auth/${path}`, posted(body));
  } catch (error) {
    const isThrottled = error instanceof ApiError && error.status === 429;
    throw isThrottled ? new ApiError('auth.tooManyAttempts') : error;
  }
}
const textIn = async (step: Promise<Record<string, unknown>>, name: string) => {
  const { [name]: text } = await step;
  if (typeof text !== 'string') throw new ApiError('api.unavailable');
  return text;
};
function optionsIn(options: unknown) {
  if (typeof options !== 'object' || options === null) throw new ApiError('api.unavailable');
  return options;
}
/** Sends a code, and answers with what it is checked against. */
export const sendCode = (email: string) => textIn(signInStep('code/start', { email }), 'challenge');
export const checkCode = async (step: { email: string; challenge: string; code: string }) =>
  personIn(await alone(() => signInStep('code/verify', step)));
/** What the browser is to sign with a passkey of this address, and what the relay checks it against. */
export async function startPasskey(email: string) {
  const { challenge, options } = await signInStep('passkey/start', { email });
  if (typeof challenge !== 'string') throw new ApiError('api.unavailable');
  return { challenge, options: optionsIn(options) };
}
export const checkPasskey = async (step: {
  email: string;
  challenge: string;
  credential: object;
}) => personIn(await alone(() => signInStep('passkey/verify', step)));
/** What the browser is to make a new passkey from. */
export const startNewPasskey = async () =>
  optionsIn((await signInStep('passkey/register/start', {})).options);
export const addPasskey = async (credential: object) =>
  void (await signInStep('passkey/register/verify', { credential }));
/** One as the relay lists it; one it knows no more of has no name [Auth]. */
export interface Passkey {
  readonly id: string;
  readonly name: string | null;
  readonly addedAt: string;
}
/** The person's own, the oldest first. */
export async function readPasskeys(): Promise<readonly Passkey[]> {
  const { passkeys } = await askRelay('passkeys');
  if (!Array.isArray(passkeys)) throw new ApiError('api.unavailable');
  return passkeys;
}
export const deletePasskey = async (id: string) =>
  void (await signInStep('passkey/delete', { id }));
/** Ends the session. A read of it that began before would sign the person in again, so none is open. */
export const endSession = async () => void (await alone(() => signInStep('sign-out', {})));
/** Where Google is waiting. */
export const startGoogle = () => textIn(signInStep('google/start', {}), 'url');
/** What Google's return address carried: a code, or why there is none. */
export const checkGoogle = async (carried: object) =>
  personIn(await alone(() => signInStep('google/verify', carried)));

/** Whose changes or homes a request is about: the cookie is every tab's, so it does not say [Auth]. */
const named = (userId: string) => ({ 'renuix-person': userId });

/** The records of one read, by id. */
export async function read<T>(userId: string, path: string, name: string) {
  const { [name]: records } = await ask(path, { headers: named(userId) });
  if (typeof records !== 'object' || records === null) throw new ApiError('api.unavailable');
  return records as Readonly<Record<string, T>>;
}

/** The error of each op, in their order; null for one that is stored. */
export async function mutate(
  userId: string,
  homeId: string,
  ops: readonly Op[],
): Promise<(string | null)[]> {
  const { results } = await ask('/mutations', posted({ homeId, ops }, named(userId)));
  if (!Array.isArray(results) || results.length !== ops.length)
    throw new ApiError('api.unavailable');
  return results.map((result: { error?: string }) => result.error ?? null);
}
