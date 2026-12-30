// @vitest-environment jsdom
import type { Op } from '@renuix/core';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOX,
  FILTER,
  HOME,
  KITCHEN,
  LOG,
  OLENA,
  PLACE,
  SHELF,
  T,
  fakeServer,
  furnished,
} from './fake-server';
import { type Views, createOutbox } from './outbox';
import { setPerson } from './person';
import { useHome } from './use-home';

let server: ReturnType<typeof furnished>;
const serve = (next: typeof server) => {
  server = next;
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => server.fetch(path, init));
};
beforeEach(() => {
  vi.useFakeTimers({ now: T });
  serve(furnished());
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms = 50) => act(() => vi.advanceTimersByTimeAsync(ms));
const connection = (is: 'online' | 'offline') => act(() => window.dispatchEvent(new Event(is)));
/** The person comes back to the page, so it reads again. */
const look = () => act(() => window.dispatchEvent(new Event('visibilitychange')));

/** One open page: a query cache and a clock of its own. `names` is every name of the kitchen drawn. */
async function open() {
  const queryClient = new QueryClient();
  setPerson(queryClient, OLENA.userId);
  const names: (string | undefined)[] = [];
  const { result } = renderHook(
    () => {
      const home = useHome(HOME);
      names.push(home.state.nodes[KITCHEN]?.value.name);
      return home;
    },
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    },
  );
  await pass();
  return {
    names,
    get home() {
      return result.current;
    },
    get kitchen() {
      return result.current.state.nodes[KITCHEN]?.value.name;
    },
    change: (write: Parameters<typeof result.current.change>[0]) => {
      let answer: ReturnType<typeof result.current.change>;
      act(() => {
        answer = result.current.change(write);
      });
      return answer!;
    },
    retry: () => act(() => result.current.retry()),
    dismiss: (about: string) => act(() => result.current.dismiss(about)),
  };
}
type Write = Parameters<Awaited<ReturnType<typeof open>>['change']>[0];

const rename =
  (nodeId: string, name: string): Write =>
  (base) => ({ ...base, op: 'node.update', nodeId, fields: { name } });
const move =
  (nodeId: string, parentId: string): Write =>
  (base) => ({ ...base, op: 'node.move', nodeId, parentId });
const addPlace: Write = (base) => ({
  ...base,
  op: 'node.create',
  node: { id: PLACE, kind: 'place', parentId: KITCHEN, name: 'Drawer' },
});
const addItem: Write = (base) => ({
  ...base,
  op: 'node.create',
  node: {
    id: PLACE,
    kind: 'consumable',
    parentId: SHELF,
    name: 'Bag',
    interval: { value: 90, unit: 'days' },
  },
});
const replace: Write = (base) => ({
  ...base,
  op: 'replacement.log',
  replacement: { id: LOG, consumableId: FILTER, date: '2026-12-23', product: {} },
});

const idsOf = (ops: Op[] = []) => ops.map((op) => op.id);
const isChange = ({ method }: { method: string }) => method === 'POST';
const deferred = () => {
  let release = () => {};
  const until = new Promise<void>((resolve) => (release = resolve));
  return { until, release };
};
const refusedWith = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status });
/** The next request is taken and applied, and its answer stops after the headers. */
const stallNextAnswer = () => {
  const fetch = server.fetch;
  server.fetch = async (path, init) => {
    const { status } = await fetch(path, init);
    server.fetch = fetch;
    const body = new ReadableStream({
      start(out) {
        init?.signal?.addEventListener('abort', () => out.error(new Error('aborted')));
      },
    });
    return new Response(body, { status });
  };
};

describe('a home', () => {
  it('is read whole, a part at a time', async () => {
    server.writes((base) => replace(base, server.state));
    const page = await open();
    expect(page.home.state).toEqual({ ...server.state, labels: {} });
    expect(page.home.reads.nodes).toEqual({ known: true, error: null });
  });

  it('that is made here is shown before the server has it, with what is put in it', async () => {
    serve(fakeServer());
    const page = await open();
    act(() => onlineManager.setOnline(false));
    page.change((base) => ({
      ...base,
      op: 'home.create',
      home: { id: HOME, name: 'Home', currency: 'UAH' },
    }));
    page.change((base) => ({
      ...base,
      op: 'node.create',
      node: { id: KITCHEN, kind: 'room', parentId: HOME, name: 'Kitchen' },
    }));
    expect([page.home.state.home?.value.name, page.kitchen]).toEqual(['Home', 'Kitchen']);
    act(() => onlineManager.setOnline(true));
    await pass();
    expect(page.home.state).toEqual({ ...server.state, labels: {} });
    expect(page.home.reads.nodes).toEqual({ known: true, error: null });
  });

  it('is asked for again when a read hangs', async () => {
    server.before = () => 'silent';
    const page = await open();
    server.before = () => undefined;
    await pass(32_000);
    expect(page.kitchen).toBe('Kitchen');
  });

  it('of nobody, or of somebody else, is no access', async () => {
    serve(fakeServer());
    const page = await open();
    expect(page.home.reads.homes).toEqual({ known: true, error: null });
    expect(page.home.reads.nodes).toEqual({ known: false, error: 'api.notAMember' });
  });

  it('that was made here says so when access to it goes', async () => {
    serve(fakeServer());
    const page = await open();
    page.change((base) => ({
      ...base,
      op: 'home.create',
      home: { id: HOME, name: 'Home', currency: 'UAH' },
    }));
    await pass();
    expect(page.home.reads.nodes).toEqual({ known: true, error: null });
    // Between the reads of one refresh, so the parts are still answered.
    server.before = ({ path }) =>
      path === '/homes' ? new Response(JSON.stringify({ homes: {} }), { status: 200 }) : undefined;
    look();
    await pass();
    expect(page.home.state.home).toBeNull();
    expect(page.home.reads.nodes.error).toBe('api.notAMember');
  });
});

