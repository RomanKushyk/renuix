// @vitest-environment jsdom
import { OpSchema, send, startClock, type Clock, type Op } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import {
  BOX,
  FILTER,
  HOME,
  KITCHEN,
  PLACE,
  SHELF,
  T,
  fakeServer,
  furnished,
} from '../home/fake-server';
import { forgetHomes, resumeHomes } from '../home/use-home';

// A test walks several controls by the keys, and a row that leaves is waited for up to 3 s.
vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;

const HALLWAY = PLACE;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [SALT, TOWEL, MAT, BULB, BATTERY, CARTRIDGE] = [11, 12, 13, 14, 15, 16].map(id) as [
  string,
  string,
  string,
  string,
  string,
  string,
];

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * 86_400_000).toISOString().slice(0, 10);
const room = (nodeId: string, name: string) => ({
  op: 'node.create',
  node: { id: nodeId, kind: 'room', parentId: HOME, name },
});
const item = (
  server: Server,
  nodeId: string,
  parentId: string,
  name: string,
  days: number,
  extra: object = {},
) =>
  write(server, {
    op: 'node.create',
    node: {
      id: nodeId,
      kind: 'consumable',
      parentId,
      name,
      interval: { value: days, unit: 'days' },
      ...extra,
    },
  });
const replaced = (server: Server, consumableId: string, daysAgo: number) =>
  write(server, {
    op: 'replacement.log',
    replacement: { id: crypto.randomUUID(), consumableId, date: ago(daysAgo), product: {} },
  });

// Read on 23.12.2026. The kitchen holds Filter (overdue), Salt (due soon, no spare) and Towel (OK);
// the hallway holds Mat (OK, due in 5 days), Bulb (OK) and Battery (no data). By urgency:
// Filter, Salt, Mat, Towel, Bulb, Battery. Due within 30 days: Salt and Mat.
function world(): Server {
  const server = furnished();
  write(server, room(HALLWAY, 'Hallway'));
  replaced(server, FILTER, 200);
  item(server, SALT, BOX, 'Salt', 100, { spareStock: 0 });
  replaced(server, SALT, 90);
  item(server, TOWEL, KITCHEN, 'Towel', 100);
  replaced(server, TOWEL, 10);
  item(server, MAT, HALLWAY, 'Mat', 20);
  replaced(server, MAT, 15);
  item(server, BULB, HALLWAY, 'Bulb', 365);
  replaced(server, BULB, 30);
  item(server, BATTERY, HALLWAY, 'Battery', 90);
  return server;
}
/** A home with rooms, or with none, and no items. */
function bare(withRooms = true): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  if (withRooms) {
    write(server, room(KITCHEN, 'Kitchen'));
    write(server, room(HALLWAY, 'Hallway'));
  }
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
  // Radix Select asks the pointer questions jsdom has no answer for, and scrolls the chosen row in.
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

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const connection = (is: 'online' | 'offline') =>
  act(() => void window.dispatchEvent(new Event(is)));
/** The person comes back to the page, so it reads again. */
const look = () => act(() => void window.dispatchEvent(new Event('visibilitychange')));
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

/** The app at an address, or at the last of several, as wide as the window is. */
async function load(address: string | string[], width = 1440, title = 'Supplies') {
  view.width = width;
  const app = createApp(createMemoryHistory({ initialEntries: [address].flat() }));
  pages.push(app);
  render(<App {...app} />);
  // A card that opens with the screen makes the title inaccessible a moment later.
  await screen.findByRole('heading', { level: 1, name: title, hidden: true });
  return app;
}
/** The same, once the list is there. */
async function open(address: string | string[] = '/supplies', width = 1440) {
  const app = await load(address, width);
  await screen.findByRole('button', { name: 'Filters' }, { timeout: 2000 });
  return app;
}

