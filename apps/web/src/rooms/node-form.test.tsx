// @vitest-environment jsdom
import { type Op, children, isLive, isWithin } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, T, fakeServer } from '../home/fake-server';
import { forgetHomes } from '../home/use-home';

// A test walks several controls by the keys, and a refusal is waited for up to 3 s.
vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BEDROOM = id(10);
const KITCHEN = id(11);
const STUDY = id(12);
const CLOSET = id(20);
const NIGHTSTAND = id(21);
const HUMIDIFIER = id(22);
const CASSETTE = id(23);
const SHELF = id(24);
const BOX = id(25);
const DRESSER = id(26);
const HOOK = id(27);
const BASKET = id(28);
const PANTRY = id(29);
const CARTRIDGE = id(40);
const MIST = id(41);
const MOTH = id(42);
const SALT = id(43);
const SACHET = id(44);
const KEY = id(45);
const SIEVE = id(46);

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * 86_400_000).toISOString().slice(0, 10);
/** An ISO date as dd.MM.yyyy. */
const written = (iso: string) => iso.split('-').reverse().join('.');

// Read on 23.12.2026; every item has an interval of 100 days.
//   Bedroom, in the person's order: Hook, Closet, Dresser, Shelf, Basket
//     Hook > Key battery
//     Closet: Nightstand > Humidifier > Cassette > Cartridge (replaced 90 and 190 days ago), and
//             Mist filter beside the cassette; Moth balls in the closet itself
//     Dresser > Sachet (replaced 200 days ago)        Shelf > Box > Salt        Basket: nothing
//   Kitchen > Pantry > Sieve                          Study: nothing
// Closet and Humidifier hold two things each, so no heading skips them when shown by place.
function world(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  const make = (kind: string, nodeId: string, parentId: string, name: string) =>
    write(server, { op: 'node.create', node: { id: nodeId, kind, parentId, name } });
  const item = (nodeId: string, parentId: string, name: string, ...replacedAgo: number[]) => {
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
    for (const days of replacedAgo)
      write(server, {
        op: 'replacement.log',
        replacement: {
          id: crypto.randomUUID(),
          consumableId: nodeId,
          date: ago(days),
          product: {},
        },
      });
  };
  make('room', BEDROOM, HOME, 'Bedroom');
  make('room', KITCHEN, HOME, 'Kitchen');
  make('room', STUDY, HOME, 'Study');
  make('place', CLOSET, BEDROOM, 'Closet');
  make('place', NIGHTSTAND, CLOSET, 'Nightstand');
  make('device', HUMIDIFIER, NIGHTSTAND, 'Humidifier');
  make('part', CASSETTE, HUMIDIFIER, 'Cassette');
  item(CARTRIDGE, CASSETTE, 'Cartridge', 90, 190);
  item(MIST, HUMIDIFIER, 'Mist filter', 150);
  item(MOTH, CLOSET, 'Moth balls', 85);
  make('place', DRESSER, BEDROOM, 'Dresser');
  item(SACHET, DRESSER, 'Sachet', 200);
  make('place', SHELF, BEDROOM, 'Shelf');
  make('place', BOX, SHELF, 'Box');
  item(SALT, BOX, 'Salt', 50);
  make('place', HOOK, BEDROOM, 'Hook');
  item(KEY, HOOK, 'Key battery', 10);
  make('place', BASKET, BEDROOM, 'Basket');
  write(server, { op: 'node.move', nodeId: HOOK, parentId: BEDROOM, sortKey: 'a' });
  make('place', PANTRY, KITCHEN, 'Pantry');
  item(SIEVE, PANTRY, 'Sieve', 20);
  return server;
}
/** A home with nothing in it yet. */
function emptyHome(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  return server;
}

let server: Server;
const serve = (next: Server) => {
  server = next;
  // The page keeps the time of the fake clock, which the server's own must not fall behind.
  server.now = Date.now();
};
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What waits for the server to answer, or for the page to read again. */
const LEAVES = { timeout: 3000 };
/** Longer than a read that does not answer is asked again in silence. */
const SILENCE = 10_000;
const GROUPING = /^(By status|By place|No groups|За станом|За місцями|Без груп)$/;
const IN_BEDROOM = `/rooms/${BEDROOM}`;
const BY_PLACE = `${IN_BEDROOM}?by=place`;

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const connection = (is: 'online' | 'offline') =>
  act(() => void window.dispatchEvent(new Event(is)));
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
/** The same, once its title is there. */
async function load(address: string, name: string, width = 1440) {
  const app = show(address, width);
  // A card that opens with the screen makes the title inaccessible a moment later.
  await title(name);
  return app;
}
/** The same, once the list is there. */
async function open(address: string, name: string, width = 1440) {
  const app = await load(address, name, width);
  await screen.findByRole('button', { name: GROUPING, hidden: true }, { timeout: 2000 });
  return app;
}

// What is on the page. A form over it makes the page inaccessible to a screen reader, so the page is
// asked for with `hidden`.
const main = () => screen.getByRole('main', { hidden: true });
const inMain = (name: string | RegExp) =>
  within(main()).getByRole('button', { name, hidden: true });
const pageButtons = (name: string) =>
  within(main()).queryAllByRole('button', { name, hidden: true });
const h1 = () => screen.getByRole('heading', { level: 1, hidden: true });
/** The row of an item on a level shown by status, which opens it. */
const rowOf = (name: string) =>
  within(main()).queryByRole('link', { name: new RegExp(`^${name}`), hidden: true });
const words = (text: string | null) => (text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const headingOf = (name: string) =>
  [...main().querySelectorAll('h2')].find((h2) => words(h2.textContent) === name);
const pathNav = () => within(main()).getAllByRole('navigation', { name: 'Path', hidden: true })[0]!;
/** The rows of the sidebar and of the tab bar that say what they say. */
const inNavigation = (name: string) =>
  screen
    .getAllByRole('navigation', { name: 'Main navigation', hidden: true })
    .flatMap((nav) => within(nav).queryAllByRole('button', { name, hidden: true }));

type User = ReturnType<typeof userEvent.setup>;
// Radix sets pointer-events: none on the body while a form is open, and the check, which looks up
// the tree, would refuse a click inside the form.
const person = (): User =>
  userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms), pointerEventsCheck: 0 });
const press = (target: HTMLElement) => {
  act(() => target.focus());
  fireEvent.click(target);
};
/** What a person does to a field: empties it, then types. */
async function typeInto(user: User, input: HTMLElement, text: string) {
  await user.clear(input);
  if (text) await user.type(input, text);
}

// What is in a form.
const formOf = (name: string) => screen.findByRole('dialog', { name }, LEAVES);
const formGone = () =>
  waitFor(() => expect(screen.queryAllByRole('dialog', { hidden: true })).toHaveLength(0), LEAVES);