describe('a change', () => {
  it('is on screen at once, and a read that overtakes its answer does not bring the old value', async () => {
    const page = await open();
    const [answer, reread] = [deferred(), deferred()];
    // The read is made before the change is stored, and arrives first.
    server.late = (request) => (isChange(request) ? answer.until : Promise.resolve());
    server.before = (request) => (isChange(request) ? 'down' : undefined);
    look();
    page.change(rename(KITCHEN, 'Cookhouse'));
    expect(page.kitchen).toBe('Cookhouse');
    const from = page.names.length;
    await pass();

    // Stored now, and the read that follows the answer is slow.
    server.before = () => undefined;
    server.late = (request) => (isChange(request) ? answer.until : reread.until);
    await pass(1000);
    answer.release();
    await pass();
    expect(server.state.nodes[KITCHEN]?.value.name).toBe('Cookhouse');
    expect(page.kitchen).toBe('Cookhouse');
    reread.release();
    await pass();
    expect(new Set(page.names.slice(from))).toEqual(new Set(['Cookhouse']));
  });

  it('stays when the read after its answer fails', async () => {
    const page = await open();
    server.before = (request) => (isChange(request) ? undefined : 'down');
    page.change(rename(KITCHEN, 'Cookhouse'));
    await pass(60_000);
    expect(server.state.nodes[KITCHEN]?.value.name).toBe('Cookhouse');
    expect(page.kitchen).toBe('Cookhouse');
  });

  it('gives way to a later one from another device, once that is read', async () => {
    const page = await open();
    page.change(rename(KITCHEN, 'Cookhouse'));
    await pass();
    server.now = T + 1000;
    server.writes((base) => rename(KITCHEN, 'Galley')(base, server.state));
    look();
    await pass();
    expect(page.kitchen).toBe('Galley');
  });

  it('that breaks a rule is refused here, and is not sent', async () => {
    const page = await open();
    const shelfInItself = page.change(move(SHELF, SHELF));
    expect(shelfInItself).toEqual({ ok: false, error: 'nesting.ownParent' });
    expect(page.change(rename(KITCHEN, 'a\0b'))).toEqual({
      ok: false,
      error: 'op.unstorableText',
    });
    await pass();
    expect(server.batches).toEqual([]);
  });

  it('is stamped after what the page has read, though its own clock is slow', async () => {
    server.now = T + 60 * 60_000;
    server.writes((base) => rename(KITCHEN, 'Galley')(base, server.state));
    const page = await open();
    page.change(rename(KITCHEN, 'Cookhouse'));
    expect(page.kitchen).toBe('Cookhouse');
    await pass();
    expect(server.state.nodes[KITCHEN]?.value.name).toBe('Cookhouse');
  });
});

describe('a change with no answer', () => {
  it.each(['lost', 'down'] as const)(
    'is sent again under its id, before what is behind it: %s',
    async (how) => {
      const page = await open();
      server.before = (request) => (isChange(request) ? how : undefined);
      page.change(replace);
      page.change(rename(KITCHEN, 'Cookhouse'));
      await pass();
      const [first] = server.batches[0]!;
      server.before = () => undefined;
      await pass(5000);
      const sent = server.batches.map(idsOf);
      expect(sent.length).toBeGreaterThan(1);
      for (const batch of sent) expect(batch[0]).toBe(first!.id);
      expect(Object.keys(server.state.replacements)).toEqual([LOG]);
      expect(server.state.nodes[KITCHEN]?.value.name).toBe('Cookhouse');
      expect(page.home.said(FILTER)).toBeNull();
    },
  );

  it('is tried without a word at first, then said, and still tried', async () => {
    const page = await open();
    server.before = (request) => (isChange(request) ? 'down' : undefined);
    page.change(replace);
    await pass(6000);
    expect(page.home.said(FILTER)).toBeNull();
    await pass(2000);
    expect(page.home.said(FILTER)).toMatchObject({ error: 'api.unavailable' });
    expect(page.home.state.replacements[LOG]).toBeDefined();
    server.before = () => undefined;
    await pass(30_000);
    expect(page.home.said(FILTER)).toBeNull();
    expect(server.state.replacements[LOG]).toBeDefined();
  });

  it('is not waited for longer than the API can take', async () => {
    const page = await open();
    server.before = (request) => (isChange(request) ? 'silent' : undefined);
    page.change(replace);
    await pass();
    server.before = () => undefined;
    await pass(29_000);
    expect(server.batches).toHaveLength(1);
    await pass(3000);
    expect(server.state.replacements[LOG]).toBeDefined();
  });

  it('is sent again when its answer breaks off half way', async () => {
    const page = await open();
    stallNextAnswer();
    page.change(replace);
    page.change(rename(KITCHEN, 'Cookhouse'));
    await pass(35_000);
    expect(server.batches.map(idsOf)[1]?.[0]).toBe(server.batches[0]![0]!.id);
    expect(server.state.nodes[KITCHEN]?.value.name).toBe('Cookhouse');
    expect(Object.keys(server.state.replacements)).toEqual([LOG]);
  });

  it('is not said to have failed again before it is tried on a new connection', async () => {
    const page = await open();
    server.before = (request) => (isChange(request) ? 'down' : undefined);
    page.change(replace);
    await pass(10_000);
    expect(page.home.said(FILTER)).toMatchObject({ error: 'api.unavailable' });
    connection('offline');
    const answer = deferred();
    server.before = () => undefined;
    server.late = () => answer.until;
    connection('online');
    await pass();
    expect(page.home.said(FILTER)).toBeNull();
    answer.release();
    await pass();
  });

  it('is the case, too, when something else than the API answers', async () => {
    const page = await open();
    server.before = (request) =>
      isChange(request) ? new Response('<html>Sign in to the hotel</html>') : undefined;
    page.change(replace);
    await pass(10_000);
    expect(page.home.said(FILTER)).toMatchObject({ error: 'api.unavailable' });
    server.before = () => undefined;
    await pass(30_000);
    expect(page.home.said(FILTER)).toBeNull();
  });
});