// What is on the page. A card over it makes the page inaccessible to a screen reader, so the page is
// asked for with `hidden`.
const main = () => screen.getByRole('main', { hidden: true });
const linkOf = (name: string) => within(main()).getByRole('link', { name, hidden: true });
const rowOf = (name: string) => linkOf(name).closest('li')!;
type Outline = [string, string[]][];
/** The groups in sight, each with the rows under its heading; rows with no heading have an empty name. */
function outline() {
  const groups: Outline = [];
  // What a docked card holds is no group and no row.
  const card = screen.queryByRole('region');
  for (const element of main().querySelectorAll('h2, li')) {
    if (card?.contains(element)) continue;
    if (element.matches('h2')) {
      groups.push([element.textContent ?? '', []]);
      continue;
    }
    const link = element.querySelector('a');
    if (!link) continue;
    if (groups.length === 0) groups.push(['', []]);
    groups.at(-1)![1].push(link.textContent ?? '');
  }
  return groups;
}
const names = () => outline().flatMap(([, rows]) => rows);
const groupOf = (name: string) => outline().find(([, rows]) => rows.includes(name))?.[0];
/** The figures at the right of a heading: the red circle, if there is one, and the count. */
const figures = (group: string) =>
  within(
    within(main()).getByRole('heading', { level: 2, name: group, hidden: true }).parentElement!,
  )
    .queryAllByText(/^\d+$/)
    .map((figure) => figure.textContent);

const radio = (name: string) => screen.getByRole('radio', { name, hidden: true });
const isOn = (name: string) => radio(name).getAttribute('aria-checked') === 'true';
const shows = () =>
  screen.queryAllByRole('radio', { hidden: true }).map((choice) => choice.textContent);
const tags = () =>
  screen
    .queryAllByRole('button', { name: /^Remove: /, hidden: true })
    .map((tag) => tag.textContent);
const searchOf = ({ router }: Page) => router.state.location.search;

const dialog = () => screen.getByRole('dialog', { name: 'Filters' });
const roomField = () => within(dialog()).getByRole('combobox', { name: 'Room' });
const whatField = () => within(dialog()).getByRole('combobox', { name: 'What to show' });
async function openForm() {
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
  await screen.findByRole('dialog', { name: 'Filters' });
}
async function closeForm() {
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Show' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Filters' })).toBeNull());
}

