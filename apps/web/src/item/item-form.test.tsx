// @vitest-environment jsdom
import { type Consumable, type Op, history, isLive, isWithin, spares } from '@renuix/core';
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
const SHELF = id(21);
const PANTRY = id(22);
const FILTER = id(30);
const BATTERY = id(31);
const SALT = id(32);
const TOWEL = id(33);
const HARD = id(50);
const HEAT = id(51);
const FAMILY = id(52);
const DROPPED = id(53);
const UNKNOWN = id(99);

const EAN = '4006381333931';
// What the last replacement was bought with, which is not what the item was made with.
const FIT_EAN = '96385074';
// A UPC of twelve digits, and the one form of thirteen core keeps it in.
const UPC = '036000291452';
const UPC_ONE_FORM = '0036000291452';

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * 86_400_000).toISOString().slice(0, 10);

type Scope = 'home' | 'item';
type Library = readonly (readonly [name: string, factor: number, scope: Scope])[];

const HOME_OP = { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } };
const make = (server: Server, kind: string, nodeId: string, parentId: string, name: string) =>
  write(server, { op: 'node.create', node: { id: nodeId, kind, parentId, name } });
const coefficient = (
  server: Server,
  coefficientId: string,
  name: string,
  factor: number,
  scope: Scope,
) =>
  write(server, {
    op: 'coefficient.create',
    coefficient: { id: coefficientId, name, factor, scope },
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
const replaced = (server: Server, consumableId: string, daysAgo: number, extra: object = {}) =>
  write(server, {
    op: 'replacement.log',
    replacement: {
      id: crypto.randomUUID(),
      consumableId,
      date: ago(daysAgo),
      product: {},
      ...extra,
    },
  });

// Read on 23.12.2026.
//   Bedroom > Closet > Filter    100 days, replaced 60 ago with another product than it was made
//                                with (Aquafilter AF-200, not Acme AF-100), 2 spares, a shop, and
//                                coefficientIds of Hot weather, a deleted one, one nobody knows and
//                                the whole home's Hard water
//   Bedroom > Shelf              nothing
//   Kitchen > Pantry > Battery   90 days, never replaced, 3 spares, a brand alone
//                       Salt     100 days, replaced 90 ago and a spare taken of its 5
//                       Towel    100 days, replaced 10 ago, no spare counted
//   Study                        nothing
// The home's coefficients: Hard water × 0.7 for every item, Hot weather × 0.6 and Large family × 0.8
// for single ones, and Old rule, deleted.
const LIBRARY: Library = [
  ['Hard water', 0.7, 'home'],
  ['Hot weather', 0.6, 'item'],
  ['Large family', 0.8, 'item'],
];
function world(): Server {
  const server = fakeServer();
  write(server, HOME_OP);
  make(server, 'room', BEDROOM, HOME, 'Bedroom');
  make(server, 'room', KITCHEN, HOME, 'Kitchen');
  make(server, 'room', STUDY, HOME, 'Study');
  make(server, 'place', CLOSET, BEDROOM, 'Closet');
  make(server, 'place', SHELF, BEDROOM, 'Shelf');
  make(server, 'place', PANTRY, KITCHEN, 'Pantry');
  [HARD, HEAT, FAMILY].forEach((coefficientId, i) =>
    coefficient(server, coefficientId, ...LIBRARY[i]!),
  );
  coefficient(server, DROPPED, 'Old rule', 0.5, 'item');
  write(server, { op: 'coefficient.delete', coefficientId: DROPPED });

  item(server, FILTER, CLOSET, 'Filter', 100, {
    brand: 'Acme',
    productName: 'Classic',
    partNumber: 'AF-100',
    ean: EAN,
    buyLink: 'https://shop.example/af-100',
    spareStock: 2,
    coefficientIds: [HEAT, DROPPED, UNKNOWN, HARD],
  });
  replaced(server, FILTER, 60, {
    product: { brand: 'Aquafilter', productName: 'Classic', partNumber: 'AF-200', ean: FIT_EAN },
  });
  item(server, BATTERY, PANTRY, 'Battery', 90, { brand: 'Duracell', spareStock: 3 });
  item(server, SALT, PANTRY, 'Salt', 100, { spareStock: 5 });
  replaced(server, SALT, 90, { tookSpare: true });
  item(server, TOWEL, PANTRY, 'Towel', 100);
  replaced(server, TOWEL, 10);
  return server;
}
/** A home with a kitchen and a pantry in it, and the coefficients given: no item yet. */
function bare(library: Library = []): Server {
  const server = fakeServer();
  write(server, HOME_OP);
  make(server, 'room', KITCHEN, HOME, 'Kitchen');
  make(server, 'place', PANTRY, KITCHEN, 'Pantry');
  library.forEach(([name, factor, scope], i) =>
    coefficient(server, id(60 + i), name, factor, scope),
  );
  return server;
}
/** A home with nothing in it yet. */
function emptyHome(): Server {
  const server = fakeServer();
  write(server, HOME_OP);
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
const IN_CLOSET = `/rooms/${CLOSET}`;
const IN_PANTRY = `/rooms/${PANTRY}`;
const IN_STUDY = `/rooms/${STUDY}`;
const ADD = /^(Add|Додати)$/;

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** The person is back at the page, which reads the home again. */
const look = () => act(() => void window.dispatchEvent(new Event('visibilitychange')));
const connection = (is: 'online' | 'offline') =>
  act(() => void window.dispatchEvent(new Event(is)));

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
/** Supplies, once the rows of the world are there. */
async function openSupplies(width = 1440) {
  const app = await load('/supplies', 'Supplies', width);
  await within(main()).findByRole('link', { name: /^Filter/, hidden: true }, { timeout: 2000 });
  return app;
}
/** The card of an item at its own address, once it is there: a panel from 1200, a sheet below. */
async function openCard(itemId: string, name: string, width = 1440, heading = 'Supplies') {
  const app = await load(`/supplies?item=${itemId}`, heading, width);
  const card = await screen.findByRole(width >= 1200 ? 'region' : 'dialog', { name }, LEAVES);
  return { app, card };
}

// What is on the page. A form over it makes the page inaccessible to a screen reader, so the page is
// asked for with `hidden`.
const main = () => screen.getByRole('main', { hidden: true });
const inMain = (name: string | RegExp) =>
  within(main()).getByRole('button', { name, hidden: true });
const pageButtons = (name: string) =>
  within(main()).queryAllByRole('button', { name, hidden: true });
const h1 = () => screen.getByRole('heading', { level: 1, hidden: true });
/** The row of an item, which opens it; null when it is not in the list. */
const rowOf = (name: string) =>
  within(main()).queryByRole('link', { name: new RegExp(`^${name}`), hidden: true });
const words = (text: string | null) => (text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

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
const FIELDS = {
  name: 'Name',
  interval: 'Interval, days',
  brand: 'Brand',
  product: 'Exact product name',
  part: 'Part number',
  barcode: 'Barcode',
  link: 'Where to buy',
  last: 'Last replacement',
  spares: 'Spares',
};
const FIELDS_UK: typeof FIELDS = {
  name: 'Назва',
  interval: 'Строк, днів',
  brand: 'Марка',
  product: 'Точна назва товару',
  part: 'Артикул',
  barcode: 'Штрихкод',
  link: 'Де купити',
  last: 'Остання заміна',
  spares: 'Запас, шт.',
};
const formOf = (name: string) => screen.findByRole('dialog', { name }, LEAVES);
const formGone = () =>
  waitFor(() => expect(screen.queryAllByRole('dialog', { hidden: true })).toHaveLength(0), LEAVES);
/** For a form over a card, which is a dialog itself below 1200. */
const closed = (name = 'Change the item') =>
  waitFor(
    () => expect(screen.queryAllByRole('dialog', { name, hidden: true })).toHaveLength(0),
    LEAVES,
  );
const box = (form: HTMLElement, label: string) =>
  within(form).getByRole<HTMLInputElement>('textbox', { name: label });
const nameBox = (form: HTMLElement) => box(form, FIELDS.name);
const whereBox = (form: HTMLElement, label = /^Where/) =>
  within(form).getByRole('button', { name: label });
const radio = (form: HTMLElement, name: string) => within(form).getByRole('radio', { name });
const isOn = (form: HTMLElement, name: string) =>
  radio(form, name).getAttribute('aria-checked') === 'true';
const submit = (user: User, form: HTMLElement, name = 'Add') =>
  user.click(within(form).getByRole('button', { name }));
/** Opens the list of places in the form, types a name that only one has, and chooses it. */
async function chooseWhere(user: User, form: HTMLElement, place: string, label = 'Where') {
  await user.click(whereBox(form, new RegExp(`^${label}`)));
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: label })),
  );
  await user.keyboard(`${place}{ArrowDown}{Enter}`);
  await waitFor(() => expect(document.activeElement).toBe(whereBox(form, new RegExp(`^${label}`))));
}
/** Opens More, unless it is open, and waits for what is under it. */
async function openMore(user: User, form: HTMLElement, labels = FIELDS, more = 'More') {
  const button = within(form).getByRole('button', { name: more });
  if (button.getAttribute('aria-expanded') !== 'true') await user.click(button);
  await within(form).findByRole('textbox', { name: labels.brand });
}
/** The form of Add on the page, as it opens. */
async function openAdd(name = 'New item', add: string | RegExp = ADD) {
  press(inMain(add));
  return formOf(name);
}
/** The form of Edit on a card, as it opens. */
async function openEdit(card: HTMLElement, name = 'Change the item', edit = 'Edit') {
  press(within(card).getByRole('button', { name: edit }));
  return formOf(name);
}
/** The card of an item at its address, and its form opened by Edit. */
async function change(itemId = FILTER, name = 'Filter', width = 1440) {
  const { app, card } = await openCard(itemId, name, width);
  return { app, card, form: await openEdit(card) };
}
/** Types a name and an interval, which is all an item needs besides its place. */
async function typeItem(user: User, form: HTMLElement, name = 'Hammock', days = '60') {
  await user.type(nameBox(form), name);
  await typeInto(user, box(form, FIELDS.interval), days);
}

/** The innermost thing in a form that says exactly `said`; null when nothing does. */
const saying = (form: HTMLElement, said: string) =>
  [...form.querySelectorAll<HTMLElement>('*')]
    .reverse()
    .find((one) => words(one.textContent) === words(said)) ?? null;
const coefficientsOf = (form: HTMLElement) =>
  within(form).findByRole('group', { name: 'Coefficients' });
const tickOf = (form: HTMLElement, name: string) =>
  within(form).getByRole<HTMLInputElement>('checkbox', { name: new RegExp(name) });
/** The line a coefficient of the whole home stands in, with its factor, and no box in it. */
function wholeHomeLine(group: HTMLElement, said: string, factor: string) {
  const line = [...group.querySelectorAll<HTMLElement>('*')]
    .filter(
      ({ textContent }) =>
        words(textContent).includes(words(said)) && textContent?.includes(factor),
    )
    .at(-1);
  expect(line).toBeDefined();
  expect(line!.querySelector('input')).toBeNull();
}

// What the server holds and was sent.
const stored = (name: string) =>
  Object.values(server.state.nodes).find(({ value }) => value.name === name)?.value;
const storedItem = (name: string) => stored(name) as Consumable | undefined;
const parentOf = (nodeId: string) => server.state.nodes[nodeId]!.value.parentId;
/** The ops of one kind that reached the server, in their order. */
const sentOf = <Kind extends Op['op']>(kind: Kind) =>
  server.batches.flat().filter((op): op is Extract<Op, { op: Kind }> => op.op === kind);
