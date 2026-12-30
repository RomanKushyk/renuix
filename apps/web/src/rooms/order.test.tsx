// @vitest-environment jsdom
import { OpSchema, children, send, startClock, type Clock, type Op } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, T, fakeServer } from '../home/fake-server';
import { forgetHomes, resumeHomes } from '../home/use-home';

// A test walks a menu by the keys, and a refusal is waited for up to 3 s.
vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HALLWAY = id(10);
const KITCHEN = id(11);
const BEDROOM = id(12);
const PANTRY = id(13);
const GARAGE = id(14);
const ATTIC = id(15);
const HOOK = id(20);
const CLOSET = id(21);
const NIGHTSTAND = id(22);
const HUMIDIFIER = id(23);
const DRESSER = id(24);
const DRAWER = id(25);
const SHELF = id(26);
const BOX = id(27);
const BASKET = id(28);
const CHEST = id(29);
const SALT = id(40);

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * 86_400_000).toISOString().slice(0, 10);
const room = (server: Server, nodeId: string, name: string) =>
  write(server, { op: 'node.create', node: { id: nodeId, kind: 'room', parentId: HOME, name } });
const place = (server: Server, kind: string, nodeId: string, parentId: string, name: string) =>
  write(server, { op: 'node.create', node: { id: nodeId, kind, parentId, name } });
let made = 100;
/** Replaced recently, so that nothing is overdue and no name carries a count. */
function item(server: Server, parentId: string, name: string, nodeId = id(made++)) {
  write(server, {
    op: 'node.create',
    node: {
      id: nodeId,
      kind: 'consumable',
      parentId,
      name,
      interval: { value: 100, unit: 'days' },
    },
  });
  write(server, {
    op: 'replacement.log',
    replacement: { id: crypto.randomUUID(), consumableId: nodeId, date: ago(10), product: {} },
  });
}
function emptyHome(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  return server;
}

// Six rooms and, in the bedroom, five places in the order they were made. Beside the place that
// comes down to one item, the dresser holds a place and an item, and the room holds an item.
//   Closet > Nightstand > Humidifier: two items, so a heading names the three
//   Hook, Shelf > Box: one item each     Dresser: Drawer (one item) and Sachet     Basket: nothing
function world(): Server {
  made = 100;
  const server = emptyHome();
  room(server, HALLWAY, 'Hallway');
  room(server, KITCHEN, 'Kitchen');
  room(server, BEDROOM, 'Bedroom');
  room(server, PANTRY, 'Pantry');
  room(server, GARAGE, 'Garage');
  room(server, ATTIC, 'Attic');
  place(server, 'place', HOOK, BEDROOM, 'Hook');
  item(server, HOOK, 'Key battery');
  place(server, 'place', CLOSET, BEDROOM, 'Closet');
  place(server, 'place', NIGHTSTAND, CLOSET, 'Nightstand');
  place(server, 'device', HUMIDIFIER, NIGHTSTAND, 'Humidifier');
  item(server, HUMIDIFIER, 'Mist filter');
  item(server, HUMIDIFIER, 'Pad');
  place(server, 'place', DRESSER, BEDROOM, 'Dresser');
  place(server, 'place', DRAWER, DRESSER, 'Drawer');
  item(server, DRAWER, 'Moth balls');
  item(server, DRESSER, 'Sachet');
  place(server, 'place', SHELF, BEDROOM, 'Shelf');
  place(server, 'place', BOX, SHELF, 'Box');
  item(server, BOX, 'Salt', SALT);
  place(server, 'place', BASKET, BEDROOM, 'Basket');
  item(server, BEDROOM, 'Smoke battery');
  item(server, KITCHEN, 'Towel');
  return server;
}

