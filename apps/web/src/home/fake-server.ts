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

const json = (status: number, body: object) => new Response(JSON.stringify(body), { status });
type Request = { method: string; path: string };
type Answer = Response | 'lost' | 'down' | 'silent' | undefined;

/** The API as `infra/src/ops.ts` answers it: core's `apply`, one result per op, a replay skipped. */
export function fakeServer() {
  let state: HomeState = emptyHome(HOME);
  let clock = startClock('00000000000000FF');
  const applied = new Set<string>();
  const batches: Op[][] = [];

  const mutate = (ops: Op[]) =>
    ops.map((input) => {
      const parsed = parseOp(input);
      if (!parsed.ok) return { id: input.id, error: parsed.error };
      const { op } = parsed;
      if (applied.has(op.id)) return { id: op.id };
      if (isTooFarAhead(op.stamp, server.now)) return { id: op.id, error: 'op.stampAhead' };
      const result = apply(state, op);
      if (!result.ok) return { id: op.id, error: result.error };
      state = result.state;
      applied.add(op.id);
      return { id: op.id };
    });

  const server = {
    /** Its own time, which a page's clock may run ahead of. */
    now: T,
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
      if (body) batches.push(body.ops);
      const instead = server.before(request);
      if (instead === 'silent')
        return new Promise((_, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      if (instead === 'down') throw new TypeError('Failed to fetch');
      const answer = instead instanceof Response ? instead : respond(path, body);
      await server.late(request);
      if (instead === 'lost') throw new TypeError('Failed to fetch');
      return answer;
    },
  };

  const respond = (path: string, body?: { homeId: string; ops: Op[] }) => {
    if (body) {
      if (body.ops.length > server.fits) return json(413, { error: 'api.batchTooLarge' });
      return json(200, { results: mutate(body.ops) });
    }
    if (path === '/homes') return json(200, { homes: state.home ? { [HOME]: state.home } : {} });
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