type User = ReturnType<typeof userEvent.setup>;
const person = () => userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
/** The keys alone, as a person would: open the select, walk to the option, choose it. */
async function pick(user: User, field: HTMLElement, option: string) {
  act(() => field.focus());
  await user.keyboard('{Enter}');
  const list = await screen.findByRole('listbox');
  await waitFor(() => expect(list.contains(document.activeElement)).toBe(true));
  await user.keyboard('{Home}');
  for (let steps = 0; steps < 8; steps++) {
    if (document.activeElement === screen.getByRole('option', { name: option })) break;
    await user.keyboard('{ArrowDown}');
  }
  await user.keyboard('{Enter}');
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}
async function regroup(user: User, to: 'By status' | 'By room' | 'No groups') {
  const button = screen.getByRole('button', { name: /^(By status|By room|No groups)$/ });
  act(() => button.focus());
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
/** A replacement made on this page, which no screen makes yet: it is put in the page's own outbox. */
function replaceNow(page: Page, consumableId: string) {
  const sent = send(pageClock, Date.now());
  pageClock = sent.clock;
  const op = OpSchema.parse({
    id: crypto.randomUUID(),
    stamp: sent.stamp,
    op: 'replacement.log',
    replacement: { id: crypto.randomUUID(), consumableId, date: ago(0), product: {} },
  });
  act(() =>
    resumeHomes(page.queryClient, {
      [HOME]: { changes: [{ op, about: consumableId }], isHeld: false },
    }),
  );
}

const BY_STATUS: Outline = [
  ['Overdue', ['Filter']],
  ['Due soon', ['Salt']],
  ['OK', ['Mat', 'Towel', 'Bulb']],
  ['No data', ['Battery']],
];
const EVERY_ROW = ['Filter', 'Salt', 'Mat', 'Towel', 'Bulb', 'Battery'];

describe('the list', () => {
  it.each([360, 768, 1440])(
    'opens on overdue, then due soon, the most urgent first, at %i',
    async (width) => {
      await open('/supplies', width);
      expect(outline()).toEqual(BY_STATUS);
      expect(BY_STATUS.map(([name]) => figures(name as string))).toEqual([
        ['1'],
        ['1'],
        ['3'],
        ['1'],
      ]);
    },
  );

  it.each([
    [
      'room',
      [
        ['Kitchen', ['Filter', 'Salt', 'Towel']],
        ['Hallway', ['Mat', 'Bulb', 'Battery']],
      ],
    ],
    ['none', [['', EVERY_ROW]]],
  ])('is arranged as the address says, by %s', async (by, expected) => {
    await open(`/supplies?by=${by}`);
    expect(outline()).toEqual(expected);
  });

  it('puts a link to its room on each heading, and begins the paths below the room', async () => {
    await open('/supplies?by=room');
    const heading = within(main()).getByRole('link', { name: 'Kitchen, 1 overdue', hidden: true });
    expect(heading.getAttribute('href')).toBe(`/rooms/${KITCHEN}`);
    expect(rowOf('Filter').textContent).toContain('Shelf');
    expect(rowOf('Filter').textContent).not.toContain('Kitchen');
  });
});

it('has the part number of what to fit, not of what the item was made with', async () => {
  item(server, CARTRIDGE, KITCHEN, 'Cartridge', 100, { partNumber: 'OLD-1' });
  write(server, {
    op: 'replacement.log',
    replacement: {
      id: crypto.randomUUID(),
      consumableId: CARTRIDGE,
      date: ago(1),
      product: { partNumber: 'NEW-2' },
    },
  });
  await open();
  expect(rowOf('Cartridge').textContent).toContain('NEW-2');
  expect(rowOf('Cartridge').textContent).not.toContain('OLD-1');
});

describe('the four things to show', () => {
  it.each([
    [
      'all rooms',
      '',
      ['All 6', 'Overdue 1', 'In 30 days 2', 'No spare 1'],
      [EVERY_ROW, ['Filter'], ['Salt', 'Mat'], ['Salt']],
    ],
    [
      'the kitchen',
      KITCHEN,
      ['All 3', 'Overdue 1', 'In 30 days 1', 'No spare 1'],
      [['Filter', 'Salt', 'Towel'], ['Filter'], ['Salt'], ['Salt']],
    ],
    [
      'the hallway',
      HALLWAY,
      ['All 3', 'Overdue 0', 'In 30 days 1', 'No spare 0'],
      [['Mat', 'Bulb', 'Battery'], [], ['Mat'], []],
    ],
  ])(
    'in %s have their counts, a zero too, and each shows as many rows',
    async (_, room, counts, rows) => {
      await open(room ? `/supplies?room=${room}` : '/supplies');
      expect(shows()).toEqual(counts);
      for (const [i, choice] of counts.entries()) {
        fireEvent.click(radio(choice));
        await waitFor(() => expect(isOn(choice)).toBe(true));
        expect(names()).toEqual(rows[i]);
      }
    },
  );

  it('follow the room as it is chosen in the form', async () => {
    const user = person();
    await open();
    await openForm();
    // The four are in sight from 768, so the form has the room alone.
    expect(within(dialog()).queryByRole('combobox', { name: 'What to show' })).toBeNull();
    await pick(user, roomField(), 'Kitchen');
    await waitFor(() =>
      expect(shows()).toEqual(['All 3', 'Overdue 1', 'In 30 days 1', 'No spare 1']),
    );
    await pick(user, roomField(), 'Hallway');
    await waitFor(() =>
      expect(shows()).toEqual(['All 3', 'Overdue 0', 'In 30 days 1', 'No spare 0']),
    );
    await pick(user, roomField(), 'All rooms');
    await waitFor(() =>
      expect(shows()).toEqual(['All 6', 'Overdue 1', 'In 30 days 2', 'No spare 1']),
    );
  });

  it('stand in the form on a phone as a select, with each count after its name', async () => {
    const user = person();
    const app = await open(`/supplies?room=${HALLWAY}`, 360);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    await openForm();
    act(() => whatField().focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'All · 3',
      'Overdue · 0',
      'In 30 days · 1',
      'No spare · 0',
    ]);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    await pick(user, whatField(), 'In 30 days · 1');
    await closeForm();
    expect(searchOf(app)).toEqual({ show: 'in30days', room: HALLWAY });
    expect(tags()).toEqual(['In 30 days', 'Hallway']);
  });

  it.each([
    [
      'one that is not there',
      'nobody',
      () => {},
      ['All 6', 'Overdue 1', 'In 30 days 2', 'No spare 1'],
    ],
    ['a place', SHELF, () => {}, ['All 6', 'Overdue 1', 'In 30 days 2', 'No spare 1']],
    ['an item', FILTER, () => {}, ['All 6', 'Overdue 1', 'In 30 days 2', 'No spare 1']],
    [
      'a room that was deleted',
      HALLWAY,
      () => write(server, { op: 'node.delete', nodeId: HALLWAY }),
      ['All 3', 'Overdue 1', 'In 30 days 1', 'No spare 1'],
    ],
  ])('counts as all rooms an address with %s', async (_, room, change, counts) => {
    change();
    await open(`/supplies?room=${room}`);
    expect(shows()).toEqual(counts);
    expect(names()).toHaveLength(Number(counts[0]!.split(' ')[1]));
    expect(tags()).toEqual([]);
  });
});

