// @vitest-environment jsdom
import { type Op } from '@renuix/core';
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
const CLOSET = id(20);
const NIGHTSTAND = id(21);
const HUMIDIFIER = id(22);
const CASSETTE = id(23);
const SHELF = id(24);
const BOX = id(25);
const DRESSER = id(26);
const PANTRY = id(29);

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);

// Read on 23.12.2026; every item has an interval of 100 days.
//   Bedroom: Closet, Dresser, Shelf
//     Closet: Nightstand > Humidifier > Cassette > Cartridge, and Mist filter beside the cassette;
//             Moth balls in the closet itself
//     Dresser > Sachet        Shelf > Box > Salt
//   Kitchen > Pantry > Sieve
// Closet and Humidifier hold two things each, so no heading skips them when shown by place.
function world(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  const make = (kind: string, nodeId: string, parentId: string, name: string) =>
    write(server, { op: 'node.create', node: { id: nodeId, kind, parentId, name } });
  const item = (nodeId: string, parentId: string, name: string, replacedAgo: number) => {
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
      replacement: {
        id: crypto.randomUUID(),
        consumableId: nodeId,
        date: new Date(T - replacedAgo * 86_400_000).toISOString().slice(0, 10),
        product: {},
      },
    });
  };
  make('room', BEDROOM, HOME, 'Bedroom');
  make('room', KITCHEN, HOME, 'Kitchen');
  make('place', CLOSET, BEDROOM, 'Closet');
  make('place', NIGHTSTAND, CLOSET, 'Nightstand');
  make('device', HUMIDIFIER, NIGHTSTAND, 'Humidifier');
  make('part', CASSETTE, HUMIDIFIER, 'Cassette');
  item(id(40), CASSETTE, 'Cartridge', 90);
  item(id(41), HUMIDIFIER, 'Mist filter', 150);
  item(id(42), CLOSET, 'Moth balls', 85);
  make('place', DRESSER, BEDROOM, 'Dresser');
  item(id(44), DRESSER, 'Sachet', 200);
  make('place', SHELF, BEDROOM, 'Shelf');
  make('place', BOX, SHELF, 'Box');
  item(id(43), BOX, 'Salt', 50);
  make('place', PANTRY, KITCHEN, 'Pantry');
  item(id(46), PANTRY, 'Sieve', 20);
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
const IN_BEDROOM = `/rooms/${BEDROOM}`;
const BY_PLACE = `${IN_BEDROOM}?by=place`;
const GROUPING = /^(By status|By place|No groups|За станом|За місцями|Без груп)$/;

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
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
const inMain = (name: string) => within(main()).getByRole('button', { name, hidden: true });
const words = (text: string | null) => (text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const headingOf = (name: string) =>
  [...main().querySelectorAll('h2')].find((h2) => words(h2.textContent) === name);
const headingLink = (name: string) => headingOf(name)?.querySelector('a') ?? null;
const pathNav = () => within(main()).getAllByRole('navigation', { name: 'Path', hidden: true })[0]!;
const pathOf = ({ router }: Page) => router.state.location.pathname;
const searchOf = ({ router }: Page) => router.state.location.search;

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
const nameBox = (form: HTMLElement, label = 'Name') =>
  within(form).getByRole<HTMLInputElement>('textbox', { name: label });
const whereBox = (form: HTMLElement) => within(form).getByRole('button', { name: /^(Where|Де)/ });
const radio = (form: HTMLElement, name: string) => within(form).getByRole('radio', { name });
const submit = (user: User, form: HTMLElement, name = 'Add') =>
  user.click(within(form).getByRole('button', { name }));
/** Opens the list of places in the form, types a name that only one has, and chooses it. */
async function chooseWhere(user: User, form: HTMLElement, place: string, label = 'Where') {
  await user.click(whereBox(form));
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: label })),
  );
  await user.keyboard(`${place}{ArrowDown}{Enter}`);
  await waitFor(() => expect(document.activeElement).toBe(whereBox(form)));
}