describe('a change the server refuses', () => {
  it('is taken back with its reason, and the ones behind it are sent', async () => {
    const page = await open();
    // Another device has put the shelf in the box; this page has not read it.
    server.writes((base) => move(SHELF, BOX)(base, server.state));
    page.change(move(BOX, SHELF));
    page.change(rename(KITCHEN, 'Cookhouse'));
    expect(page.home.state.nodes[BOX]?.value.parentId).toBe(SHELF);
    await pass();
    expect(page.home.state.nodes[BOX]?.value.parentId).toBe(KITCHEN);
    expect(page.home.state.nodes[SHELF]?.value.parentId).toBe(BOX);
    expect(page.home.said(BOX)).toMatchObject({
      error: 'nesting.ownDescendant',
      op: { op: 'node.move', nodeId: BOX },
    });
    expect(page.home.said(SHELF)).toBeNull();
    expect(server.state.nodes[KITCHEN]?.value.name).toBe('Cookhouse');
  });

  it('is forgotten once the same thing is changed again', async () => {
    const page = await open();
    server.writes((base) => move(SHELF, BOX)(base, server.state));
    page.change(move(BOX, SHELF));
    await pass();
    expect(page.home.said(BOX)).not.toBeNull();
    page.change(rename(BOX, 'Crate'));
    expect(page.home.said(BOX)).toBeNull();
  });

  it('is forgotten when the page has done what its words offer', async () => {
    const page = await open();
    server.writes((base) => move(SHELF, BOX)(base, server.state));
    page.change(move(BOX, SHELF));
    await pass();
    page.dismiss(SHELF);
    expect(page.home.said(BOX)).not.toBeNull();
    page.dismiss(BOX);
    expect(page.home.said(BOX)).toBeNull();
  });

  it('is said by the first of those about one thing: the rest follow from it', async () => {
    const page = await open();
    server.before = (request) =>
      isChange(request) ? refusedWith(400, 'api.requestInvalid') : undefined;
    connection('offline');
    page.change(addItem);
    page.change((base) => ({
      ...base,
      op: 'replacement.log',
      replacement: { id: LOG, consumableId: PLACE, date: '2026-12-23', product: {} },
    }));
    connection('online');
    await pass();
    expect(page.home.said(PLACE)).toMatchObject({ op: { op: 'node.create' } });
  });

  it('about a replacement is kept for its item', async () => {
    server.writes((base) => replace(base, server.state));
    const page = await open();
    server.before = (request) =>
      isChange(request) ? refusedWith(403, 'api.notAMember') : undefined;
    page.change((base) => ({ ...base, op: 'replacement.delete', replacementId: LOG }));
    await pass();
    expect(page.home.said(FILTER)).toMatchObject({ error: 'api.notAMember' });
    expect(page.home.state.replacements[LOG]?.deleted).toBe(false);
  });
});