const ROOMS = ['Hallway', 'Kitchen', 'Bedroom', 'Pantry', 'Garage', 'Attic'];
const BY_PLACE = `/rooms/${BEDROOM}?by=place`;
/** The grip's name of each place of the bedroom, and the words of the heading it stands in. */
const PLACES = [
  ['Hook', 'Hook'],
  ['Closet', 'Closet Nightstand Humidifier'],
  ['Dresser', 'Dresser'],
  ['Shelf', 'Shelf'],
  ['Basket', 'Basket'],
] as const;
const HEADINGS = [...PLACES.map(([, heading]) => heading), 'In the room itself'];

const WORDS = {
  top: 'Move to the top',
  up: 'Move up',
  down: 'Move down',
  bottom: 'Move to the bottom',
} as const;
type Move = keyof typeof WORDS;
const MOVES = Object.keys(WORDS) as Move[];

let server: Server;
const serve = (next: Server) => {
  server = next;
  // The page keeps the time of the fake clock, which the server's own must not fall behind.
  server.now = Date.now();
};
const pages: Page[] = [];
const view = { width: 1440, isReduced: false };
const matches = (query: string) => {
  if (query.includes('prefers-reduced-motion'))
    return view.isReduced === !query.includes('no-preference');
  const found = /([\d.]+)(rem|px)/.exec(query);
  return found ? view.width >= Number(found[1]) * (found[2] === 'rem' ? 16 : 1) : false;
};

beforeEach(() => {
  vi.useFakeTimers({ now: T, shouldAdvanceTime: true });
  serve(world());
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => server.fetch(path, init));
  vi.stubGlobal('scrollTo', () => {});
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
  // Radix asks the pointer questions jsdom has no answer for, and scrolls the chosen row in.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  // A closed page takes its unsent changes with it, or the next test's server would get them.
  pages.splice(0).forEach(({ queryClient }) => forgetHomes(queryClient));
  onlineManager.setOnline(true);
  sessionStorage.clear();
  localStorage.clear();
  view.isReduced = false;
  // jsdom has none, so the stand-in of a test is taken away, not put back.
  delete (Element.prototype as { animate?: unknown }).animate;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What waits for the server to answer, or for the page to read again. */
const LEAVES = { timeout: 3000 };
const GROUPING = /^(By status|By place|No groups|За станом|За місцями|Без груп)$/;
const CLOCK = "This device's clock is fast. Correct it and try again.";

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const press = (target: HTMLElement) => {
  act(() => target.focus());
  fireEvent.click(target);
};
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
/** Rooms, once the cards are there. */
async function open(width = 1440) {
  const app = show('/rooms', width);
  await title('Rooms');
  await within(main()).findByRole('link', { name: 'Hallway', hidden: true }, { timeout: 2000 });
  // The order they were made in, which no move has changed yet.
  expect(cards()).toEqual(ROOMS);
  if (width >= 768) expect(sidebar()).toEqual(ROOMS);
  return app;
}
/** A room or a level, once its list is there. */
async function openLevel(address: string, name = 'Bedroom', width = 1440) {
  const app = show(address, width);
  await title(name);
  await screen.findByRole('button', { name: GROUPING, hidden: true }, { timeout: 2000 });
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
const words = (text: string | null) => (text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const headings = () => [...main().querySelectorAll('h2')].map((h2) => words(h2.textContent));
const headingOf = (name: string) => {
  const found = [...main().querySelectorAll('h2')].find((h2) => words(h2.textContent) === name);
  if (!found) throw new Error(`No heading "${name}" in sight.`);
  return found;
};

// The grip, which is the same button on a card and at the end of a heading.
const gripOf = (name: string, word = 'Move') =>
  within(main()).getByRole('button', { name: `${word}: ${name}`, hidden: true });
/** The things that have a grip on the page, in its order. */
const gripped = () =>
  within(main())
    .queryAllByRole('button', { name: /^(Move|Перемістити): /, hidden: true })
    .map((grip) =>
      (grip.getAttribute('aria-label') ?? grip.textContent ?? '').replace(/^[^:]*: /, ''),
    );
/** The cards in their order, and the rooms of the sidebar, which a window of 768 has. */
const cards = () =>
  within(main())
    .queryAllByRole('link', { hidden: true })
    .map((link) => link.textContent);
const sidebar = () =>
  [...document.querySelectorAll('[data-rooms] a')].map((link) => link.textContent);

// What the server holds and was sent.
const placesIn = (parentId: string) =>
  children(server.state, parentId)
    .filter(({ kind }) => kind !== 'consumable')
    .map(({ name }) => name);
const moves = () =>
  server.batches
    .flat()
    .filter((op): op is Extract<Op, { op: 'node.move' }> => op.op === 'node.move');

/** Said to a screen reader in a polite region, which may be out of sight. */
const isAnnounced = (said: string) =>
  screen.queryAllByText(said).some((one) => one.closest('[role="status"]'));

type User = ReturnType<typeof userEvent.setup>;
// Radix sets pointer-events: none on the body while a menu is open, and the check, which looks up
// the tree, would refuse a click inside the menu.
const person = (): User =>
  userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms), pointerEventsCheck: 0 });