type Kind = 'Place' | 'Device' | 'Part';
const KINDS: Kind[] = ['Place', 'Device', 'Part'];
/** Adds from the open room or level, into the open one or into `where`. */
async function addInside(user: User, name: string, kind: Kind = 'Place', where?: string) {
  press(inMain('Add'));
  const form = await formOf('New item');
  await user.click(radio(form, kind));
  await user.type(nameBox(form), name);
  if (where) await chooseWhere(user, form, where);
  await submit(user, form);
  await formGone();
}
/** Adds a room from the title's button on Rooms. */
async function addRoom(user: User, name: string, button = 'Add a room') {
  press(inMain(button));
  const form = await formOf('New room');
  await user.type(nameBox(form), name);
  await submit(user, form);
  await formGone();
}
/** Changes the open level: a new name, and a new place if one is given. */
async function change(user: User, heading: string, name?: string, where?: string) {
  // The card of an open item has an Edit of its own.
  const line = screen.getByRole('heading', { level: 1, hidden: true }).parentElement!;
  press(within(line).getByRole('button', { name: 'Edit', hidden: true }));
  const form = await formOf(heading);
  if (name) await typeInto(user, nameBox(form), name);
  if (where) await chooseWhere(user, form, where);
  await submit(user, form, 'Save');
  await formGone();
}

// What the person is told. The words of a thing that landed in sight are said to a screen reader
// alone, in a polite region; what lands out of sight has a message, and Show.
const isAnnounced = (said: string) =>
  screen
    .queryAllByText(said)
    .some((one) => one.closest('.sr-only') && one.closest('[role="status"], [aria-live="polite"]'));
const showButton = () => screen.queryByRole('button', { name: 'Show' });
const showing = (button: HTMLElement) => button.closest('[data-state]')?.textContent ?? '';
const shown = (name: string, said = 'added') =>
  waitFor(() => {
    const button = screen.getByRole('button', { name: 'Show' });
    expect(showing(button)).toContain(`${name} ${said}`);
    return button;
  }, LEAVES);
/** Whether the message is gone. jsdom plays no animation, so the end of one is told, by the name
 *  React listens for where there is no AnimationEvent. */
function isGone() {
  const bar = showButton()?.closest('[data-state]');
  if (!bar) return true;
  if (bar.getAttribute('data-state') === 'open') return false;
  fireEvent(bar, new Event('webkitAnimationEnd', { bubbles: true }));
  return showButton() === null;
}
/** Where Show took the person, and what has the focus there. */
async function arrived(app: Page, nodeId: string, name: string) {
  await waitFor(() => expect(pathOf(app)).toBe(`/rooms/${nodeId}`), LEAVES);
  expect(searchOf(app)).toEqual({ by: 'place' });
  await waitFor(() => expect(headingLink(name)).not.toBeNull(), LEAVES);
  await waitFor(() => expect(document.activeElement).toBe(headingLink(name)), LEAVES);
}

/** Nothing of the page is in sight: the box of every element under main is below the fold. */
function belowTheFold() {
  const real = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (!this.closest('main')) return real.call(this);
    const top = window.innerHeight + 400;
    return {
      x: 0,
      y: top,
      top,
      bottom: top + 40,
      left: 0,
      right: 100,
      width: 100,
      height: 40,
      toJSON: () => ({}),
    };
  });
}

/** The server answers each op with `error` after a while, and takes the others in. */
function refuseSlowly(error: string, which: Op['op']) {
  const body = (op: Op) =>
    Object.fromEntries(Object.entries(op).filter(([key]) => key !== 'id' && key !== 'stamp'));
  server.before = ({ path }) => {
    const batch = server.batches.at(-1);
    if (path !== '/mutations' || !batch) return undefined;
    const results = batch.map((op) => {
      if (op.op === which) return { id: op.id, error };
      write(server, body(op));
      return { id: op.id };
    });
    return new Response(JSON.stringify({ results }));
  };
  // The message is up for a while before the refusal comes, so it can be seen going.
  server.late = ({ path }) =>
    path === '/mutations' ? new Promise<void>((done) => setTimeout(done, 800)) : Promise.resolve();
}
const alertSaying = (said: string) =>
  waitFor(() => {
    const found = screen
      .getAllByRole('alert')
      .find(({ textContent }) => textContent?.includes(said));
    expect(found).toBeDefined();
    return found!;
  }, LEAVES);

