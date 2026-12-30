import {
  apply,
  emptyHome,
  isTooFarAhead,
  parseOp,
  send,
  startClock,
  type HomeState,
  type Op,
  type Stamp,
} from '@renuix/core';

export const T = Date.parse('2026-12-23T10:00:00.000Z');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const [HOME, KITCHEN, SHELF, BOX, FILTER, LOG, PLACE] = [1, 2, 3, 4, 5, 6, 7].map(id) as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

export const OLENA = { userId: id(101), email: 'olena@example.com' };
/** Someone else, with no home. */
export const TARAS = { userId: id(102), email: 'taras@example.com' };
/** The one that signs in, to whichever address it was sent. */
export const CODE = '40718295';
/** What the relay hands the browser to sign in with, as Cognito gives it (infra/src/auth.ts). */
export const SIGN_IN_OPTIONS = {
  challenge: 'c2lnbi1pbg',
  rpId: 'dev.renuix.com',
  allowCredentials: [{ type: 'public-key', id: 'a2V5LW9uZQ' }],
  userVerification: 'preferred',
};
/** And to add a key with: the one it already has is excluded, so that it is not added twice. */
export const ADD_OPTIONS = {
  challenge: 'YWRkLWtleQ',
  rp: { id: 'dev.renuix.com', name: 'Renuix' },
  user: { id: 'b2xlbmE', name: OLENA.email, displayName: OLENA.email },
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  excludeCredentials: [{ type: 'public-key', id: 'a2V5LW9uZQ' }],
};

const json = (status: number, body: object) => new Response(JSON.stringify(body), { status });
type Request = { method: string; path: string };
type Answer = Response | 'lost' | 'down' | 'silent' | undefined;

/** The API as `infra/src/ops.ts` answers it: core's `apply`, one result per op, a replay skipped; and
 *  signing in as `infra/src/auth.ts` does. The home is Olena's, or of whoever makes the first one. */