/** The mouse, a finger, and the keys: Enter, or Space. */
type How = 'mouse' | 'touch' | 'keys' | 'space';
const HOWS: How[] = ['mouse', 'touch', 'keys'];

async function openMenu(user: User, grip: HTMLElement, how: How) {
  if (how === 'mouse') await user.click(grip);
  else if (how === 'touch') await user.pointer({ keys: '[TouchA]', target: grip });
  else {
    act(() => grip.focus());
    await user.keyboard(how === 'keys' ? '{Enter}' : ' ');
  }
  return screen.findByRole('menu');
}
/** Presses a row, or walks to it by the arrows and takes it with Enter. */
async function choose(user: User, how: How, menu: HTMLElement, words: string) {
  const row = within(menu).getByRole('menuitem', { name: words });
  if (how === 'mouse') await user.click(row);
  else if (how === 'touch') await user.pointer({ keys: '[TouchA]', target: row });
  else {
    await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
    for (let steps = 0; steps < 5 && document.activeElement !== row; steps++)
      await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');
  }
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull(), LEAVES);
}
async function move(user: User, grip: HTMLElement, how: How, words: string) {
  await choose(user, how, await openMenu(user, grip, how), words);
}
const rowsOf = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitem')
    .map((row) => row.textContent);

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
/** What the server answers every change with, until it is told otherwise. */
const refuseChanges = (error = 'op.invalidEntity') => {
  server.before = ({ path }) => {
    const batch = server.batches.at(-1);
    return path === '/mutations' && batch
      ? new Response(
          JSON.stringify({ results: batch.map(({ id: opId }) => ({ id: opId, error })) }),
        )
      : undefined;
  };
};

describe('the grip on Rooms', () => {
  it.each([360, 768, 1440])('stands in the card of each room, at %i', async (width) => {
    await open(width);
    expect(gripped()).toEqual(ROOMS);
    for (const name of ROOMS) expect(cardOf(name).contains(gripOf(name))).toBe(true);
  });

  it('opens no menu on a pointer down alone, or a drag could not begin, and opens it when pressed', async () => {
    await open();
    fireEvent.pointerDown(gripOf('Pantry'), { button: 0, pointerType: 'mouse' });
    await pass(300);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(gripOf('Pantry'));
    await screen.findByRole('menu');
  });

  it('is not on a room that is alone, and is on both once there are two', async () => {
    const lone = emptyHome();
    room(lone, KITCHEN, 'Kitchen');
    serve(lone);
    show('/rooms');
    await title('Rooms');
    await within(main()).findByRole('link', { name: 'Kitchen', hidden: true }, { timeout: 2000 });
    await pass(500);
    expect(gripped()).toEqual([]);

    room(server, PANTRY, 'Pantry');
    look();
    await within(main()).findByRole('link', { name: 'Pantry', hidden: true }, { timeout: 2000 });
    expect(gripped()).toEqual(['Kitchen', 'Pantry']);
  });
});