describe('what has no row to say it on', () => {
  const deleted =
    (nodeId: string): Write =>
    (base) => ({ ...base, op: 'node.delete', nodeId });
  const elsewhere = (write: Write) => server.writes((base) => write(base, server.state));

  it('is an add that was refused, by the name that was typed', async () => {
    const page = await open();
    server.before = (request) =>
      isChange(request) ? refusedWith(400, 'op.parentNotFound') : undefined;
    page.change(addPlace);
    page.change(rename(PLACE, 'Top drawer'));
    await pass();
    expect(page.home.astray).toEqual([{ about: PLACE, name: 'Drawer' }]);
  });

  it('is an add that a fast clock holds, until the person tries again', async () => {
    const page = await open();
    vi.setSystemTime(T + 60 * 60_000);
    page.change(addPlace);
    await pass();
    expect(page.home.astray).toEqual([{ about: PLACE, name: 'Drawer' }]);
    vi.setSystemTime(T + 60_000);
    server.now = T + 60_000;
    page.retry();
    await pass();
    expect(page.home.astray).toEqual([]);
  });

  it('is an add into a place that was deleted elsewhere, though it was stored', async () => {
    const page = await open();
    elsewhere(deleted(KITCHEN));
    page.change(addPlace);
    await pass();
    expect(server.state.nodes[PLACE]).toBeDefined();
    expect(page.home.said(PLACE)).toMatchObject({
      error: 'lost.added',
      op: { op: 'node.create' },
    });
    expect(page.home.astray).toEqual([{ about: PLACE, name: 'Drawer' }]);
  });

  it('is a move into such a place, and stays said while other things change', async () => {
    const page = await open();
    elsewhere(deleted(SHELF));
    page.change(move(BOX, SHELF));
    await pass();
    expect(page.home.said(BOX)).toMatchObject({ error: 'lost.moved', op: { op: 'node.move' } });
    page.change(rename(KITCHEN, 'Cookhouse'));
    await pass();
    look();
    await pass();
    expect(page.home.astray).toEqual([{ about: BOX, name: 'Box' }]);

    page.change(move(BOX, KITCHEN));
    expect(page.home.astray).toEqual([]);
    await pass();
    expect(page.home.said(BOX)).toBeNull();
    expect(page.home.state.nodes[BOX]?.value.parentId).toBe(KITCHEN);
  });

  it('is over for what was inside once the thing it stands in is moved out', async () => {
    const page = await open();
    elsewhere(deleted(SHELF));
    connection('offline');
    page.change(move(BOX, SHELF));
    page.change((base) => ({
      ...base,
      op: 'node.create',
      node: { id: PLACE, kind: 'place', parentId: BOX, name: 'Drawer' },
    }));
    connection('online');
    await pass();
    expect(page.home.astray.map(({ about }) => about)).toEqual([BOX, PLACE]);

    page.change(move(BOX, KITCHEN));
    await pass();
    expect(page.home.state.nodes[PLACE]?.value.parentId).toBe(BOX);
    expect(page.home.said(PLACE)).toBeNull();
    expect(page.home.astray).toEqual([]);
  });

  it('is over once somebody deletes the thing itself', async () => {
    const page = await open();
    elsewhere(deleted(KITCHEN));
    page.change(addPlace);
    await pass();
    // Later than the add, as its stamp has to say.
    server.now = T + 1000;
    elsewhere(deleted(PLACE));
    look();
    await pass();
    expect(page.home.astray).toEqual([]);
  });

  it('is named as it was last stored', async () => {
    const page = await open();
    elsewhere(deleted(KITCHEN));
    connection('offline');
    page.change(addPlace);
    page.change(rename(PLACE, 'Top drawer'));
    connection('online');
    await pass();
    expect(page.home.astray).toEqual([{ about: PLACE, name: 'Top drawer' }]);
  });

  it('is found though another change is made before that read is drawn', async () => {
    const outbox = createOutbox(
      async (ops) => ops.map(() => null),
      () => {},
    );
    const before = server.state;
    outbox.change({ shown: before, stored: before, isNeeded: () => true }, addPlace);
    await vi.advanceTimersByTimeAsync(0);
    server.writes((base) => addPlace(base, before));
    elsewhere(deleted(KITCHEN));
    const read: Views = {
      shown: server.state,
      stored: server.state,
      isNeeded: ({ storedAt }) => storedAt === undefined,
    };
    outbox.change(read, rename(FILTER, 'Sieve'));
    outbox.seen(read);
    expect(outbox.get().refused).toMatchObject([{ about: PLACE, error: 'lost.added' }]);
  });

  it('is told once: dismissed, it is not found again by the next read', async () => {
    const page = await open();
    elsewhere(deleted(KITCHEN));
    page.change(addPlace);
    await pass();
    expect(page.home.said(PLACE)).not.toBeNull();
    page.dismiss(PLACE);
    look();
    await pass();
    expect(page.home.said(PLACE)).toBeNull();
  });

  it('is not what a read had shown before its place was deleted, nor what was itself deleted', async () => {
    const page = await open();
    page.change(addPlace);
    page.change(move(BOX, SHELF));
    await pass();
    elsewhere(deleted(SHELF));
    elsewhere(deleted(PLACE));
    look();
    await pass();
    expect(page.home.state.nodes[SHELF]?.deleted).toBe(true);
    expect(page.home.astray).toEqual([]);
    expect(page.home.said(BOX)).toBeNull();
  });
});

describe('what a delete has no row to say it on', () => {
  const deleteShelf: Write = (base) => ({ ...base, op: 'node.delete', nodeId: SHELF });
  const restoreShelf: Write = (base) => ({ ...base, op: 'node.restore', nodeId: SHELF });
  const astray = [{ about: SHELF, name: 'Shelf' }];

  it('is an undo that was refused, while the place is still deleted', async () => {
    server.writes((base) => deleteShelf(base, server.state));
    const page = await open();
    server.before = (request) =>
      isChange(request) ? refusedWith(400, 'op.invalidEntity') : undefined;
    page.change(restoreShelf);
    await pass();
    expect(page.home.state.nodes[SHELF]?.deleted).toBe(true);
    expect(page.home.said(SHELF)).toMatchObject({ op: { op: 'node.restore' } });
    expect(page.home.astray).toEqual(astray);
  });

  it('is a delete that waits for a connection, until it is sent', async () => {
    const page = await open();
    connection('offline');
    page.change(deleteShelf);
    await pass();
    expect(page.home.said(SHELF)).toMatchObject({ waiting: true });
    expect(page.home.astray).toEqual(astray);
    connection('online');
    await pass();
    expect(server.state.nodes[SHELF]?.deleted).toBe(true);
    expect(page.home.astray).toEqual([]);
  });

  it('is a delete that cannot be sent, since the session has ended', async () => {
    const page = await open();
    server.before = (request) =>
      isChange(request) ? refusedWith(401, 'auth.sessionExpired') : undefined;
    page.change(deleteShelf);
    await pass();
    expect(page.home.said(SHELF)).toMatchObject({ error: 'auth.sessionExpired' });
    expect(page.home.astray).toEqual(astray);
  });

  it('is not a delete that is on its way, nor one that was refused: its row is back', async () => {
    const page = await open();
    server.before = (request) => (isChange(request) ? 'silent' : undefined);
    page.change(deleteShelf);
    await pass();
    expect(page.home.state.nodes[SHELF]?.deleted).toBe(true);
    expect(page.home.astray).toEqual([]);

    const other = await open();
    server.before = (request) =>
      isChange(request) ? refusedWith(400, 'op.invalidEntity') : undefined;
    other.change(deleteShelf);
    await pass();
    expect(other.home.state.nodes[SHELF]?.deleted).toBe(false);
    expect(other.home.said(SHELF)).toMatchObject({ op: { op: 'node.delete' } });
    expect(other.home.astray).toEqual([]);
  });
});