export function fakeServer() {
  let state: HomeState = emptyHome(HOME);
  let owner = OLENA.userId;
  let clock = startClock('00000000000000FF');
  const applied = new Set<string>();
  const batches: Op[][] = [];
  const asked: { path: string; body: Record<string, string | object> }[] = [];
  const spent = new Set<string>();
  let signIns = 0;

  const mutate = (ops: Op[]) =>
    ops.map((input) => {
      const parsed = parseOp(input);
      if (!parsed.ok) return { id: input.id, error: parsed.error };
      const { op } = parsed;
      if (applied.has(op.id)) return { id: op.id };
      if (isTooFarAhead(op.stamp, server.now)) return { id: op.id, error: 'op.stampAhead' };
      // The first home takes the id the page gave it.
      if (!state.home && op.op === 'home.create') state = emptyHome(op.home.id);
      const result = apply(state, op);
      if (!result.ok) return { id: op.id, error: result.error };
      state = result.state;
      applied.add(op.id);
      return { id: op.id };
    });

  const server = {
    /** Its own time, which a page's clock may run ahead of. */
    now: T,
    /** Whose live session the cookie names; null once it has ended. */
    who: OLENA as typeof OLENA | null,
    /** The session's cookie the browser holds, which only a sign-in writes (Auth). */
    cookie: 'session 0',
    /** The sign-in is more than an hour old, so Cognito wants another before it adds or deletes a
     *  passkey. Every sign-in clears it. */
    overAnHour: false,
    /** What the relay lists as the passkeys of whoever is signed in: one is added by a registration,
     *  and taken out by a delete (infra/src/auth.ts). */
    passkeys: [] as { id: string; name: string | null; addedAt: string }[],
    /** Whose the home is: whoever made the first one, or the one this is set to. */
    get owner() {
      return owner;
    },
    set owner(userId: string) {
      owner = userId;
    },
    /** Every step of a sign-in that arrived. */
    asked,
    /** Where the browser is sent for Google. */
    googleUrl: 'https://auth.example.com/oauth2/authorize',
    /** The most ops one transaction holds. */
    fits: 500,
    /** Every batch that arrived, answered or not. */
    batches,
    get state() {
      return state;
    },
    /** What another device does. */
    writes(write: (base: { id: string; stamp: Stamp }) => Op) {
      const sent = send(clock, server.now);
      clock = sent.clock;
      const [result] = mutate([write({ id: crypto.randomUUID(), stamp: sent.stamp })]);
      if (result?.error) throw new Error(result.error);
    },
    /**
     * Asked before each request; what it returns takes the answer's place. `lost` is applied and
     * never answered, `down` never arrives, `silent` keeps the connection and says nothing.
     */
    before: (() => undefined) as (request: Request) => Answer,
    /** Awaited after the answer is made and before it leaves, so it can arrive late. */
    late: (async () => {}) as (request: Request) => Promise<void>,
    fetch: async (path: string, init: RequestInit = {}): Promise<Response> => {
      const request = { method: init.method ?? 'GET', path };
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      if (path.startsWith('/auth/') && body) asked.push({ path, body });
      else if (body) batches.push(body.ops);
      const instead = server.before(request);
      if (instead === 'silent')
        return new Promise((_, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      if (instead === 'down') throw new TypeError('Failed to fetch');
      const answer =
        instead instanceof Response
          ? instead
          : request.method === 'POST' && new Headers(init.headers).get('x-csrf') !== '1'
            ? json(400, { error: 'auth.requestInvalid' })
            : path.startsWith('/auth/')
              ? signIn(path, body)
              : respond(path, body, new Headers(init.headers).get('renuix-person'));
      await server.late(request);
      if (instead === 'lost') throw new TypeError('Failed to fetch');
      return answer;
    },
  };

  const signIn = (path: string, body: Record<string, string> = {}) => {
    const person = [OLENA, TARAS].find(({ email }) => email === body.email);
    const said = (who: typeof OLENA) =>
      json(200, { ...who, expiresAt: '2027-03-23T10:00:00.000Z' });
    const as = (who: typeof OLENA) => {
      server.who = who;
      server.cookie = `session ${++signIns}`;
      server.overAnHour = false;
      return said(who);
    };
    switch (path) {
      case '/auth/session':
        return server.who ? said(server.who) : json(401, { error: 'auth.sessionExpired' });
      case '/auth/code/start':
        return json(200, { challenge: `challenge ${asked.length}` });
      case '/auth/code/verify':
        if (body.code !== CODE) return json(401, { error: 'auth.codeWrong' });
        return as(person ?? { userId: id(103), email: body.email! });
      case '/auth/passkey/start':
        // As for a code, an address with no account is answered like any other.
        return json(200, { challenge: `challenge ${asked.length}`, options: SIGN_IN_OPTIONS });
      case '/auth/passkey/verify':
        if (!('credential' in body)) return json(400, { error: 'auth.requestInvalid' });
        return as(person ?? { userId: id(103), email: body.email! });
      case '/auth/passkey/register/start':
      case '/auth/passkey/register/verify':
        if (!server.who) return json(401, { error: 'auth.sessionExpired' });
        if (server.overAnHour) return json(403, { error: 'auth.signInAgain' });
        if (path.endsWith('/start')) return json(200, { options: ADD_OPTIONS });
        if (!('credential' in body)) return json(400, { error: 'auth.requestInvalid' });
        // The key is added, listed under the name of where it is kept, and there is nothing to say.
        server.passkeys.push({
          id: (body.credential as unknown as { id: string }).id,
          name: 'Google Password Manager',
          addedAt: new Date(server.now).toISOString(),
        });
        return new Response(null, { status: 204 });
      case '/auth/passkeys':
        return server.who
          ? json(200, { passkeys: server.passkeys })
          : json(401, { error: 'auth.sessionExpired' });
      case '/auth/passkey/delete': {
        if (!server.who) return json(401, { error: 'auth.sessionExpired' });
        if (server.overAnHour) return json(403, { error: 'auth.signInAgain' });
        const key = server.passkeys.findIndex(({ id }) => id === body.id);
        if (key < 0) return json(404, { error: 'auth.passkeyUnknown' });
        server.passkeys.splice(key, 1);
        return new Response(null, { status: 204 });
      }
      case '/auth/sign-out':
        // Also for a session that has ended: there is nothing left to end.
        server.who = null;
        return new Response(null, { status: 204 });
      case '/auth/google/start':
        return json(200, { url: server.googleUrl });
      case '/auth/google/verify':
        // The code names who picked an account at Google, and works once.
        if (!body.code || spent.has(body.code)) return json(401, { error: 'auth.googleRefused' });
        spent.add(body.code);
        return as(body.code.startsWith('taras') ? TARAS : OLENA);
      default:
        throw new Error(`no route ${path}`);
    }
  };

  const respond = (
    path: string,
    body: { homeId: string; ops: Op[] } | undefined,
    named: string | null,
  ) => {
    if (!server.who) return json(401, { error: 'auth.sessionExpired' });
    if (!named) return json(400, { error: 'api.requestInvalid' });
    if (named !== server.who.userId) return json(403, { error: 'auth.otherPerson' });
    if (!state.home) owner = server.who.userId;
    if (server.who.userId !== owner)
      return path === '/homes' ? json(200, { homes: {} }) : json(403, { error: 'api.notAMember' });
    if (body) {
      if (body.ops.length > server.fits) return json(413, { error: 'api.batchTooLarge' });
      return json(200, { results: mutate(body.ops) });
    }
    if (path === '/homes')
      return json(200, { homes: state.home ? { [state.homeId]: state.home } : {} });
    if (!state.home) return json(403, { error: 'api.notAMember' });
    const part = path.split('/').at(-1) as 'nodes' | 'replacements' | 'coefficients';
    return json(200, { [part]: state[part] });
  };

  return server;
}

/** A home with a kitchen, a shelf and a box in it, and a filter on the shelf. */
export function furnished() {
  const server = fakeServer();
  const node = (value: object) =>
    server.writes((base) => ({ ...base, op: 'node.create', node: value }) as Op);
  server.writes((base) => ({
    ...base,
    op: 'home.create',
    home: { id: HOME, name: 'Home', currency: 'UAH' },
  }));
  node({ id: KITCHEN, kind: 'room', parentId: HOME, name: 'Kitchen' });
  node({ id: SHELF, kind: 'place', parentId: KITCHEN, name: 'Shelf' });
  node({ id: BOX, kind: 'place', parentId: KITCHEN, name: 'Box' });
  node({
    id: FILTER,
    kind: 'consumable',
    parentId: SHELF,
    name: 'Filter',
    interval: { value: 180, unit: 'days' },
  });
  return server;
}