describe('the menu of a room', () => {
  it('offers the four moves, the top first, to a room in the middle', async () => {
    await open();
    const menu = await openMenu(person(), gripOf('Pantry'), 'mouse');
    expect(rowsOf(menu)).toEqual(Object.values(WORDS));
  });

  it.each([
    ['Hallway', [WORDS.down, WORDS.bottom]],
    ['Attic', [WORDS.top, WORDS.up]],
  ])('leaves out what cannot happen to %s, which is at an end', async (name, left) => {
    await open();
    const menu = await openMenu(person(), gripOf(name), 'mouse');
    expect(rowsOf(menu)).toEqual(left);
  });

  it('closes on Escape with the order as it was, nothing sent, and the focus on the grip', async () => {
    const user = person();
    await open();
    await openMenu(user, gripOf('Pantry'), 'keys');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull(), LEAVES);
    await waitFor(() => expect(document.activeElement).toBe(gripOf('Pantry')));
    await pass(1000);
    expect(cards()).toEqual(ROOMS);
    expect(server.batches).toEqual([]);
  });

  const FROM_PANTRY: Record<Move, { order: string[]; said: string }> = {
    top: { order: ['Pantry', 'Hallway', 'Kitchen', 'Bedroom', 'Garage', 'Attic'], said: '1' },
    up: { order: ['Hallway', 'Kitchen', 'Pantry', 'Bedroom', 'Garage', 'Attic'], said: '3' },
    down: { order: ['Hallway', 'Kitchen', 'Bedroom', 'Garage', 'Pantry', 'Attic'], said: '5' },
    bottom: { order: ['Hallway', 'Kitchen', 'Bedroom', 'Garage', 'Attic', 'Pantry'], said: '6' },
  };
  // R-NFR-7: whatever the way in, the order, the sidebar, the server, the focus and the words agree.
  it.each(MOVES.flatMap((to) => HOWS.map((how) => [to, how] as const)))(
    'moves a room %s from the menu, by %s: the cards, the sidebar and the server follow, and it is announced',
    async (to, how) => {
      const user = person();
      await open();
      await move(user, gripOf('Pantry'), how, WORDS[to]);
      const { order, said } = FROM_PANTRY[to];

      await waitFor(() => expect(cards()).toEqual(order), LEAVES);
      expect(sidebar()).toEqual(order);
      await waitFor(() => expect(isAnnounced(`Pantry: ${said} of 6`)).toBe(true), LEAVES);
      await waitFor(() => expect(document.activeElement).toBe(gripOf('Pantry')), LEAVES);
      await waitFor(() => expect(moves()).toHaveLength(1), LEAVES);
      expect(moves()[0]).toMatchObject({ nodeId: PANTRY, parentId: HOME });
      await waitFor(() =>
        expect(children(server.state, HOME).map(({ name }) => name)).toEqual(order),
      );
    },
  );

  it('is opened by Space as well as Enter', async () => {
    const user = person();
    await open();
    await move(user, gripOf('Pantry'), 'space', WORDS.up);
    await waitFor(() => expect(cards()).toEqual(FROM_PANTRY.up.order), LEAVES);
  });

  it.each([360, 768, 1440])(
    'puts the cards in the new order, and the sidebar from 768, at %i',
    async (width) => {
      const user = person();
      await open(width);
      await move(user, gripOf('Kitchen'), 'mouse', WORDS.bottom);
      const order = ['Hallway', 'Bedroom', 'Pantry', 'Garage', 'Attic', 'Kitchen'];
      await waitFor(() => expect(cards()).toEqual(order), LEAVES);
      if (width >= 768) expect(sidebar()).toEqual(order);
      await waitFor(() => expect(isAnnounced('Kitchen: 6 of 6')).toBe(true), LEAVES);
    },
  );
});