describe('a delete made again, when another device has deleted the thing since', () => {
  const isTakenOut = () => {
    const shelf = server.state.nodes[SHELF]!;
    return shelf.deleted && shelf.value.removedFromSpending;
  };
  const deleteShelf: Write = (base) => ({ ...base, op: 'node.delete', nodeId: SHELF });
  const elsewhere = () =>
    server.writes((base) => ({
      ...base,
      op: 'node.delete',
      nodeId: SHELF,
      removedFromSpending: true,
    }));

  it('leaves the prices as that device answered, once the clock is right', async () => {
    const page = await open();
    server.now = Date.now() - 10 * 60_000;
    page.change(deleteShelf);
    await pass();
    expect(page.home.said(SHELF)).toMatchObject({ error: 'op.stampAhead' });
    server.now = Date.now();
    elsewhere();
    await look();
    await pass();
    page.retry();
    await pass();
    expect(page.home.said(SHELF)).toBeNull();
    expect(isTakenOut()).toBe(true);
  });

  it('leaves them so after a refusal too', async () => {
    const page = await open();
    server.before = (request) =>
      isChange(request) ? refusedWith(400, 'op.invalidEntity') : undefined;
    page.change(deleteShelf);
    await pass();
    server.before = () => undefined;
    elsewhere();
    await look();
    await pass();
    act(() => page.home.again(SHELF));
    await pass();
    expect(page.home.said(SHELF)).toBeNull();
    expect(isTakenOut()).toBe(true);
  });

  it('is given up for what the person did to the thing next, and the rest is sent', async () => {
    const page = await open();
    server.now = Date.now() - 10 * 60_000;
    page.change(rename(KITCHEN, 'Pantry'));
    page.change(deleteShelf);
    await pass();
    server.now = Date.now();
    act(() => page.home.retry(SHELF));
    await pass();
    expect(server.state.nodes[KITCHEN]?.value.name).toBe('Pantry');
    expect(server.state.nodes[SHELF]?.deleted).toBe(false);
    expect(page.home.said(SHELF)).toBeNull();
  });

  it('gives its own answer where it brought the thing back first', async () => {
    elsewhere();
    const page = await open();
    server.now = Date.now() - 10 * 60_000;
    page.change((base) => ({ ...base, op: 'node.restore', nodeId: SHELF }));
    page.change(deleteShelf);
    await pass();
    server.now = Date.now();
    page.retry();
    await pass();
    expect(server.state.nodes[SHELF]?.deleted).toBe(true);
    expect(isTakenOut()).toBeFalsy();
  });
});