const nameBox = (form: HTMLElement) =>
  within(form).getByRole<HTMLInputElement>('textbox', { name: 'Name' });
const whereBox = (form: HTMLElement, label = /^Where/) =>
  within(form).getByRole('button', { name: label });
const radio = (form: HTMLElement, name: string) => within(form).getByRole('radio', { name });
const isOn = (form: HTMLElement, name: string) =>
  radio(form, name).getAttribute('aria-checked') === 'true';
const submit = (user: User, form: HTMLElement, name = 'Add') =>
  user.click(within(form).getByRole('button', { name }));
/** Opens the list of places in the form, types a name that only one has, and chooses it. */
async function chooseWhere(user: User, form: HTMLElement, place: string) {
  await user.click(whereBox(form));
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Where' })),
  );
  await user.keyboard(`${place}{ArrowDown}{Enter}`);
  await waitFor(() => expect(document.activeElement).toBe(whereBox(form)));
}
/** The form of Add on a level, which opens for an item, once Place is chosen in it. */
async function openAdd(name: string) {
  press(inMain(/^(Add|Додати)$/));
  const form = await screen.findByRole('dialog', { name: /^(New item|Нова річ)$/ }, LEAVES);
  fireEvent.click(within(form).getByRole('radio', { name: /^(Place|Місце)$/ }));
  return formOf(name);
}
/** The form of Edit on the page, as it opens. */
async function openEdit(name: string) {
  press(inMain(/^(Edit|Редагувати)$/));
  return formOf(name);
}

// What the server holds and was sent.
const stored = (name: string) =>
  Object.values(server.state.nodes).find(({ value }) => value.name === name)?.value;
const parentOf = (nodeId: string) => server.state.nodes[nodeId]!.value.parentId;
const namesIn = (parentId: string) => children(server.state, parentId).map(({ name }) => name);
/** The ops of one kind that reached the server, in their order. */
const sentOf = <Kind extends Op['op']>(kind: Kind) =>
  server.batches.flat().filter((op): op is Extract<Op, { op: Kind }> => op.op === kind);
const sentKinds = () => server.batches.flat().map(({ op }) => op);

/** What of an op is its own, with no id and no stamp. */
const bodyOf = (op: Op) =>
  Object.fromEntries(Object.entries(op).filter(([key]) => key !== 'id' && key !== 'stamp'));
/** The server answers each op of `which`, or every one, with `error`; the rest it takes in, so
 *  what the person sees of them is what stays. */
function refuse(error: string, which?: Op['op']) {
  server.before = ({ path }) => {
    const batch = server.batches.at(-1);
    if (path !== '/mutations' || !batch) return undefined;
    const results = batch.map((op) => {
      if (!which || op.op === which) return { id: op.id, error };
      write(server, bodyOf(op));
      return { id: op.id };
    });
    return new Response(JSON.stringify({ results }));
  };
}
/** The box round a message that names a thing, and holds no row; null when none does. */
function boxOf(message: HTMLElement, name: string) {
  for (let box = message.parentElement; box && box !== main(); box = box.parentElement)
    if (box.textContent?.includes(name)) return box.querySelector('li') ? null : box;
  return null;
}
/** The alert that says `said`, once it is there. */
const alertSaying = (said: string) =>
  waitFor(() => {
    const found = screen
      .getAllByRole('alert')
      .find(({ textContent }) => textContent?.includes(said));
    expect(found).toBeDefined();
    return found!;
  }, LEAVES);

describe('the ways in', () => {
  it.each([360, 768, 1440])(
    'give Rooms an Add a room on the title’s line, and no Edit, at %i',
    async (width) => {
      await load('/rooms', 'Rooms', width);
      const add = await within(main()).findByRole('button', { name: 'Add a room', hidden: true });
      expect(pageButtons('Add a room')).toHaveLength(1);
      expect(h1().parentElement!.contains(add)).toBe(true);
      expect(pageButtons('Edit')).toHaveLength(0);
    },
  );

  it.each([
    ['Bedroom', BEDROOM],
    ['Closet', CLOSET],
    ['Humidifier', HUMIDIFIER],
    ['Cassette', CASSETTE],
  ])('give %s, a room or a level, Edit and then Add on the title’s line', async (name, nodeId) => {
    await open(`/rooms/${nodeId}`, name);
    const [edit, add] = [inMain('Edit'), inMain('Add')];
    expect(pageButtons('Edit')).toHaveLength(1);
    expect(pageButtons('Add')).toHaveLength(1);
    expect(h1().parentElement!.contains(edit)).toBe(true);
    expect(h1().parentElement!.contains(add)).toBe(true);
    expect(follows(edit, add)).toBe(true);
  });

  it.each([360, 768, 1440])('name Edit and Add on a level at %i', async (width) => {
    await open(`/rooms/${CLOSET}`, 'Closet', width);
    expect(inMain('Edit')).toBeTruthy();
    expect(inMain('Add')).toBeTruthy();
  });

  it.each([
    ['Basket', BASKET, 'Bedroom › Basket'],
    ['Study', STUDY, 'Study'],
  ])(
    'put the Add of an empty %s in its empty card, in the title’s place, with Edit still on the title’s line',
    async (name, nodeId, where) => {
      await load(`/rooms/${nodeId}`, name);
      const card = (await screen.findByText('Nothing here yet')).parentElement!;
      expect(pageButtons('Add')).toHaveLength(1);
      expect(card.contains(inMain('Add'))).toBe(true);
      expect(h1().parentElement!.contains(inMain('Add'))).toBe(false);
      expect(h1().parentElement!.contains(inMain('Edit'))).toBe(true);

      press(inMain('Add'));
      const form = await formOf('New item');
      expect(whereBox(form).textContent).toBe(where);
    },
  );

  describe('on a level that is not there to change', () => {
    const neither = () => {
      expect(screen.queryAllByRole('button', { name: 'Edit', hidden: true })).toHaveLength(0);
      expect(screen.queryAllByRole('button', { name: 'Add', hidden: true })).toHaveLength(0);
    };

    it('are missing while it loads', async () => {
      server.before = ({ path }) => (path.endsWith('/nodes') ? 'silent' : undefined);
      show(IN_BEDROOM);
      await screen.findByRole('main', { hidden: true });
      await pass(1500);
      expect(screen.getByText('Loading')).toBeTruthy();
      neither();
    });

    it('are missing when it did not arrive', async () => {
      server.before = ({ path }) => (path.endsWith('/nodes') ? 'down' : undefined);
      show(IN_BEDROOM);
      await pass(SILENCE);
      await title('Place');
      await screen.findByText('Not loaded.');
      neither();
    });

    it('are missing when access was refused', async () => {
      server.before = ({ path }) =>
        path.endsWith('/nodes')
          ? new Response('{"error":"api.notAMember"}', { status: 403 })
          : undefined;
      show(IN_BEDROOM);
      await title('Place');
      await screen.findByText('You no longer have access to this home.');
      neither();
    });

    it('are missing when it is gone', async () => {
      write(server, { op: 'node.delete', nodeId: CLOSET });
      await load(`/rooms/${CLOSET}`, 'Place');
      await screen.findByText('This place is no longer here.');
      neither();
    });
  });

  describe('of a home with no rooms', () => {
    it.each([
      ['/supplies', 'Your supplies will be here'],
      ['/rooms', 'Your rooms will be here'],
      ['/home', 'Your supplies will be here'],
    ])('give the empty card at %s one filled Add a room', async (address, head) => {
      serve(emptyHome());
      show(address);
      await screen.findByRole('heading', { level: 2, name: head, hidden: true });
      expect(pageButtons('Add a room')).toHaveLength(1);
      expect(within(h1().parentElement!).queryByRole('button', { name: 'Add a room' })).toBeNull();
    });

    it.each([768, 1440])('give the sidebar a row, Add a room, from %i', async (width) => {
      serve(emptyHome());
      show('/rooms', width);
      await screen.findByRole('heading', { level: 2, name: 'Your rooms will be here' });
      expect(inNavigation('Add a room')).toHaveLength(1);
    });

    it('give the sidebar no such row once there are rooms', async () => {
      await load('/rooms', 'Rooms');
      await within(main()).findByRole('button', { name: 'Add a room', hidden: true });
      expect(inNavigation('Add a room')).toHaveLength(0);
    });
  });
});