describe('the grip on a level by place', () => {
  it('stands at the end of each place\'s heading, after its count, and not on "In the room itself"', async () => {
    await openLevel(BY_PLACE);
    expect(headings()).toEqual(HEADINGS);
    expect(gripped()).toEqual(PLACES.map(([name]) => name));
    for (const [name, heading] of PLACES) {
      const box = headingOf(heading).parentElement!;
      const grip = gripOf(name);
      expect(box.contains(grip)).toBe(true);
      const count = within(box)
        .queryAllByText(/^(\d+|No items)$/)
        .at(-1)!;
      expect(follows(count, grip)).toBe(true);
    }
  });

  it('names and moves the first of the levels that a heading names', async () => {
    const user = person();
    await openLevel(BY_PLACE);
    expect(
      within(main()).queryByRole('button', { name: 'Move: Nightstand', hidden: true }),
    ).toBeNull();
    expect(
      within(main()).queryByRole('button', { name: 'Move: Humidifier', hidden: true }),
    ).toBeNull();
    await move(user, gripOf('Closet'), 'mouse', WORDS.down);

    await waitFor(
      () =>
        expect(headings()).toEqual([
          'Hook',
          'Dresser',
          'Closet Nightstand Humidifier',
          'Shelf',
          'Basket',
          'In the room itself',
        ]),
      LEAVES,
    );
    await waitFor(() => expect(isAnnounced('Closet: 3 of 5')).toBe(true), LEAVES);
    await waitFor(() => expect(document.activeElement).toBe(gripOf('Closet')), LEAVES);
    await waitFor(() => expect(moves()).toHaveLength(1), LEAVES);
    expect(moves()[0]).toMatchObject({ nodeId: CLOSET, parentId: BEDROOM });
    await waitFor(() =>
      expect(placesIn(BEDROOM)).toEqual(['Hook', 'Dresser', 'Closet', 'Shelf', 'Basket']),
    );
  });

  it.each([
    ['Hook', [WORDS.down, WORDS.bottom]],
    ['Basket', [WORDS.top, WORDS.up]],
  ])(
    'leaves out what cannot happen to %s, whatever else stands in the room',
    async (name, left) => {
      await openLevel(BY_PLACE);
      expect(rowsOf(await openMenu(person(), gripOf(name), 'mouse'))).toEqual(left);
    },
  );

  it.each(HOWS)('is moved by %s', async (how) => {
    const user = person();
    await openLevel(BY_PLACE);
    await move(user, gripOf('Basket'), how, WORDS.top);
    await waitFor(() => expect(headings()[0]).toBe('Basket'), LEAVES);
    await waitFor(() => expect(isAnnounced('Basket: 1 of 5')).toBe(true), LEAVES);
  });
});

describe('where there is no grip', () => {
  it('is on no heading of a level shown by status, and is on those shown by place', async () => {
    const app = await openLevel(`/rooms/${BEDROOM}`);
    expect(headings()).toEqual(['OK']);
    expect(gripped()).toEqual([]);

    act(() => app.router.history.push(BY_PLACE));
    await screen.findByRole('button', { name: 'Move: Closet', hidden: true });
    expect(gripped()).toEqual(PLACES.map(([name]) => name));
  });

  it('is on no place that stands alone among items, nor on "Right here", and comes with a second place', async () => {
    await openLevel(`/rooms/${DRESSER}?by=place`, 'Dresser');
    expect(headings()).toEqual(['Drawer', 'Right here']);
    expect(gripped()).toEqual([]);

    place(server, 'place', CHEST, DRESSER, 'Chest');
    look();
    await waitFor(() => expect(headings()).toEqual(['Drawer', 'Chest', 'Right here']), LEAVES);
    expect(gripped()).toEqual(['Drawer', 'Chest']);
  });

  it('is on nothing of Supplies grouped by room, whose headings are the rooms of Rooms', async () => {
    const app = show('/supplies?by=room');
    await screen.findByRole('button', { name: 'Filters' }, { timeout: 2000 });
    await within(main()).findByRole('link', { name: 'Bedroom', hidden: true }, { timeout: 2000 });
    expect(within(main()).getByRole('link', { name: 'Kitchen', hidden: true })).toBeTruthy();
    expect(gripped()).toEqual([]);

    await act(() => app.router.navigate({ to: '/rooms' }));
    await screen.findByRole('button', { name: 'Move: Kitchen', hidden: true });
  });
});