describe('the filters and the grouping in the address', () => {
  it('show what the address says, as tags, and "Clear" takes them all off', async () => {
    const app = await open(`/supplies?show=in30days&room=${KITCHEN}`);
    expect(isOn('In 30 days 1')).toBe(true);
    expect(tags()).toEqual(['Kitchen']);
    expect(names()).toEqual(['Salt']);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(searchOf(app)).toEqual({}));
    expect(isOn('All 6')).toBe(true);
    expect(tags()).toEqual([]);
    expect(names()).toEqual(EVERY_ROW);
  });

  it('are written one choice at a time, and a default is left out', async () => {
    const user = person();
    const app = await open();
    fireEvent.click(radio('Overdue 1'));
    await waitFor(() => expect(searchOf(app)).toEqual({ show: 'overdue' }));
    expect(app.router.state.location.href).toBe('/supplies?show=overdue');

    await openForm();
    await pick(user, roomField(), 'Kitchen');
    await closeForm();
    await waitFor(() => expect(searchOf(app)).toEqual({ show: 'overdue', room: KITCHEN }));

    await regroup(user, 'By room');
    await waitFor(() =>
      expect(searchOf(app)).toEqual({ show: 'overdue', room: KITCHEN, by: 'room' }),
    );

    fireEvent.click(radio('All 3'));
    await waitFor(() => expect(searchOf(app)).toEqual({ room: KITCHEN, by: 'room' }));
    await regroup(user, 'No groups');
    await waitFor(() => expect(searchOf(app)).toEqual({ room: KITCHEN, by: 'none' }));
    await regroup(user, 'By status');
    await waitFor(() => expect(searchOf(app)).toEqual({ room: KITCHEN }));

    await openForm();
    await pick(user, roomField(), 'All rooms');
    await closeForm();
    await waitFor(() => expect(searchOf(app)).toEqual({}));
    expect(app.router.state.location.href).toBe('/supplies');
  });

  it('are gone through by Back, each to the same place in the list', async () => {
    const user = person();
    const app = await open();
    scrollTo.mockClear();
    // Each is pressed where the list is scrolled to, and the router has to leave it there.
    const choose = async (change: () => void | Promise<void>, to: () => void, top: number) => {
      scrolled(top);
      await change();
      await waitFor(to);
      await pass(50);
      expect(scrollTo).not.toHaveBeenCalled();
    };
    await choose(
      () => void fireEvent.click(radio('In 30 days 2')),
      () => expect(searchOf(app)).toEqual({ show: 'in30days' }),
      300,
    );
    await openForm();
    await choose(
      () => pick(user, roomField(), 'Hallway'),
      () => expect(searchOf(app)).toEqual({ show: 'in30days', room: HALLWAY }),
      700,
    );
    await closeForm();
    await choose(
      () => regroup(user, 'By room'),
      () => expect(searchOf(app)).toEqual({ show: 'in30days', room: HALLWAY, by: 'room' }),
      1100,
    );
    expect(outline()).toEqual([['Hallway', ['Mat']]]);

    const back = async (search: object, rows: Outline, top: number) => {
      act(() => app.router.history.back());
      await waitFor(() => expect(searchOf(app)).toEqual(search));
      await waitFor(() => expect(outline()).toEqual(rows));
      await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith(topOf(top)));
    };
    await back({ show: 'in30days', room: HALLWAY }, [['OK', ['Mat']]], 1100);
    await back(
      { show: 'in30days' },
      [
        ['Due soon', ['Salt']],
        ['OK', ['Mat']],
      ],
      700,
    );
    await back({}, BY_STATUS, 300);
    expect(isOn('All 6')).toBe(true);
  });
});