describe('adding a room', () => {
  it('opens New room with the name alone, in focus, and sends one node.create in the home', async () => {
    const user = person();
    await load('/rooms', 'Rooms');
    press(await within(main()).findByRole('button', { name: 'Add a room', hidden: true }));
    const form = await formOf('New room');
    expect(within(form).queryByRole('radiogroup')).toBeNull();
    expect(within(form).queryByRole('button', { name: /^Where/ })).toBeNull();
    expect(within(form).getAllByRole('textbox')).toHaveLength(1);
    await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));

    await user.type(nameBox(form), '  Attic ');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
    expect(sentKinds()).toEqual(['node.create']);
    expect(sentOf('node.create')[0]!.node).toEqual({
      id: expect.any(String),
      kind: 'room',
      parentId: HOME,
      name: 'Attic',
    });
    expect(within(main()).getByRole('link', { name: 'Attic', hidden: true })).toBeTruthy();
    expect(stored('Attic')?.kind).toBe('room');
  });

  it('can be the first, from the empty card, and the sidebar’s row gives way to the title’s button', async () => {
    const user = person();
    serve(emptyHome());
    show('/rooms');
    await screen.findByRole('heading', { level: 2, name: 'Your rooms will be here' });
    press(inMain('Add a room'));
    const form = await formOf('New room');
    await user.type(nameBox(form), 'Attic');
    await submit(user, form);
    await formGone();

    await waitFor(() => expect(stored('Attic')).toBeDefined(), LEAVES);
    await within(main()).findByRole('link', { name: 'Attic', hidden: true });
    expect(screen.queryByText('Your rooms will be here')).toBeNull();
    expect(inNavigation('Add a room')).toHaveLength(0);
    expect(h1().parentElement!.contains(inMain('Add a room'))).toBe(true);
  });
});

describe('adding inside a room or a level', () => {
  it.each([
    ['Bedroom', BEDROOM, 'Bedroom'],
    ['Closet', CLOSET, 'Bedroom › Closet'],
    ['Humidifier', HUMIDIFIER, 'Bedroom › Closet › Nightstand › Humidifier'],
    ['Cassette', CASSETTE, 'Bedroom › Closet › Nightstand › Humidifier › Cassette'],
  ])(
    'has a hint for Place once it is chosen, and Where filled in with %s’s way',
    async (name, nodeId, where) => {
      await open(`/rooms/${nodeId}`, name);
      const form = await openAdd('New place');
      const group = within(form).getByRole('radiogroup', {
        name: 'What to add',
        description: 'Such as a cupboard or a shelf',
      });
      expect(
        within(group)
          .getAllByRole('radio')
          .map((one) => one.textContent?.trim()),
      ).toEqual(['Item', 'Place', 'Device', 'Part']);
      expect(isOn(form, 'Place')).toBe(true);
      expect(whereBox(form).textContent).toBe(where);
      expect(within(form).getByRole('button', { name: 'Add' })).toBeTruthy();
    },
  );

  it('follows the switch with its title and hint, and keeps the name and the place typed', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Hammock');
    await chooseWhere(user, form, 'Pantry');
    const walk = [
      ['Device', 'New device', 'Such as a water filter or a vacuum'],
      ['Part', 'New part', 'Part of a device, such as a housing'],
      ['Place', 'New place', 'Such as a cupboard or a shelf'],
    ] as const;
    for (const [kind, heading, hint] of walk) {
      await user.click(radio(form, kind));
      await waitFor(() => expect(screen.getByRole('dialog', { name: heading })).toBe(form));
      expect(isOn(form, kind)).toBe(true);
      expect(
        within(form).getByRole('radiogroup', { name: 'What to add', description: hint }),
      ).toBeTruthy();
      expect(nameBox(form).value).toBe('Hammock');
      expect(whereBox(form).textContent).toBe('Kitchen › Pantry');
    }
  });

  it.each([
    ['Place', 'place'],
    ['Device', 'device'],
    ['Part', 'part'],
  ])(
    'adds a %s with one node.create in the open room: its kind, its trimmed name, no sort key',
    async (label, kind) => {
      const user = person();
      await open(IN_BEDROOM, 'Bedroom');
      const form = await openAdd('New place');
      if (label !== 'Place') await user.click(radio(form, label));
      await user.type(nameBox(form), '  Hammock  ');
      await submit(user, form);
      await formGone();

      await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
      expect(sentKinds()).toEqual(['node.create']);
      expect(sentOf('node.create')[0]!.node).toEqual({
        id: expect.any(String),
        kind,
        parentId: BEDROOM,
        name: 'Hammock',
      });
      await waitFor(() => expect(stored('Hammock')?.kind).toBe(kind), LEAVES);
      expect(namesIn(BEDROOM).at(-1)).toBe('Hammock');
    },
  );

  it.each([360, 768, 1440])('adds a place from a level’s Add at %i', async (width) => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet', width);
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Rack');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(stored('Rack')?.parentId).toBe(CLOSET), LEAVES);
  });

  it('adds into the place chosen in Where, not the open one', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Hammock');
    await chooseWhere(user, form, 'Pantry');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(stored('Hammock')?.parentId).toBe(PANTRY), LEAVES);
  });

  it('offers every room and place to add into, and no part that gets replaced', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    const form = await openAdd('New place');
    await user.click(whereBox(form));
    await screen.findByRole('combobox', { name: 'Where' });
    const offered = screen.getAllByRole('option').map((row) => row.textContent ?? '');
    for (const name of ['Bedroom', 'Hook', 'Closet', 'Nightstand', 'Cassette', 'Kitchen', 'Pantry'])
      expect(offered.some((text) => text.startsWith(name))).toBe(true);
    expect(offered.some((text) => text.startsWith('Sieve'))).toBe(false);
  });

  it('builds a room, a place in it, a device in that and a part in that, each from its page', async () => {
    const user = person();
    const app = await load('/rooms', 'Rooms');
    press(await within(main()).findByRole('button', { name: 'Add a room', hidden: true }));
    const room = await formOf('New room');
    await user.type(nameBox(room), 'Attic');
    await submit(user, room);
    await formGone();
    await waitFor(() => expect(stored('Attic')).toBeDefined(), LEAVES);

    const steps = [
      ['Attic', 'Rack', 'Place'],
      ['Rack', 'Heater', 'Device'],
      ['Heater', 'Casing', 'Part'],
    ] as const;
    for (const [inside, name, label] of steps) {
      const nodeId = stored(inside)!.id;
      await act(() => app.router.navigate({ to: '/rooms/$nodeId', params: { nodeId } }));
      await title(inside);
      // The level is empty, and its empty card has the Add.
      await screen.findByText('Nothing here yet');
      const form = await openAdd('New place');
      if (label !== 'Place') await user.click(radio(form, label));
      await user.type(nameBox(form), name);
      await submit(user, form);
      await formGone();
      await waitFor(() => expect(stored(name)).toBeDefined(), LEAVES);
    }

    const [attic, rack, heater, casing] = ['Attic', 'Rack', 'Heater', 'Casing'].map((name) =>
      stored(name)!,
    );
    expect([attic, rack, heater, casing].map(({ kind }) => kind)).toEqual([
      'room',
      'place',
      'device',
      'part',
    ]);
    expect([attic, rack, heater, casing].map(({ parentId }) => parentId)).toEqual([
      HOME,
      attic!.id,
      rack!.id,
      heater!.id,
    ]);
  });
});