describe('a move the server refuses', () => {
  it('goes back to the old order, and the card says that it was undone, and why', async () => {
    const user = person();
    await open();
    refuseChanges();
    await move(user, gripOf('Pantry'), 'mouse', WORDS.up);

    await waitFor(() => {
      const alert = within(cardOf('Pantry')).getByRole('alert');
      expect(alert.textContent).toContain('The move was undone.');
      expect(alert.textContent).toContain('Something went wrong in the app.');
    }, LEAVES);
    await waitFor(() => expect(cards()).toEqual(ROOMS), LEAVES);
    expect(sidebar()).toEqual(ROOMS);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(children(server.state, HOME).map(({ name }) => name)).toEqual(ROOMS);
  });

  it.each([
    ['Dresser', 'Dresser', 'Shelf'],
    ['Closet', 'Closet Nightstand Humidifier', 'Dresser'],
  ])(
    'goes back on a level, and the note of %s stands under its heading',
    async (name, heading, next) => {
      const user = person();
      await openLevel(BY_PLACE);
      refuseChanges();
      await move(user, gripOf(name), 'mouse', WORDS.up);

      const alert = await within(main()).findByRole('alert', { hidden: true }, LEAVES);
      expect(alert.textContent).toContain('The move was undone.');
      expect(follows(headingOf(heading), alert)).toBe(true);
      expect(follows(alert, headingOf(next))).toBe(true);
      await waitFor(() => expect(headings()).toEqual(HEADINGS), LEAVES);
      expect(placesIn(BEDROOM)).toEqual(PLACES.map(([place]) => place));
    },
  );

  it('is refused at once while a fast clock holds the changes: the order stays, and the card says so', async () => {
    const user = person();
    const app = await open();
    refuseChanges('op.stampAhead');
    renameNow(app, GARAGE, 'Garage');
    await screen.findByText(CLOCK, {}, LEAVES);
    const sent = server.batches.length;

    await move(user, gripOf('Pantry'), 'mouse', WORDS.down);
    await waitFor(() => {
      const alert = within(cardOf('Pantry')).getByRole('alert');
      expect(alert.textContent).toContain('The move was undone.');
      expect(alert.textContent).toContain(CLOCK);
    }, LEAVES);
    expect(cards()).toEqual(ROOMS);
    expect(sidebar()).toEqual(ROOMS);
    expect(isAnnounced('Pantry: 5 of 6')).toBe(false);
    expect(server.batches).toHaveLength(sent);
  });
});

