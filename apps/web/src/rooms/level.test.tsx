// @vitest-environment jsdom
import { OpSchema, send, startClock, type Clock, type Op } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, T, fakeServer } from '../home/fake-server';
import { forgetHomes, resumeHomes, unsentIn } from '../home/use-home';

// A test walks several controls by the keys, and a row that leaves is waited for up to 3 s.
vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BEDROOM = id(10);
const CLOSET = id(11);
const NIGHTSTAND = id(12);
const HUMIDIFIER = id(13);
const CASSETTE = id(14);
const DRESSER = id(15);
const DRAWER = id(16);
const HOOK = id(17);
const SHELF = id(18);
const BOX = id(19);
const BASKET = id(20);
const STUDY = id(30);
const DESK = id(31);
const GARAGE = id(32);
const WORKSHOP = id(33);
const PORCH = id(34);
const ATTIC = id(35);
const MIST = id(40);
const CARTRIDGE = id(41);
const SACHET = id(42);
const MOTH = id(43);
const SILICA = id(44);
const SALT = id(45);
const KEY = id(46);
const SMOKE = id(47);
const LAMP = id(48);

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * 86_400_000).toISOString().slice(0, 10);

// Read on 23.12.2026; every item has an interval of 100 days.
//   Bedroom                                          by urgency, with its share
//     Hook                    Key battery            OK 10%
//     Closet > Nightstand > Humidifier               Mist filter: overdue 150%
//         (each holds one thing, but the humidifier holds two) Cassette > Cartridge: due soon 90%
//     Dresser                 Sachet                 overdue 200%
//       Drawer                Moth balls, Silica gel due soon 85%, no data
//     Shelf > Box             Salt                   OK 50%
//     Basket                  nothing
//     (the room itself)       Smoke battery          overdue 120%
//   Study > Desk > Lamp bulb (OK): a room with one thing in it, which holds one thing
//   Garage > Workshop, Porch: places and no items    Attic: nothing at all
// The places of the bedroom stand in the person's order, which is neither that of their names nor of
// the order they were made in: the hook is first.
function world(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  const make = (kind: string, nodeId: string, parentId: string, name: string) =>
    write(server, { op: 'node.create', node: { id: nodeId, kind, parentId, name } });
  const item = (nodeId: string, parentId: string, name: string, replacedAgo?: number) => {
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
  };
  make('room', BEDROOM, HOME, 'Bedroom');
  make('room', STUDY, HOME, 'Study');
  make('room', GARAGE, HOME, 'Garage');
  make('room', ATTIC, HOME, 'Attic');
  make('place', CLOSET, BEDROOM, 'Closet');
  make('place', NIGHTSTAND, CLOSET, 'Nightstand');
  make('device', HUMIDIFIER, NIGHTSTAND, 'Humidifier');
  make('part', CASSETTE, HUMIDIFIER, 'Cassette');
  item(CARTRIDGE, CASSETTE, 'Cartridge', 90);
  item(MIST, HUMIDIFIER, 'Mist filter', 150);
  make('place', DRESSER, BEDROOM, 'Dresser');
  make('place', DRAWER, DRESSER, 'Drawer');
  item(SACHET, DRESSER, 'Sachet', 200);
  item(MOTH, DRAWER, 'Moth balls', 85);
  item(SILICA, DRAWER, 'Silica gel');
  make('place', HOOK, BEDROOM, 'Hook');
  item(KEY, HOOK, 'Key battery', 10);
  make('place', SHELF, BEDROOM, 'Shelf');
  make('place', BOX, SHELF, 'Box');
  item(SALT, BOX, 'Salt', 50);
  make('place', BASKET, BEDROOM, 'Basket');
  item(SMOKE, BEDROOM, 'Smoke battery', 120);
  write(server, { op: 'node.move', nodeId: HOOK, parentId: BEDROOM, sortKey: 'a' });
  make('place', DESK, STUDY, 'Desk');
  item(LAMP, DESK, 'Lamp bulb', 30);
  make('place', WORKSHOP, GARAGE, 'Workshop');
  make('place', PORCH, GARAGE, 'Porch');
  return server;
}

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
  scrollTo.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Longer than a read that does not answer is asked again in silence. */
const SILENCE = 10_000;
/** A row that leaves closes up over a few hundred ms, which jsdom does not play: the time alone. */
const LEAVES = { timeout: 3000 };
const SENTENCE = 'Choose an item in the list to see its wear, spares and history here.';
const GROUPING = /^(By status|By place|No groups|За станом|За місцями|Без груп)$/;

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const connection = (is: 'online' | 'offline') =>
  act(() => void window.dispatchEvent(new Event(is)));
/** The person comes back to the page, so it reads again. */
const look = () => act(() => void window.dispatchEvent(new Event('visibilitychange')));
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

const title = (name: string) => screen.findByRole('heading', { level: 1, name, hidden: true });
/** The app at an address, or at the last of several, with nothing waited for. */
function show(address: string | string[], width = 1440) {
  view.width = width;
  const app = createApp(createMemoryHistory({ initialEntries: [address].flat() }));
  pages.push(app);
  render(<App {...app} />);
  return app;
}
/** The same, once its title is there. */
async function load(address: string | string[], name: string, width = 1440) {
  const app = show(address, width);
  // A card that opens with the screen makes the title inaccessible a moment later.
  await title(name);
  return app;
}
/** The same, once the list is there. */
async function open(address: string | string[], name: string, width = 1440) {
  const app = await load(address, name, width);
  await screen.findByRole('button', { name: GROUPING, hidden: true }, { timeout: 2000 });
  return app;
}

