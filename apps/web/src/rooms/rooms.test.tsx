// @vitest-environment jsdom
import { OpSchema, send, startClock, type Clock, type Op } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, T, fakeServer } from '../home/fake-server';
import { forgetHomes, resumeHomes } from '../home/use-home';

vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KITCHEN = id(10);
const HALLWAY = id(11);
const BEDROOM = id(12);
const PANTRY = id(13);
const GARAGE = id(14);
const SHELF = id(15);
const BOX = id(16);
const CLOSET = id(17);
const NIGHTSTAND = id(18);
const HUMIDIFIER = id(19);

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * 86_400_000).toISOString().slice(0, 10);
const room = (server: Server, nodeId: string, name: string) =>
  write(server, { op: 'node.create', node: { id: nodeId, kind: 'room', parentId: HOME, name } });
const place = (server: Server, kind: string, nodeId: string, parentId: string, name: string) =>
  write(server, { op: 'node.create', node: { id: nodeId, kind, parentId, name } });
let made = 100;
/** An item with a new id, replaced that many days ago, or never. */
function item(
  server: Server,
  parentId: string,
  name: string,
  interval: number,
  replacedAgo?: number,
) {
  const nodeId = id(made++);
  write(server, {
    op: 'node.create',
    node: {
      id: nodeId,
      kind: 'consumable',
      parentId,
      name,
      interval: { value: interval, unit: 'days' },
    },
  });
  if (replacedAgo !== undefined)
    write(server, {
      op: 'replacement.log',
      replacement: {
        id: crypto.randomUUID(),
        consumableId: nodeId,
        date: ago(replacedAgo),
        product: {},
      },
    });
}
/** A home with nothing in it yet. */
function emptyHome(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  return server;
}

// Read on 23.12.2026. The rooms stand in the person's own order: the pantry is first, though it was
// made fourth and comes last by its name.
//   Kitchen: Filter (overdue) on the shelf, Salt (due soon) in the box, Towel (OK): 3 items
//   Hallway: 4 items, none of them overdue or due soon    Pantry: nothing    Garage: 1 item
//   Bedroom: three levels down are a cartridge (overdue) and a pad (due soon), and a spray stands
//   in the room itself (overdue): 3 items, 2 overdue, 1 due soon
function world(): Server {
  made = 100;
  const server = emptyHome();
  room(server, KITCHEN, 'Kitchen');
  room(server, HALLWAY, 'Hallway');
  room(server, BEDROOM, 'Bedroom');
  room(server, PANTRY, 'Pantry');
  room(server, GARAGE, 'Garage');
  place(server, 'place', SHELF, KITCHEN, 'Shelf');
  place(server, 'place', BOX, KITCHEN, 'Box');
  item(server, SHELF, 'Filter', 180, 200);
  item(server, BOX, 'Salt', 100, 90);
  item(server, KITCHEN, 'Towel', 100, 10);
  item(server, HALLWAY, 'Mat', 20, 15);
  item(server, HALLWAY, 'Bulb', 365, 30);
  item(server, HALLWAY, 'Battery', 90);
  item(server, HALLWAY, 'Doorbell', 100, 5);
  place(server, 'place', CLOSET, BEDROOM, 'Closet');
  place(server, 'place', NIGHTSTAND, CLOSET, 'Nightstand');
  place(server, 'device', HUMIDIFIER, NIGHTSTAND, 'Humidifier');
  item(server, HUMIDIFIER, 'Cartridge', 100, 150);
  item(server, HUMIDIFIER, 'Pad', 100, 85);
  item(server, BEDROOM, 'Spray', 100, 120);
  item(server, GARAGE, 'Sealant', 365, 5);
  write(server, { op: 'node.move', nodeId: PANTRY, parentId: HOME, sortKey: 'a' });
  return server;
}

const ORDER = [PANTRY, KITCHEN, HALLWAY, BEDROOM, GARAGE].map((nodeId) => `/rooms/${nodeId}`);
const CARDS = [
  ['Kitchen, 1 overdue', KITCHEN],
  ['Hallway', HALLWAY],
  ['Bedroom, 2 overdue', BEDROOM],
  ['Pantry', PANTRY],
  ['Garage', GARAGE],
] as const;

let server: Server;
const serve = (next: Server) => {
  server = next;
  // The page keeps the time of the fake clock, which the server's own must not fall behind.
  server.now = Date.now();
};
const scrollTo = vi.fn();
const pages: Page[] = [];
const view = { width: 1440 };
const matches = (query: string) => {
  const found = /([\d.]+)(rem|px)/.exec(query);
  return found ? view.width >= Number(found[1]) * (found[2] === 'rem' ? 16 : 1) : false;
};