describe('a move refused at once, while another is held by a fast clock', () => {
  /** The clock is put right, and the server takes what it is sent. */
  const correctClock = () => (server.before = () => undefined);
  const tryAgain = (within_: HTMLElement) =>
    press(within(within_).getByRole('button', { name: 'Try again', hidden: true }));
  const held = async (user: User, name: string, words: string) => {
    refuseChanges('op.stampAhead');
    await move(user, gripOf(name), 'mouse', words);
    await screen.findByText(CLOCK, {}, LEAVES);
  };
  const order = () => children(server.state, HOME).map(({ name }) => name);

  it('is said once on a level, and tried again puts the place where it was sent, not further', async () => {
    const user = person();
    await openLevel(BY_PLACE);
    await held(user, 'Shelf', WORDS.up);
    await move(user, gripOf('Shelf'), 'mouse', WORDS.up);
    expect(screen.getAllByRole('alert', { hidden: true })).toHaveLength(1);

    correctClock();
    tryAgain(main());
    await waitFor(
      () => expect(placesIn(BEDROOM)).toEqual(['Hook', 'Closet', 'Shelf', 'Dresser', 'Basket']),
      LEAVES,
    );
    await pass(500);
    expect(placesIn(BEDROOM)).toEqual(['Hook', 'Closet', 'Shelf', 'Dresser', 'Basket']);
    expect(screen.queryByRole('alert', { hidden: true })).toBeNull();
  });

  it.each([
    ['top', ['Pantry', 'Hallway', 'Kitchen', 'Bedroom', 'Garage', 'Attic']],
    ['bottom', ['Hallway', 'Kitchen', 'Bedroom', 'Garage', 'Attic', 'Pantry']],
  ] as const)(
    'says nothing more on a card once the same move, to the %s, has gone through',
    async (to, after) => {
      const user = person();
      await open();
      await held(user, 'Pantry', WORDS[to]);
      await move(user, gripOf('Pantry'), 'mouse', WORDS[to]);

      correctClock();
      tryAgain(cardOf('Pantry'));
      await waitFor(() => expect(order()).toEqual(after), LEAVES);
      await waitFor(() => expect(cards()).toEqual(after), LEAVES);
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('goes beside the same neighbours when the held one comes back with it', async () => {
    const user = person();
    await open();
    await held(user, 'Bedroom', WORDS.top);
    await move(user, gripOf('Pantry'), 'mouse', WORDS.up);

    correctClock();
    tryAgain(cardOf('Pantry'));
    const after = ['Bedroom', 'Hallway', 'Kitchen', 'Pantry', 'Garage', 'Attic'];
    await waitFor(() => expect(order()).toEqual(after), LEAVES);
    await waitFor(() => expect(cards()).toEqual(after), LEAVES);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('brings its words into sight', async () => {
    const user = person();
    await open();
    await held(user, 'Garage', WORDS.top);
    const seen: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this);
    };
    await move(user, gripOf('Pantry'), 'mouse', WORDS.top);
    const alert = await within(cardOf('Pantry')).findByRole('alert', {}, LEAVES);
    expect(seen.some((one) => one.contains(alert))).toBe(true);
  });
});

describe('the same move made again after it was refused', () => {
  it('is announced again', async () => {
    const user = person();
    await open();
    refuseChanges();
    await move(user, gripOf('Pantry'), 'mouse', WORDS.up);
    expect(isAnnounced('Pantry: 3 of 6')).toBe(true);
    await waitFor(() => expect(cards()).toEqual(ROOMS), LEAVES);
    const region = screen.getByText('Pantry: 3 of 6').closest('[role="status"]')!;
    const added: string[] = [];
    // A screen reader reads what is put in the region, and the same words left there are not.
    new MutationObserver((changes) =>
      added.push(...changes.flatMap((one) => [...one.addedNodes].map((node) => node.textContent!))),
    ).observe(region, { childList: true, subtree: true });
    await move(user, gripOf('Pantry'), 'mouse', WORDS.up);
    await waitFor(() => expect(added).toContain('Pantry: 3 of 6'), LEAVES);
  });
});

describe('the slide', () => {
  /** jsdom plays no animation and has no boxes: the stand-ins count what is played, and put each
   *  box where its place among its siblings says. */
  function sliding() {
    const animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {}, finish() {} }));
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: animate,
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const top = 100 * [...(this.parentElement?.children ?? [])].indexOf(this);
      return {
        x: 0,
        y: top,
        top,
        bottom: top + 80,
        left: 0,
        right: 100,
        width: 100,
        height: 80,
        toJSON: () => ({}),
      };
    });
    return animate;
  }

  it('is played for the things that changed place', async () => {
    const animate = sliding();
    const user = person();
    await open();
    animate.mockClear();
    await move(user, gripOf('Pantry'), 'keys', WORDS.top);

    await waitFor(() => expect(cards()[0]).toBe('Pantry'), LEAVES);
    await waitFor(() => expect(animate).toHaveBeenCalled(), LEAVES);
    // The one that moved, and those it moved past.
    expect(new Set(animate.mock.contexts).size).toBeGreaterThan(1);
  });

  it('is played again for an order that goes back, once the server has refused it', async () => {
    const animate = sliding();
    const user = person();
    await open();
    refuseChanges();
    await move(user, gripOf('Pantry'), 'keys', WORDS.top);
    await within(cardOf('Pantry')).findByRole('alert', {}, LEAVES);
    expect(cards()).toEqual(ROOMS);
    // Four things changed place on the way there, and four on the way back.
    expect(animate).toHaveBeenCalledTimes(8);
  });

  it('is not played with reduced motion, and the things are in their places at once', async () => {
    const animate = sliding();
    view.isReduced = true;
    const user = person();
    await open();
    animate.mockClear();
    await move(user, gripOf('Pantry'), 'keys', WORDS.top);

    await waitFor(() => expect(cards()[0]).toBe('Pantry'), LEAVES);
    await waitFor(() => expect(isAnnounced('Pantry: 1 of 6')).toBe(true), LEAVES);
    await pass(500);
    expect(animate).not.toHaveBeenCalled();
  });
});