const sentKinds = () => server.batches.flat().map(({ op }) => op);
/** The replacements of an item that were not undone. */
const loggedOn = (consumableId: string) =>
  Object.values(server.state.replacements).filter(
    ({ deleted, value }) => !deleted && value.consumableId === consumableId,
  );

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
  for (let found = message.parentElement; found && found !== main(); found = found.parentElement)
    if (found.textContent?.includes(name)) return found.querySelector('li') ? null : found;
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

// What the person is told. The words of a thing that landed in sight are said to a screen reader
// alone, in a polite region; what lands out of sight has a message, and Show.
const isAnnounced = (said: string) =>
  screen
    .queryAllByText(said)
    .some((one) => one.closest('.sr-only') && one.closest('[role="status"], [aria-live="polite"]'));
const showButton = () => screen.queryByRole('button', { name: 'Show' });
const shown = (name: string, said = 'added') =>
  waitFor(() => {
    const button = screen.getByRole('button', { name: 'Show' });
    expect(button.closest('[data-state]')?.textContent ?? '').toContain(`${name} ${said}`);
    return button;
  }, LEAVES);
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

// What a card says: its facts by their labels.
const facts = (card: HTMLElement) => {
  const labels = within(card).queryAllByRole('term');
  const values = within(card).queryAllByRole('definition');
  return Object.fromEntries(
    labels.map((label, i) => [words(label.textContent), (values[i]?.textContent ?? '').trim()]),
  );
};

const NO_NAME = 'Enter a name.';
const NO_PLACE = 'Choose where it is.';
const ONE_DAY = 'With the coefficients: ';

describe('the ways in', () => {
  describe('on Supplies', () => {
    it.each([360, 768, 1440])(
      'give it Add an item on the title’s line over a list, at %i',
      async (width) => {
        await openSupplies(width);
        const add = inMain('Add an item');
        expect(pageButtons('Add an item')).toHaveLength(1);
        expect(h1().parentElement!.contains(add)).toBe(true);
      },
    );

    it('opens New item with the switch on Item, and the place empty, to be chosen', async () => {
      await openSupplies();
      const form = await openAdd('New item', 'Add an item');
      expect(isOn(form, 'Item')).toBe(true);
      expect(whereBox(form).textContent).toBe('');
    });

    it('says "Choose where it is." when saved with no place, and then adds into the one chosen', async () => {
      const user = person();
      await openSupplies();
      const form = await openAdd('New item', 'Add an item');
      await typeItem(user, form);
      await submit(user, form);

      await waitFor(() =>
        expect(
          within(form).getByRole('button', { name: /^Where/, description: NO_PLACE }),
        ).toBeTruthy(),
      );
      await waitFor(() => expect(document.activeElement).toBe(whereBox(form)));
      await pass(1500);
      expect(server.batches).toEqual([]);

      await chooseWhere(user, form, 'Pantry');
      await submit(user, form);
      await formGone();
      await waitFor(() => expect(stored('Hammock')?.parentId).toBe(PANTRY), LEAVES);
      expect(sentKinds()).toEqual(['node.create']);
    });

    it('puts the item where it belongs: its row stands in the list, with its place and no data', async () => {
      const user = person();
      await openSupplies();
      const form = await openAdd('New item', 'Add an item');
      await typeItem(user, form);
      await chooseWhere(user, form, 'Pantry');
      await submit(user, form);
      await formGone();

      await waitFor(() => expect(rowOf('Hammock')).not.toBeNull(), LEAVES);
      const row = rowOf('Hammock')!.closest('li')!;
      expect(row.textContent).toContain('Kitchen');
      expect(row.textContent).toContain('Pantry');
      expect(row.textContent).toContain('No data');
    });
  });

  it('stays on Supplies when the history alone did not arrive', async () => {
    server.before = ({ path }) => (path.endsWith('/replacements') ? 'down' : undefined);
    show('/supplies');
    await title('Supplies');
    await pass(SILENCE);
    await screen.findByText('Not loaded.');
    expect(pageButtons('Add an item')).toHaveLength(1);
  });

  describe('on Supplies where there is nothing to add to', () => {
    it('has none while it loads', async () => {
      server.before = ({ path }) => (path.endsWith('/nodes') ? 'silent' : undefined);
      show('/supplies');
      await title('Supplies');
      await pass(1500);
      expect(screen.getAllByText('Loading').length).toBeGreaterThan(0);
      expect(pageButtons('Add an item')).toHaveLength(0);
    });

    it('has none when access was refused', async () => {
      server.before = ({ path }) =>
        path.endsWith('/nodes')
          ? new Response('{"error":"api.notAMember"}', { status: 403 })
          : undefined;
      show('/supplies');
      await title('Supplies');
      await screen.findByText('You no longer have access to this home.');
      expect(pageButtons('Add an item')).toHaveLength(0);
    });

    it.each([['/supplies'], ['/home']])(
      'has none at %s with no rooms, where Add a room stands in its place',
      async (address) => {
        serve(emptyHome());
        show(address);
        await screen.findByRole('heading', {
          level: 2,
          name: 'Your supplies will be here',
          hidden: true,
        });
        expect(pageButtons('Add an item')).toHaveLength(0);
        expect(pageButtons('Add a room')).toHaveLength(1);
      },
    );
  });

  describe('on the empty cards', () => {
    it.each([['/supplies'], ['/home']])(
      'put Add an item in the card of %s when there are rooms and no items, and the place starts empty',
      async (address) => {
        serve(bare());
        show(address);
        const head = await screen.findByRole('heading', {
          level: 2,
          name: 'Your supplies will be here',
          hidden: true,
        });
        expect(pageButtons('Add an item')).toHaveLength(1);
        const add = inMain('Add an item');
        expect(head.parentElement!.contains(add)).toBe(true);
        expect(h1().parentElement!.contains(add)).toBe(false);

        press(add);
        const form = await formOf('New item');
        expect(isOn(form, 'Item')).toBe(true);
        expect(whereBox(form).textContent).toBe('');
      },
    );

    it.each([
      ['Study', IN_STUDY, 'Study'],
      ['Pantry', IN_PANTRY, 'Kitchen › Pantry'],
    ])(
      'put the Add of an empty %s in its card, and the place is the level',
      async (name, address, where) => {
        serve(name === 'Pantry' ? bare() : world());
        await load(address, name);
        const card = (await screen.findByText('Nothing here yet')).parentElement!;
        expect(pageButtons('Add')).toHaveLength(1);
        expect(card.contains(inMain('Add'))).toBe(true);

        press(inMain('Add'));
        const form = await formOf('New item');
        expect(whereBox(form).textContent).toBe(where);
      },
    );
  });

  describe('on a level', () => {
    it.each([
      ['Bedroom', IN_BEDROOM, 'Bedroom'],
      ['Closet', IN_CLOSET, 'Bedroom › Closet'],
      ['Pantry', IN_PANTRY, 'Kitchen › Pantry'],
    ])(
      'opens New item from the Add of %s: Item, the four of the switch, Name in focus, and the level as its place',
      async (name, address, where) => {
        await open(address, name);
        const form = await openAdd();
        const group = within(form).getByRole('radiogroup', { name: 'What to add' });
        expect(
          within(group)
            .getAllByRole('radio')
            .map((one) => one.textContent?.trim()),
        ).toEqual(['Item', 'Place', 'Device', 'Part']);
        expect(isOn(form, 'Item')).toBe(true);
        expect(whereBox(form).textContent).toBe(where);
        await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));
        expect(within(form).getByRole('button', { name: 'Add' })).toBeTruthy();
      },
    );
  });

  describe('on an item’s card', () => {
    it('has Edit, which opens Change the item', async () => {
      const { card } = await openCard(FILTER, 'Filter');
      const form = await openEdit(card);
      expect(nameBox(form).value).toBe('Filter');
    });
  });
});

describe('the short form', () => {
  it('has the three fields asked for, the coefficients, and More, and nothing of what is under it', async () => {
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    expect(nameBox(form)).toBeTruthy();
    expect(whereBox(form)).toBeTruthy();
    expect(box(form, FIELDS.interval).value).toBe('');
    expect(await coefficientsOf(form)).toBeTruthy();
    const more = within(form).getByRole('button', { name: 'More' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    for (const label of [
      FIELDS.brand,
      FIELDS.product,
      FIELDS.part,
      FIELDS.barcode,
      FIELDS.link,
      FIELDS.last,
      FIELDS.spares,
    ])
      expect(within(form).queryByRole('textbox', { name: label })).toBeNull();
    expect(within(form).queryByText('What to fit')).toBeNull();
  });

  it('opens the rest in place under More, and folds it back when pressed again', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await openMore(user, form);
    expect(within(form).getByText('What to fit')).toBeTruthy();
    for (const label of [
      FIELDS.brand,
      FIELDS.product,
      FIELDS.part,
      FIELDS.barcode,
      FIELDS.link,
      FIELDS.last,
      FIELDS.spares,
    ]) {
      expect(box(form, label).value).toBe('');
    }
    await user.click(within(form).getByRole('button', { name: 'More' }));
    await waitFor(() =>
      expect(within(form).queryByRole('textbox', { name: FIELDS.brand })).toBeNull(),
    );
    expect(within(form).getByRole('button', { name: 'More' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
  });
});

describe('adding an item', () => {
  it.each([360, 768, 1440])(
    'adds one with a name, a place and an interval alone: one node.create, and its row, at %i',
    async (width) => {
      const user = person();
      await open(IN_CLOSET, 'Closet', width);
      const form = await openAdd();
      await typeItem(user, form, '  Pitcher cartridge ');
      await submit(user, form);
      await formGone();

      await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
      expect(sentKinds()).toEqual(['node.create']);
      expect(sentOf('node.create')[0]!.node).toEqual({
        id: expect.any(String),
        kind: 'consumable',
        parentId: CLOSET,
        name: 'Pitcher cartridge',
        interval: { value: 60, unit: 'days' },
      });
      await waitFor(() => expect(rowOf('Pitcher cartridge')).not.toBeNull(), LEAVES);
      expect(rowOf('Pitcher cartridge')!.closest('li')!.textContent).toContain('No data');
      expect(stored('Pitcher cartridge')?.kind).toBe('consumable');
    },
  );

  it('adds into the place chosen in Where, not the level that is open', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form);
    await chooseWhere(user, form, 'Pantry');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(stored('Hammock')?.parentId).toBe(PANTRY), LEAVES);
    expect(sentKinds()).toEqual(['node.create']);
  });

  it('saves everything under More in one add: the item, then its first replacement of the same product', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form, 'Pitcher filter');
    await user.click(tickOf(form, 'Hot weather'));
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.brand), 'Brita');
    await typeInto(user, box(form, FIELDS.product), 'Maxtra');
    await typeInto(user, box(form, FIELDS.part), 'BR-1');
    await typeInto(user, box(form, FIELDS.barcode), UPC);
    await typeInto(user, box(form, FIELDS.link), 'https://shop.example/br-1');
    await typeInto(user, box(form, FIELDS.last), '20.12.2026');
    await typeInto(user, box(form, FIELDS.spares), '3');
    await submit(user, form);
    await formGone();

    await waitFor(() => expect(sentOf('replacement.log')).toHaveLength(1), LEAVES);
    expect(sentKinds()).toEqual(['node.create', 'replacement.log']);
    const { node } = sentOf('node.create')[0]!;
    expect(node).toEqual({
      id: expect.any(String),
      kind: 'consumable',
      parentId: CLOSET,
      name: 'Pitcher filter',
      interval: { value: 60, unit: 'days' },
      brand: 'Brita',
      productName: 'Maxtra',
      partNumber: 'BR-1',
      ean: UPC_ONE_FORM,
      buyLink: 'https://shop.example/br-1',
      coefficientIds: [HEAT],
      spareStock: 3,
    });
    const { replacement } = sentOf('replacement.log')[0]!;
    expect(replacement).toMatchObject({
      consumableId: node.id,
      date: '2026-12-20',
      tookSpare: false,
    });
    expect(replacement.product).toEqual({
      brand: 'Brita',
      productName: 'Maxtra',
      partNumber: 'BR-1',
      ean: UPC_ONE_FORM,
    });
    // The first date takes no spare, so all three are left.
    expect(spares(server.state, node.id)).toBe(3);
    expect(history(server.state, node.id).map(({ date }) => date)).toEqual(['2026-12-20']);
  });

  it('stores a UPC of twelve digits in its one form of thirteen, in the op and on the server', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form);
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.barcode), UPC);
    await submit(user, form);
    await formGone();

    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
    expect(sentOf('node.create')[0]!.node).toMatchObject({ ean: UPC_ONE_FORM });
    await waitFor(() => expect(storedItem('Hammock')?.ean).toBe(UPC_ONE_FORM), LEAVES);
  });

  it('leaves out of the node what was left empty, whatever else is typed', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form);
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.brand), 'Brita');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
    expect(sentKinds()).toEqual(['node.create']);
    expect(sentOf('node.create')[0]!.node).toEqual({
      id: expect.any(String),
      kind: 'consumable',
      parentId: CLOSET,
      name: 'Hammock',
      interval: { value: 60, unit: 'days' },
      brand: 'Brita',
    });
  });

  it('counts the spares by its steps, from nothing counted', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form);
    await openMore(user, form);
    expect(box(form, FIELDS.spares).value).toBe('');
    await user.click(within(form).getByRole('button', { name: 'One fewer' }));
    expect(box(form, FIELDS.spares).value).toBe('');
    await user.click(within(form).getByRole('button', { name: 'One more' }));
    await user.click(within(form).getByRole('button', { name: 'One more' }));
    expect(box(form, FIELDS.spares).value).toBe('2');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
    expect(sentOf('node.create')[0]!.node).toMatchObject({ spareStock: 2 });
  });

  it.each([
    ['a date', '01.12.2026', '2026-12-01'],
    ['a date with no zero before its day and month', '1.2.2026', '2026-02-01'],
  ])('logs %s typed under More as the first replacement', async (_, typed, iso) => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form);
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.last), typed);
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('replacement.log')).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.log')[0]!.replacement).toMatchObject({
      date: iso,
      tookSpare: false,
      product: {},
    });
  });

  it('sends no replacement when no date was typed, and the item is in the card’s no data state', async () => {
    const user = person();
    const app = await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form);
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
    await pass(1500);
    expect(sentOf('replacement.log')).toEqual([]);

    const { id: added } = sentOf('node.create')[0]!.node;
    await act(() => app.router.navigate({ to: '/supplies', search: { item: added } }));
    const card = await screen.findByRole('region', { name: 'Hammock' }, LEAVES);
    expect(
      within(card).getByText(
        'When was this part last replaced? Its wear is counted from that date.',
      ),
    ).toBeTruthy();
  });
});