beforeEach(() => {
  vi.useFakeTimers({ now: T, shouldAdvanceTime: true });
  serve(world());
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => server.fetch(path, init));
  vi.stubGlobal('scrollTo', scrollTo);
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return matches(query);
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  // A closed page takes its unsent changes with it, or the next test's server would get them.
  pages.splice(0).forEach(({ queryClient }) => forgetHomes(queryClient));
  onlineManager.setOnline(true);
  sessionStorage.clear();
  localStorage.clear();
  scrollTo.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Longer than a read that does not answer is asked again in silence. */
const SILENCE = 10_000;
const SENTENCE = 'Choose an item in the list to see its wear, spares and history here.';

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const connection = (is: 'online' | 'offline') =>
  act(() => void window.dispatchEvent(new Event(is)));
/** The person comes back to the page, so it reads again. */
const look = () => act(() => void window.dispatchEvent(new Event('visibilitychange')));
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

const title = (name: string) => screen.findByRole('heading', { level: 1, name, hidden: true });
/** The app at an address, with nothing waited for. */
function show(address: string, width = 1440) {
  view.width = width;
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  pages.push(app);
  render(<App {...app} />);
  return app;
}
const main = () => screen.getByRole('main', { hidden: true });
const linkOf = (name: string) => within(main()).getByRole('link', { name, hidden: true });
const hrefs = () =>
  within(main())
    .queryAllByRole('link', { hidden: true })
    .map((link) => link.getAttribute('href'));
/** Rooms, once the cards are there. */
async function open(width = 1440, first = 'Kitchen, 1 overdue') {
  const app = show('/rooms', width);
  await title('Rooms');
  await within(main()).findByRole('link', { name: first, hidden: true }, { timeout: 2000 });
  return app;
}

/** The card of a room: the widest box round its link that holds no other card's link. */
function cardOf(name: string) {
  const link = linkOf(name);
  const others = within(main())
    .getAllByRole('link', { hidden: true })
    .filter((other) => other !== link);
  let card: HTMLElement = link;
  while (
    card.parentElement &&
    card.parentElement !== main() &&
    !others.some((other) => card.parentElement!.contains(other))
  )
    card = card.parentElement;
  return card;
}
const textOf = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ');
/** The red circle: the number in an element that a screen reader does not read. */
const circlesOf = (card: HTMLElement) =>
  [...card.querySelectorAll('[aria-hidden="true"]')]
    .map((element) => element.textContent ?? '')
    .filter((text) => /^\d+$/.test(text));
/** What stands after the words, which may be an element of its own. */
const figureAfter = (card: HTMLElement, words: string) =>
  new RegExp(`${words}\\s*(\\d+)`).exec(textOf(card))?.[1];
const dueSoonOf = (card: HTMLElement) => figureAfter(card, 'Due soon');

let pageClock: Clock = startClock('00000000000000E5');
/** A change made on this page, which no screen makes yet: it is put in the page's own outbox. */
function renameNow(page: Page, nodeId: string, name: string) {
  const sent = send(pageClock, Date.now());
  pageClock = sent.clock;
  const op = OpSchema.parse({
    id: crypto.randomUUID(),
    stamp: sent.stamp,
    op: 'node.update',
    nodeId,
    fields: { name },
  });
  act(() =>
    resumeHomes(page.queryClient, {
      [HOME]: { changes: [{ op, about: nodeId }], isHeld: false },
    }),
  );
}

describe('the cards', () => {
  it.each([360, 768, 1440])(
    "stand one for each room, in the person's own order, at %i",
    async (width) => {
      await open(width);
      // Not the order they were made in, nor the alphabet's, nor that of their ids.
      expect(hrefs()).toEqual(ORDER);
      expect(screen.queryByText(SENTENCE)).toBeNull();
    },
  );

  it.each(CARDS)('name %s as the room is in the sidebar, and lead to it', async (name, nodeId) => {
    await open();
    expect(linkOf(name).getAttribute('href')).toBe(`/rooms/${nodeId}`);
  });

  it('give a room that has nothing overdue its name alone', async () => {
    await open();
    expect(within(main()).queryByRole('link', { name: /^Hallway, /, hidden: true })).toBeNull();
    expect(within(main()).queryByRole('link', { name: /^Pantry, /, hidden: true })).toBeNull();
  });

  it.each([
    // The bedroom's three are one to four levels down.
    ['Kitchen, 1 overdue', '3 items', ['1'], '1'],
    ['Bedroom, 2 overdue', '3 items', ['2'], '1'],
    ['Hallway', '4 items', [], undefined],
    ['Garage', '1 item', [], undefined],
    ['Pantry', 'No items', [], undefined],
  ] as const)(
    'of %s says %s, its red circle %j and its due soon %j, a zero of either not shown',
    async (name, items, circles, dueSoon) => {
      await open();
      const card = cardOf(name);
      expect(within(card).getByText(items)).toBeTruthy();
      expect(circlesOf(card)).toEqual(circles);
      expect(dueSoonOf(card)).toBe(dueSoon);
      expect(textOf(card)).toContain(name.split(',')[0]);
      if (dueSoon === undefined) expect(textOf(card)).not.toContain('Due soon');
    },
  );

  it('are as many as the rooms, whose one card does not open the room', async () => {
    serve(emptyHome());
    room(server, KITCHEN, 'Kitchen');
    item(server, KITCHEN, 'Towel', 100, 10);
    const app = show('/rooms');
    await title('Rooms');
    await within(main()).findByRole('link', { name: 'Kitchen', hidden: true }, { timeout: 2000 });
    await pass(500);
    expect(hrefs()).toEqual([`/rooms/${KITCHEN}`]);
    expect(app.router.state.location.pathname).toBe('/rooms');
  });

  it('open the room when pressed', async () => {
    const app = await open();
    fireEvent.click(linkOf('Kitchen, 1 overdue'));
    await title('Kitchen');
    expect(app.router.state.location.pathname).toBe(`/rooms/${KITCHEN}`);
  });
});

describe('the states', () => {
  it('show nothing while the rooms load, and say "Loading" after a second', async () => {
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'silent' : undefined);
    show('/rooms');
    await title('Rooms');
    expect(screen.queryByText('Loading')).toBeNull();
    await pass(1500);
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(hrefs()).toEqual([]);
  });

  it('show the cards without their figures while the history is on its way', async () => {
    server.before = ({ path }) => (path.endsWith('/replacements') ? 'silent' : undefined);
    await open(1440, 'Kitchen');
    expect(within(cardOf('Kitchen')).getByText('3 items')).toBeTruthy();
    expect(circlesOf(cardOf('Kitchen'))).toEqual([]);
    expect(screen.queryByText(/Loading|Not loaded/)).toBeNull();
  });

  it('say "Your rooms will be here" for a home with no rooms', async () => {
    serve(emptyHome());
    show('/rooms');
    await title('Rooms');
    await screen.findByText('Your rooms will be here');
    expect(screen.getByText('Add a room first, then the items in it.')).toBeTruthy();
    expect(hrefs()).toEqual([]);
  });

  it('say "Not loaded." and offer to try again when the rooms did not come, with no card', async () => {
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'down' : undefined);
    show('/rooms');
    await pass(SILENCE);
    await screen.findByText('Not loaded.');
    expect(hrefs()).toEqual([]);
    server.before = () => undefined;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await within(main()).findByRole(
      'link',
      { name: 'Kitchen, 1 overdue', hidden: true },
      { timeout: 2000 },
    );
    expect(hrefs()).toEqual(ORDER);
  });

  it.each(['replacements', 'coefficients'])(
    'say "Not loaded." over the cards when the %s did not come, which have no circle and no due soon',
    async (part) => {
      server.before = ({ path }) => (path.endsWith(`/${part}`) ? 'down' : undefined);
      show('/rooms');
      await pass(SILENCE);
      const line = await screen.findByText('Not loaded.');
      expect(follows(line, linkOf('Pantry'))).toBe(true);
      // Nothing is told apart by wear, so not even the name of a room carries a number.
      expect(hrefs()).toEqual(ORDER);
      for (const [name, items] of [
        ['Kitchen', '3 items'],
        ['Bedroom', '3 items'],
        ['Hallway', '4 items'],
      ] as const) {
        const card = cardOf(name);
        expect(within(card).getByText(items)).toBeTruthy();
        expect(circlesOf(card)).toEqual([]);
        expect(textOf(card)).not.toContain('Due soon');
      }
      server.before = () => undefined;
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await within(main()).findByRole(
        'link',
        { name: 'Kitchen, 1 overdue', hidden: true },
        { timeout: 2000 },
      );
      expect(screen.queryByText('Not loaded.')).toBeNull();
    },
  );

  it('say "Not updated." over the cards when a refresh failed, which keep their figures', async () => {
    await open();
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'down' : undefined);
    look();
    await pass(SILENCE);
    const line = await screen.findByText('Not updated.');
    expect(follows(line, linkOf('Pantry'))).toBe(true);
    expect(hrefs()).toEqual(ORDER);
    const card = cardOf('Kitchen, 1 overdue');
    expect(circlesOf(card)).toEqual(['1']);
    expect(dueSoonOf(card)).toBe('1');
  });

  it('say there is no connection over the cards, which stay', async () => {
    await open();
    connection('offline');
    const line = await screen.findByText('No connection.');
    expect(follows(line, linkOf('Pantry'))).toBe(true);
    expect(hrefs()).toEqual(ORDER);
  });

  it('say there is no connection alone when nothing has arrived', async () => {
    act(() => onlineManager.setOnline(false));
    show('/rooms');
    await title('Rooms');
    await screen.findByText('No connection.');
    await pass(1500);
    expect(screen.queryByText('Loading')).toBeNull();
    expect(screen.queryByText(/Not loaded/)).toBeNull();
    expect(hrefs()).toEqual([]);
  });

  it('say that the person has no access to the home, with no card', async () => {
    server.before = ({ path }) =>
      path.endsWith('/nodes')
        ? new Response('{"error":"api.notAMember"}', { status: 403 })
        : undefined;
    show('/rooms');
    await screen.findByText('You no longer have access to this home.');
    expect(hrefs()).toEqual([]);
  });

  it('say that the session has ended, and lead to signing in', async () => {
    server.before = ({ path }) =>
      path.endsWith('/nodes')
        ? new Response('{"error":"auth.sessionExpired"}', { status: 401 })
        : undefined;
    show('/rooms');
    await screen.findByText(/Your session has ended\./);
    expect(hrefs()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in to Renuix' });
  });

  it('show a change to a room that waits for a connection inside its card', async () => {
    const app = await open();
    connection('offline');
    renameNow(app, KITCHEN, 'Kitchen');
    await waitFor(() =>
      expect(
        within(cardOf('Kitchen, 1 overdue')).getByText('Waiting for a connection'),
      ).toBeTruthy(),
    );
    expect(screen.getAllByText('Waiting for a connection')).toHaveLength(1);
  });

  it('show a change to a room that was refused inside its card', async () => {
    const app = await open();
    server.before = ({ path }) => {
      const batch = server.batches.at(-1);
      return path === '/mutations' && batch
        ? new Response(
            JSON.stringify({ results: batch.map(({ id }) => ({ id, error: 'op.invalidEntity' })) }),
          )
        : undefined;
    };
    renameNow(app, KITCHEN, 'Kitchen');
    await waitFor(() =>
      expect(within(cardOf('Kitchen, 1 overdue')).getByRole('alert').textContent).toContain(
        'The change was undone.',
      ),
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});

describe('in Ukrainian', () => {
  it('has the title and the words of a card, each count in the form its number asks for', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    // 14 is "many", 21 is "one" again, and 22 is "few".
    for (const [nodeId, name, items] of [
      [id(60), 'Larder', 14],
      [id(61), 'Cellar', 21],
      [id(62), 'Loft', 22],
    ] as const) {
      room(server, nodeId, name);
      for (let at = 0; at < items; at++) item(server, nodeId, `Jar ${at}`, 100);
    }
    show('/rooms');
    await title('Кімнати');
    await within(main()).findByRole(
      'link',
      { name: 'Kitchen, прострочено: 1', hidden: true },
      { timeout: 2000 },
    );
    const card = cardOf('Kitchen, прострочено: 1');
    expect(within(card).getByText('3 речі')).toBeTruthy();
    expect(figureAfter(card, 'Скоро')).toBe('1');
    expect(within(cardOf('Hallway')).getByText('4 речі')).toBeTruthy();
    expect(within(cardOf('Garage')).getByText('1 річ')).toBeTruthy();
    expect(within(cardOf('Pantry')).getByText('Речей немає')).toBeTruthy();
    expect(within(cardOf('Larder')).getByText('14 речей')).toBeTruthy();
    expect(within(cardOf('Cellar')).getByText('21 річ')).toBeTruthy();
    expect(within(cardOf('Loft')).getByText('22 речі')).toBeTruthy();
  });

  it('says "Your rooms will be here" in its words', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    serve(emptyHome());
    show('/rooms');
    await title('Кімнати');
    await screen.findByText('Тут будуть ваші кімнати');
  });
});