describe('an open item', () => {
  it.each([
    [360, 'dialog'],
    [1440, 'region'],
  ] as const)(
    'opens the card of a row that is pressed in a new entry, at %i',
    async (width, role) => {
      const app = await open('/supplies', width);
      const entries = app.router.history.length;
      press(linkOf('Filter'));
      const card = await screen.findByRole(role, { name: 'Filter' });
      expect(within(card).getByRole('heading', { name: 'Filter' })).toBeTruthy();
      expect(within(card).getByRole('button', { name: 'Close' })).toBeTruthy();
      expect(searchOf(app)).toEqual({ item: FILTER });
      expect(app.router.history.length).toBe(entries + 1);
    },
  );

  it.each([
    [360, 'the button Close'],
    [1440, 'the button Close'],
    [360, 'Back'],
    [1440, 'Back'],
  ])('is closed at %i by %s, to the entry before it', async (width, how) => {
    const app = await open('/supplies', width);
    press(linkOf('Filter'));
    await cardOf('Filter');
    if (how === 'Back') act(() => app.router.history.back());
    else closeCard();
    await cardGone('Filter');
    expect(searchOf(app)).toEqual({});
    expect(app.router.state.location.state.__TSR_index).toBe(0);
  });

  it.each([360, 1440])(
    'is open at once from an address that has it, and Close leaves the screen, at %i',
    async (width) => {
      const app = await load(['/history', `/supplies?item=${FILTER}`], width);
      await cardOf('Filter');
      closeCard();
      await cardGone('Filter');
      expect(app.router.state.location.pathname).toBe('/supplies');
      expect(searchOf(app)).toEqual({});
      expect(app.router.history.length).toBe(2);
      await screen.findByRole('button', { name: 'Filters' });
    },
  );

  it('is replaced by the next one that is pressed, so one Back closes the card', async () => {
    const app = await open('/supplies', 1440);
    press(linkOf('Filter'));
    await cardOf('Filter');
    expect(screen.queryByText(SENTENCE)).toBeNull();
    press(linkOf('Salt'));
    await cardOf('Salt');
    expect(searchOf(app)).toEqual({ item: SALT });
    expect(app.router.history.length).toBe(2);
    act(() => app.router.history.back());
    await cardGone('Salt');
    expect(searchOf(app)).toEqual({});
  });

  it('leaves the list where it is scrolled, when a card is opened and closed', async () => {
    const app = await open('/supplies', 1440);
    scrollTo.mockClear();
    scrolled(400);
    press(linkOf('Filter'));
    await cardOf('Filter');
    await pass(50);
    expect(scrollTo).not.toHaveBeenCalledWith(topOf(0));
    // The list is scrolled on while the card stands beside it.
    scrolled(700);
    act(() => app.router.history.back());
    await cardGone('Filter');
    await pass(50);
    // Where it is put last is where it stays.
    expect(scrollTo.mock.lastCall?.[0].top ?? 700).toBe(700);
  });

  it('that is not in the home leaves the list as it is, and its card says so', async () => {
    await open('/supplies?item=nobody', 1440);
    expect((await cardOf('Item')).textContent).toContain('This item is no longer here.');
    expect(outline()).toEqual(BY_STATUS);
  });

  it.each([
    [1440, true],
    [1200, true],
    [1199, false],
    [768, false],
    [360, false],
  ])('has its place say what to do from 1200 alone: %i', async (width, isSaid) => {
    await open('/supplies', width);
    expect(screen.queryByText(SENTENCE) !== null).toBe(isSaid);
  });

  it.each([
    [
      'loading',
      () => {
        server.before = ({ path }) => (path.endsWith('/nodes') ? 'silent' : undefined);
      },
      async () => {
        await pass(1500);
        await screen.findByText('Loading');
      },
    ],
    [
      'empty',
      () => serve(bare()),
      () => screen.findByRole('heading', { level: 2, name: 'Your supplies will be here' }),
    ],
    [
      'not arrived',
      () => {
        server.before = ({ path }) =>
          path.endsWith('/nodes')
            ? new Response('{"error":"api.notAMember"}', { status: 403 })
            : undefined;
      },
      () => screen.findByText('You no longer have access to this home.'),
    ],
  ])('has its place say nothing while the list is %s', async (_, setup, until) => {
    setup();
    await load('/supplies', 1440);
    await until();
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });
});