describe('the switch in the form of an item', () => {
  it('keeps the name and the place typed, and the item’s own fields, as it moves to Place and back', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd();
    await typeItem(user, form);
    await chooseWhere(user, form, 'Shelf');
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.brand), 'Acme');

    await user.click(radio(form, 'Place'));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'New place' })).toBe(form));
    expect(isOn(form, 'Place')).toBe(true);
    expect(nameBox(form).value).toBe('Hammock');
    expect(whereBox(form).textContent).toBe('Bedroom › Shelf');
    expect(within(form).queryByRole('textbox', { name: FIELDS.interval })).toBeNull();
    expect(within(form).queryByRole('button', { name: 'More' })).toBeNull();
    expect(within(form).queryByRole('group', { name: 'Coefficients' })).toBeNull();

    await user.click(radio(form, 'Item'));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'New item' })).toBe(form));
    expect(nameBox(form).value).toBe('Hammock');
    expect(whereBox(form).textContent).toBe('Bedroom › Shelf');
    expect(box(form, FIELDS.interval).value).toBe('60');
    await openMore(user, form);
    expect(box(form, FIELDS.brand).value).toBe('Acme');
  });

  it.each([
    ['Place', 'place'],
    ['Device', 'device'],
    ['Part', 'part'],
  ])('adds a %s from it with the name and the place alone', async (label, kind) => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd();
    await user.click(radio(form, label));
    await user.type(nameBox(form), 'Hammock');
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
  });

  it('does not let a wrong interval stop a Place from being added', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd();
    await typeInto(user, box(form, FIELDS.interval), 'abc');
    await user.click(radio(form, 'Place'));
    await user.type(nameBox(form), 'Hammock');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(stored('Hammock')?.kind).toBe('place'), LEAVES);
    expect(sentKinds()).toEqual(['node.create']);
  });

  it('asks for the interval again on coming back to Item, where it was wrong', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd();
    await user.type(nameBox(form), 'Hammock');
    await typeInto(user, box(form, FIELDS.interval), 'abc');
    await user.click(radio(form, 'Place'));
    await user.click(radio(form, 'Item'));
    await submit(user, form);
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', {
          name: FIELDS.interval,
          description: 'Enter a whole number of days, 1 to 36,500.',
        }),
      ).toBeTruthy(),
    );
    await pass(1500);
    expect(server.batches).toEqual([]);
  });
});

describe('a mistake in the form of an item', () => {
  const NO_INTERVAL = 'Enter a whole number of days, 1 to 36,500.';
  const NO_BARCODE = 'A barcode has 8 or 12 to 14 digits.';
  const BAD_DIGIT = 'The barcode has a mistake. Check its digits.';
  const NO_LINK = 'A link starts with https:// or http://.';
  const NO_DATE = 'Enter the date like this: 22.12.2026.';
  const THERE_IS_NO_DATE = 'There is no such date. Enter another one.';
  const NOT_YET = "That day hasn't come yet. Enter today or an earlier one.";
  const NO_COUNT = 'Enter a whole number, 0 or more.';
  const UNSTORABLE = "The text has a character that can't be saved. Type it again.";
  const TOO_MUCH = 'There is too much text. Make it shorter.';

  /** A form with a name and an interval typed, and `label` set to `typed`. */
  async function wrong(user: User, label: string, typed: string, isUnderMore: boolean) {
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form);
    if (isUnderMore) await openMore(user, form);
    await typeInto(user, box(form, label), typed);
    await submit(user, form);
    return form;
  }

  it.each([
    ['an interval that is empty', FIELDS.interval, '', NO_INTERVAL, false],
    ['an interval of letters', FIELDS.interval, 'abc', NO_INTERVAL, false],
    ['an interval of nought', FIELDS.interval, '0', NO_INTERVAL, false],
    ['an interval over 36 500', FIELDS.interval, '36501', NO_INTERVAL, false],
    ['an interval that is not whole', FIELDS.interval, '1.5', NO_INTERVAL, false],
    ['a barcode of too few digits', FIELDS.barcode, '123', NO_BARCODE, true],
    ['a barcode with a wrong check digit', FIELDS.barcode, '4006381333932', BAD_DIGIT, true],
    ['a link with no scheme', FIELDS.link, 'shop.example', NO_LINK, true],
    ['a last replacement that is no date', FIELDS.last, 'yesterday', NO_DATE, true],
    ['a last replacement that never was', FIELDS.last, '31.02.2026', THERE_IS_NO_DATE, true],
    ['a last replacement to come', FIELDS.last, '24.12.2026', NOT_YET, true],
    ['spares that are not a number', FIELDS.spares, 'abc', NO_COUNT, true],
    ['spares that are under nought', FIELDS.spares, '-1', NO_COUNT, true],
    ['spares that are not whole', FIELDS.spares, '1.5', NO_COUNT, true],
  ])(
    'of %s is said under its field, takes the focus, and nothing is sent',
    async (_, label, typed, said, isUnderMore) => {
      const user = person();
      const form = await wrong(user, label, typed, isUnderMore);

      await waitFor(() =>
        expect(within(form).getByRole('textbox', { name: label, description: said })).toBeTruthy(),
      );
      expect(box(form, label).getAttribute('aria-invalid')).toBe('true');
      await waitFor(() => expect(document.activeElement).toBe(box(form, label)));
      await pass(1500);
      expect(server.batches).toEqual([]);
      expect(screen.getByRole('dialog', { name: 'New item' })).toBe(form);
    },
  );

  it('of a name left empty is said under Name, which has the focus before the rest', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeInto(user, box(form, FIELDS.interval), 'abc');
    await submit(user, form);

    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: FIELDS.name, description: NO_NAME }),
      ).toBeTruthy(),
    );
    expect(
      within(form).getByRole('textbox', { name: FIELDS.interval, description: NO_INTERVAL }),
    ).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it('of a place left empty on Supplies is said under Where, and has the focus', async () => {
    const user = person();
    await openSupplies();
    const form = await openAdd('New item', 'Add an item');
    await typeItem(user, form);
    await submit(user, form);
    await waitFor(() =>
      expect(
        within(form).getByRole('button', { name: /^Where/, description: NO_PLACE }),
      ).toBeTruthy(),
    );
    await waitFor(() => expect(document.activeElement).toBe(whereBox(form)));
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it('goes once the field is corrected, and Add then sends', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await user.type(nameBox(form), 'Hammock');
    await submit(user, form);
    await within(form).findByText(NO_INTERVAL);

    await typeInto(user, box(form, FIELDS.interval), '60');
    await waitFor(() => expect(within(form).queryByText(NO_INTERVAL)).toBeNull());
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
  });

  it('under More opens More again when it was folded, and takes the focus there', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form);
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.barcode), '123');
    await user.click(within(form).getByRole('button', { name: 'More' }));
    await waitFor(() =>
      expect(within(form).queryByRole('textbox', { name: FIELDS.barcode })).toBeNull(),
    );
    await submit(user, form);

    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: FIELDS.barcode, description: NO_BARCODE }),
      ).toBeTruthy(),
    );
    expect(within(form).getByRole('button', { name: 'More' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    await waitFor(() => expect(document.activeElement).toBe(box(form, FIELDS.barcode)));
    // Corrected, the field that is typed in does not fold away.
    await typeInto(user, box(form, FIELDS.barcode), EAN);
    expect(box(form, FIELDS.barcode).value).toBe(EAN);
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it('of text the server could never store is told under its field at once, and nothing is sent', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form);
    await openMore(user, form);
    fireEvent.change(box(form, FIELDS.brand), { target: { value: 'cut \u0000' } });
    await submit(user, form);
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: FIELDS.brand, description: UNSTORABLE }),
      ).toBeTruthy(),
    );
    expect(document.activeElement).toBe(box(form, FIELDS.brand));
    expect(within(form).queryByRole('alert')).toBeNull();
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it('of a name that is too long is told under Name at once, and nothing is sent', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeInto(user, box(form, FIELDS.interval), '60');
    fireEvent.change(nameBox(form), { target: { value: 'x'.repeat(70_000) } });
    await submit(user, form);
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: FIELDS.name, description: TOO_MUCH }),
      ).toBeTruthy(),
    );
    await pass(1500);
    expect(server.batches).toEqual([]);
  });
});