// What is on the page. A card over it makes the page inaccessible to a screen reader, so the page is
// asked for with `hidden`.
const main = () => screen.getByRole('main', { hidden: true });
const linkOf = (name: string) => within(main()).getByRole('link', { name, hidden: true });
const rowOf = (name: string) => linkOf(name).closest('li')!;
/** That of the level: a docked card after it has one of its own. */
const pathNav = () => within(main()).getAllByRole('navigation', { name: 'Path', hidden: true })[0]!;
const words = (text: string | null) => (text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
type Outline = [string, string[]][];
/** The groups in sight, each with the rows under its heading; rows with no heading have an empty
 *  name. A heading names the way to a level that is skipped, so its words are those of the way. */
function outline() {
  const groups: Outline = [];
  for (const element of main().querySelectorAll('h2, li')) {
    if (element.matches('h2')) {
      // The heading of a docked card names its region, and is no group.
      const isCard = element.id && document.querySelector(`[aria-labelledby~="${element.id}"]`);
      if (!isCard) groups.push([words(element.textContent), []]);
      continue;
    }
    // The levels of a path, and what a card holds, are no rows.
    if (element.closest('nav, [role="region"], [role="dialog"]')) continue;
    const link = element.querySelector('a');
    if (!link) continue;
    if (groups.length === 0) groups.push(['', []]);
    groups.at(-1)![1].push(link.textContent ?? '');
  }
  return groups;
}
const names = () => outline().flatMap(([, rows]) => rows);
const groupOf = (name: string) => outline().find(([, rows]) => rows.includes(name))?.[0];
const headingOf = (name: string) => {
  const found = [...main().querySelectorAll('h2')].find((h2) => words(h2.textContent) === name);
  if (!found) throw new Error(`No heading "${name}" in sight.`);
  return found;
};
const headingLink = (name: string) => headingOf(name).querySelector('a')!;
/** The figures at the right of a heading: the red circle, if there is one, and the count. */
const figures = (name: string) =>
  within(headingOf(name).parentElement!)
    .queryAllByText(/^\d+$/)
    .map((figure) => figure.textContent);
const searchOf = ({ router }: Page) => router.state.location.search;
const pathOf = ({ router }: Page) => router.state.location.pathname;
const grouping = () => screen.getByRole('button', { name: GROUPING });

type User = ReturnType<typeof userEvent.setup>;
const person = () => userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
async function regroup(user: User, to: 'By status' | 'By place' | 'No groups') {
  act(() => grouping().focus());
  await user.keyboard('{Enter}');
  const menu = await screen.findByRole('menu');
  await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
  for (let steps = 0; steps < 5; steps++) {
    if (document.activeElement === screen.getByRole('menuitemradio', { name: to })) break;
    await user.keyboard('{ArrowDown}');
  }
  await user.keyboard('{Enter}');
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
}

const press = (target: HTMLElement) => {
  act(() => target.focus());
  fireEvent.click(target);
};
const shapeOf = () => (view.width >= 1200 ? 'region' : 'dialog');
const cardOf = (name: string) => screen.findByRole(shapeOf(), { name });
const closeCard = () => fireEvent.click(screen.getByRole('button', { name: 'Close' }));
const cardGone = (name: string) =>
  waitFor(() => expect(screen.queryByRole(shapeOf(), { name })).toBeNull());
const scrolled = (top: number) => {
  vi.stubGlobal('scrollY', top);
  fireEvent.scroll(document);
};
const topOf = (top: number) => expect.objectContaining({ top });

let pageClock: Clock = startClock('00000000000000E5');
/** A change made on this page, which no screen makes yet: it is put in the page's own outbox. */
function changeNow(page: Page, about: string, body: object) {
  const sent = send(pageClock, Date.now());
  pageClock = sent.clock;
  const op = OpSchema.parse({ id: crypto.randomUUID(), stamp: sent.stamp, ...body });
  act(() =>
    resumeHomes(page.queryClient, {
      [HOME]: { changes: [{ op, about }], isHeld: false },
    }),
  );
}
const replaceNow = (page: Page, consumableId: string) =>
  changeNow(page, consumableId, {
    op: 'replacement.log',
    replacement: { id: crypto.randomUUID(), consumableId, date: ago(0), product: {} },
  });
const renameNow = (page: Page, nodeId: string, name: string) =>
  changeNow(page, nodeId, { op: 'node.update', nodeId, fields: { name } });
/** What the server answers every change with, until it is told otherwise. */
const refuseChanges = () => {
  server.before = ({ path }) => {
    const batch = server.batches.at(-1);
    return path === '/mutations' && batch
      ? new Response(
          JSON.stringify({ results: batch.map(({ id }) => ({ id, error: 'op.invalidEntity' })) }),
        )
      : undefined;
  };
};
/** A change to a place that waits for a connection or is refused, and the words that tell of it. */
async function changeOfPlace(page: Page, nodeId: string, name: string, what: 'waits' | 'refused') {
  if (what === 'waits') {
    connection('offline');
    renameNow(page, nodeId, name);
    return screen.findByText('Waiting for a connection');
  }
  refuseChanges();
  renameNow(page, nodeId, name);
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('The change was undone.');
  return alert;
}
/** The box round a message that names the place, and holds no row; null when none does. */
function boxOf(message: HTMLElement, name: string) {
  for (let box = message.parentElement; box && box !== main(); box = box.parentElement)
    if (box.textContent?.includes(name)) return box.querySelector('li') ? null : box;
  return null;
}

const EVERY_ROW = [
  'Sachet',
  'Mist filter',
  'Smoke battery',
  'Cartridge',
  'Moth balls',
  'Salt',
  'Key battery',
  'Silica gel',
];
const BY_STATUS: Outline = [
  ['Overdue', ['Sachet', 'Mist filter', 'Smoke battery']],
  ['Due soon', ['Cartridge', 'Moth balls']],
  ['OK', ['Salt', 'Key battery']],
  ['No data', ['Silica gel']],
];
const BY_PLACE: Outline = [
  ['Hook', ['Key battery']],
  ['Closet Nightstand Humidifier', ['Mist filter', 'Cartridge']],
  ['Dresser', ['Sachet', 'Moth balls', 'Silica gel']],
  ['Shelf', ['Salt']],
  ['Basket', []],
  ['In the room itself', ['Smoke battery']],
];
const IN_BEDROOM = `/rooms/${BEDROOM}`;

describe('a room', () => {
  it.each([360, 768, 1440])('lists everything in it by urgency, at %i', async (width) => {
    await open(IN_BEDROOM, 'Bedroom', width);
    expect(outline()).toEqual(BY_STATUS);
    expect(BY_STATUS.map(([name]) => figures(name))).toEqual([['3'], ['2'], ['2'], ['1']]);
  });

  it.each([
    ['Mist filter', /Closet\s*Nightstand\s*Humidifier/],
    ['Cartridge', /Closet\s*Nightstand\s*Humidifier\s*Cassette/],
    ['Sachet', /Dresser/],
    ['Moth balls', /Dresser\s*Drawer/],
    ['Silica gel', /Dresser\s*Drawer/],
    ['Salt', /Shelf\s*Box/],
    ['Key battery', /Hook/],
  ])('shows the path of %s from the room, which is not in it', async (name, path) => {
    await open(IN_BEDROOM, 'Bedroom');
    expect(rowOf(name).textContent).toMatch(path);
    expect(rowOf(name).textContent).not.toContain('Bedroom');
  });

  it('shows no path for an item that stands in the room itself', async () => {
    await open(IN_BEDROOM, 'Bedroom');
    expect(rowOf('Smoke battery').textContent).not.toMatch(
      /Closet|Dresser|Hook|Shelf|Basket|Bedroom/,
    );
  });

  it('is one list when it is not grouped, the most urgent first', async () => {
    await open(`${IN_BEDROOM}?by=none`, 'Bedroom');
    expect(outline()).toEqual([['', EVERY_ROW]]);
  });

  it.each([
    [768, false],
    [1200, true],
  ])('has the place for an item say what to do from 1200 alone: %i', async (width, isSaid) => {
    await open(IN_BEDROOM, 'Bedroom', width);
    expect(screen.queryByText(SENTENCE) !== null).toBe(isSaid);
  });
});

describe('a level', () => {
  it.each([360, 768, 1440])(
    'lists everything in it by urgency, the paths beginning below it, at %i',
    async (width) => {
      await open(`/rooms/${DRESSER}`, 'Dresser', width);
      expect(outline()).toEqual([
        ['Overdue', ['Sachet']],
        ['Due soon', ['Moth balls']],
        ['No data', ['Silica gel']],
      ]);
      expect(rowOf('Moth balls').textContent).toMatch(/Drawer/);
      expect(rowOf('Moth balls').textContent).not.toMatch(/Dresser|Bedroom/);
      expect(rowOf('Sachet').textContent).not.toMatch(/Drawer|Dresser|Bedroom/);
    },
  );

  it('has the levels above it as its path, from the room down to the level above', async () => {
    await open(`/rooms/${CASSETTE}`, 'Cassette');
    const links = within(pathNav()).getAllByRole('link', { hidden: true });
    expect(links.map((link) => link.textContent)).toEqual([
      'Bedroom',
      'Closet',
      'Nightstand',
      'Humidifier',
    ]);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      [BEDROOM, CLOSET, NIGHTSTAND, HUMIDIFIER].map((nodeId) => `/rooms/${nodeId}`),
    );
    expect(follows(pathNav(), screen.getByRole('heading', { level: 1, hidden: true }))).toBe(true);
  });

  it('has no other way back beside its path, and marks none of its steps as the page', async () => {
    await open(`/rooms/${DRESSER}`, 'Dresser');
    expect(within(main()).queryByRole('link', { name: 'Rooms', hidden: true })).toBeNull();
    for (const link of within(pathNav()).getAllByRole('link', { hidden: true }))
      expect(link.hasAttribute('aria-current')).toBe(false);
  });

  it('puts what stands directly in it last, under "Right here", when it is shown by place', async () => {
    await open(`/rooms/${DRESSER}?by=place`, 'Dresser');
    expect(outline()).toEqual([
      ['Drawer', ['Moth balls', 'Silica gel']],
      ['Right here', ['Sachet']],
    ]);
    expect(figures('Drawer')).toEqual(['2']);
    expect(figures('Right here')).toEqual(['1', '1']);
    expect(headingLink('Drawer').getAttribute('href')).toBe(`/rooms/${DRAWER}`);
  });

  it('has a heading of its own name alone for a place that comes down to one item', async () => {
    await open(`/rooms/${HUMIDIFIER}?by=place`, 'Humidifier');
    expect(outline()).toEqual([
      ['Cassette', ['Cartridge']],
      ['Right here', ['Mist filter']],
    ]);
  });

  it('is empty when nothing is in it, and says so', async () => {
    await load(`/rooms/${BASKET}`, 'Basket');
    await screen.findByText('Nothing here yet');
    expect(
      screen.getByText('Add the first item, and Renuix will tell you when to replace it.'),
    ).toBeTruthy();
    expect(names()).toEqual([]);
  });
});