describe('a row after a change', () => {
  const FILTER_LEFT: Outline = [
    ['Due soon', ['Salt']],
    ['OK', ['Mat', 'Towel', 'Bulb', 'Filter']],
    ['No data', ['Battery']],
  ];

  it.each([
    [360, 'dialog'],
    [1440, 'region'],
  ] as const)(
    'stays where it was while its card is open, at %i, and leaves when it is closed',
    async (width, role) => {
      const app = await open('/supplies', width);
      press(linkOf('Filter'));
      await screen.findByRole(role, { name: 'Filter' });
      replaceNow(app, FILTER);
      // It is OK now, and so counted among no overdue, but it has not moved.
      await waitFor(() => expect(figures('Overdue')).toEqual(['0']));
      expect(outline()).toEqual(BY_STATUS);
      closeCard();
      await waitFor(() => expect(outline()).toEqual(FILTER_LEFT), LEAVES);
    },
  );

  it.each(['by this page', 'by another device'])(
    'has the counts of the four change at once when it is changed %s',
    async (who) => {
      const app = await open('/supplies', 1440);
      press(linkOf('Filter'));
      await cardOf('Filter');
      expect(shows()).toEqual(['All 6', 'Overdue 1', 'In 30 days 2', 'No spare 1']);
      if (who === 'by this page') replaceNow(app, FILTER);
      else {
        replaced(server, FILTER, 0);
        look();
      }
      await waitFor(() =>
        expect(shows()).toEqual(['All 6', 'Overdue 0', 'In 30 days 2', 'No spare 1']),
      );
      expect(groupOf('Filter')).toBe('Overdue');
    },
  );

  it.each([
    ['in the middle', 'Salt', 'Mat', SALT, 1440, 'the button Close'],
    ['at the top', 'Filter', 'Salt', FILTER, 1440, 'the button Close'],
    ['at the bottom', 'Battery', 'Bulb', BATTERY, 1440, 'the button Close'],
    ['in the middle, with Back, at 360', 'Salt', 'Mat', SALT, 360, 'Back'],
  ] as const)(
    'a row %s (%s) gives focus to the row that took its place (%s)',
    async (_, name, successor, itemId, width, how) => {
      const app = await open('/supplies', width);
      press(linkOf(name));
      await cardOf(name);
      replaceNow(app, itemId);
      if (how === 'Back') act(() => app.router.history.back());
      else closeCard();
      await waitFor(() => expect(groupOf(name)).toBe('OK'), LEAVES);
      await waitFor(() => expect(document.activeElement).toBe(linkOf(successor)), LEAVES);
    },
  );

  it('gives focus to the title when no row is left', async () => {
    const app = await open('/supplies?show=overdue', 1440);
    press(linkOf('Filter'));
    await cardOf('Filter');
    replaceNow(app, FILTER);
    await waitFor(() => expect(shows()).toContain('Overdue 0'));
    // Nothing is overdue, yet the row stays while its card is open.
    expect(names()).toEqual(['Filter']);
    expect(screen.queryByText('Nothing is overdue')).toBeNull();
    closeCard();
    await screen.findByText('Nothing is overdue', {}, LEAVES);
    await waitFor(
      () =>
        expect(document.activeElement).toBe(
          screen.getByRole('heading', { level: 1, name: 'Supplies' }),
        ),
      LEAVES,
    );
  });

  it.each([
    [360, 'dialog'],
    [1440, 'region'],
  ] as const)(
    'gives focus back to its own link when nothing changed, at %i',
    async (width, role) => {
      await open('/supplies', width);
      press(linkOf('Salt'));
      await screen.findByRole(role, { name: 'Salt' });
      closeCard();
      await cardGone('Salt');
      await waitFor(() => expect(document.activeElement).toBe(linkOf('Salt')));
      expect(outline()).toEqual(BY_STATUS);
    },
  );

  it('is not held for another item than the open one', async () => {
    const app = await open('/supplies', 1440);
    press(linkOf('Filter'));
    await cardOf('Filter');
    replaceNow(app, SALT);
    await waitFor(
      () =>
        expect(outline()).toEqual([
          ['Overdue', ['Filter']],
          ['OK', ['Mat', 'Towel', 'Bulb', 'Salt']],
          ['No data', ['Battery']],
        ]),
      LEAVES,
    );
  });

  it('leaves once another item is opened in its place', async () => {
    const app = await open('/supplies', 1440);
    press(linkOf('Filter'));
    await cardOf('Filter');
    replaceNow(app, FILTER);
    await waitFor(() => expect(figures('Overdue')).toEqual(['0']));
    press(linkOf('Salt'));
    await cardOf('Salt');
    await waitFor(() => expect(outline()).toEqual(FILTER_LEFT), LEAVES);
  });

  it('is not held for a list that was narrowed after it', async () => {
    const app = await open('/supplies', 1440);
    press(linkOf('Filter'));
    await cardOf('Filter');
    replaceNow(app, FILTER);
    await waitFor(() => expect(shows()).toContain('Overdue 0'));
    fireEvent.click(radio('Overdue 0'));
    await screen.findByText('Nothing is overdue');
    expect(names()).toEqual([]);
    expect(await cardOf('Filter')).toBeTruthy();
  });

  it('stays in its room while its card is open, and stands where it belongs once it is closed', async () => {
    const app = await open('/supplies?by=room', 1440);
    press(linkOf('Filter'));
    await cardOf('Filter');
    replaceNow(app, FILTER);
    // Nothing in the kitchen is overdue now, so its link has no circle in its name.
    await waitFor(() =>
      expect(within(main()).getByRole('heading', { level: 2, name: 'Kitchen' })).toBeTruthy(),
    );
    expect(outline()[0]).toEqual(['Kitchen', ['Filter', 'Salt', 'Towel']]);
    closeCard();
    await waitFor(
      () => expect(outline()[0]).toEqual(['Kitchen', ['Salt', 'Towel', 'Filter']]),
      LEAVES,
    );
  });
});