describe('what is added in sight', () => {
  it.each([360, 1440])(
    'is a room card, and is told to a screen reader alone, at %i',
    async (width) => {
      const user = person();
      await load('/rooms', 'Rooms', width);
      await within(main()).findByRole('button', { name: 'Add a room', hidden: true });
      await addRoom(user, 'Attic');

      await within(main()).findByRole('link', { name: 'Attic', hidden: true });
      await waitFor(() => expect(isAnnounced('Attic added')).toBe(true), LEAVES);
      await pass(1000);
      expect(showButton()).toBeNull();
    },
  );

  it.each(KINDS)(
    'is the heading of a %s on a level shown by place, and told alone',
    async (kind) => {
      const user = person();
      await open(BY_PLACE, 'Bedroom');
      await addInside(user, 'Hammock', kind);

      await waitFor(() => expect(headingOf('Hammock')).toBeDefined(), LEAVES);
      await waitFor(() => expect(isAnnounced('Hammock added')).toBe(true), LEAVES);
      await pass(1000);
      expect(showButton()).toBeNull();
    },
  );

  it('is told once', async () => {
    const user = person();
    await open(BY_PLACE, 'Bedroom');
    await addInside(user, 'Hammock');
    await waitFor(() => expect(isAnnounced('Hammock added')).toBe(true), LEAVES);
    await pass(1000);
    expect(screen.queryAllByText('Hammock added')).toHaveLength(1);
  });
});

describe('what is added out of sight', () => {
  it.each(KINDS)('is a %s on a level shown by status, with a message and Show', async (kind) => {
    const user = person();
    const app = await open(IN_BEDROOM, 'Bedroom');
    expect(searchOf(app).by).toBeUndefined();
    await addInside(user, 'Hammock', kind);

    const button = await shown('Hammock');
    // It has no close button: it goes by itself.
    expect(
      within(button.closest('[data-state]') as HTMLElement).getAllByRole('button'),
    ).toHaveLength(1);
    press(button);
    await arrived(app, BEDROOM, 'Hammock');
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
  });

  it('is a place of another room, which Show opens by place, with its heading in focus', async () => {
    const user = person();
    const app = await open(IN_BEDROOM, 'Bedroom');
    await addInside(user, 'Hammock', 'Place', 'Kitchen');

    press(await shown('Hammock'));
    await arrived(app, KITCHEN, 'Hammock');
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
  });

  it('is a device in a place of another room, which Show opens by place', async () => {
    const user = person();
    const app = await open(BY_PLACE, 'Bedroom');
    await addInside(user, 'Hammock', 'Device', 'Pantry');

    press(await shown('Hammock'));
    await arrived(app, PANTRY, 'Hammock');
  });

  it('is below the fold on a level shown by place', async () => {
    const user = person();
    const app = await open(BY_PLACE, 'Bedroom');
    belowTheFold();
    await addInside(user, 'Hammock');

    press(await shown('Hammock'));
    await arrived(app, BEDROOM, 'Hammock');
  });

  it('is below the fold among the rooms, and Show opens Rooms with its card in focus', async () => {
    const user = person();
    const app = await load('/rooms', 'Rooms');
    await within(main()).findByRole('button', { name: 'Add a room', hidden: true });
    belowTheFold();
    await addRoom(user, 'Attic');

    press(await shown('Attic'));
    await waitFor(() => expect(pathOf(app)).toBe('/rooms'), LEAVES);
    await waitFor(
      () =>
        expect(document.activeElement).toBe(
          within(main()).getByRole('link', { name: 'Attic', hidden: true }),
        ),
      LEAVES,
    );
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
  });

  it('is a first room added from an empty card on a phone, and Show opens Rooms', async () => {
    const user = person();
    serve(emptyHome());
    const app = show('/supplies', 360);
    await screen.findByRole('heading', { level: 2, name: 'Your supplies will be here' });
    await addRoom(user, 'Attic');

    press(await shown('Attic'));
    await waitFor(() => expect(pathOf(app)).toBe('/rooms'), LEAVES);
    await waitFor(
      () =>
        expect(document.activeElement).toBe(
          within(main()).getByRole('link', { name: 'Attic', hidden: true }),
        ),
      LEAVES,
    );
  });

  it('stays for as long as an undo does, and is gone after', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    await addInside(user, 'Hammock');
    await shown('Hammock');
    await pass(3000);
    expect(showButton()).not.toBeNull();
    await pass(3000);
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
  });
});