describe('changing a room, a place, a device or a part', () => {
  it.each([
    ['Bedroom', 'Change the room', BEDROOM, undefined],
    ['Closet', 'Change the place', CLOSET, 'Bedroom'],
    ['Humidifier', 'Change the device', HUMIDIFIER, 'Bedroom › Closet › Nightstand'],
    ['Cassette', 'Change the part', CASSETTE, 'Bedroom › Closet › Nightstand › Humidifier'],
  ])(
    'opens %s as %s with its name, and its place but for a room, Save, no Delete and no switch',
    async (name, heading, nodeId, where) => {
      await open(`/rooms/${nodeId}`, name);
      const form = await openEdit(heading);
      expect(nameBox(form).value).toBe(name);
      await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));
      if (where === undefined)
        expect(within(form).queryByRole('button', { name: /^Where/ })).toBeNull();
      else expect(whereBox(form).textContent).toBe(where);
      expect(within(form).getByRole('button', { name: 'Save' })).toBeTruthy();
      expect(within(form).queryByRole('button', { name: 'Delete' })).toBeNull();
      expect(within(form).queryByRole('button', { name: 'Add' })).toBeNull();
      expect(within(form).queryByRole('radiogroup')).toBeNull();
    },
  );

  it('does not offer the thing itself or what is inside it as its place', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    const form = await openEdit('Change the place');
    await user.click(whereBox(form));
    await screen.findByRole('combobox', { name: 'Where' });
    const offered = screen.getAllByRole('option').map((row) => row.textContent ?? '');
    for (const name of ['Bedroom', 'Hook', 'Dresser', 'Kitchen', 'Pantry', 'Study'])
      expect(offered.some((text) => text.startsWith(name))).toBe(true);
    for (const name of ['Closet', 'Nightstand', 'Humidifier', 'Cassette'])
      expect(offered.some((text) => text.startsWith(name))).toBe(false);
  });

  it.each([
    ['Bedroom', 'Master bedroom', BEDROOM, 'Change the room'],
    ['Closet', 'Wardrobe', CLOSET, 'Change the place'],
    ['Humidifier', 'Mister', HUMIDIFIER, 'Change the device'],
    ['Cassette', 'Casing', CASSETTE, 'Change the part'],
  ])(
    'renames %s to %s with one node.update of the name, and no move',
    async (name, to, nodeId, heading) => {
      const user = person();
      await open(`/rooms/${nodeId}`, name);
      const form = await openEdit(heading);
      await typeInto(user, nameBox(form), `  ${to} `);
      await submit(user, form, 'Save');
      await formGone();

      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentOf('node.update')[0]).toMatchObject({ nodeId, fields: { name: to } });
      expect(sentOf('node.update')[0]!.fields).toEqual({ name: to });
      expect(sentKinds()).toEqual(['node.update']);
      await title(to);
      await waitFor(() => expect(server.state.nodes[nodeId]!.value.name).toBe(to), LEAVES);
    },
  );

  it.each([
    ['Closet', CLOSET, 'Change the place', 'Kitchen', KITCHEN, ['Kitchen']],
    ['Humidifier', HUMIDIFIER, 'Change the device', 'Pantry', PANTRY, ['Kitchen', 'Pantry']],
    ['Cassette', CASSETTE, 'Change the part', 'Shelf', SHELF, ['Bedroom', 'Shelf']],
  ])(
    'moves %s by Where with one node.move and no sort key, its things and their history along, the page where it was',
    async (name, nodeId, heading, place, target, path) => {
      const user = person();
      const app = await open(`/rooms/${nodeId}`, name);
      const form = await openEdit(heading);
      await chooseWhere(user, form, place);
      await submit(user, form, 'Save');
      await formGone();

      await waitFor(() => expect(sentOf('node.move')).toHaveLength(1), LEAVES);
      expect(sentOf('node.move')[0]).toMatchObject({ nodeId, parentId: target });
      expect(sentOf('node.move')[0]).not.toHaveProperty('sortKey');
      expect(sentKinds()).toEqual(['node.move']);
      await waitFor(() => expect(parentOf(nodeId)).toBe(target), LEAVES);
      expect(isWithin(server.state, CARTRIDGE, target)).toBe(true);
      expect(isLive(server.state, CARTRIDGE)).toBe(true);
      expect(
        Object.values(server.state.replacements).filter(
          ({ deleted, value }) => !deleted && value.consumableId === CARTRIDGE,
        ),
      ).toHaveLength(2);
      // It stays open at its address, and the path over its title is the new one.
      expect(app.router.state.location.pathname).toBe(`/rooms/${nodeId}`);
      await waitFor(() =>
        expect(
          within(pathNav())
            .getAllByRole('link', { hidden: true })
            .map((link) => link.textContent),
        ).toEqual(path),
      );
    },
  );

  it('keeps the history of an item on its card after the part it is in was moved', async () => {
    const user = person();
    const app = await open(`/rooms/${CASSETTE}`, 'Cassette');
    const form = await openEdit('Change the part');
    await chooseWhere(user, form, 'Pantry');
    await submit(user, form, 'Save');
    await formGone();
    await waitFor(() => expect(parentOf(CASSETTE)).toBe(PANTRY), LEAVES);

    await act(() => app.router.navigate({ to: '/supplies', search: { item: CARTRIDGE } }));
    const card = await screen.findByRole('region', { name: 'Cartridge' }, LEAVES);
    for (const days of [90, 190])
      expect(
        within(card).getByRole('button', { name: new RegExp(written(ago(days))) }),
      ).toBeTruthy();
  });

  it('sends the name first and the move after, when both changed', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    const form = await openEdit('Change the place');
    await typeInto(user, nameBox(form), 'Wardrobe');
    await chooseWhere(user, form, 'Kitchen');
    await submit(user, form, 'Save');
    await formGone();

    await waitFor(() => expect(sentOf('node.move')).toHaveLength(1), LEAVES);
    expect(sentKinds()).toEqual(['node.update', 'node.move']);
    expect(sentOf('node.update')[0]).toMatchObject({
      nodeId: CLOSET,
      fields: { name: 'Wardrobe' },
    });
    expect(sentOf('node.move')[0]).toMatchObject({ nodeId: CLOSET, parentId: KITCHEN });
    expect(sentOf('node.move')[0]).not.toHaveProperty('sortKey');
  });

  it('sends nothing, and closes, when nothing was changed', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    const form = await openEdit('Change the place');
    await submit(user, form, 'Save');
    await formGone();
    await pass(2000);

    expect(server.batches).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByText(/not saved/)).toBeNull();
  });

  it('counts spaces round the same name, and the same place chosen again, as no change', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    const form = await openEdit('Change the place');
    await typeInto(user, nameBox(form), '  Closet ');
    await chooseWhere(user, form, 'Bedroom');
    await submit(user, form, 'Save');
    await formGone();
    await pass(2000);
    expect(server.batches).toEqual([]);
  });

  it('leaves the order of its neighbours as it was when the place is the same, whether or not it was chosen again', async () => {
    const user = person();
    expect(namesIn(BEDROOM)).toEqual(['Hook', 'Closet', 'Dresser', 'Shelf', 'Basket']);
    await open(`/rooms/${DRESSER}`, 'Dresser');
    const form = await openEdit('Change the place');
    await typeInto(user, nameBox(form), 'Chest');
    await chooseWhere(user, form, 'Bedroom');
    await submit(user, form, 'Save');
    await formGone();

    await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
    await pass(1500);
    expect(sentOf('node.move')).toEqual([]);
    expect(namesIn(BEDROOM)).toEqual(['Hook', 'Closet', 'Chest', 'Shelf', 'Basket']);
  });

  it('puts a thing moved to another place last in it, as a new one is', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    const form = await openEdit('Change the place');
    await chooseWhere(user, form, 'Kitchen');
    await submit(user, form, 'Save');
    await formGone();
    await waitFor(() => expect(parentOf(CLOSET)).toBe(KITCHEN), LEAVES);
    expect(namesIn(KITCHEN)).toEqual(['Pantry', 'Closet']);
  });
});