describe('the coefficients in the form', () => {
  const SHORT = 'An unusually short interval: 11 of 60 days. Check the coefficients.';
  const LONG = 'An unusually long interval: 150 of 60 days. Check the coefficients.';

  /** The form of Add in an empty Pantry, over a home with the coefficients given. */
  async function addWith(library: Library, width = 1440) {
    serve(bare(library));
    await load(IN_PANTRY, 'Pantry', width);
    await screen.findByText('Nothing here yet');
    return openAdd();
  }

  it('lists a coefficient of the whole home as a line with its factor, and single ones as boxes, none ticked', async () => {
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    const group = await coefficientsOf(form);
    wholeHomeLine(group, 'For the whole home: Hard water', '×\u00a00.7');
    expect(within(group).queryByRole('checkbox', { name: /Hard water/ })).toBeNull();
    const boxes = within(group).getAllByRole<HTMLInputElement>('checkbox');
    expect(boxes).toHaveLength(2);
    expect(boxes.every(({ checked }) => !checked)).toBe(true);
    expect(within(group).getByRole('checkbox', { name: /Hot weather/ })).toBeTruthy();
    expect(within(group).getByRole('checkbox', { name: /Large family/ })).toBeTruthy();
    expect(group.textContent).not.toContain('Old rule');
  });

  it('counts the interval typed with every factor of the home and each one ticked, in a status region', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await coefficientsOf(form);
    expect(form.textContent).not.toContain('With the coefficients');

    await typeInto(user, box(form, FIELDS.interval), '60');
    await waitFor(() => expect(saying(form, `${ONE_DAY}42 days`)).not.toBeNull());
    expect(saying(form, `${ONE_DAY}42 days`)!.closest('[role="status"]')).not.toBeNull();

    await user.click(tickOf(form, 'Hot weather'));
    await waitFor(() => expect(saying(form, `${ONE_DAY}26 days`)).not.toBeNull());
    expect(saying(form, `${ONE_DAY}26 days`)!.closest('[role="status"]')).not.toBeNull();
    expect(form.textContent).not.toContain('unusually');

    await user.click(tickOf(form, 'Large family'));
    await waitFor(() => expect(saying(form, `${ONE_DAY}21 days`)).not.toBeNull());
    await user.click(tickOf(form, 'Hot weather'));
    await waitFor(() => expect(saying(form, `${ONE_DAY}34 days`)).not.toBeNull());
  });

  it('gives the item’s card the same interval that the form counted, and the ticked ones as its factors', async () => {
    const user = person();
    const app = await open(IN_CLOSET, 'Closet');
    const form = await openAdd();
    await typeItem(user, form);
    await user.click(tickOf(form, 'Hot weather'));
    await waitFor(() => expect(saying(form, `${ONE_DAY}26 days`)).not.toBeNull());
    await submit(user, form);
    await formGone();

    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
    expect(sentOf('node.create')[0]!.node).toMatchObject({ coefficientIds: [HEAT] });
    const { id: added } = sentOf('node.create')[0]!.node;
    await act(() => app.router.navigate({ to: '/supplies', search: { item: added } }));
    const card = await screen.findByRole('region', { name: 'Hammock' }, LEAVES);
    await waitFor(() => expect(facts(card).Interval).toBe('26 days'), LEAVES);
  });

  it.each([
    ['short', 0.18, SHORT],
    ['long', 2.5, LONG],
  ])(
    'marks an unusually %s interval with a line of its own, and Add still adds',
    async (_, factor, line) => {
      const user = person();
      const form = await addWith([['Weight', factor, 'item']]);
      await typeInto(user, box(form, FIELDS.interval), '60');
      await user.type(nameBox(form), 'Hammock');
      await waitFor(() => expect(saying(form, `${ONE_DAY}60 days`)).not.toBeNull());
      expect(saying(form, line)).toBeNull();

      await user.click(tickOf(form, 'Weight'));
      await waitFor(() => expect(saying(form, line)).not.toBeNull());
      expect(form.textContent).toContain(line);
      await user.click(tickOf(form, 'Weight'));
      await waitFor(() => expect(saying(form, line)).toBeNull());

      await user.click(tickOf(form, 'Weight'));
      await submit(user, form);
      await formGone();
      await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
      expect(sentOf('node.create')[0]!.node).toMatchObject({
        interval: { value: 60, unit: 'days' },
        coefficientIds: [id(60)],
      });
    },
  );

  it.each([
    ['a quarter of it', 0.25, '15 days'],
    ['twice it', 2, '120 days'],
  ])('does not mark an interval that is %s', async (_, factor, days) => {
    const user = person();
    const form = await addWith([['Weight', factor, 'item']]);
    await typeInto(user, box(form, FIELDS.interval), '60');
    await user.click(tickOf(form, 'Weight'));
    await waitFor(() => expect(saying(form, `${ONE_DAY}${days}`)).not.toBeNull());
    expect(form.textContent).not.toContain('unusually');
  });

  it.each([[''], ['abc'], ['0'], ['36501'], ['1.5']])(
    'says nothing of the result while the interval is %j',
    async (typed) => {
      const user = person();
      const form = await addWith([['Weight', 0.18, 'item']]);
      await coefficientsOf(form);
      await user.click(tickOf(form, 'Weight'));
      await typeInto(user, box(form, FIELDS.interval), typed);
      await pass(500);
      expect(form.textContent).not.toContain('With the coefficients');
      expect(form.textContent).not.toContain('unusually');

      await typeInto(user, box(form, FIELDS.interval), '60');
      await waitFor(() => expect(saying(form, SHORT)).not.toBeNull());
      await typeInto(user, box(form, FIELDS.interval), '');
      await waitFor(() => expect(form.textContent).not.toContain('With the coefficients'));
      expect(form.textContent).not.toContain('unusually');
    },
  );

  it('shows the lines of the whole home alone when there is no single coefficient, and a result with them', async () => {
    const user = person();
    const form = await addWith([['Hard water', 0.7, 'home']]);
    const group = await coefficientsOf(form);
    wholeHomeLine(group, 'For the whole home: Hard water', '×\u00a00.7');
    expect(within(group).queryAllByRole('checkbox')).toHaveLength(0);
    await typeInto(user, box(form, FIELDS.interval), '60');
    await waitFor(() => expect(saying(form, `${ONE_DAY}42 days`)).not.toBeNull());
  });

  it('shows no coefficients and no result when the library is empty', async () => {
    const user = person();
    const form = await addWith([]);
    await typeInto(user, box(form, FIELDS.interval), '60');
    await pass(500);
    expect(within(form).queryByRole('group', { name: 'Coefficients' })).toBeNull();
    expect(within(form).queryAllByRole('checkbox')).toHaveLength(0);
    expect(form.textContent).not.toContain('With the coefficients');
    expect(form.textContent).not.toContain('Coefficients');
  });

  it('have shapes in their place while they load, and the item can still be added', async () => {
    const user = person();
    server.before = ({ path }) => (path.endsWith('/coefficients') ? 'silent' : undefined);
    show(IN_CLOSET);
    await title('Closet');
    const form = await openAdd();
    expect(await within(form).findByText('Loading', {}, LEAVES)).toBeTruthy();
    expect(within(form).queryAllByRole('checkbox')).toHaveLength(0);
    expect(within(form).queryByText('Not loaded.')).toBeNull();

    await typeItem(user, form);
    expect(form.textContent).not.toContain('With the coefficients');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
    expect(sentOf('node.create')[0]!.node).not.toHaveProperty('coefficientIds');
  });

  describe('that did not arrive', () => {
    const down = ({ path }: { path: string }) =>
      path.endsWith('/coefficients') ? ('down' as const) : undefined;

    async function openWithoutThem() {
      server.before = down;
      show(IN_CLOSET);
      await pass(SILENCE);
      await title('Closet');
      const form = await openAdd();
      // It asks for them once more as it opens.
      await pass(SILENCE);
      return form;
    }

    it('say "Not loaded." with Try again in their place, and the item can still be added', async () => {
      const user = person();
      const form = await openWithoutThem();
      await within(form).findByText('Not loaded.');
      expect(within(form).getByRole('button', { name: 'Try again' })).toBeTruthy();
      expect(within(form).queryByRole('group', { name: 'Coefficients' })).toBeNull();
      expect(within(form).queryAllByRole('checkbox')).toHaveLength(0);

      await typeItem(user, form);
      await submit(user, form);
      await formGone();
      await waitFor(() => expect(sentOf('node.create')).toHaveLength(1), LEAVES);
      expect(sentOf('node.create')[0]!.node).toEqual({
        id: expect.any(String),
        kind: 'consumable',
        parentId: CLOSET,
        name: 'Hammock',
        interval: { value: 60, unit: 'days' },
      });
    });

    it('come back in the form when Try again reads them', async () => {
      const user = person();
      const form = await openWithoutThem();
      await within(form).findByText('Not loaded.');
      server.before = () => undefined;
      await user.click(within(form).getByRole('button', { name: 'Try again' }));

      const group = await within(form).findByRole('group', { name: 'Coefficients' }, LEAVES);
      expect(within(group).getByRole('checkbox', { name: /Hot weather/ })).toBeTruthy();
      expect(within(form).queryByText('Not loaded.')).toBeNull();
    });
  });
});