describe('what is moved', () => {
  it.each([
    ['Closet', CLOSET, 'Change the place', 'Kitchen', KITCHEN, ['Kitchen']],
    ['Humidifier', HUMIDIFIER, 'Change the device', 'Pantry', PANTRY, ['Kitchen', 'Pantry']],
    ['Dresser', DRESSER, 'Change the place', 'Shelf', SHELF, ['Bedroom', 'Shelf']],
  ])(
    'is %s, the open level, with a message, and it stays open where it was',
    async (name, nodeId, heading, place, target, path) => {
      const user = person();
      const app = await open(`/rooms/${nodeId}`, name);
      await change(user, heading, undefined, place);

      const button = await shown(name, 'moved');
      expect(pathOf(app)).toBe(`/rooms/${nodeId}`);
      await waitFor(() =>
        expect(
          within(pathNav())
            .getAllByRole('link', { hidden: true })
            .map((link) => link.textContent),
        ).toEqual(path),
      );

      press(button);
      await arrived(app, target, name);
      await waitFor(() => expect(isGone()).toBe(true), LEAVES);
    },
  );

  it('gives a rename alone neither a message nor an announcement', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    await change(user, 'Change the place', 'Wardrobe');

    await title('Wardrobe');
    await pass(1500);
    expect(showButton()).toBeNull();
    expect(screen.queryByText(/ moved$/)).toBeNull();
    expect(screen.queryByText(/ added$/)).toBeNull();
    expect(isAnnounced('Wardrobe moved')).toBe(false);
    expect(isAnnounced('Wardrobe added')).toBe(false);
  });

  it('takes the way back of a delete with it, as a rename alone does too', async () => {
    const user = person();
    await open(`/rooms/${DRESSER}?item=${id(44)}`, 'Dresser');
    const card = await screen.findByRole('region', { name: 'Sachet' }, LEAVES);
    press(within(card).getByRole('button', { name: /\d\d\.\d\d\.\d{4}/ }));
    const form = await formOf('Change the replacement');
    await user.click(within(form).getByRole('button', { name: 'Delete' }));
    await formGone();
    await screen.findByRole('button', { name: 'Undo' });
    await change(user, 'Change the place', 'Chest');
    await title('Chest');
    await waitFor(
      () =>
        expect(
          screen.queryByRole('button', { name: 'Undo' })?.closest('[data-state="open"]') ?? null,
        ).toBeNull(),
      LEAVES,
    );
  });

  it('is told for the move alone when the name was changed with it', async () => {
    const user = person();
    const app = await open(`/rooms/${CLOSET}`, 'Closet');
    await change(user, 'Change the place', 'Wardrobe', 'Kitchen');

    press(await shown('Wardrobe', 'moved'));
    await arrived(app, KITCHEN, 'Wardrobe');
  });
});

describe('what the server refuses', () => {
  it('takes the message of an add away, and the card of the refusal stands in its place', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    refuseSlowly('op.parentNotFound', 'node.create');
    await addInside(user, 'Hammock');

    await shown('Hammock');
    await alertSaying('Not added.');
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
    expect(showButton()).toBeNull();
  });

  it('takes the message of a move away, and the refusal is told under the title', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    refuseSlowly('nesting.ownDescendant', 'node.move');
    await change(user, 'Change the place', undefined, 'Kitchen');

    await shown('Closet', 'moved');
    await alertSaying('The move was undone.');
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
    expect(showButton()).toBeNull();
  });
});

describe('in Ukrainian', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  });

  it('says what was added out of sight in its words, with Показати', async () => {
    const user = person();
    const app = await open(IN_BEDROOM, 'Bedroom');
    press(inMain('Додати'));
    const form = await formOf('Нова річ');
    await user.click(radio(form, 'Місце'));
    await user.type(nameBox(form, 'Назва'), 'Hammock');
    await user.click(within(form).getByRole('button', { name: 'Додати' }));
    await formGone();

    const button = await waitFor(() => screen.getByRole('button', { name: 'Показати' }), LEAVES);
    expect(showing(button)).toContain('Додано: Hammock');
    press(button);
    await arrived(app, BEDROOM, 'Hammock');
  });

  it('says what was added in sight to a screen reader alone, in its words', async () => {
    const user = person();
    await open(BY_PLACE, 'Bedroom');
    press(inMain('Додати'));
    const form = await formOf('Нова річ');
    await user.click(radio(form, 'Місце'));
    await user.type(nameBox(form, 'Назва'), 'Hammock');
    await user.click(within(form).getByRole('button', { name: 'Додати' }));
    await formGone();

    await waitFor(() => expect(isAnnounced('Додано: Hammock')).toBe(true), LEAVES);
    expect(screen.queryByRole('button', { name: 'Показати' })).toBeNull();
  });

  it('says what was moved in its words', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    press(inMain('Редагувати'));
    const form = await formOf('Змінити місце');
    await chooseWhere(user, form, 'Kitchen', 'Де');
    await submit(user, form, 'Зберегти');
    await formGone();

    const button = await waitFor(() => screen.getByRole('button', { name: 'Показати' }), LEAVES);
    expect(showing(button)).toContain('Переміщено: Closet');
  });
});