describe('the message that offers to undo a delete', () => {
  const formOf = (name: string) => screen.findByRole('dialog', { name }, LEAVES);
  const formGone = () =>
    waitFor(
      () => expect(screen.queryAllByRole('dialog', { hidden: true })).toHaveLength(0),
      LEAVES,
    );

  it('goes away when an order changes, as it does for any change', async () => {
    const user = person();
    await openLevel(`${BY_PLACE}&item=${SALT}`);
    const card = await screen.findByRole('region', { name: 'Salt' }, LEAVES);
    press(within(card).getByRole('button', { name: /\d\d\.\d\d\.\d{4}/ }));
    const form = await formOf('Change the replacement');
    await user.click(within(form).getByRole('button', { name: 'Delete' }));
    await formGone();
    await screen.findByRole('button', { name: 'Undo' });

    await move(user, gripOf('Closet'), 'keys', WORDS.down);
    await waitFor(
      () =>
        expect(
          screen.queryByRole('button', { name: 'Undo' })?.closest('[data-state="open"]') ?? null,
        ).toBeNull(),
      LEAVES,
    );
    await waitFor(
      () => expect(placesIn(BEDROOM)).toEqual(['Hook', 'Dresser', 'Closet', 'Shelf', 'Basket']),
      LEAVES,
    );
  });
});

describe('in Ukrainian', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  });

  it('names the grip, offers the four moves and announces the place in its words', async () => {
    write(server, { op: 'node.update', nodeId: KITCHEN, fields: { name: 'Кухня' } });
    const user = person();
    show('/rooms');
    await title('Кімнати');
    await within(main()).findByRole('link', { name: 'Кухня', hidden: true }, { timeout: 2000 });
    const grip = gripOf('Кухня', 'Перемістити');
    const menu = await openMenu(user, grip, 'mouse');
    expect(rowsOf(menu)).toEqual(['На початок', 'Вище', 'Нижче', 'У кінець']);
    await choose(user, 'mouse', menu, 'Нижче');

    await waitFor(
      () => expect(cards()).toEqual(['Hallway', 'Bedroom', 'Кухня', 'Pantry', 'Garage', 'Attic']),
      LEAVES,
    );
    await waitFor(() => expect(isAnnounced('Кухня: 3 з 6')).toBe(true), LEAVES);
  });

  it('says that the move was undone in its words', async () => {
    const user = person();
    show('/rooms');
    await title('Кімнати');
    await within(main()).findByRole('link', { name: 'Hallway', hidden: true }, { timeout: 2000 });
    refuseChanges();
    await move(user, gripOf('Pantry', 'Перемістити'), 'mouse', 'Вище');
    await waitFor(
      () =>
        expect(within(cardOf('Pantry')).getByRole('alert').textContent).toContain(
          'Переміщення скасовано.',
        ),
      LEAVES,
    );
  });

  it('names the grip of a heading in its words', async () => {
    await openLevel(BY_PLACE, 'Bedroom');
    expect(
      within(main()).getByRole('button', { name: 'Перемістити: Closet', hidden: true }),
    ).toBeTruthy();
  });
});