describe('the way up from a room', () => {
  it('is on a phone the link to Rooms over the title, which does not claim to be the page that is open', async () => {
    const app = await open(IN_BEDROOM, 'Bedroom', 360);
    expect(within(main()).queryByRole('navigation', { name: 'Path', hidden: true })).toBeNull();
    const link = within(main()).getByRole('link', { name: 'Rooms', hidden: true });
    expect(link.getAttribute('href')).toBe('/rooms');
    expect(link.hasAttribute('aria-current')).toBe(false);
    expect(follows(link, screen.getByRole('heading', { level: 1, hidden: true }))).toBe(true);
    press(link);
    await title('Rooms');
    expect(pathOf(app)).toBe('/rooms');
  });

  it('is not there from 768, and Back from Rooms gives focus to the title, not to a link nobody sees', async () => {
    const app = await open(IN_BEDROOM, 'Bedroom', 768);
    expect(within(main()).queryByRole('link', { name: 'Rooms', hidden: true })).toBeNull();
    press(screen.getAllByRole('link', { name: 'Rooms' })[0]!);
    await title('Rooms');
    act(() => app.router.history.back());
    const heading = await title('Bedroom');
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});

describe('the grouping', () => {
  it('is by status to begin with, and offers by place and no groups', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    expect(grouping().textContent).toContain('By status');
    act(() => grouping().focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    const options = screen.getAllByRole('menuitemradio');
    expect(options.map((option) => option.textContent)).toEqual([
      'By status',
      'By place',
      'No groups',
    ]);
    expect(options.map((option) => option.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
    ]);
  });

  it('is written in the address one choice at a time, and the default is left out', async () => {
    const user = person();
    const app = await open(IN_BEDROOM, 'Bedroom');
    await regroup(user, 'By place');
    await waitFor(() => expect(searchOf(app)).toEqual({ by: 'place' }));
    expect(app.router.state.location.href).toBe(`${IN_BEDROOM}?by=place`);
    expect(outline()).toEqual(BY_PLACE);
    await regroup(user, 'No groups');
    await waitFor(() => expect(searchOf(app)).toEqual({ by: 'none' }));
    expect(outline()).toEqual([['', EVERY_ROW]]);
    await regroup(user, 'By status');
    await waitFor(() => expect(searchOf(app)).toEqual({}));
    expect(app.router.state.location.href).toBe(IN_BEDROOM);
    expect(outline()).toEqual(BY_STATUS);
  });

  it('is gone through by Back, each to the same place in the list', async () => {
    const user = person();
    const app = await open(IN_BEDROOM, 'Bedroom');
    scrollTo.mockClear();
    // Each is chosen where the list is scrolled to, and the router has to leave it there.
    for (const [to, search, top] of [
      ['By place', { by: 'place' }, 300],
      ['No groups', { by: 'none' }, 700],
    ] as const) {
      scrolled(top);
      await regroup(user, to);
      await waitFor(() => expect(searchOf(app)).toEqual(search));
      await pass(50);
      expect(scrollTo).not.toHaveBeenCalled();
    }
    const back = async (search: object, rows: Outline, top: number) => {
      act(() => app.router.history.back());
      await waitFor(() => expect(searchOf(app)).toEqual(search));
      await waitFor(() => expect(outline()).toEqual(rows));
      await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith(topOf(top)));
    };
    await back({ by: 'place' }, BY_PLACE, 700);
    await back({}, BY_STATUS, 300);
  });

  it('is by place from the address, whose figures are those of the rows in sight', async () => {
    await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
    expect(grouping().textContent).toContain('By place');
    expect(outline()).toEqual(BY_PLACE);
    expect(Object.fromEntries(BY_PLACE.map(([name]) => [name, figures(name)]))).toEqual({
      Hook: ['1'],
      'Closet Nightstand Humidifier': ['1', '2'],
      Dresser: ['1', '3'],
      Shelf: ['1'],
      Basket: [],
      'In the room itself': ['1', '1'],
    });
  });

  it('keeps an empty place with "No items" where the count would be, and no rows', async () => {
    await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
    expect(within(headingOf('Basket').parentElement!).getByText('No items')).toBeTruthy();
    expect(outline().find(([name]) => name === 'Basket')?.[1]).toEqual([]);
  });

  it('puts a link to its level on the heading of a place, with the overdue count in its name', async () => {
    await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
    const dresser = within(main()).getByRole('link', { name: 'Dresser, 1 overdue', hidden: true });
    expect(dresser.getAttribute('href')).toBe(`/rooms/${DRESSER}`);
    expect(headingLink('Basket').getAttribute('href')).toBe(`/rooms/${BASKET}`);
    // No circle where nothing is overdue, and no number in the name.
    expect(within(main()).queryByRole('link', { name: /^Shelf, /, hidden: true })).toBeNull();
  });

  it.each([
    ['Key battery', undefined],
    ['Mist filter', undefined],
    ['Cartridge', /Cassette/],
    ['Sachet', undefined],
    ['Moth balls', /Drawer/],
    ['Salt', /Box/],
    ['Smoke battery', undefined],
  ])('has the path of %s below what its heading names', async (name, below) => {
    await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
    const text = rowOf(name).textContent ?? '';
    if (below) expect(text).toMatch(below);
    expect(text).not.toMatch(/Closet|Nightstand|Humidifier|Dresser|Hook|Shelf|Bedroom/);
  });

  it('has a room with places and no items shown by place at once, with no button to group by', async () => {
    await load(`/rooms/${GARAGE}`, 'Garage');
    await within(main()).findByRole('link', { name: 'Workshop', hidden: true }, { timeout: 2000 });
    expect(outline()).toEqual([
      ['Workshop', []],
      ['Porch', []],
    ]);
    expect(within(headingOf('Workshop').parentElement!).getByText('No items')).toBeTruthy();
    expect(within(headingOf('Porch').parentElement!).getByText('No items')).toBeTruthy();
    expect(screen.queryByRole('button', { name: GROUPING, hidden: true })).toBeNull();
    expect(screen.queryByText('Nothing here yet')).toBeNull();
  });

  it('has an empty room say so, with nothing to place', async () => {
    await load(`/rooms/${ATTIC}`, 'Attic');
    await screen.findByText('Nothing here yet');
    expect(
      screen.getByText('Add the first item, and Renuix will tell you when to replace it.'),
    ).toBeTruthy();
    expect(outline().flatMap(([, rows]) => rows)).toEqual([]);
  });
});

describe('a level that is skipped', () => {
  it('has the heading of a place with one thing in it name the whole way, and open the last level', async () => {
    const app = await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
    const link = headingLink('Closet Nightstand Humidifier');
    expect(link.textContent).toMatch(/Closet\s*Nightstand\s*Humidifier/);
    expect(link.getAttribute('href')).toBe(`/rooms/${HUMIDIFIER}`);
    expect(
      within(main()).getByRole('link', {
        name: /^Closet\W+Nightstand\W+Humidifier, 1 overdue$/,
        hidden: true,
      }),
    ).toBe(link);
    press(link);
    await title('Humidifier');
    expect(pathOf(app)).toBe(`/rooms/${HUMIDIFIER}`);
    await waitFor(() =>
      expect(outline()).toEqual([
        ['Overdue', ['Mist filter']],
        ['Due soon', ['Cartridge']],
      ]),
    );
  });

  it.each([
    ['Hook', KEY, 'Key battery'],
    ['Shelf', SALT, 'Salt'],
  ])(
    "has the heading of %s, which comes down to one item, open that item's card on this screen",
    async (heading, itemId, name) => {
      const app = await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
      const link = headingLink(heading);
      const href = new URL(link.getAttribute('href')!, 'http://renuix.test');
      expect(href.pathname).toBe(IN_BEDROOM);
      expect(href.searchParams.get('item')).toBe(itemId);
      press(link);
      await cardOf(name);
      expect(pathOf(app)).toBe(IN_BEDROOM);
      expect(searchOf(app)).toEqual({ by: 'place', item: itemId });
      // The address is its own now, but what is open is the row under it.
      expect(headingLink(heading).hasAttribute('aria-current')).toBe(false);
      await waitFor(() => expect(linkOf(name).getAttribute('aria-current')).toBe('true'));
    },
  );

  it('has the levels between the heading and an item stand in the row of the item', async () => {
    await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
    expect(rowOf('Salt').textContent).toMatch(/Box/);
    expect(rowOf('Salt').textContent).not.toMatch(/Shelf/);
    expect(rowOf('Key battery').textContent).not.toMatch(/Hook/);
  });

  it('opens a room with one thing in it, from Rooms, and not that thing', async () => {
    const app = await load('/rooms', 'Rooms');
    press(
      await within(main()).findByRole('link', { name: 'Study', hidden: true }, { timeout: 2000 }),
    );
    await title('Study');
    expect(pathOf(app)).toBe(`/rooms/${STUDY}`);
    await waitFor(() => expect(names()).toEqual(['Lamp bulb']));
    expect(screen.queryByRole('region', { name: 'Lamp bulb' })).toBeNull();
  });

  it.each(['', '?by=place'])(
    'opens a room with one thing in it by its address %s, and not that thing',
    async (search) => {
      const app = await open(`/rooms/${STUDY}${search}`, 'Study');
      expect(pathOf(app)).toBe(`/rooms/${STUDY}`);
      expect(outline()).toEqual(search ? [['Desk', ['Lamp bulb']]] : [['OK', ['Lamp bulb']]]);
    },
  );
});

describe('a step of the path', () => {
  const steps = [
    ['Bedroom', BEDROOM],
    ['Closet', CLOSET],
    ['Nightstand', NIGHTSTAND],
    ['Humidifier', HUMIDIFIER],
  ] as const;

  it.each(steps)('opens its own level, as it is: %s', async (name, nodeId) => {
    const app = await open(`/rooms/${CASSETTE}`, 'Cassette');
    press(within(pathNav()).getByRole('link', { name, hidden: true }));
    await title(name);
    expect(pathOf(app)).toBe(`/rooms/${nodeId}`);
  });

  it('opens a level that holds one thing with that thing in it, not the thing it comes down to', async () => {
    await open(`/rooms/${CASSETTE}`, 'Cassette');
    press(within(pathNav()).getByRole('link', { name: 'Closet', hidden: true }));
    await title('Closet');
    await waitFor(() =>
      expect(outline()).toEqual([
        ['Overdue', ['Mist filter']],
        ['Due soon', ['Cartridge']],
      ]),
    );
    expect(rowOf('Mist filter').textContent).toMatch(/Nightstand\s*Humidifier/);
    expect(rowOf('Mist filter').textContent).not.toMatch(/Closet/);
    expect(within(pathNav()).getAllByRole('link', { hidden: true })).toHaveLength(1);
  });

  it('loads no page, so a change that is not sent yet is kept and still shown', async () => {
    const app = await open(`/rooms/${CASSETTE}`, 'Cassette');
    connection('offline');
    replaceNow(app, CARTRIDGE);
    await waitFor(() =>
      expect(within(rowOf('Cartridge')).getByText('Waiting for a connection')).toBeTruthy(),
    );
    press(within(pathNav()).getByRole('link', { name: 'Closet', hidden: true }));
    await title('Closet');
    expect(pathOf(app)).toBe(`/rooms/${CLOSET}`);
    expect(within(rowOf('Cartridge')).getByText('Waiting for a connection')).toBeTruthy();
    expect(unsentIn(app.queryClient)[HOME]?.changes).toHaveLength(1);
  });

  it('opens another level without the card of the item that was open, or its held row', async () => {
    const app = await open(`/rooms/${CLOSET}`, 'Closet', 1440);
    press(linkOf('Cartridge'));
    await cardOf('Cartridge');
    replaceNow(app, CARTRIDGE);
    // Nothing in it is due soon any more, but its row has not moved.
    await waitFor(() => expect(figures('Due soon')).not.toEqual(['1']));
    expect(groupOf('Cartridge')).toBe('Due soon');
    press(within(pathNav()).getByRole('link', { name: 'Bedroom', hidden: true }));
    await title('Bedroom');
    expect(searchOf(app)).toEqual({});
    expect(screen.queryByRole('region')).toBeNull();
    // Not held where it stood on the level that was left: it stands where it belongs, once.
    expect(outline()).toEqual([
      ['Overdue', ['Sachet', 'Mist filter', 'Smoke battery']],
      ['Due soon', ['Moth balls']],
      ['OK', ['Salt', 'Key battery', 'Cartridge']],
      ['No data', ['Silica gel']],
    ]);
  });

  it('opens a level from the heading of a place without the card that was open', async () => {
    const app = await open(`${IN_BEDROOM}?by=place&item=${KEY}`, 'Bedroom');
    await cardOf('Key battery');
    press(headingLink('Dresser'));
    await title('Dresser');
    expect(pathOf(app)).toBe(`/rooms/${DRESSER}`);
    expect(searchOf(app).item).toBeUndefined();
    await cardGone('Key battery');
  });
});

describe('a level that is gone', () => {
  const says = async () => {
    await title('Place');
    expect(within(main()).getByRole('alert').textContent).toContain(
      'This place is no longer here.',
    );
    return within(main()).getByRole('link', { name: 'Go to Rooms', hidden: true });
  };

  it('says so when it is deleted elsewhere while it is open, after the next read', async () => {
    await open(`/rooms/${DRESSER}`, 'Dresser');
    write(server, { op: 'node.delete', nodeId: DRESSER });
    look();
    const link = await says();
    expect(names()).toEqual([]);
    expect(screen.queryByRole('button', { name: GROUPING, hidden: true })).toBeNull();
    expect(link.getAttribute('href')).toBe('/rooms');
  });

  it('says so at the address of a level that was deleted', async () => {
    write(server, { op: 'node.delete', nodeId: DRESSER });
    await load(`/rooms/${DRESSER}`, 'Place');
    await says();
  });

  it('says so for a level under one that was deleted', async () => {
    write(server, { op: 'node.delete', nodeId: CLOSET });
    await load(`/rooms/${CASSETTE}`, 'Place');
    await says();
  });

  it.each(['nobody', HOME, MIST])(
    'says so at an address that never was a level: %s',
    async (nodeId) => {
      await load(`/rooms/${nodeId}`, 'Place');
      await says();
    },
  );

  it('leads to Rooms', async () => {
    const app = await load(`/rooms/nobody`, 'Place');
    press(await says());
    await title('Rooms');
    expect(pathOf(app)).toBe('/rooms');
  });
});

describe('what is read', () => {
  it('has no title while it loads, but the name of the app and the way to Rooms, and says "Loading" after a second', async () => {
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'silent' : undefined);
    show(IN_BEDROOM, 360);
    await screen.findByRole('main', { hidden: true });
    expect(within(main()).queryByRole('heading', { level: 1, hidden: true })).toBeNull();
    await waitFor(() => expect(document.title).toBe('Renuix'));
    expect(screen.queryByText('Loading')).toBeNull();
    await pass(1500);
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(
      within(main()).getByRole('link', { name: 'Rooms', hidden: true }).getAttribute('href'),
    ).toBe('/rooms');
    expect(screen.queryByRole('button', { name: GROUPING, hidden: true })).toBeNull();
    expect(document.title).toBe('Renuix');
  });

  it('has its own name over the rows that load while the history is on its way', async () => {
    server.before = ({ path }) => (path.endsWith('/replacements') ? 'silent' : undefined);
    await load(IN_BEDROOM, 'Bedroom');
    await pass(1500);
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(names()).toEqual([]);
    expect(screen.queryByRole('button', { name: GROUPING, hidden: true })).toBeNull();
  });

  it('says "Not loaded." under the title "Place" when the rooms did not come, and tries again', async () => {
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'down' : undefined);
    show(IN_BEDROOM);
    await pass(SILENCE);
    await title('Place');
    await screen.findByText('Not loaded.');
    expect(screen.queryByRole('button', { name: GROUPING, hidden: true })).toBeNull();
    expect(names()).toEqual([]);
    server.before = () => undefined;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await title('Bedroom');
    await screen.findByRole('button', { name: GROUPING, hidden: true }, { timeout: 2000 });
    expect(names()).toEqual(EVERY_ROW);
  });

  it.each(['replacements', 'coefficients'])(
    'says "Not loaded." under its own name, in place of the list, when the %s did not come',
    async (part) => {
      server.before = ({ path }) => (path.endsWith(`/${part}`) ? 'down' : undefined);
      show(IN_BEDROOM);
      await pass(SILENCE);
      await title('Bedroom');
      await screen.findByText('Not loaded.');
      expect(screen.queryByRole('button', { name: GROUPING, hidden: true })).toBeNull();
      expect(names()).toEqual([]);
      server.before = () => undefined;
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await screen.findByRole('button', { name: GROUPING, hidden: true }, { timeout: 2000 });
      expect(names()).toEqual(EVERY_ROW);
    },
  );

  it('says "Not updated." over the grouping when a refresh failed, and keeps the list', async () => {
    await open(IN_BEDROOM, 'Bedroom');
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'down' : undefined);
    look();
    await pass(SILENCE);
    const line = await screen.findByText('Not updated.');
    expect(follows(line, grouping())).toBe(true);
    expect(names()).toEqual(EVERY_ROW);
  });

  it('says there is no connection over the grouping, and keeps the list', async () => {
    await open(IN_BEDROOM, 'Bedroom');
    connection('offline');
    const line = await screen.findByText('No connection.');
    expect(follows(line, grouping())).toBe(true);
    expect(names()).toEqual(EVERY_ROW);
  });

  it('says there is no connection alone when nothing has arrived', async () => {
    act(() => onlineManager.setOnline(false));
    show(IN_BEDROOM);
    await screen.findByText('No connection.');
    await pass(1500);
    expect(screen.queryByText('Loading')).toBeNull();
    expect(screen.queryByText(/Not loaded/)).toBeNull();
    expect(screen.queryByRole('button', { name: GROUPING, hidden: true })).toBeNull();
  });

  it('says that the person has no access to the home, under the title "Place"', async () => {
    server.before = ({ path }) =>
      path.endsWith('/nodes')
        ? new Response('{"error":"api.notAMember"}', { status: 403 })
        : undefined;
    show(IN_BEDROOM);
    await title('Place');
    await screen.findByText('You no longer have access to this home.');
    expect(screen.queryByRole('button', { name: GROUPING, hidden: true })).toBeNull();
    expect(names()).toEqual([]);
  });

  it('says that the session has ended, and leads to signing in', async () => {
    server.before = ({ path }) =>
      path.endsWith('/nodes')
        ? new Response('{"error":"auth.sessionExpired"}', { status: 401 })
        : undefined;
    show(IN_BEDROOM);
    await screen.findByText(/Your session has ended\./);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in to Renuix' });
  });
});