describe('changing an item', () => {
  /** What the item form has in every field, by the label. */
  const valuesOf = (form: HTMLElement) =>
    Object.fromEntries(
      Object.values(FIELDS).flatMap((label) => {
        const found = within(form).queryByRole<HTMLInputElement>('textbox', { name: label });
        return found ? [[label, found.value]] : [];
      }),
    );

  it('opens with what is stored and what to fit now, every field in sight, with no switch and no More', async () => {
    const { form } = await change();
    expect(valuesOf(form)).toEqual({
      [FIELDS.name]: 'Filter',
      [FIELDS.interval]: '100',
      [FIELDS.brand]: 'Aquafilter',
      [FIELDS.product]: 'Classic',
      [FIELDS.part]: 'AF-200',
      [FIELDS.barcode]: FIT_EAN,
      [FIELDS.link]: 'https://shop.example/af-100',
      [FIELDS.spares]: '2',
    });
    expect(whereBox(form).textContent).toBe('Bedroom › Closet');
    expect(within(form).getByText('What to fit')).toBeTruthy();
    expect(within(form).queryByRole('radiogroup')).toBeNull();
    expect(within(form).queryByRole('button', { name: 'More' })).toBeNull();
    expect(within(form).queryByRole('button', { name: 'Add' })).toBeNull();
    expect(within(form).getByRole('button', { name: 'Save' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));
  });

  it('has the last replacement only while the item has none', async () => {
    const { form } = await change(BATTERY, 'Battery');
    expect(box(form, FIELDS.last).value).toBe('');
    expect(valuesOf(form)[FIELDS.brand]).toBe('Duracell');
    expect(valuesOf(form)[FIELDS.spares]).toBe('3');
    cleanup();

    const { form: other } = await change(FILTER, 'Filter');
    expect(within(other).queryByRole('textbox', { name: FIELDS.last })).toBeNull();
  });

  it('opens what was never entered empty, and spares not counted empty', async () => {
    const { form } = await change(TOWEL, 'Towel');
    for (const label of [FIELDS.brand, FIELDS.product, FIELDS.part, FIELDS.barcode, FIELDS.link])
      expect(box(form, label).value).toBe('');
    expect(box(form, FIELDS.spares).value).toBe('');
  });

  it.each([
    ['Name', FIELDS.name, 'Water filter', { name: 'Water filter' }],
    ['Interval', FIELDS.interval, '120', { interval: { value: 120, unit: 'days' } }],
    [
      'Where to buy',
      FIELDS.link,
      'https://shop.example/new',
      { buyLink: 'https://shop.example/new' },
    ],
    ['Where to buy, emptied,', FIELDS.link, '', { buyLink: null }],
  ])(
    'sends only the field that was changed, one node.update: %s',
    async (_, label, typed, fields) => {
      const user = person();
      const { form } = await change();
      await typeInto(user, box(form, label), typed);
      await submit(user, form, 'Save');
      await closed();

      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentKinds()).toEqual(['node.update']);
      expect(sentOf('node.update')[0]).toMatchObject({ nodeId: FILTER });
      expect(sentOf('node.update')[0]!.fields).toEqual(fields);
    },
  );

  it.each([
    ['Brand', FIELDS.brand, 'Filtrex', { brand: 'Filtrex' }],
    ['Exact product name', FIELDS.product, 'Pro', { productName: 'Pro' }],
    ['Part number', FIELDS.part, 'AF-300', { partNumber: 'AF-300' }],
    ['Barcode', FIELDS.barcode, UPC, { ean: UPC_ONE_FORM }],
    ['Brand emptied,', FIELDS.brand, '', { brand: null }],
    ['Barcode emptied,', FIELDS.barcode, '', { ean: null }],
  ])(
    'saves all four of what to fit as they stand in the form when one is changed: %s',
    async (_, label, typed, changed) => {
      const user = person();
      const { form } = await change();
      await typeInto(user, box(form, label), typed);
      await submit(user, form, 'Save');
      await closed();

      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentKinds()).toEqual(['node.update']);
      // The form began with what to fit, not with what the item was made with.
      expect(sentOf('node.update')[0]!.fields).toEqual({
        brand: 'Aquafilter',
        productName: 'Classic',
        partNumber: 'AF-200',
        ean: FIT_EAN,
        ...changed,
      });
    },
  );

  it('saves the barcode as it stands in the form, the one to fit and not the one the item was made with, when the brand alone changes', async () => {
    const user = person();
    const { form } = await change();
    await typeInto(user, box(form, FIELDS.brand), 'Filtrex');
    await submit(user, form, 'Save');
    await closed();
    await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
    expect(sentOf('node.update')[0]!.fields).toMatchObject({ brand: 'Filtrex', ean: FIT_EAN });
    await waitFor(() => expect(storedItem('Filter')?.ean).toBe(FIT_EAN), LEAVES);
  });

  it('sends nothing, and closes, when nothing was changed, and the card still says what to fit', async () => {
    const user = person();
    const { card, form } = await change();
    await submit(user, form, 'Save');
    await closed();
    await pass(2000);

    expect(server.batches).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/not saved/)).toBeNull();
    expect(facts(card)['What to fit']).toContain('AF-200');
  });

  it('counts the same text, and the same place chosen again, as no change', async () => {
    const user = person();
    const { form } = await change();
    await typeInto(user, nameBox(form), '  Filter ');
    await typeInto(user, box(form, FIELDS.brand), 'Aquafilter');
    await chooseWhere(user, form, 'Closet');
    await submit(user, form, 'Save');
    await closed();
    await pass(2000);
    expect(server.batches).toEqual([]);
  });

  it('leaves what to fit as it was when the name alone changes', async () => {
    const user = person();
    const { card, form } = await change();
    await typeInto(user, nameBox(form), 'Water filter');
    await submit(user, form, 'Save');
    await closed();

    await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
    expect(sentOf('node.update')[0]!.fields).toEqual({ name: 'Water filter' });
    await waitFor(() => expect(storedItem('Water filter')).toBeDefined(), LEAVES);
    expect(facts(card)['What to fit']).toContain('Aquafilter Classic');
    expect(facts(card)['What to fit']).toContain('AF-200');
    expect(storedItem('Water filter')?.partNumber).toBe('AF-100');
  });

  it('makes a changed product what to fit on the card at once, and the next Replaced logs it', async () => {
    const user = person();
    const { card, form } = await change();
    await typeInto(user, box(form, FIELDS.brand), 'Filtrex');
    await submit(user, form, 'Save');
    await closed();

    await waitFor(() => expect(facts(card)['What to fit']).toContain('Filtrex Classic'), LEAVES);
    expect(facts(card)['What to fit']).toContain('AF-200');
    press(within(card).getByRole('button', { name: 'Replaced' }));
    await waitFor(() => expect(sentOf('replacement.log')).toHaveLength(1), LEAVES);
    const { replacement } = sentOf('replacement.log')[0]!;
    expect(replacement).toMatchObject({ consumableId: FILTER, tookSpare: true });
    expect(replacement.product).toEqual({
      brand: 'Filtrex',
      productName: 'Classic',
      partNumber: 'AF-200',
      ean: FIT_EAN,
    });
  });

  it('moves it with one node.move and no sort key, its history with it', async () => {
    const user = person();
    const { form } = await change();
    await chooseWhere(user, form, 'Pantry');
    await submit(user, form, 'Save');
    await closed();

    await waitFor(() => expect(sentOf('node.move')).toHaveLength(1), LEAVES);
    expect(sentOf('node.move')[0]).toMatchObject({ nodeId: FILTER, parentId: PANTRY });
    expect(sentOf('node.move')[0]).not.toHaveProperty('sortKey');
    expect(sentKinds()).toEqual(['node.move']);
    await waitFor(() => expect(parentOf(FILTER)).toBe(PANTRY), LEAVES);
    expect(isWithin(server.state, FILTER, PANTRY)).toBe(true);
    expect(isLive(server.state, FILTER)).toBe(true);
    expect(loggedOn(FILTER)).toHaveLength(1);
  });

  it('sends the update, then the move, in that order, when both changed', async () => {
    const user = person();
    const { form } = await change();
    await typeInto(user, nameBox(form), 'Water filter');
    await chooseWhere(user, form, 'Pantry');
    await submit(user, form, 'Save');
    await closed();

    await waitFor(() => expect(sentOf('node.move')).toHaveLength(1), LEAVES);
    expect(sentKinds()).toEqual(['node.update', 'node.move']);
    expect(sentOf('node.update')[0]!.fields).toEqual({ name: 'Water filter' });
    expect(sentOf('node.move')[0]).toMatchObject({ nodeId: FILTER, parentId: PANTRY });
  });

  describe('its coefficients', () => {
    const idsOf = (name: string) => [...(storedItem(name)?.coefficientIds ?? [])].sort();

    it('opens with the ones it has ticked and the result they make, the whole home’s as a line', async () => {
      const { form } = await change();
      const group = await coefficientsOf(form);
      wholeHomeLine(group, 'For the whole home: Hard water', '×\u00a00.7');
      expect(tickOf(form, 'Hot weather').checked).toBe(true);
      expect(tickOf(form, 'Large family').checked).toBe(false);
      expect(within(group).getAllByRole('checkbox')).toHaveLength(2);
      expect(group.textContent).not.toContain('Old rule');
      expect(saying(form, `${ONE_DAY}42 days`)).not.toBeNull();
    });

    it('keeps the ids it does not show when a name alone is saved', async () => {
      const user = person();
      const { form } = await change();
      await typeInto(user, nameBox(form), 'Water filter');
      await submit(user, form, 'Save');
      await closed();
      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentOf('node.update')[0]!.fields).toEqual({ name: 'Water filter' });
      expect(idsOf('Water filter')).toEqual([HEAT, DROPPED, UNKNOWN, HARD].sort());
    });

    it('keeps them when it ticks another, and counts it as the card will', async () => {
      const user = person();
      const { card, form } = await change();
      await user.click(tickOf(form, 'Large family'));
      await waitFor(() => expect(saying(form, `${ONE_DAY}34 days`)).not.toBeNull());
      await submit(user, form, 'Save');
      await closed();

      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentKinds()).toEqual(['node.update']);
      const { coefficientIds, ...rest } = sentOf('node.update')[0]!.fields;
      expect(rest).toEqual({});
      expect([...(coefficientIds as string[])].sort()).toEqual(
        [HEAT, FAMILY, DROPPED, UNKNOWN, HARD].sort(),
      );
      await waitFor(() => expect(facts(card).Interval).toBe('34 days'), LEAVES);
    });

    it('keeps one that another device gave the item while the form was open', async () => {
      const user = person();
      const { form } = await change();
      const GIVEN = id(98);
      const coefficientIds = [HEAT, DROPPED, UNKNOWN, HARD, GIVEN];
      write(server, { op: 'node.update', nodeId: FILTER, fields: { coefficientIds } });
      look();
      await pass(1000);
      await user.click(tickOf(form, 'Large family'));
      await submit(user, form, 'Save');
      await closed();
      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(idsOf('Filter')).toEqual([...coefficientIds, FAMILY].sort());
    });

    it('keeps them when it unticks another', async () => {
      const user = person();
      const { form } = await change();
      await user.click(tickOf(form, 'Hot weather'));
      await waitFor(() => expect(saying(form, `${ONE_DAY}70 days`)).not.toBeNull());
      await submit(user, form, 'Save');
      await closed();

      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentOf('node.update')[0]!.fields).toEqual({
        coefficientIds: expect.arrayContaining([DROPPED, UNKNOWN, HARD]),
      });
      expect(idsOf('Filter')).toEqual([DROPPED, UNKNOWN, HARD].sort());
    });

    it('keeps them when a tick is made and a product is changed with it', async () => {
      const user = person();
      const { form } = await change();
      await user.click(tickOf(form, 'Large family'));
      await typeInto(user, box(form, FIELDS.brand), 'Filtrex');
      await submit(user, form, 'Save');
      await closed();
      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentKinds()).toEqual(['node.update']);
      expect(idsOf('Filter')).toEqual([HEAT, FAMILY, DROPPED, UNKNOWN, HARD].sort());
      expect(storedItem('Filter')?.brand).toBe('Filtrex');
    });
  });

  describe('its spares', () => {
    it('open with what is left of a count after a replacement took one, not with the count', async () => {
      const { form } = await change(SALT, 'Salt');
      expect(box(form, FIELDS.spares).value).toBe('4');
    });

    it('do not write a count when another field is saved, and are still what was left', async () => {
      const user = person();
      const { card, form } = await change(SALT, 'Salt');
      await typeInto(user, nameBox(form), 'Rock salt');
      await submit(user, form, 'Save');
      await closed();

      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentOf('node.update')[0]!.fields).toEqual({ name: 'Rock salt' });
      expect(spares(server.state, SALT)).toBe(4);
      expect(facts(card).Spares).toBe('4');
    });

    it('write a changed number as a new count, which the replacements before it no longer lower', async () => {
      const user = person();
      const { card, form } = await change(SALT, 'Salt');
      await typeInto(user, box(form, FIELDS.spares), '7');
      await submit(user, form, 'Save');
      await closed();

      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentOf('node.update')[0]!.fields).toEqual({ spareStock: 7 });
      expect(storedItem('Salt')?.spareStock).toBe(7);
      expect(spares(server.state, SALT)).toBe(7);
      await waitFor(() => expect(facts(card).Spares).toBe('7'), LEAVES);
    });

    it('write a count where none was counted', async () => {
      const user = person();
      const { form } = await change(TOWEL, 'Towel');
      await typeInto(user, box(form, FIELDS.spares), '5');
      await submit(user, form, 'Save');
      await closed();
      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentOf('node.update')[0]!.fields).toEqual({ spareStock: 5 });
    });

    it('write null when emptied, which is spares not counted', async () => {
      const user = person();
      const { form } = await change(SALT, 'Salt');
      await typeInto(user, box(form, FIELDS.spares), '');
      await submit(user, form, 'Save');
      await closed();
      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentOf('node.update')[0]!.fields).toEqual({ spareStock: null });
      expect(spares(server.state, SALT)).toBeUndefined();
    });

    it('show what is left after Replaced took one, and an unchanged count writes nothing', async () => {
      const user = person();
      const { card } = await openCard(FILTER, 'Filter');
      press(within(card).getByRole('button', { name: 'Replaced' }));
      await waitFor(() => expect(facts(card).Spares).toBe('1'), LEAVES);
      const form = await openEdit(card);
      expect(box(form, FIELDS.spares).value).toBe('1');

      await typeInto(user, nameBox(form), 'Water filter');
      await submit(user, form, 'Save');
      await closed();
      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentOf('node.update')[0]!.fields).toEqual({ name: 'Water filter' });
      expect(spares(server.state, FILTER)).toBe(1);
      await waitFor(() => expect(facts(card).Spares).toBe('1'), LEAVES);
    });
  });

  describe('its first replacement', () => {
    it('is logged with the date typed, no spare taken, and the product it has, the spares as they were', async () => {
      const user = person();
      const { card, form } = await change(BATTERY, 'Battery');
      await typeInto(user, box(form, FIELDS.last), '20.12.2026');
      await submit(user, form, 'Save');
      await closed();

      await waitFor(() => expect(sentOf('replacement.log')).toHaveLength(1), LEAVES);
      expect(sentKinds()).toEqual(['replacement.log']);
      const { replacement } = sentOf('replacement.log')[0]!;
      expect(replacement).toMatchObject({
        consumableId: BATTERY,
        date: '2026-12-20',
        tookSpare: false,
      });
      expect(replacement.product).toEqual({ brand: 'Duracell' });
      expect(spares(server.state, BATTERY)).toBe(3);
      await waitFor(() => expect(facts(card).Spares).toBe('3'), LEAVES);
    });

    it('goes last, after the update and the move, and carries the product as changed', async () => {
      const user = person();
      const { form } = await change(BATTERY, 'Battery');
      await typeInto(user, nameBox(form), 'Cell');
      await typeInto(user, box(form, FIELDS.brand), 'Varta');
      await chooseWhere(user, form, 'Closet');
      await typeInto(user, box(form, FIELDS.last), '20.12.2026');
      await submit(user, form, 'Save');
      await closed();

      await waitFor(() => expect(sentOf('replacement.log')).toHaveLength(1), LEAVES);
      expect(sentKinds()).toEqual(['node.update', 'node.move', 'replacement.log']);
      expect(sentOf('node.update')[0]!.fields).toEqual({
        name: 'Cell',
        brand: 'Varta',
        productName: null,
        partNumber: null,
        ean: null,
      });
      expect(sentOf('replacement.log')[0]!.replacement.product).toEqual({ brand: 'Varta' });
      expect(sentOf('replacement.log')[0]!.replacement.tookSpare).toBe(false);
    });

    it('is not asked for twice: a date alone is no change of the other fields', async () => {
      const user = person();
      const { form } = await change(BATTERY, 'Battery');
      await typeInto(user, box(form, FIELDS.last), '20.12.2026');
      await submit(user, form, 'Save');
      await closed();
      await waitFor(() => expect(sentOf('replacement.log')).toHaveLength(1), LEAVES);
      expect(sentOf('node.update')).toEqual([]);
      expect(sentOf('node.move')).toEqual([]);
    });
  });

  describe('a mistake in the form', () => {
    it.each([
      ['a name emptied', FIELDS.name, '', NO_NAME],
      ['an interval emptied', FIELDS.interval, '', 'Enter a whole number of days, 1 to 36,500.'],
      ['a barcode of too few digits', FIELDS.barcode, '123', 'A barcode has 8 or 12 to 14 digits.'],
      [
        'a link with no scheme',
        FIELDS.link,
        'shop.example',
        'A link starts with https:// or http://.',
      ],
      ['spares that are not a number', FIELDS.spares, 'abc', 'Enter a whole number, 0 or more.'],
    ])('of %s is said under its field, and nothing is sent', async (_, label, typed, said) => {
      const user = person();
      const { form } = await change();
      await typeInto(user, box(form, label), typed);
      await submit(user, form, 'Save');
      await waitFor(() =>
        expect(within(form).getByRole('textbox', { name: label, description: said })).toBeTruthy(),
      );
      await waitFor(() => expect(document.activeElement).toBe(box(form, label)));
      await pass(1500);
      expect(server.batches).toEqual([]);
    });

    it('of a first date to come is said under it, and nothing is sent', async () => {
      const user = person();
      const { form } = await change(BATTERY, 'Battery');
      await typeInto(user, box(form, FIELDS.last), '24.12.2026');
      await submit(user, form, 'Save');
      await waitFor(() =>
        expect(
          within(form).getByRole('textbox', {
            name: FIELDS.last,
            description: "That day hasn't come yet. Enter today or an earlier one.",
          }),
        ).toBeTruthy(),
      );
      await pass(1500);
      expect(server.batches).toEqual([]);
    });
  });
});