describe('what a coefficient has no row to say it on', () => {
  const HEAT = '00000000-0000-4000-8000-000000000060';
  const heat = { id: HEAT, name: 'Hot weather', factor: 0.7, scope: 'item' } as const;
  const addHeat: Write = (base) => ({ ...base, op: 'coefficient.create', coefficient: heat });
  const restoreHeat: Write = (base) => ({
    ...base,
    op: 'coefficient.restore',
    coefficientId: HEAT,
  });
  const elsewhere = (write: Write) => server.writes((base) => write(base, server.state));
  const refuseChanges = () => {
    server.before = (request) =>
      isChange(request) ? refusedWith(400, 'op.invalidEntity') : undefined;
  };
  /** The coefficient is there, deleted, before the page reads. */
  const deleted = () => {
    elsewhere(addHeat);
    elsewhere((base) => ({ ...base, op: 'coefficient.delete', coefficientId: HEAT }));
  };

  it('is an add that was refused, by the name that was typed', async () => {
    const page = await open();
    refuseChanges();
    page.change(addHeat);
    await pass();
    expect(page.home.state.coefficients[HEAT]).toBeUndefined();
    expect(page.home.said(HEAT)).toMatchObject({
      error: 'op.invalidEntity',
      op: { op: 'coefficient.create' },
    });
    expect(page.home.astray).toEqual([{ about: HEAT, name: 'Hot weather' }]);
  });

  it('is an undo that was refused, while the coefficient is still deleted', async () => {
    deleted();
    const page = await open();
    expect(page.home.state.coefficients[HEAT]?.deleted).toBe(true);
    refuseChanges();
    page.change(restoreHeat);
    await pass();
    expect(page.home.state.coefficients[HEAT]?.deleted).toBe(true);
    expect(page.home.astray).toEqual([{ about: HEAT, name: 'Hot weather' }]);
  });

  it('is told once: dismissed, it is not found again by the next read', async () => {
    deleted();
    const page = await open();
    refuseChanges();
    page.change(restoreHeat);
    await pass();
    expect(page.home.astray).not.toEqual([]);
    page.dismiss(HEAT);
    look();
    await pass();
    expect(page.home.astray).toEqual([]);
  });

  it('is over once the same thing is done again, and taken in', async () => {
    deleted();
    const page = await open();
    refuseChanges();
    page.change(restoreHeat);
    await pass();
    expect(page.home.astray).not.toEqual([]);
    server.before = () => undefined;
    page.change(restoreHeat);
    expect(page.home.astray).toEqual([]);
    await pass();
    expect(page.home.state.coefficients[HEAT]?.deleted).toBe(false);
  });

  it('is over once another device brings the coefficient back', async () => {
    deleted();
    const page = await open();
    refuseChanges();
    page.change(restoreHeat);
    await pass();
    expect(page.home.astray).not.toEqual([]);
    elsewhere(restoreHeat);
    look();
    await pass();
    expect(page.home.state.coefficients[HEAT]?.deleted).toBe(false);
    expect(page.home.astray).toEqual([]);
  });

  it('is not a change that was refused, since the row is there to say it', async () => {
    elsewhere(addHeat);
    const page = await open();
    refuseChanges();
    page.change((base) => ({
      ...base,
      op: 'coefficient.update',
      coefficientId: HEAT,
      fields: { name: 'Heat wave' },
    }));
    await pass();
    expect(page.home.state.coefficients[HEAT]?.value.name).toBe('Hot weather');
    expect(page.home.said(HEAT)).toMatchObject({
      error: 'op.invalidEntity',
      op: { op: 'coefficient.update' },
    });
    expect(page.home.astray).toEqual([]);
  });

  it('is not a delete that was refused either', async () => {
    elsewhere(addHeat);
    const page = await open();
    refuseChanges();
    page.change((base) => ({ ...base, op: 'coefficient.delete', coefficientId: HEAT }));
    await pass();
    expect(page.home.state.coefficients[HEAT]?.deleted).toBe(false);
    expect(page.home.said(HEAT)).not.toBeNull();
    expect(page.home.astray).toEqual([]);
  });
});

describe('a fast clock', () => {
  const HOUR = 60 * 60_000;

  it('has its changes held, then stamped anew in their order and sent', async () => {
    const page = await open();
    vi.setSystemTime(T + HOUR);
    // Both in one batch, so both are refused.
    connection('offline');
    page.change(addPlace);
    page.change(rename(PLACE, 'Top drawer'));
    connection('online');
    await pass();
    const [refused] = server.batches;
    expect(page.home.said(PLACE)).toMatchObject({ error: 'op.stampAhead' });
    expect(page.home.state.nodes[PLACE]).toBeUndefined();

    // Nothing goes on its own: only the person knows that the clock is right again.
    await pass(60_000);
    expect(server.batches).toHaveLength(1);

    vi.setSystemTime(T + 60_000);
    server.now = T + 60_000;
    page.retry();
    await pass();
    const again = server.batches[1]!;
    expect(idsOf(again).slice(0, 2)).toEqual(idsOf(refused));
    const stamps = again.map((op) => op.stamp);
    expect(stamps).toEqual([...stamps].sort());
    expect(Date.parse(stamps.at(-1)!.slice(0, 24))).toBeLessThan(T + 2 * 60_000);
    expect(server.state.nodes[PLACE]?.value.name).toBe('Top drawer');
    expect(page.home.state.nodes[PLACE]?.value.name).toBe('Top drawer');
    expect(page.home.said(PLACE)).toBeNull();
  });

  it('leaves the coefficients that another device gave an item while its change was held', async () => {
    const [HEAT, FAMILY] = ['d1', 'd2'].map((end) => `00000000-0000-4000-8000-0000000000${end}`);
    const tick =
      (...coefficientIds: (string | undefined)[]): Write =>
      (base) => ({ ...base, op: 'node.update', nodeId: FILTER, fields: { coefficientIds } });
    const page = await open();
    vi.setSystemTime(T + HOUR);
    page.change(tick(HEAT));
    await pass();
    expect(page.home.said(FILTER)).toMatchObject({ error: 'op.stampAhead' });

    server.writes((base) => tick(FAMILY)(base, server.state));
    look();
    await pass();
    vi.setSystemTime(T + 60_000);
    server.now = T + 60_000;
    page.retry();
    await pass();
    expect(server.state.nodes[FILTER]?.value).toMatchObject({ coefficientIds: [FAMILY, HEAT] });
  });

  /** Replaced is pressed while the clock is an hour fast, and held. */
  async function held() {
    const page = await open();
    vi.setSystemTime(T + HOUR);
    page.change(replace);
    await pass();
    expect(page.home.said(FILTER)).toMatchObject({ error: 'op.stampAhead' });
    return page;
  }
  const liveLogs = () => Object.values(server.state.replacements).filter((log) => !log.deleted);

  const again =
    (id: string, date: string): Write =>
    (base) => ({
      ...base,
      op: 'replacement.log',
      replacement: { id, consumableId: FILTER, date, product: {} },
    });

  it.each([
    ['Replaced again', again(PLACE, '2026-12-23')],
    ['its undo', (base) => ({ ...base, op: 'replacement.delete', replacementId: LOG })],
    ['a change of another thing', rename(KITCHEN, 'Cookhouse')],
  ] satisfies [string, Write][])('refuses %s while a change is held', async (_, write) => {
    const page = await held();
    expect(page.change(write)).toEqual({ ok: false, error: 'op.stampAhead' });
    vi.setSystemTime(T);
    page.retry();
    await pass();
    expect(liveLogs().map((log) => log.value.id)).toEqual([LOG]);
    expect(page.kitchen).toBe('Kitchen');
    expect(page.change(rename(KITCHEN, 'Cookhouse'))).toEqual({ ok: true });
  });

  it('that ran past midnight logs one replacement, today', async () => {
    const page = await open();
    vi.setSystemTime(T + 24 * HOUR);
    page.change(again(LOG, '2026-12-24'));
    await pass();
    vi.setSystemTime(T);
    page.change(again(PLACE, '2026-12-23'));
    page.retry();
    await pass();
    expect(liveLogs().map((log) => log.value.date)).toEqual(['2026-12-23']);
  });

  it('is not taken for no access when it made the home', async () => {
    serve(fakeServer());
    const page = await open();
    vi.setSystemTime(T + HOUR);
    page.change((base) => ({
      ...base,
      op: 'home.create',
      home: { id: HOME, name: 'Home', currency: 'UAH' },
    }));
    await pass();
    expect(page.home.said(HOME)).toMatchObject({ error: 'op.stampAhead' });
    expect(page.home.reads.nodes).toEqual({ known: false, error: null });
  });

  it('keeps what a label was pointed at after a change of time', async () => {
    const page = await open();
    const label = { token: 'A1', nodeId: SHELF, printedOn: '2026-12-23' };
    vi.setSystemTime(T + 299_000);
    page.change((base) => ({ ...base, op: 'label.create', label }));
    await pass();
    vi.setSystemTime(T + HOUR);
    page.change((base) => ({ ...base, op: 'label.point', token: 'A1', nodeId: BOX }));
    await pass();
    vi.setSystemTime(T);
    page.retry();
    await pass();
    expect(server.state.labels.A1?.value.nodeId).toBe(BOX);
  });

  it('that is still fast is refused again', async () => {
    const page = await open();
    vi.setSystemTime(T + HOUR);
    page.change(addPlace);
    await pass();
    page.retry();
    await pass();
    expect(server.batches).toHaveLength(2);
    expect(page.home.said(PLACE)).toMatchObject({ error: 'op.stampAhead' });
  });
});