describe('a change', () => {
  it('to an item that waits for a connection stands inside its row', async () => {
    const app = await open(IN_BEDROOM, 'Bedroom');
    connection('offline');
    replaceNow(app, SALT);
    await waitFor(() =>
      expect(within(rowOf('Salt')).getByText('Waiting for a connection')).toBeTruthy(),
    );
    expect(screen.getAllByText('Waiting for a connection')).toHaveLength(1);
  });

  it('to an item that was refused stands inside its row', async () => {
    const app = await open(IN_BEDROOM, 'Bedroom');
    refuseChanges();
    replaceNow(app, SALT);
    await waitFor(() =>
      expect(within(rowOf('Salt')).getByRole('alert').textContent).toContain(
        'The replacement was undone.',
      ),
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it.each(['waits', 'refused'] as const)(
    'to a place that %s stands after its heading and before the next one, when shown by place',
    async (what) => {
      const app = await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
      const message = await changeOfPlace(app, DRESSER, 'Dresser', what);
      expect(follows(headingOf('Dresser'), message)).toBe(true);
      expect(follows(message, headingOf('Shelf'))).toBe(true);
    },
  );

  it('to a level that is skipped stands under the heading that names it, and says which it is', async () => {
    const app = await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
    const message = await changeOfPlace(app, NIGHTSTAND, 'Nightstand', 'refused');
    expect(follows(headingOf('Closet Nightstand Humidifier'), message)).toBe(true);
    expect(follows(message, headingOf('Dresser'))).toBe(true);
    expect(boxOf(message, 'Nightstand')).not.toBeNull();
  });

  it.each(['waits', 'refused'] as const)(
    'to a place that %s stands under the title, over the list, with the name of the place, when not shown by place',
    async (what) => {
      const app = await open(IN_BEDROOM, 'Bedroom');
      const message = await changeOfPlace(app, DRESSER, 'Dresser', what);
      expect(follows(screen.getByRole('heading', { level: 1, hidden: true }), message)).toBe(true);
      expect(follows(message, headingOf('Overdue'))).toBe(true);
      expect(boxOf(message, 'Dresser')).not.toBeNull();
    },
  );

  it.each(['waits', 'refused'] as const)(
    'to the level that is open that %s stands under the title, over the list, with no name',
    async (what) => {
      const app = await open(`/rooms/${DRESSER}`, 'Dresser');
      const message = await changeOfPlace(app, DRESSER, 'Dresser', what);
      expect(follows(screen.getByRole('heading', { level: 1, hidden: true }), message)).toBe(true);
      expect(follows(message, headingOf('Overdue'))).toBe(true);
      expect(boxOf(message, 'Dresser')).toBeNull();
    },
  );
});

describe('an open item', () => {
  it.each([
    [360, 'dialog'],
    [1440, 'region'],
  ] as const)(
    'opens the card of a row that is pressed in a new entry, at %i',
    async (width, role) => {
      const app = await open(IN_BEDROOM, 'Bedroom', width);
      const entries = app.router.history.length;
      press(linkOf('Mist filter'));
      const card = await screen.findByRole(role, { name: 'Mist filter' });
      expect(within(card).getByRole('heading', { name: 'Mist filter' })).toBeTruthy();
      expect(searchOf(app)).toEqual({ item: MIST });
      expect(pathOf(app)).toBe(IN_BEDROOM);
      expect(app.router.history.length).toBe(entries + 1);
    },
  );

  it('keeps the grouping in the address beside the item', async () => {
    const app = await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
    press(linkOf('Mist filter'));
    await cardOf('Mist filter');
    expect(searchOf(app)).toEqual({ by: 'place', item: MIST });
  });

  it.each([
    [360, 'the button Close'],
    [1440, 'the button Close'],
    [360, 'Back'],
    [1440, 'Back'],
  ])('is closed at %i by %s, to the entry before it', async (width, how) => {
    const app = await open(IN_BEDROOM, 'Bedroom', width);
    press(linkOf('Mist filter'));
    await cardOf('Mist filter');
    if (how === 'Back') act(() => app.router.history.back());
    else closeCard();
    await cardGone('Mist filter');
    expect(searchOf(app)).toEqual({});
    expect(app.router.state.location.state.__TSR_index).toBe(0);
  });

  it.each([360, 1440])(
    'is open at once from an address that has it, and Close leaves the level itself, at %i',
    async (width) => {
      const app = await load(['/rooms', `${IN_BEDROOM}?item=${MIST}`], 'Bedroom', width);
      await cardOf('Mist filter');
      closeCard();
      await cardGone('Mist filter');
      expect(pathOf(app)).toBe(IN_BEDROOM);
      expect(searchOf(app)).toEqual({});
      expect(app.router.history.length).toBe(2);
    },
  );

  it('that is in another place opens its card, and no row of the list is the open one', async () => {
    await open(`/rooms/${DRESSER}?item=${MIST}`, 'Dresser');
    await cardOf('Mist filter');
    expect(main().querySelector('[aria-current]')).toBeNull();
    expect(names()).toEqual(['Sachet', 'Moth balls', 'Silica gel']);
  });
});

describe('a row after a change', () => {
  const MIST_LEFT: Outline = [
    ['Overdue', ['Sachet', 'Smoke battery']],
    ['Due soon', ['Cartridge', 'Moth balls']],
    ['OK', ['Salt', 'Key battery', 'Mist filter']],
    ['No data', ['Silica gel']],
  ];

  it.each([
    [360, 'dialog'],
    [1440, 'region'],
  ] as const)(
    'stays where it was while its card is open, at %i, and leaves when it is closed',
    async (width, role) => {
      const app = await open(IN_BEDROOM, 'Bedroom', width);
      press(linkOf('Mist filter'));
      await screen.findByRole(role, { name: 'Mist filter' });
      replaceNow(app, MIST);
      // It is OK now, and so not counted among the overdue, but it has not moved.
      await waitFor(() => expect(figures('Overdue')).toEqual(['2']));
      expect(outline()).toEqual(BY_STATUS);
      closeCard();
      await waitFor(() => expect(outline()).toEqual(MIST_LEFT), LEAVES);
    },
  );

  it('gives focus to the row that took its place', async () => {
    const app = await open(IN_BEDROOM, 'Bedroom');
    press(linkOf('Mist filter'));
    await cardOf('Mist filter');
    replaceNow(app, MIST);
    closeCard();
    await waitFor(() => expect(groupOf('Mist filter')).toBe('OK'), LEAVES);
    await waitFor(() => expect(document.activeElement).toBe(linkOf('Smoke battery')), LEAVES);
  });

  it('stays first in its place when it is shown by place, and its heading has no circle at once', async () => {
    const app = await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
    press(linkOf('Mist filter'));
    await cardOf('Mist filter');
    replaceNow(app, MIST);
    await waitFor(() => expect(figures('Closet Nightstand Humidifier')).toEqual(['2']));
    expect(outline()).toEqual(BY_PLACE);
    closeCard();
    await waitFor(
      () =>
        expect(outline()[1]).toEqual([
          'Closet Nightstand Humidifier',
          ['Cartridge', 'Mist filter'],
        ]),
      LEAVES,
    );
  });

  it('leaves the heading of its place there when it was the last one in it', async () => {
    const app = await open(`${IN_BEDROOM}?by=place`, 'Bedroom');
    press(linkOf('Key battery'));
    await cardOf('Key battery');
    changeNow(app, KEY, { op: 'node.move', nodeId: KEY, parentId: DRAWER });
    await waitFor(() => expect(figures('Hook')).toEqual(['0']));
    expect(groupOf('Key battery')).toBe('Hook');
    // Under a heading it is no longer in, the way is told whole.
    expect(rowOf('Key battery').textContent).toMatch(/Dresser\s*Drawer/);
    closeCard();
    await waitFor(() => expect(groupOf('Key battery')).toBe('Dresser'), LEAVES);
    expect(outline()[0]).toEqual(['Hook', []]);
    expect(within(headingOf('Hook').parentElement!).getByText('No items')).toBeTruthy();
  });

  it('gives focus back to its own link when nothing changed', async () => {
    await open(IN_BEDROOM, 'Bedroom');
    press(linkOf('Salt'));
    await cardOf('Salt');
    closeCard();
    await cardGone('Salt');
    await waitFor(() => expect(document.activeElement).toBe(linkOf('Salt')));
    expect(outline()).toEqual(BY_STATUS);
  });
});

describe('in Ukrainian', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  });

  it('has the grouping, the way up and the headings of a room in its words', async () => {
    await open(`${IN_BEDROOM}?by=place`, 'Bedroom', 360);
    expect(screen.getByRole('button', { name: 'За місцями' })).toBeTruthy();
    expect(within(main()).getByRole('link', { name: 'Кімнати', hidden: true })).toBeTruthy();
    expect(outline().map(([name]) => name)).toEqual([
      'Hook',
      'Closet Nightstand Humidifier',
      'Dresser',
      'Shelf',
      'Basket',
      'У самій кімнаті',
    ]);
    expect(within(headingOf('Basket').parentElement!).getByText('Речей немає')).toBeTruthy();
    expect(
      within(main()).getByRole('link', { name: 'Dresser, прострочено: 1', hidden: true }),
    ).toBeTruthy();
  });

  it('has the path and the heading of what stands in a level in its words', async () => {
    await open(`/rooms/${DRESSER}?by=place`, 'Dresser');
    expect(within(main()).getByRole('navigation', { name: 'Шлях', hidden: true })).toBeTruthy();
    expect(outline().map(([name]) => name)).toEqual(['Drawer', 'Просто тут']);
  });

  it('says that nothing is here yet in its words', async () => {
    await load(`/rooms/${ATTIC}`, 'Attic');
    await screen.findByText('Тут ще нічого немає');
  });

  it('says that a place is gone, and leads to Rooms, in its words', async () => {
    await load('/rooms/nobody', 'Місце');
    expect(within(main()).getByRole('alert').textContent).toContain('Цього місця вже немає.');
    expect(within(main()).getByRole('link', { name: 'До кімнат', hidden: true })).toBeTruthy();
  });
});