describe('a mistake in the form', () => {
  const NO_NAME = 'Enter a name.';
  const NO_PLACE = 'Choose where it is.';
  const UNSTORABLE = "The text has a character that can't be saved. Type it again.";

  it.each([
    ['empty', ''],
    ['made of spaces', '   '],
  ])(
    'of a name that is %s is said under Name, takes the focus, and nothing is sent',
    async (_, typed) => {
      const user = person();
      await open(IN_BEDROOM, 'Bedroom');
      const form = await openAdd('New place');
      if (typed) await user.type(nameBox(form), typed);
      await submit(user, form);

      await waitFor(() =>
        expect(
          within(form).getByRole('textbox', { name: 'Name', description: NO_NAME }),
        ).toBeTruthy(),
      );
      expect(nameBox(form).getAttribute('aria-invalid')).toBe('true');
      await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));
      await pass(1500);
      expect(server.batches).toEqual([]);
      expect(screen.getByRole('dialog', { name: 'New place' })).toBe(form);
    },
  );

  it('goes once the name is corrected, and Add then sends', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    await submit(user, form);
    await within(form).findByText(NO_NAME);

    await user.type(nameBox(form), 'Hammock');
    await waitFor(() => expect(within(form).queryByText(NO_NAME)).toBeNull());
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
  });

  it('of text the server could never store is told under Name at once, and nothing is sent', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    fireEvent.change(nameBox(form), { target: { value: 'cut \u0000' } });
    await submit(user, form);

    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: 'Name', description: UNSTORABLE }),
      ).toBeTruthy(),
    );
    expect(document.activeElement).toBe(nameBox(form));
    expect(within(form).queryByRole('alert')).toBeNull();
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it('of a name emptied in a change is said under Name, and nothing is sent', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    const form = await openEdit('Change the place');
    await typeInto(user, nameBox(form), '');
    await submit(user, form, 'Save');

    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: 'Name', description: NO_NAME }),
      ).toBeTruthy(),
    );
    await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it('of text the server could never store in a change is told under Name, and nothing is sent', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    const form = await openEdit('Change the place');
    fireEvent.change(nameBox(form), { target: { value: 'cut \u0000' } });
    await submit(user, form, 'Save');
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: 'Name', description: UNSTORABLE }),
      ).toBeTruthy(),
    );
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it('of a name and a place both wrong has the focus on the name, and then on the place', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Hammock');
    await chooseWhere(user, form, 'Shelf');
    write(server, { op: 'node.delete', nodeId: SHELF });
    await submit(user, form);
    // The place was there when it was chosen, so this goes to the server, which takes it. What comes
    // of that is told below, with Where empty, as the step of its card gives the form back.
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
    const alert = await alertSaying('Not added.');
    press(within(boxOf(alert, 'Hammock')!).getByRole('button', { name: 'Choose another place' }));

    const again = await formOf('New place');
    await typeInto(user, nameBox(again), '');
    await submit(user, again);
    await waitFor(() =>
      expect(
        within(again).getByRole('button', { name: /^Where/, description: NO_PLACE }),
      ).toBeTruthy(),
    );
    expect(within(again).getByRole('textbox', { name: 'Name', description: NO_NAME })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(nameBox(again)));

    await user.type(nameBox(again), 'Hammock');
    await submit(user, again);
    await waitFor(() => expect(document.activeElement).toBe(whereBox(again)));
    expect(sentOf('node.create')).toHaveLength(1);
    expect(sentOf('node.move')).toEqual([]);
  });
});