describe('after Save', () => {
  describe('what lands in sight', () => {
    it('is an item added in the level that is open: told to a screen reader alone, with no message', async () => {
      const user = person();
      await open(IN_BEDROOM, 'Bedroom');
      const form = await openAdd();
      await typeItem(user, form);
      await submit(user, form);
      await formGone();

      await waitFor(() => expect(rowOf('Hammock')).not.toBeNull(), LEAVES);
      await waitFor(() => expect(isAnnounced('Hammock added')).toBe(true), LEAVES);
      await pass(1000);
      expect(showButton()).toBeNull();
    });

    it('is an item added on Supplies, which lists every item', async () => {
      const user = person();
      await openSupplies();
      const form = await openAdd('New item', 'Add an item');
      await typeItem(user, form);
      await chooseWhere(user, form, 'Pantry');
      await submit(user, form);
      await formGone();

      await waitFor(() => expect(isAnnounced('Hammock added')).toBe(true), LEAVES);
      await pass(1000);
      expect(showButton()).toBeNull();
    });
  });

  it('marks an item moved from its card at 1440, where the card is beside the list', async () => {
    const user = person();
    const { form } = await change();
    await chooseWhere(user, form, 'Pantry');
    await submit(user, form, 'Save');
    await closed();
    await waitFor(() => expect(isAnnounced('Filter moved')).toBe(true), LEAVES);
    expect(showButton()).toBeNull();
  });

  describe('what lands out of sight', () => {
    it('is an item added to another room, with a message and Show, which opens that level by place', async () => {
      const user = person();
      const app = await open(IN_BEDROOM, 'Bedroom');
      const form = await openAdd();
      await typeItem(user, form);
      await chooseWhere(user, form, 'Pantry');
      await submit(user, form);
      await formGone();

      const button = await shown('Hammock');
      // It has no close button: it goes by itself.
      expect(
        within(button.closest('[data-state]') as HTMLElement).getAllByRole('button'),
      ).toHaveLength(1);
      press(button);
      await waitFor(() => expect(app.router.state.location.pathname).toBe(IN_PANTRY), LEAVES);
      expect(app.router.state.location.search).toEqual({ by: 'place' });
      await waitFor(() => expect(rowOf('Hammock')).not.toBeNull(), LEAVES);
      await waitFor(() => expect(document.activeElement).toBe(rowOf('Hammock')), LEAVES);
    });

    it('is an item added below the fold of the level that is open', async () => {
      const user = person();
      await open(IN_BEDROOM, 'Bedroom');
      belowTheFold();
      const form = await openAdd();
      await typeItem(user, form);
      await submit(user, form);
      await formGone();
      await shown('Hammock');
      expect(isAnnounced('Hammock added')).toBe(false);
    });

    it.each([360, 768])(
      'is an item moved from its own card at %i, whose row the card covers, with a message and Show',
      async (width) => {
        const user = person();
        const { form } = await change(FILTER, 'Filter', width);
        await chooseWhere(user, form, 'Pantry');
        await submit(user, form, 'Save');
        await closed();

        const button = await shown('Filter', 'moved');
        expect(button.closest('[data-state]')?.textContent).toContain('Filter moved');
        expect(isAnnounced('Filter moved')).toBe(false);
        await waitFor(() => expect(parentOf(FILTER)).toBe(PANTRY), LEAVES);
      },
    );
  });
});

describe('a form closed with text typed in it', () => {
  it('says the name was not saved, and Undo gives the form back as it was', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd();
    await typeItem(user, form);
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.brand), 'Acme');
    await user.keyboard('{Escape}');
    await formGone();

    expect(await screen.findByText('Hammock not saved')).toBeTruthy();
    await pass(1500);
    expect(server.batches).toEqual([]);
    press(await screen.findByRole('button', { name: 'Undo' }));
    const again = await formOf('New item');
    expect(isOn(again, 'Item')).toBe(true);
    expect(nameBox(again).value).toBe('Hammock');
    expect(box(again, FIELDS.interval).value).toBe('60');
    expect(whereBox(again).textContent).toBe('Bedroom');
    await openMore(user, again);
    expect(box(again, FIELDS.brand).value).toBe('Acme');
  });

  it('names the form when no name was typed', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd();
    await typeInto(user, box(form, FIELDS.interval), '60');
    await user.keyboard('{Escape}');
    await formGone();
    expect(await screen.findByText('New item not saved')).toBeTruthy();
  });

  it.each([
    ['Add', 'New item'],
    ['Edit', 'Change the item'],
  ])('says nothing when nothing was typed in the form of %s', async (button, heading) => {
    if (button === 'Add') {
      await open(IN_BEDROOM, 'Bedroom');
      press(inMain('Add'));
    } else {
      const { card } = await openCard(FILTER, 'Filter');
      press(within(card).getByRole('button', { name: 'Edit' }));
    }
    await formOf(heading);
    await userEvent.keyboard('{Escape}');
    await closed(heading);
    await pass(1500);
    expect(screen.queryByText(/not saved/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('says the same of a change, and Undo gives back what was typed', async () => {
    const user = person();
    const { form } = await change();
    await typeInto(user, nameBox(form), 'Water filter');
    await user.keyboard('{Escape}');
    await closed();

    expect(await screen.findByText('Water filter not saved')).toBeTruthy();
    press(await screen.findByRole('button', { name: 'Undo' }));
    const again = await formOf('Change the item');
    expect(nameBox(again).value).toBe('Water filter');
    await pass(1500);
    expect(server.batches).toEqual([]);
  });
});

describe('an add the server refused', () => {
  /** The level shown by status, an item named and refused for a place it could not find; a date
   *  typed, since its first replacement goes after it and is refused with it. */
  async function refusedAdd(user: User) {
    await open(IN_BEDROOM, 'Bedroom');
    refuse('op.parentNotFound');
    const form = await openAdd();
    await typeItem(user, form, 'Heater');
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.last), '20.12.2026');
    await submit(user, form);
    await formGone();
    return alertSaying('Not added.');
  }

  it('takes its row away and says so once on a card with the name', async () => {
    const user = person();
    const alert = await refusedAdd(user);
    expect(alert.textContent).toContain("The server couldn't find that place.");
    const card = boxOf(alert, 'Heater');
    expect(card).not.toBeNull();
    expect(within(card!).getByRole('button', { name: 'Choose another place' })).toBeTruthy();
    expect(rowOf('Heater')).toBeNull();
    await pass(1500);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByText(/The server couldn't find this record/)).toBeNull();
  });

  it('gives New item back with everything typed, the date included, and adding again stores both', async () => {
    const user = person();
    const alert = await refusedAdd(user);
    server.before = () => undefined;
    press(within(boxOf(alert, 'Heater')!).getByRole('button', { name: 'Choose another place' }));

    const form = await formOf('New item');
    expect(isOn(form, 'Item')).toBe(true);
    expect(nameBox(form).value).toBe('Heater');
    expect(box(form, FIELDS.interval).value).toBe('60');
    await openMore(user, form);
    expect(box(form, FIELDS.last).value).toBe('20.12.2026');
    await chooseWhere(user, form, 'Pantry');
    await submit(user, form);
    await formGone();

    await waitFor(() => expect(stored('Heater')?.parentId).toBe(PANTRY), LEAVES);
    const added = stored('Heater')!.id;
    await waitFor(() => expect(loggedOn(added)).toHaveLength(1), LEAVES);
    expect(loggedOn(added)[0]!.value.date).toBe('2026-12-20');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });
});

describe('an add the server refused for a fault of the app', () => {
  it('goes again whole by Try again, its last date too', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    refuse('op.invalidEntity');
    const form = await openAdd();
    await typeItem(user, form, 'Heater');
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.last), '20.12.2026');
    await submit(user, form);
    await formGone();
    const alert = await alertSaying('Not added.');

    server.before = () => undefined;
    press(within(boxOf(alert, 'Heater')!).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(stored('Heater')).toBeDefined(), LEAVES);
    await waitFor(() => expect(loggedOn(stored('Heater')!.id)).toHaveLength(1), LEAVES);
    expect(sentOf('node.create')).toHaveLength(2);
    expect(sentOf('replacement.log')).toHaveLength(2);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });
});