describe('nothing to show', () => {
  it.each([
    [
      'names the item that is due next, by its date',
      () => replaced(server, FILTER, 0),
      'Next replacement: Mat, 28.12.2026.',
    ],
    ['leaves the line out when no item has a date', () => serve(furnished()), undefined],
  ])('says nothing is overdue and %s', async (_, setup, line) => {
    setup();
    const app = await load('/supplies?show=overdue');
    await screen.findByRole('heading', { level: 2, name: 'Nothing is overdue' });
    expect(screen.queryByText(/Next replacement/)?.textContent).toBe(line);
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    await waitFor(() => expect(searchOf(app)).toEqual({}));
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
  });

  it.each(['overdue', 'noSpare'])(
    'says there are no such items when only %s is shown in the hallway, and "Clear the filters" brings the list back',
    async (show) => {
      const app = await open(`/supplies?show=${show}&room=${HALLWAY}`);
      expect(screen.getByText('No such items')).toBeTruthy();
      expect(screen.getByText('Remove a filter to see more.')).toBeTruthy();
      expect(screen.queryByText('Nothing is overdue')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Clear the filters' }));
      await waitFor(() => expect(searchOf(app)).toEqual({}));
      await waitFor(() => expect(names()).toEqual(EVERY_ROW));
    },
  );

  it.each([
    [
      'no items',
      () => serve(bare()),
      'Add the first item, and Renuix will tell you when to replace it.',
    ],
    ['no rooms', () => serve(bare(false)), 'Add a room first, then the items in it.'],
  ])('says "Your supplies will be here" for a home with %s', async (_, setup, text) => {
    setup();
    await load('/supplies');
    await screen.findByRole('heading', { level: 2, name: 'Your supplies will be here' });
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.getByText(text)).toBeTruthy();
    expect(names()).toEqual([]);
  });
});