describe('a form closed with text typed in it', () => {
  it('says the name was not saved, and Undo gives the form back as it was, its kind included', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    await user.click(radio(form, 'Device'));
    await user.type(nameBox(form), 'Heater');
    await user.keyboard('{Escape}');
    await formGone();

    expect(await screen.findByText('Heater not saved')).toBeTruthy();
    await pass(1500);
    expect(server.batches).toEqual([]);
    press(await screen.findByRole('button', { name: 'Undo' }));
    const again = await formOf('New device');
    expect(nameBox(again).value).toBe('Heater');
    expect(isOn(again, 'Device')).toBe(true);
    expect(whereBox(again).textContent).toBe('Bedroom');
  });

  it('says the same of a change, and Undo gives back the new name', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    const form = await openEdit('Change the place');
    await typeInto(user, nameBox(form), 'Wardrobe');
    await user.keyboard('{Escape}');
    await formGone();

    expect(await screen.findByText('Wardrobe not saved')).toBeTruthy();
    press(await screen.findByRole('button', { name: 'Undo' }));
    const again = await formOf('Change the place');
    expect(nameBox(again).value).toBe('Wardrobe');
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it.each([
    ['Add', 'New item'],
    ['Edit', 'Change the place'],
  ])('says nothing when nothing was typed in the form of %s', async (button, heading) => {
    await open(`/rooms/${CLOSET}`, 'Closet');
    press(inMain(button));
    await formOf(heading);
    await userEvent.keyboard('{Escape}');
    await formGone();
    await pass(1500);
    expect(screen.queryByText(/not saved/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});

describe('an add the server refused', () => {
  /** The level shown by place, a device named and refused for a place it could not find. */
  async function refusedAdd(user: User) {
    await open(BY_PLACE, 'Bedroom');
    refuse('op.parentNotFound');
    const form = await openAdd('New place');
    await user.click(radio(form, 'Device'));
    await user.type(nameBox(form), 'Heater');
    await submit(user, form);
    await formGone();
    return alertSaying('Not added.');
  }

  it('takes its row away and says so on a card with the name, at the top of the screen', async () => {
    const user = person();
    const alert = await refusedAdd(user);
    expect(alert.textContent).toContain("The server couldn't find that place.");
    const card = boxOf(alert, 'Heater');
    expect(card).not.toBeNull();
    expect(within(card!).getByRole('button', { name: 'Choose another place' })).toBeTruthy();
    expect(headingOf('Heater')).toBeUndefined();
    expect(follows(card!, headingOf('Hook')!)).toBe(true);
  });

  it('is told on a level whose history did not arrive', async () => {
    const user = person();
    server.before = ({ path }) => (path.endsWith('/replacements') ? 'down' : undefined);
    await load(IN_BEDROOM, 'Bedroom');
    await pass(SILENCE);
    await screen.findByText('Not loaded.');
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Heater');
    const isDown = server.before;
    refuse('op.parentNotFound');
    const refusal = server.before;
    server.before = (request) => isDown(request) ?? refusal(request);
    await submit(user, form);
    await formGone();
    const alert = await alertSaying('Not added.');
    expect(boxOf(alert, 'Heater')).not.toBeNull();
  });

  it('gives the form back with the name typed and the same kind, and what is chosen then is added', async () => {
    const user = person();
    const alert = await refusedAdd(user);
    server.before = () => undefined;
    press(within(boxOf(alert, 'Heater')!).getByRole('button', { name: 'Choose another place' }));

    const form = await formOf('New device');
    expect(nameBox(form).value).toBe('Heater');
    expect(isOn(form, 'Device')).toBe(true);
    await chooseWhere(user, form, 'Shelf');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(stored('Heater')?.parentId).toBe(SHELF), LEAVES);
    expect(stored('Heater')?.kind).toBe('device');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });

  it('follows the person to another screen, where its step still gives the form back', async () => {
    const user = person();
    const alert = await refusedAdd(user);
    expect(alert).toBeTruthy();
    press(screen.getAllByRole('link', { name: /^Supplies/ })[0]!);
    await title('Supplies');

    const there = await alertSaying('Not added.');
    expect(boxOf(there, 'Heater')).not.toBeNull();
    server.before = () => undefined;
    press(within(boxOf(there, 'Heater')!).getByRole('button', { name: 'Choose another place' }));
    const form = await formOf('New device');
    expect(nameBox(form).value).toBe('Heater');
    await chooseWhere(user, form, 'Pantry');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(stored('Heater')?.parentId).toBe(PANTRY), LEAVES);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });
});

describe('a move refused beside a name that was saved', () => {
  /** Closet renamed and moved, and the server takes the name and refuses the move. */
  async function renamedAndRefused(user: User) {
    await open(`/rooms/${CLOSET}`, 'Closet');
    refuse('nesting.ownDescendant', 'node.move');
    const form = await openEdit('Change the place');
    await typeInto(user, nameBox(form), 'Wardrobe');
    await chooseWhere(user, form, 'Pantry');
    await submit(user, form, 'Save');
    await formGone();
    return alertSaying('The move was undone.');
  }

  it('keeps the new name as the title, and says only that the move was undone, with why', async () => {
    const alert = await renamedAndRefused(person());
    await title('Wardrobe');
    expect(alert.textContent).toContain(
      "Something can't go inside itself or inside what it holds.",
    );
    expect(within(alert).getByRole('button', { name: 'Choose another place' })).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByText(/The change was undone/)).toBeNull();
    expect(screen.queryByText(/Not saved/)).toBeNull();
    expect(stored('Wardrobe')?.parentId).toBe(BEDROOM);
  });

  it('opens the change form with the new name and the place that was chosen, and Save sends the move again', async () => {
    const user = person();
    const alert = await renamedAndRefused(user);
    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Choose another place' }));

    const form = await formOf('Change the place');
    expect(nameBox(form).value).toBe('Wardrobe');
    expect(whereBox(form).textContent).toBe('Kitchen › Pantry');
    const before = server.batches.length;
    await submit(user, form, 'Save');
    await formGone();
    await waitFor(() => expect(parentOf(CLOSET)).toBe(PANTRY), LEAVES);
    // The name is the one the server has, so only the move goes.
    expect(
      server.batches
        .slice(before)
        .flat()
        .map(({ op }) => op),
    ).toEqual(['node.move']);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });

  it('lets another place be chosen then', async () => {
    const user = person();
    const alert = await renamedAndRefused(user);
    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Choose another place' }));
    const form = await formOf('Change the place');
    await chooseWhere(user, form, 'Shelf');
    await submit(user, form, 'Save');
    await formGone();
    await waitFor(() => expect(parentOf(CLOSET)).toBe(SHELF), LEAVES);
    expect(stored('Wardrobe')).toBeDefined();
  });
});

// A form reads the home again as it opens, so the place is deleted after it was chosen.
describe('a place deleted on another device', () => {
  const NOT_ADDED = 'This place is no longer here.';
  const NOT_MOVED = 'The place it was moved to is no longer here.';

  it('is reported for a thing added into it, by the thing’s name, and Choose another place moves the stored record', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Hammock');
    await chooseWhere(user, form, 'Shelf');
    write(server, { op: 'node.delete', nodeId: SHELF });
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
    const created = sentOf('node.create')[0]!.node.id;

    const alert = await alertSaying('Not added.');
    expect(alert.textContent).toContain(NOT_ADDED);
    const card = boxOf(alert, 'Hammock');
    expect(card).not.toBeNull();
    press(within(card!).getByRole('button', { name: 'Choose another place' }));

    const again = await formOf('New place');
    expect(nameBox(again).value).toBe('Hammock');
    expect(whereBox(again).textContent).toBe('');
    // Nothing is chosen yet, and that is a mistake of its field.
    const sent = server.batches.length;
    await submit(user, again);
    await waitFor(() =>
      expect(
        within(again).getByRole('button', { name: /^Where/, description: 'Choose where it is.' }),
      ).toBeTruthy(),
    );
    await waitFor(() => expect(document.activeElement).toBe(whereBox(again)));
    expect(server.batches).toHaveLength(sent);

    await chooseWhere(user, again, 'Pantry');
    await submit(user, again);
    await formGone();
    await waitFor(() => expect(sentOf('node.move')).toHaveLength(1), LEAVES);
    expect(sentOf('node.move')[0]).toMatchObject({ nodeId: created, parentId: PANTRY });
    expect(sentOf('node.move')[0]).not.toHaveProperty('sortKey');
    expect(sentOf('node.create')).toHaveLength(1);
    await waitFor(() => expect(isLive(server.state, created)).toBe(true), LEAVES);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });

  it('asks for the place again in the form of the kind that was added', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    await user.click(radio(form, 'Part'));
    await user.type(nameBox(form), 'Casing');
    await chooseWhere(user, form, 'Shelf');
    write(server, { op: 'node.delete', nodeId: SHELF });
    await submit(user, form);
    await formGone();
    const alert = await alertSaying('Not added.');
    press(within(boxOf(alert, 'Casing')!).getByRole('button', { name: 'Choose another place' }));
    const again = await formOf('New part');
    expect(isOn(again, 'Part')).toBe(true);
    expect(nameBox(again).value).toBe('Casing');
    expect(whereBox(again).textContent).toBe('');
  });

  it('keeps the name a lost thing was given since', async () => {
    const user = person();
    const app = await open(BY_PLACE, 'Bedroom');
    connection('offline');
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Hammock');
    await chooseWhere(user, form, 'Shelf');
    await submit(user, form);
    await formGone();
    await act(() => app.router.navigate({ to: '/rooms/$nodeId', params: { nodeId: SHELF } }));
    await title('Shelf');
    await act(() => app.router.navigate({ to: '.', search: { by: 'place' } }));
    press(await waitFor(() => headingOf('Hammock')!.querySelector('a')!));
    await title('Hammock');
    const change = await openEdit('Change the place');
    await typeInto(user, nameBox(change), 'Swing');
    await submit(user, change, 'Save');
    await formGone();
    write(server, { op: 'node.delete', nodeId: SHELF });
    connection('online');

    const alert = await alertSaying('Not added.');
    press(within(boxOf(alert, 'Swing')!).getByRole('button', { name: 'Choose another place' }));
    const again = await formOf('New place');
    expect(nameBox(again).value).toBe('Swing');
    await chooseWhere(user, again, 'Pantry');
    await submit(user, again);
    await formGone();
    await waitFor(() => expect(stored('Swing')?.parentId).toBe(PANTRY), LEAVES);
    expect(sentOf('node.update')).toHaveLength(1);
  });

  it('adds a lost thing anew when somebody deletes it while its form is open', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Hammock');
    await chooseWhere(user, form, 'Shelf');
    write(server, { op: 'node.delete', nodeId: SHELF });
    await submit(user, form);
    await formGone();
    const alert = await alertSaying('Not added.');
    const { id: lost } = sentOf('node.create')[0]!.node;
    press(within(boxOf(alert, 'Hammock')!).getByRole('button', { name: 'Choose another place' }));
    const again = await formOf('New place');
    // Later than the add, as its stamp has to say.
    server.now = Date.now();
    write(server, { op: 'node.delete', nodeId: lost });
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await pass(500);
    await chooseWhere(user, again, 'Pantry');
    await submit(user, again);
    await formGone();
    await waitFor(() => expect(namesIn(PANTRY)).toContain('Hammock'), LEAVES);
    expect(sentOf('node.move')).toEqual([]);
  });

  it('gives the form back when that is closed too, and another kind is added as a new thing', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Hammock');
    await chooseWhere(user, form, 'Shelf');
    write(server, { op: 'node.delete', nodeId: SHELF });
    await submit(user, form);
    await formGone();
    const alert = await alertSaying('Not added.');
    press(within(boxOf(alert, 'Hammock')!).getByRole('button', { name: 'Choose another place' }));
    await formOf('New place');
    await user.keyboard('{Escape}');
    await formGone();
    expect(await screen.findByText('Hammock not saved')).toBeTruthy();

    press(await screen.findByRole('button', { name: 'Undo' }));
    const again = await formOf('New place');
    await user.click(radio(again, 'Device'));
    await chooseWhere(user, again, 'Pantry');
    await submit(user, again);
    await formGone();
    // A kind is fixed once added.
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(2), LEAVES);
    expect(sentOf('node.create')[1]!.node).toMatchObject({ kind: 'device', parentId: PANTRY });
    expect(sentOf('node.move')).toEqual([]);
  });

  it('is reported for the open level moved into it, and Choose another place moves it out, with its items’ history', async () => {
    const user = person();
    await open(`/rooms/${DRESSER}`, 'Dresser');
    const form = await openEdit('Change the place');
    await chooseWhere(user, form, 'Shelf');
    write(server, { op: 'node.delete', nodeId: SHELF });
    await submit(user, form, 'Save');
    await formGone();
    await waitFor(() => expect(sentOf('node.move')).toHaveLength(1), LEAVES);

    const alert = await alertSaying(NOT_MOVED);
    const card = boxOf(alert, 'Dresser');
    expect(card).not.toBeNull();
    press(within(card!).getByRole('button', { name: 'Choose another place' }));

    const again = await formOf('Change the place');
    expect(nameBox(again).value).toBe('Dresser');
    expect(whereBox(again).textContent).toBe('');
    await chooseWhere(user, again, 'Pantry');
    await submit(user, again, 'Save');
    await formGone();
    await waitFor(() => expect(sentOf('node.move')).toHaveLength(2), LEAVES);
    expect(sentOf('node.move')[1]).toMatchObject({ nodeId: DRESSER, parentId: PANTRY });
    await waitFor(() => expect(isLive(server.state, DRESSER)).toBe(true), LEAVES);
    expect(isLive(server.state, SACHET)).toBe(true);
    expect(
      Object.values(server.state.replacements).filter(
        ({ deleted, value }) => !deleted && value.consumableId === SACHET,
      ),
    ).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText(NOT_MOVED)).toBeNull(), LEAVES);
    await title('Dresser');
  });

  it('is not reported for a thing that a read showed alive before the place was deleted', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Hammock');
    await chooseWhere(user, form, 'Shelf');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(stored('Hammock')?.parentId).toBe(SHELF), LEAVES);
    // The read that follows the save shows it alive.
    await pass(1500);

    expect(rowOf('Salt')).not.toBeNull();
    write(server, { op: 'node.delete', nodeId: SHELF });
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    // What the page shows of the place goes with it, so it has read again.
    await waitFor(() => expect(rowOf('Salt')).toBeNull(), LEAVES);
    await pass(1500);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(NOT_ADDED)).toBeNull();
    expect(screen.queryByText('Hammock')).toBeNull();
  });
});