describe('an add the server refused after its item was replaced and that was undone', () => {
  it('gives the form back with no last date', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    connection('offline');
    const form = await openAdd();
    await typeItem(user, form, 'Heater');
    await submit(user, form);
    await formGone();
    press(rowOf('Heater')!);
    const card = await screen.findByRole('region', { name: 'Heater' }, LEAVES);
    press(within(card).getByRole('button', { name: 'Replaced' }));
    press(await screen.findByRole('button', { name: 'Undo' }));

    refuse('op.parentNotFound');
    connection('online');
    const alert = await alertSaying('Not added.');
    press(within(boxOf(alert, 'Heater')!).getByRole('button', { name: 'Choose another place' }));
    const again = await formOf('New item');
    await openMore(user, again);
    expect(box(again, FIELDS.last).value).toBe('');
  });
});

describe('an add with a last date, refused after its replacements were changed on the card', () => {
  /** Added with no connection, its card opened, and what `then` does there; then refused. */
  async function given(user: User, then: (card: HTMLElement) => Promise<void>) {
    await open(IN_BEDROOM, 'Bedroom');
    connection('offline');
    const form = await openAdd();
    await typeItem(user, form, 'Heater');
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.last), '20.12.2026');
    await submit(user, form);
    await formGone();
    press(rowOf('Heater')!);
    await then(await screen.findByRole('region', { name: 'Heater' }, LEAVES));

    refuse('op.parentNotFound');
    connection('online');
    const alert = await alertSaying('Not added.');
    press(within(boxOf(alert, 'Heater')!).getByRole('button', { name: 'Choose another place' }));
    const again = await formOf('New item');
    await openMore(user, again);
    return box(again, FIELDS.last).value;
  }
  const openReplacement = async (card: HTMLElement) => {
    press(within(card).getByRole('button', { name: /20\.12\.2026/ }));
    return formOf('Change the replacement');
  };

  it('gives the date typed back when another one was undone', async () => {
    const last = await given(person(), async (card) => {
      press(within(card).getByRole('button', { name: 'Replaced' }));
      press(await screen.findByRole('button', { name: 'Undo' }));
    });
    expect(last).toBe('20.12.2026');
  });

  it('gives it back when it was deleted and brought back', async () => {
    const user = person();
    const last = await given(user, async (card) => {
      const form = await openReplacement(card);
      await user.click(within(form).getByRole('button', { name: 'Delete' }));
      press(await screen.findByRole('button', { name: 'Undo' }));
    });
    expect(last).toBe('20.12.2026');
  });

  it('gives the one it was changed to', async () => {
    const user = person();
    const last = await given(user, async (card) => {
      const form = await openReplacement(card);
      await typeInto(user, box(form, 'Date'), '18.12.2026');
      await submit(user, form, 'Save');
      await closed('Change the replacement');
    });
    expect(last).toBe('18.12.2026');
  });

  it('gives the latest of two, as the card does, whichever was logged last', async () => {
    const user = person();
    const last = await given(user, async (card) => {
      press(within(card).getByRole('button', { name: 'Replaced' }));
      press(await within(card).findByRole('button', { name: /23\.12\.2026/ }, LEAVES));
      const form = await formOf('Change the replacement');
      await typeInto(user, box(form, 'Date'), '10.12.2026');
      await submit(user, form, 'Save');
      await closed('Change the replacement');
    });
    expect(last).toBe('20.12.2026');
  });
});

describe('a last date typed while the item got one elsewhere', () => {
  it('is there again with its field when that one was undone', async () => {
    const user = person();
    const { form } = await change(BATTERY, 'Battery');
    await typeInto(user, box(form, FIELDS.last), '20.12.2026');
    const replacementId = id(97);
    replaced(server, BATTERY, 5, { id: replacementId });
    look();
    const last = () => within(form).queryByRole<HTMLInputElement>('textbox', { name: FIELDS.last });
    await waitFor(() => expect(last()).toBeNull(), LEAVES);
    write(server, { op: 'replacement.delete', replacementId });
    look();
    await waitFor(() => expect(last()).not.toBeNull(), LEAVES);
    expect(last()!.value).toBe('20.12.2026');
  });

  it('goes with its field, and Save works', async () => {
    const user = person();
    const { form } = await change(BATTERY, 'Battery');
    await typeInto(user, box(form, FIELDS.last), '32.13.2026');
    await typeInto(user, box(form, FIELDS.interval), '120');
    replaced(server, BATTERY, 5);
    look();
    await waitFor(
      () => expect(within(form).queryByRole('textbox', { name: FIELDS.last })).toBeNull(),
      LEAVES,
    );
    await submit(user, form, 'Save');
    await closed();
    await waitFor(() => expect(storedItem('Battery')?.interval.value).toBe(120), LEAVES);
    expect(sentKinds()).toEqual(['node.update']);
  });
});

describe('a change of an item the server refused', () => {
  it('says so under the item, and Edit gives Change the item back with what was typed', async () => {
    const user = person();
    const { form } = await change();
    refuse('op.tooLarge', 'node.update');
    await typeInto(user, nameBox(form), 'Water filter');
    await submit(user, form, 'Save');
    await closed();

    const alert = await alertSaying('The change was undone.');
    expect(alert.textContent).toContain('There is too much text. Make it shorter.');
    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Edit' }));

    const again = await formOf('Change the item');
    expect(nameBox(again).value).toBe('Water filter');
    await submit(user, again, 'Save');
    await closed();
    await waitFor(() => expect(storedItem('Water filter')).toBeDefined(), LEAVES);
    expect(sentOf('node.update')).toHaveLength(2);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });

  it('gives every field back as it was typed, and Save sends them all again', async () => {
    const user = person();
    const { form } = await change();
    refuse('op.tooLarge', 'node.update');
    await typeInto(user, box(form, FIELDS.interval), '120');
    await user.click(tickOf(form, 'Large family'));
    await typeInto(user, box(form, FIELDS.brand), 'Filtrex');
    await typeInto(user, box(form, FIELDS.barcode), '');
    await typeInto(user, box(form, FIELDS.link), '');
    await typeInto(user, box(form, FIELDS.spares), '7');
    await submit(user, form, 'Save');
    await closed();

    const alert = await alertSaying('The change was undone.');
    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Edit' }));
    const again = await formOf('Change the item');
    expect(nameBox(again).value).toBe('Filter');
    expect(box(again, FIELDS.interval).value).toBe('120');
    expect(tickOf(again, 'Hot weather').checked).toBe(true);
    expect(tickOf(again, 'Large family').checked).toBe(true);
    expect(box(again, FIELDS.brand).value).toBe('Filtrex');
    expect(box(again, FIELDS.part).value).toBe('AF-200');
    expect(box(again, FIELDS.barcode).value).toBe('');
    expect(box(again, FIELDS.link).value).toBe('');
    expect(box(again, FIELDS.spares).value).toBe('7');

    await submit(user, again, 'Save');
    await closed();
    await waitFor(() => expect(sentOf('node.update')).toHaveLength(2), LEAVES);
    const [first, second] = sentOf('node.update');
    expect(second!.fields).toEqual(first!.fields);
    await waitFor(() => expect(storedItem('Filter')?.interval.value).toBe(120), LEAVES);
  });

  it('given back, keeps a coefficient that another device gave the item since', async () => {
    const user = person();
    const { form } = await change();
    refuse('op.tooLarge', 'node.update');
    await typeInto(user, box(form, FIELDS.brand), 'Filtrex');
    await user.click(tickOf(form, 'Large family'));
    await submit(user, form, 'Save');
    await closed();
    const alert = await alertSaying('The change was undone.');

    server.before = () => undefined;
    // Later than the change that was refused, by the clock of the other device.
    server.now = Date.now();
    const GIVEN = id(98);
    const coefficientIds = [HEAT, DROPPED, UNKNOWN, HARD, GIVEN];
    write(server, { op: 'node.update', nodeId: FILTER, fields: { coefficientIds } });
    look();
    await pass(1000);
    press(within(alert).getByRole('button', { name: 'Edit' }));
    const again = await formOf('Change the item');
    expect(tickOf(again, 'Large family').checked).toBe(true);
    await submit(user, again, 'Save');
    await closed();
    await waitFor(() => expect(storedItem('Filter')?.brand).toBe('Filtrex'), LEAVES);
    expect(new Set(storedItem('Filter')?.coefficientIds)).toEqual(
      new Set([...coefficientIds, FAMILY]),
    );
  });

  it.each(['Edit', 'Try again'])(
    'with a tick taken away, keeps that and what another device did to the others, by %s',
    async (step) => {
      const user = person();
      const { form } = await change();
      refuse(step === 'Edit' ? 'op.tooLarge' : 'op.invalidEntity', 'node.update');
      await typeInto(user, box(form, FIELDS.brand), 'Filtrex');
      await user.click(tickOf(form, 'Hot weather'));
      await submit(user, form, 'Save');
      await closed();
      const alert = await alertSaying('The change was undone.');

      server.before = () => undefined;
      server.now = Date.now();
      const GIVEN = id(98);
      // One given, and one taken away.
      write(server, {
        op: 'node.update',
        nodeId: FILTER,
        fields: { coefficientIds: [HEAT, UNKNOWN, HARD, GIVEN] },
      });
      look();
      await pass(1000);
      press(within(alert).getByRole('button', { name: step }));
      if (step === 'Edit') {
        const again = await formOf('Change the item');
        expect(tickOf(again, 'Hot weather').checked).toBe(false);
        await submit(user, again, 'Save');
        await closed();
      }
      await waitFor(() => expect(storedItem('Filter')?.brand).toBe('Filtrex'), LEAVES);
      expect(new Set(storedItem('Filter')?.coefficientIds)).toEqual(
        new Set([UNKNOWN, HARD, GIVEN]),
      );
    },
  );

  it('is told in the form at once when another device deleted the item meanwhile, and nothing is sent', async () => {
    const user = person();
    const { form } = await change();
    write(server, { op: 'node.delete', nodeId: FILTER });
    look();
    await screen.findByText('This item is no longer here.', {}, LEAVES);
    await typeInto(user, box(form, FIELDS.interval), '120');
    await submit(user, form, 'Save');

    const alert = await within(form).findByRole('alert');
    expect(alert.textContent).toContain("The server couldn't find this record.");
    await pass(1500);
    expect(server.batches).toEqual([]);
    expect(box(form, FIELDS.interval).value).toBe('120');
  });

  it('says a move was undone, and Choose another place gives the form back with the place chosen', async () => {
    const user = person();
    const { form } = await change();
    refuse('op.parentNotFound', 'node.move');
    await typeInto(user, nameBox(form), 'Water filter');
    await chooseWhere(user, form, 'Pantry');
    await submit(user, form, 'Save');
    await closed();

    const alert = await alertSaying('The move was undone.');
    expect(alert.textContent).toContain("The server couldn't find that place.");
    server.before = () => undefined;
    const before = server.batches.length;
    press(within(alert).getByRole('button', { name: 'Choose another place' }));

    const again = await formOf('Change the item');
    expect(nameBox(again).value).toBe('Water filter');
    expect(whereBox(again).textContent).toBe('Kitchen › Pantry');
    await submit(user, again, 'Save');
    await closed();
    await waitFor(() => expect(parentOf(FILTER)).toBe(PANTRY), LEAVES);
    // The name is the one the server has, so only the move goes.
    expect(
      server.batches
        .slice(before)
        .flat()
        .map(({ op }) => op),
    ).toEqual(['node.move']);
    expect(loggedOn(FILTER)).toHaveLength(1);
  });
});