describe('no connection', () => {
  it('leaves changes waiting, and they are sent once it is back', async () => {
    const page = await open();
    connection('offline');
    page.change(replace);
    page.change(rename(KITCHEN, 'Cookhouse'));
    await pass(60_000);
    expect(server.batches).toEqual([]);
    expect(page.home.offline).toBe(true);
    expect(page.home.said(FILTER)).toMatchObject({ waiting: true });
    expect(page.home.said(SHELF)).toBeNull();
    expect(page.kitchen).toBe('Cookhouse');

    connection('online');
    await pass();
    expect(server.batches).toHaveLength(1);
    expect([page.home.offline, page.home.said(FILTER)]).toEqual([false, null]);
    expect(server.state.nodes[KITCHEN]?.value.name).toBe('Cookhouse');
  });
});

describe('a batch too large', () => {
  it('goes in parts, in order, and nothing is said', async () => {
    const page = await open();
    server.fits = 2;
    connection('offline');
    const names = ['A', 'B', 'C', 'D', 'E'];
    names.forEach((name) => page.change(rename(KITCHEN, name)));
    connection('online');
    await pass();
    expect(server.batches.map((ops) => ops.length)).toEqual([5, 2, 2, 1]);
    expect(server.batches.slice(1).flatMap(idsOf)).toEqual(idsOf(server.batches[0]));
    expect(server.state.nodes[KITCHEN]?.value.name).toBe('E');
    expect(page.home.said(KITCHEN)).toBeNull();
  });

  it('is never more than the API takes at once', async () => {
    const page = await open();
    connection('offline');
    for (let i = 0; i < 501; i++) page.change(rename(KITCHEN, `Kitchen ${i}`));
    connection('online');
    await pass();
    expect(server.batches.map((ops) => ops.length)).toEqual([500, 1]);
  });
});