describe('an add that waits for a connection', () => {
  it('says so under the place, and is sent once there is one', async () => {
    const user = person();
    await open(BY_PLACE, 'Bedroom');
    connection('offline');
    const form = await openAdd('New place');
    await user.type(nameBox(form), 'Hammock');
    await submit(user, form);
    await formGone();

    const waiting = await screen.findByText('Waiting for a connection');
    expect(follows(headingOf('Hammock')!, waiting)).toBe(true);
    expect(screen.getAllByText('Waiting for a connection')).toHaveLength(1);
    await pass(1500);
    expect(sentOf('node.create')).toEqual([]);

    connection('online');
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
    await waitFor(() => expect(stored('Hammock')?.parentId).toBe(BEDROOM), LEAVES);
    await waitFor(() => expect(screen.queryByText('Waiting for a connection')).toBeNull(), LEAVES);
  });
});

describe('in Ukrainian', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  });

  it('has Додати кімнату on Rooms, and a room’s form of the name alone', async () => {
    await load('/rooms', 'Кімнати');
    press(await within(main()).findByRole('button', { name: 'Додати кімнату', hidden: true }));
    const form = await formOf('Нова кімната');
    expect(within(form).getByRole('textbox', { name: 'Назва' })).toBeTruthy();
    expect(within(form).queryByRole('radiogroup')).toBeNull();
    expect(within(form).queryByRole('button', { name: /^Де/ })).toBeNull();
    expect(within(form).getByRole('button', { name: 'Додати' })).toBeTruthy();
  });

  it('has Редагувати and Додати on a level, its kinds and their hints, and the fields of Add', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    expect(inMain('Редагувати')).toBeTruthy();
    const form = await openAdd('Нове місце');
    const group = within(form).getByRole('radiogroup', {
      name: 'Що додати',
      description: 'Як-от шафа чи полиця',
    });
    expect(
      within(group)
        .getAllByRole('radio')
        .map((one) => one.textContent?.trim()),
    ).toEqual(['Річ', 'Місце', 'Пристрій', 'Частина']);
    expect(whereBox(form, /^Де/).textContent).toBe('Bedroom');
    await user.click(radio(form, 'Пристрій'));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Новий пристрій' })).toBe(form));
    expect(
      within(form).getByRole('radiogroup', {
        name: 'Що додати',
        description: 'Як-от фільтр води чи пилосос',
      }),
    ).toBeTruthy();
    await user.click(radio(form, 'Частина'));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Нова частина' })).toBe(form));
    expect(
      within(form).getByRole('radiogroup', {
        name: 'Що додати',
        description: 'Частина пристрою, як-от колба',
      }),
    ).toBeTruthy();

    await submit(user, form, 'Додати');
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: 'Назва', description: 'Вкажіть назву.' }),
      ).toBeTruthy(),
    );
  });

  it.each([
    ['Bedroom', 'Змінити кімнату', BEDROOM],
    ['Closet', 'Змінити місце', CLOSET],
    ['Humidifier', 'Змінити пристрій', HUMIDIFIER],
    ['Cassette', 'Змінити частину', CASSETTE],
  ])(
    'has %s’s change form titled %s in its words, with Назва, Де and Зберегти',
    async (name, heading, nodeId) => {
      await open(`/rooms/${nodeId}`, name);
      const form = await openEdit(heading);
      expect(within(form).getByRole<HTMLInputElement>('textbox', { name: 'Назва' }).value).toBe(
        name,
      );
      if (nodeId === BEDROOM)
        expect(within(form).queryByRole('button', { name: /^Де/ })).toBeNull();
      else expect(whereBox(form, /^Де/)).toBeTruthy();
      expect(within(form).getByRole('button', { name: 'Зберегти' })).toBeTruthy();
      expect(within(form).queryByRole('button', { name: 'Видалити' })).toBeNull();
    },
  );

  it('has the refusal of an add in its words', async () => {
    const user = person();
    await open(BY_PLACE, 'Bedroom');
    refuse('op.parentNotFound');
    const form = await openAdd('Нове місце');
    await user.type(within(form).getByRole('textbox', { name: 'Назва' }), 'Hammock');
    await user.click(within(form).getByRole('button', { name: 'Додати' }));
    await formGone();
    const alert = await alertSaying('Не додано.');
    expect(alert.textContent).toContain('Сервер не знайшов цього місця.');
    expect(within(alert).getByRole('button', { name: 'Обрати інше місце' })).toBeTruthy();
  });
});