describe('an add that waits for a connection', () => {
  it('says so under the row, and sends the item and its first date once there is one', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    connection('offline');
    const form = await openAdd();
    await typeItem(user, form);
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.last), '20.12.2026');
    await submit(user, form);
    await formGone();

    const waiting = await screen.findByText('Waiting for a connection');
    expect(rowOf('Hammock')!.closest('li')!.contains(waiting)).toBe(true);
    expect(screen.getAllByText('Waiting for a connection')).toHaveLength(1);
    await pass(1500);
    expect(sentOf('node.create')).toEqual([]);

    connection('online');
    await waitFor(() => expect(sentOf('replacement.log')).toHaveLength(1), LEAVES);
    expect(sentKinds()).toEqual(['node.create', 'replacement.log']);
    await waitFor(() => expect(stored('Hammock')?.parentId).toBe(BEDROOM), LEAVES);
    await waitFor(() => expect(screen.queryByText('Waiting for a connection')).toBeNull(), LEAVES);
  });

  it('says so under the item of a change that waits', async () => {
    const user = person();
    const { form } = await change();
    connection('offline');
    await typeInto(user, nameBox(form), 'Water filter');
    await submit(user, form, 'Save');
    await closed();
    await screen.findAllByText('Waiting for a connection');
    await pass(1500);
    expect(sentOf('node.update')).toEqual([]);

    connection('online');
    await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
    await waitFor(() => expect(screen.queryByText('Waiting for a connection')).toBeNull(), LEAVES);
  });
});

// A form reads the home again as it opens, so the place is deleted after it was chosen.
describe('a place deleted on another device', () => {
  const NOT_ADDED = 'This place is no longer here.';

  /** An item named, with a first date, added into the Shelf, which is deleted while the form is open. */
  async function addedIntoLostShelf(user: User) {
    await open(IN_BEDROOM, 'Bedroom');
    const form = await openAdd();
    await typeItem(user, form);
    await openMore(user, form);
    await typeInto(user, box(form, FIELDS.last), '20.12.2026');
    await chooseWhere(user, form, 'Shelf');
    write(server, { op: 'node.delete', nodeId: SHELF });
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('replacement.log')).toHaveLength(1), LEAVES);
    return alertSaying('Not added.');
  }

  it('is told on a card named by the item, and Choose another place moves the stored item, its first date once', async () => {
    const user = person();
    const alert = await addedIntoLostShelf(user);
    expect(alert.textContent).toContain(NOT_ADDED);
    const created = sentOf('node.create')[0]!.node.id;
    const card = boxOf(alert, 'Hammock');
    expect(card).not.toBeNull();
    press(within(card!).getByRole('button', { name: 'Choose another place' }));

    const again = await formOf('New item');
    expect(nameBox(again).value).toBe('Hammock');
    expect(box(again, FIELDS.interval).value).toBe('60');
    expect(whereBox(again).textContent).toBe('');
    // Nothing is chosen yet, and that is a mistake of its field.
    const sent = server.batches.length;
    await submit(user, again);
    await waitFor(() =>
      expect(
        within(again).getByRole('button', { name: /^Where/, description: NO_PLACE }),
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
    expect(sentKinds()).toEqual(['node.create', 'replacement.log', 'node.move']);
    await waitFor(() => expect(isLive(server.state, created)).toBe(true), LEAVES);
    expect(loggedOn(created)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });
});

describe('in Ukrainian', () => {
  const FACTORS_UK: Library = [
    ['Жорстка вода', 0.7, 'home'],
    ['Спека', 0.6, 'item'],
    ['Велика сім’я', 0.8, 'item'],
  ];
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  });

  /** The form of Додати річ on Supplies of a home that has the coefficients given and no item. */
  async function addInUkrainian(library: Library = FACTORS_UK) {
    serve(bare(library));
    show('/supplies');
    await screen.findByRole('main', { hidden: true });
    const add = await within(main()).findByRole('button', { name: 'Додати річ', hidden: true });
    press(add);
    return formOf('Нова річ');
  }
  const TICKED = 'З коефіцієнтами: ';

  it('has Додати річ on Supplies over a list, and Нова річ with the switch and the three fields', async () => {
    const user = person();
    await load('/supplies', 'Запаси');
    await within(main()).findByRole('link', { name: /^Filter/, hidden: true });
    expect(pageButtons('Додати річ')).toHaveLength(1);
    expect(h1().parentElement!.contains(inMain('Додати річ'))).toBe(true);
    press(inMain('Додати річ'));
    const form = await formOf('Нова річ');
    const group = within(form).getByRole('radiogroup', { name: 'Що додати' });
    expect(
      within(group)
        .getAllByRole('radio')
        .map((one) => one.textContent?.trim()),
    ).toEqual(['Річ', 'Місце', 'Пристрій', 'Частина']);
    expect(isOn(form, 'Річ')).toBe(true);
    expect(box(form, FIELDS_UK.name)).toBeTruthy();
    expect(whereBox(form, /^Де/)).toBeTruthy();
    expect(box(form, FIELDS_UK.interval)).toBeTruthy();
    expect(within(form).getByRole('group', { name: 'Коефіцієнти' })).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'Додати' })).toBeTruthy();

    await openMore(user, form, FIELDS_UK, 'Більше');
    expect(within(form).getByText('Що ставити')).toBeTruthy();
    for (const label of [
      FIELDS_UK.brand,
      FIELDS_UK.product,
      FIELDS_UK.part,
      FIELDS_UK.barcode,
      FIELDS_UK.link,
      FIELDS_UK.last,
      FIELDS_UK.spares,
    ])
      expect(box(form, label)).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'Одну менше' })).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'Одну більше' })).toBeTruthy();
  });

  it('puts the whole home’s coefficient as a line with × 0,7, and counts the result in its words', async () => {
    const user = person();
    const form = await addInUkrainian();
    const group = await within(form).findByRole('group', { name: 'Коефіцієнти' });
    wholeHomeLine(group, 'Для всього дому: Жорстка вода', '×\u00a00,7');
    expect(within(group).queryByRole('checkbox', { name: /Жорстка вода/ })).toBeNull();
    await typeInto(user, box(form, FIELDS_UK.interval), '60');
    await user.click(tickOf(form, 'Спека'));
    await waitFor(() => expect(saying(form, `${TICKED}26 днів`)).not.toBeNull());
    expect(saying(form, `${TICKED}26 днів`)!.closest('[role="status"]')).not.toBeNull();
  });

  it.each([
    ['короткий', 0.18, 'Незвично короткий строк: 11 з 60 днів. Перевірте коефіцієнти.'],
    ['довгий', 2.5, 'Незвично довгий строк: 150 з 60 днів. Перевірте коефіцієнти.'],
  ])('says an unusually %s interval in its words', async (_, factor, line) => {
    const user = person();
    const form = await addInUkrainian([['Вага', factor, 'item']]);
    await typeInto(user, box(form, FIELDS_UK.interval), '60');
    await user.click(tickOf(form, 'Вага'));
    await waitFor(() => expect(saying(form, line)).not.toBeNull());
  });

  it('says its mistakes in its words, under the fields', async () => {
    const user = person();
    const form = await addInUkrainian();
    await user.click(within(form).getByRole('button', { name: 'Додати' }));
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: FIELDS_UK.name, description: 'Вкажіть назву.' }),
      ).toBeTruthy(),
    );
    expect(
      within(form).getByRole('textbox', {
        name: FIELDS_UK.interval,
        description: 'Вкажіть ціле число днів, від 1 до 36 500.',
      }),
    ).toBeTruthy();
    expect(
      within(form).getByRole('button', { name: /^Де/, description: 'Оберіть, де це.' }),
    ).toBeTruthy();
  });

  it('has Редагувати on the card, and Змінити річ with Зберегти and the fields in sight', async () => {
    const { card } = await openCard(FILTER, 'Filter', 1440, 'Запаси');
    const form = await openEdit(card, 'Змінити річ', 'Редагувати');
    expect(box(form, FIELDS_UK.name).value).toBe('Filter');
    expect(whereBox(form, /^Де/).textContent).toBe('Bedroom › Closet');
    for (const label of [
      FIELDS_UK.interval,
      FIELDS_UK.brand,
      FIELDS_UK.product,
      FIELDS_UK.part,
      FIELDS_UK.barcode,
      FIELDS_UK.link,
      FIELDS_UK.spares,
    ])
      expect(box(form, label)).toBeTruthy();
    expect(within(form).queryByRole('textbox', { name: FIELDS_UK.last })).toBeNull();
    expect(within(form).queryByRole('radiogroup')).toBeNull();
    expect(within(form).queryByRole('button', { name: 'Більше' })).toBeNull();
    expect(within(form).getByRole('button', { name: 'Зберегти' })).toBeTruthy();
  });

  it('says what an item added out of sight was, with Показати', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    press(inMain('Додати'));
    const form = await formOf('Нова річ');
    await user.type(box(form, FIELDS_UK.name), 'Hammock');
    await typeInto(user, box(form, FIELDS_UK.interval), '60');
    await chooseWhere(user, form, 'Pantry', 'Де');
    await user.click(within(form).getByRole('button', { name: 'Додати' }));
    await formGone();
    const button = await waitFor(() => screen.getByRole('button', { name: 'Показати' }), LEAVES);
    expect(button.closest('[data-state]')?.textContent).toContain('Додано: Hammock');
  });
});