describe('a line too slow for the batch', () => {
  /** A page with this many changes made offline: a replacement, and then names for the kitchen. */
  async function offlineWith(count: number) {
    const page = await open();
    connection('offline');
    page.change(replace);
    for (let i = 1; i < count; i++) page.change(rename(KITCHEN, `Kitchen ${i}`));
    return page;
  }
  const sizes = () => server.batches.map((ops) => ops.length);
  const MINUTE = 60_000;

  it('carries them all in smaller ones, in their order and each once', async () => {
    const page = await offlineWith(500);
    const carries = 120;
    server.before = (request) =>
      isChange(request) && server.batches.at(-1)!.length > carries ? 'silent' : undefined;
    connection('online');
    await pass(5 * MINUTE);
    const arrived = server.batches.filter((ops) => ops.length <= carries);
    expect(arrived.flatMap(idsOf)).toEqual(idsOf(server.batches[0]));
    expect(server.state.nodes[KITCHEN]?.value.name).toBe('Kitchen 499');
    expect(page.home.said(KITCHEN)).toBeNull();
  });

  it('stores nothing twice when the batch arrived and its answer did not', async () => {
    const page = await offlineWith(8);
    stallNextAnswer();
    connection('online');
    await pass(MINUTE);
    expect(sizes()).toEqual([8, 4, 4]);
    expect(server.batches.slice(1).flatMap(idsOf)).toEqual(idsOf(server.batches[0]));
    expect(Object.keys(server.state.replacements)).toEqual([LOG]);
    expect(server.state.nodes[KITCHEN]?.value.name).toBe('Kitchen 7');
    expect([page.home.said(FILTER), page.home.said(KITCHEN)]).toEqual([null, null]);
  });

  it('sends larger ones again once the answers are quick', async () => {
    await offlineWith(100);
    server.before = (request) => (isChange(request) ? 'silent' : undefined);
    connection('online');
    await pass(10 * MINUTE);
    expect(sizes().slice(0, 8)).toEqual([100, 50, 25, 12, 6, 3, 1, 1]);
    const tried = server.batches.length;
    server.before = () => undefined;
    // The try still open goes unanswered, and the longest delay follows it.
    await pass(2 * MINUTE);
    expect(sizes().slice(tried)).toEqual([1, 2, 4, 8, 16, 32, 37]);
  });

  it('keeps the size that only just passes', async () => {
    await offlineWith(8);
    server.before = (request) =>
      isChange(request) && server.batches.at(-1)!.length > 2 ? 'silent' : undefined;
    server.late = (request) =>
      new Promise((resolve) => setTimeout(resolve, isChange(request) ? 12_000 : 0));
    connection('online');
    await pass(3 * MINUTE);
    expect(sizes()).toEqual([8, 4, 2, 2, 2, 2]);
  });

  it('is forgotten once everything is stored', async () => {
    const page = await offlineWith(8);
    server.before = (request) =>
      isChange(request) && server.batches.at(-1)!.length > 2 ? 'silent' : undefined;
    server.late = (request) =>
      new Promise((resolve) => setTimeout(resolve, isChange(request) ? 12_000 : 0));
    connection('online');
    await pass(3 * MINUTE);
    const tried = server.batches.length;
    server.before = () => undefined;
    connection('offline');
    for (let i = 0; i < 8; i++) page.change(rename(KITCHEN, `Galley ${i}`));
    connection('online');
    await pass(MINUTE);
    expect(sizes().slice(tried)).toEqual([8]);
  });

  it('is not what one small batch means for the many behind it', async () => {
    const page = await open();
    const answer = deferred();
    server.late = (request) => (isChange(request) ? answer.until : Promise.resolve());
    page.change(replace);
    for (let i = 0; i < 50; i++) page.change(rename(KITCHEN, `Kitchen ${i}`));
    await pass();
    answer.release();
    await pass();
    expect(sizes()).toEqual([1, 50]);
  });

  it('is not what a connection refused at once means', async () => {
    await offlineWith(8);
    server.before = (request) => (isChange(request) ? 'down' : undefined);
    connection('online');
    await pass(5000);
    server.before = () => undefined;
    await pass(5000);
    expect(server.batches.length).toBeGreaterThan(2);
    expect(new Set(sizes())).toEqual(new Set([8]));
  });

  it('is not what a connection that is gone means', async () => {
    await offlineWith(8);
    server.before = (request) => (isChange(request) ? 'silent' : undefined);
    connection('online');
    await pass();
    connection('offline');
    await pass(MINUTE);
    server.before = () => undefined;
    connection('online');
    await pass();
    expect(sizes()).toEqual([8, 8]);
  });
});

describe('a session that has ended', () => {
  it('is told apart from a server that does not answer, when reading', async () => {
    server.before = () => refusedWith(401, 'auth.sessionExpired');
    const ended = await open();
    expect(ended.home.reads.homes).toEqual({ known: false, error: 'auth.sessionExpired' });

    server.before = () => new Response('', { status: 503 });
    const silent = await open();
    expect(silent.home.reads.homes.error).toBeNull();
    await pass(10_000);
    expect(silent.home.reads.homes).toEqual({ known: false, error: 'api.unavailable' });
  });

  it('keeps what was read, and says that it is not new', async () => {
    const page = await open();
    server.before = () => refusedWith(401, 'auth.sessionExpired');
    look();
    await pass();
    expect(page.home.reads.nodes).toEqual({ known: true, error: 'auth.sessionExpired' });
    expect(page.kitchen).toBe('Kitchen');
  });

  it('holds the changes, and they are sent after signing in', async () => {
    const page = await open();
    server.before = () => refusedWith(401, 'auth.sessionExpired');
    page.change(replace);
    await pass(60_000);
    expect(server.batches).toHaveLength(1);
    expect(page.home.said(FILTER)).toMatchObject({ error: 'auth.sessionExpired' });
    expect(page.home.state.replacements[LOG]).toBeDefined();

    server.before = () => undefined;
    page.retry();
    await pass();
    expect(page.home.said(FILTER)).toBeNull();
    expect(server.state.replacements[LOG]).toBeDefined();
    expect(page.home.reads.nodes.error).toBeNull();
  });
});

describe('two pages of one browser', () => {
  it('that edit one field at one moment end with the same value', async () => {
    const [one, two] = [await open(), await open()];
    one.change(rename(KITCHEN, 'Cookhouse'));
    two.change(rename(KITCHEN, 'Galley'));
    await pass();
    look();
    await pass();
    const nodes = new Set(server.batches.flat().map((op) => op.stamp.slice(30)));
    expect(nodes.size).toBe(2);
    expect(one.kitchen).toBe(server.state.nodes[KITCHEN]?.value.name);
    expect(two.kitchen).toBe(one.kitchen);
  });
});