describe('what is read', () => {
  it('shows no filters while it loads, and says "Loading" after a second', async () => {
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'silent' : undefined);
    await load('/supplies');
    expect(screen.queryByText('Loading')).toBeNull();
    await pass(1500);
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it.each(['nodes', 'replacements', 'coefficients'])(
    'says "Not loaded." and offers to try again when the %s did not come, and shows nothing else',
    async (part) => {
      server.before = ({ path }) => (path.endsWith(`/${part}`) ? 'down' : undefined);
      await load('/supplies');
      await pass(SILENCE);
      await screen.findByText('Not loaded.');
      expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^(By status|By room|No groups)$/ })).toBeNull();
      expect(names()).toEqual([]);
      server.before = () => undefined;
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await screen.findByRole('button', { name: 'Filters' }, { timeout: 2000 });
      expect(names()).toEqual(EVERY_ROW);
    },
  );

  it('says "Not updated." over the filters when a refresh failed, and keeps the rows', async () => {
    await open();
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'down' : undefined);
    look();
    await pass(SILENCE);
    const line = await screen.findByText('Not updated.');
    expect(follows(line, screen.getByRole('button', { name: 'Filters' }))).toBe(true);
    expect(names()).toEqual(EVERY_ROW);
  });

  it('says that the person has no access to the home, and nothing else', async () => {
    server.before = ({ path }) =>
      path.endsWith('/nodes')
        ? new Response('{"error":"api.notAMember"}', { status: 403 })
        : undefined;
    await load('/supplies');
    await screen.findByText('You no longer have access to this home.');
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
    expect(names()).toEqual([]);
  });

  it('says that the session has ended, and leads to signing in', async () => {
    server.before = ({ path }) =>
      path.endsWith('/nodes')
        ? new Response('{"error":"auth.sessionExpired"}', { status: 401 })
        : undefined;
    await load('/supplies');
    await screen.findByText(/Your session has ended\./);
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in to Renuix' });
  });

  it('says there is no connection over the list, which stays', async () => {
    await open();
    connection('offline');
    const line = await screen.findByText('No connection.');
    expect(follows(line, linkOf('Filter'))).toBe(true);
    expect(names()).toEqual(EVERY_ROW);
  });

  it('says there is no connection alone when nothing has arrived', async () => {
    act(() => onlineManager.setOnline(false));
    await load('/supplies');
    await screen.findByText('No connection.');
    await pass(1500);
    expect(screen.queryByText('Loading')).toBeNull();
    expect(screen.queryByText(/Not loaded/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
  });

  it('shows a change that waits for a connection inside its row', async () => {
    const app = await open();
    connection('offline');
    replaceNow(app, SALT);
    await waitFor(() =>
      expect(within(rowOf('Salt')).getByText('Waiting for a connection')).toBeTruthy(),
    );
    expect(screen.getAllByText('Waiting for a connection')).toHaveLength(1);
  });

  it('shows a replacement that was refused inside its row', async () => {
    const app = await open();
    server.before = ({ path }) => {
      const batch = server.batches.at(-1);
      return path === '/mutations' && batch
        ? new Response(
            JSON.stringify({ results: batch.map(({ id }) => ({ id, error: 'op.invalidEntity' })) }),
          )
        : undefined;
    };
    replaceNow(app, SALT);
    await waitFor(() =>
      expect(within(rowOf('Salt')).getByRole('alert').textContent).toContain(
        'The replacement was undone.',
      ),
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    // The same replacement is made once more, and this time the server takes it.
    server.before = () => undefined;
    fireEvent.click(within(rowOf('Salt')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(groupOf('Salt')).toBe('OK'), LEAVES);
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(Object.values(server.state.replacements)).toHaveLength(6));
  });
});

it('"Try again" keeps the words of a refusal while no change can be made', async () => {
  const app = await open();
  let error = 'op.invalidEntity';
  server.before = ({ path }) => {
    const batch = server.batches.at(-1);
    return path === '/mutations' && batch
      ? new Response(JSON.stringify({ results: batch.map(({ id }) => ({ id, error })) }))
      : undefined;
  };
  replaceNow(app, SALT);
  await waitFor(() => expect(within(rowOf('Salt')).getByRole('alert')).toBeTruthy());
  error = 'op.stampAhead';
  replaceNow(app, FILTER);
  await waitFor(() => expect(within(rowOf('Filter')).getByRole('alert')).toBeTruthy());
  fireEvent.click(within(rowOf('Salt')).getByRole('button', { name: 'Try again' }));
  await pass(50);
  expect(within(rowOf('Salt')).getByRole('alert')).toBeTruthy();
});

describe('in Ukrainian', () => {
  it('has the four, the grouping and the groups in its words', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    await load('/supplies', 1440, 'Запаси');
    await screen.findByRole('button', { name: 'Фільтри' }, { timeout: 2000 });
    expect(screen.getByRole('radiogroup', { name: 'Показати' })).toBeTruthy();
    expect(shows()).toEqual(['Усі 6', 'Прострочено 1', 'За 30 днів 2', 'Без запасу 1']);
    expect(screen.getByRole('button', { name: 'За станом' })).toBeTruthy();
    expect(outline().map(([name]) => name)).toEqual([
      'Прострочено',
      'Скоро',
      'У нормі',
      'Немає даних',
    ]);
  });
});
