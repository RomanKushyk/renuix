// @vitest-environment jsdom
import type { Op } from '@renuix/core';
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
const GARAGE = id(12);
const STUDY = id(13);
const CLOSET = id(20);
const NIGHTSTAND = id(21);
const HUMIDIFIER = id(22);
const CASSETTE = id(23);
const DRESSER = id(24);
const BASKET = id(25);
const TRUNK = id(26);
const PANTRY = id(30);
const SHELF = id(31);
const LOCKER = id(32);
const CUPBOARD = id(33);
const WORKBENCH = id(34);
const RACK = id(35);
const PEGBOARD = id(36);
const CARTRIDGE = id(40);
const MOTH = id(41);
const SACHET = id(42);
const OLD_MAT = id(43);
const QUILT = id(44);
const SIEVE = id(45);
const TAP = id(46);
const HOSE = id(47);
const LAMP = id(48);
const SAMPLE = id(49);
const COMPRESSOR = id(50);
const WRENCH = id(51);
const PUMP = id(52);
const HOOKS = id(53);
const REEL = id(54);
const spice = (n: number) => id(60 + n);

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * 86_400_000).toISOString().slice(0, 10);

/** A replacement: how many days ago, and what it cost in the currency's smallest unit, if it did. */
type Paid = [daysAgo: number, amountMinor?: number, currency?: string];

// Read on 23.12.2026, in hryvnias; every item has an interval of 100 days. Prices are in 2026.
//   Bedroom  Closet > Nightstand > Humidifier > Cassette > Cartridge     3 items: Cartridge, Moth
//            Closet > Moth balls                                           balls and Sachet, and
//            Dresser > Sachet, and Old mat, deleted earlier                none of them priced; a
//            Basket, empty; Trunk, deleted, with Quilt in it, which is so by derivation
//   Kitchen  Pantry > Sieve (₴1,000 and ₴2,000); Tap filter (₴1,230); Spice 1 to 12  14 items, ₴4,230
//   Garage   Shelf > Hose (₴1,149.50), deleted earlier: no live item, and a price that counts
//            Locker > Lamp (₴777), deleted earlier with its price taken out of the spending
//            Cupboard > Sample (a price of 0)
//            Workbench > Compressor (₴149.25 and ₴1,000.25): one item, with kopecks
//            Rack > Wrench set (₴2,500) and Tyre pump ($35): two currencies
//            Pegboard > Hook set (₴300) and Hose reel (€12.50): euros sort before hryvnias
//   Study    empty
// So the heading of 2026 on History says ₴9,329.00 + €12.50 + $35.00.
function world(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  const make = (kind: string, nodeId: string, parentId: string, name: string) =>
    write(server, { op: 'node.create', node: { id: nodeId, kind, parentId, name } });
  const item = (nodeId: string, parentId: string, name: string, ...replaced: Paid[]) => {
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
    for (const [days, amountMinor, currency = 'UAH'] of replaced)
      write(server, {
        op: 'replacement.log',
        replacement: {
          id: crypto.randomUUID(),
          consumableId: nodeId,
          date: ago(days),
          product: {},
          ...(amountMinor !== undefined && { price: { amountMinor, currency } }),
        },
      });
  };
  make('room', BEDROOM, HOME, 'Bedroom');
  make('room', KITCHEN, HOME, 'Kitchen');
  make('room', GARAGE, HOME, 'Garage');
  make('room', STUDY, HOME, 'Study');

  make('place', CLOSET, BEDROOM, 'Closet');
  make('place', NIGHTSTAND, CLOSET, 'Nightstand');
  make('device', HUMIDIFIER, NIGHTSTAND, 'Humidifier');
  make('part', CASSETTE, HUMIDIFIER, 'Cassette');
  item(CARTRIDGE, CASSETTE, 'Cartridge', [190], [90]);
  item(MOTH, CLOSET, 'Moth balls', [85]);
  make('place', DRESSER, BEDROOM, 'Dresser');
  item(SACHET, DRESSER, 'Sachet', [200]);
  item(OLD_MAT, DRESSER, 'Old mat', [60]);
  make('place', BASKET, BEDROOM, 'Basket');
  make('place', TRUNK, BEDROOM, 'Trunk');
  item(QUILT, TRUNK, 'Quilt', [30]);

  make('place', PANTRY, KITCHEN, 'Pantry');
  item(SIEVE, PANTRY, 'Sieve', [300, 100_000], [120, 200_000]);
  item(TAP, KITCHEN, 'Tap filter', [40, 123_000]);
  for (let n = 1; n <= 12; n++) item(spice(n), KITCHEN, `Spice ${n}`);

  make('place', SHELF, GARAGE, 'Shelf');
  item(HOSE, SHELF, 'Hose', [100, 114_950]);
  make('place', LOCKER, GARAGE, 'Locker');
  item(LAMP, LOCKER, 'Lamp', [150, 77_700]);
  make('place', CUPBOARD, GARAGE, 'Cupboard');
  item(SAMPLE, CUPBOARD, 'Sample', [30, 0]);
  make('place', WORKBENCH, GARAGE, 'Workbench');
  item(COMPRESSOR, WORKBENCH, 'Compressor', [200, 14_925], [70, 100_025]);
  make('place', RACK, GARAGE, 'Rack');
  item(WRENCH, RACK, 'Wrench set', [70, 250_000]);
  item(PUMP, RACK, 'Tyre pump', [20, 3_500, 'USD']);
  make('place', PEGBOARD, GARAGE, 'Pegboard');
  item(HOOKS, PEGBOARD, 'Hook set', [90, 30_000]);
  item(REEL, PEGBOARD, 'Hose reel', [45, 1_250, 'EUR']);

  write(server, { op: 'node.delete', nodeId: OLD_MAT });
  write(server, { op: 'node.delete', nodeId: TRUNK });
  write(server, { op: 'node.delete', nodeId: HOSE });
  write(server, { op: 'node.delete', nodeId: LAMP, removedFromSpending: true });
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
/** Longer than a read that does not answer is waited for, and then asked again. */
const GIVEN_UP = 35_000;
const GROUPING = /^(By status|By place|No groups|За станом|За місцями|Без груп)$/;
const EMPTY = /^(Nothing here yet|Тут ще нічого немає)$/;
const EDIT = /^(Edit|Редагувати)$/;
const DELETE = /^(Delete|Видалити)$/;
const UNDO = /^(Undo|Повернути)$/;
const CLOSE = /^(Close|Закрити)$/;
const NAME = /^(Name|Назва)$/;
/** The title of the question, in either language. */
const ASKS = /^(Delete “.+”\?|Видалити «.+»\?)$/;
const IN_BEDROOM = `/rooms/${BEDROOM}`;
/** What a page says of a thing that is gone, which nothing may draw on the way to what replaces it. */
const GONE = [
  'This place is no longer here.',
  'This item is no longer here.',
  'Цього місця вже немає.',
  'Цієї речі вже немає.',
];

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** `Intl` parts its groups and signs with no-break spaces. */
const plain = (text: string) => text.replace(/\s+/g, ' ').trim();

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
/** Once the list of a level is there, with its grouping, or its empty card says nothing is. */
const listed = () =>
  waitFor(
    () => {
      const found =
        screen.queryByRole('button', { name: GROUPING, hidden: true }) ?? screen.queryByText(EMPTY);
      expect(found).not.toBeNull();
    },
    { timeout: 2000 },
  );
/** A level, once its list is there. */
async function open(address: string, name: string, width = 1440) {
  const app = await load(address, name, width);
  await listed();
  return app;
}
/** The card of an item at its address, once it is there: a panel from 1200, a sheet below. */
async function openCard(address: string, name: string, width: number, heading: string) {
  const app = await load(address, heading, width);
  const card = await screen.findByRole(width >= 1200 ? 'region' : 'dialog', { name }, LEAVES);
  return { app, card };
}
const cardGone = (name: string, width: number) =>
  waitFor(
    () =>
      expect(
        screen.queryAllByRole(width >= 1200 ? 'region' : 'dialog', { name, hidden: true }),
      ).toHaveLength(0),
    LEAVES,
  );

// What is on the page. A form over it makes the page inaccessible to a screen reader, so the page is
// asked for with `hidden`.
const main = () => screen.getByRole('main', { hidden: true });
const inMain = (name: string | RegExp) =>
  within(main()).getByRole('button', { name, hidden: true });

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
const formOf = (name: string | RegExp) => screen.findByRole('dialog', { name }, LEAVES);
const formGone = () =>
  waitFor(() => expect(screen.queryAllByRole('dialog', { hidden: true })).toHaveLength(0), LEAVES);
const nameBox = (form: HTMLElement) =>
  within(form).getByRole<HTMLInputElement>('textbox', { name: NAME });
const submit = (user: User, form: HTMLElement, name = 'Save') =>
  user.click(within(form).getByRole('button', { name }));
/** The form of Edit on the page of a level, as it opens. */
async function openEdit(name: string | RegExp) {
  press(inMain(EDIT));
  return formOf(name);
}
/** The form of Edit on a card, as it opens. */
function editItem(card: HTMLElement, name: string | RegExp = 'Change the item') {
  press(within(card).getByRole('button', { name: EDIT }));
  return formOf(name);
}
/** Delete in a form. Where it is missing the failure says so, which is the point of a test. */
const eraser = (form: HTMLElement) => within(form).findByRole('button', { name: DELETE }, LEAVES);
async function erase(user: User, form: HTMLElement) {
  await user.click(await eraser(form));
}

// The question that takes the form's place.
const titled = (name: string) => `Delete “${name}”?`;
const asking = () => screen.findByRole('dialog', { name: ASKS }, LEAVES);
/** The one box of the question, and the name a screen reader gives it. */
function tickOf(question: HTMLElement) {
  let named = '';
  const box = within(question).getByRole<HTMLInputElement>('checkbox', {
    name: (name) => {
      named = plain(name);
      return true;
    },
  });
  return { box, named };
}
/** Answers the question with Delete, the box ticked or not. */
async function answer(user: User, { ticked = false } = {}) {
  const question = await asking();
  if (ticked) await user.click(tickOf(question).box);
  await user.click(within(question).getByRole('button', { name: DELETE }));
}
const wordsOf = (question: HTMLElement) => plain(question.textContent ?? '');
const THEIR = 'Their replacements stay in history, crossed out.';
const ITS = 'Its replacements stay in history, crossed out.';
/** What the question says of what is inside, for a level with `count` live items. */
const insideWords = (count: number) =>
  count === 0
    ? ITS
    : count === 1
      ? `There is 1 item inside. ${ITS}`
      : `There are ${count} items inside. ${THEIR}`;
/** What the undo message says of a delete, for a level with `count` live items. */
const deletedWords = (name: string, count: number) =>
  count === 0
    ? `${name} deleted`
    : `${name} deleted (${count === 1 ? '1 item' : `${count} items`} inside)`;

// The undo message stands in the page, or in the sheet that is open over it.
const undoButton = (name: string | RegExp = UNDO) => screen.findByRole('button', { name });
const barOf = async () => (await undoButton()).closest<HTMLElement>('[data-state]')!;
const barSays = async () => plain((await barOf()).textContent ?? '');
/** Whether the message is gone. jsdom plays no animation, so the end of one is told, by the name
 *  React listens for where there is no AnimationEvent. */
function isGone(action: string | RegExp = UNDO) {
  const bar = screen.queryByRole('button', { name: action, hidden: true })?.closest('[data-state]');
  if (!bar) return true;
  if (bar.getAttribute('data-state') === 'open') return false;
  fireEvent(bar, new Event('webkitAnimationEnd', { bubbles: true }));
  return screen.queryByRole('button', { name: action, hidden: true }) === null;
}

// What the server holds and was sent.
const sentOf = <Kind extends Op['op']>(kind: Kind) =>
  server.batches.flat().filter((op): op is Extract<Op, { op: Kind }> => op.op === kind);
const sentKinds = () => server.batches.flat().map(({ op }) => op);
const isDeleted = (nodeId: string) => server.state.nodes[nodeId]!.deleted;

/** Watches the page from now on for the words of a thing that is gone. Called, it stops and says
 *  which of them were drawn. */
function watching() {
  const seen = new Set<string>();
  const look = () => {
    const text = document.body.textContent ?? '';
    for (const said of GONE) if (text.includes(said)) seen.add(said);
  };
  const observer = new MutationObserver(look);
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  return () => {
    look();
    observer.disconnect();
    return [...seen];
  };
}

// What History says, which is how the question's sum is held against what the tick takes out.
const DAY = /\d{2}\.\d{2}\.\d{4}/;
const isRow = (element: Element) =>
  element.matches('li') &&
  element.querySelector('button') !== null &&
  DAY.test(element.textContent ?? '');
const keyOf = (row: Element) =>
  `${row.querySelector('button')!.textContent} ${DAY.exec(row.textContent!)![0]}`;
function groupsOf() {
  const groups: { name: string; line: HTMLElement; rows: HTMLElement[] }[] = [];
  for (const element of main().querySelectorAll<HTMLElement>('h2, li')) {
    if (element.matches('h2'))
      groups.push({ name: element.textContent ?? '', line: element.parentElement!, rows: [] });
    else if (isRow(element)) groups.at(-1)?.rows.push(element);
  }
  return groups;
}
const outline = () => groupsOf().map(({ name, rows }) => [name, rows.map(keyOf)]);
/** The text of an element, with a space where two things stand apart. */
const spaced = (node: Node): string =>
  node.nodeType === Node.TEXT_NODE
    ? (node.textContent ?? '')
    : [...node.childNodes].map(spaced).join(' ');
const readOut = (node: Node) => spaced(node).replace(/\s+/g, ' ').trim();
/** The amounts a text writes, in minor units by their sign: "₴1,149.50" or "$35". */
function moneyIn(text: string) {
  const paid: Record<string, number> = {};
  for (const [, sign, whole, cents] of text.matchAll(/([₴€$])(\d[\d,]*)(?:\.(\d{2}))?/g))
    paid[sign!] =
      (paid[sign!] ?? 0) + Number(whole!.replaceAll(',', '')) * 100 + Number(cents ?? 0);
  return paid;
}
/** What the heading of 2026 says was paid. */
function paidIn2026() {
  const year = groupsOf().find(({ name }) => name === '2026');
  return year ? moneyIn(readOut(year.line).replace('2026', '')) : {};
}
/** What left a sum: its amounts that are less than they were, by their sign. */
function drop(before: Record<string, number>, after: Record<string, number>) {
  return Object.fromEntries(
    Object.entries(before)
      .map(([sign, amount]) => [sign, amount - (after[sign] ?? 0)] as const)
      .filter(([, left]) => left !== 0),
  );
}
async function toHistory(app: Page) {
  await act(() => app.router.navigate({ to: '/history' }));
  await title('History');
  await waitFor(() => expect(groupsOf().length).toBeGreaterThan(0), LEAVES);
  return paidIn2026();
}
async function toLevel(app: Page, nodeId: string, name: string) {
  await act(() => app.router.navigate({ to: '/rooms/$nodeId', params: { nodeId } }));
  await title(name);
  await listed();
}

const ROOMS = ['Bedroom', 'Kitchen', 'Garage', 'Study'];
const rowLinks = () => [...main().querySelectorAll('a')].map((link) => link.getAttribute('href'));
/** What a person sees of the home on Rooms, Supplies and History, to be held against another time. */
async function survey(app: Page) {
  await act(() => app.router.navigate({ to: '/rooms' }));
  await title('Rooms');
  // No test that surveys deletes the Study.
  await within(main()).findByRole('link', { name: /^Study/, hidden: true }, LEAVES);
  const rooms = ROOMS.filter((name) =>
    within(main()).queryByRole('link', { name: new RegExp(`^${name}`), hidden: true }),
  );

  await act(() => app.router.navigate({ to: '/supplies' }));
  await title('Supplies');
  await waitFor(() => expect(rowLinks().length).toBeGreaterThan(0), LEAVES);
  const supplies = rowLinks();

  const paid = await toHistory(app);
  return { rooms, supplies, history: outline(), paid };
}

// Where the things that are deleted stand, and what comes of them.
//   [what it is, id, name, form, what the message says, the page that opens, its title]
type Level = [string, string, string, string, string, string, string];
const AT_ONCE: Level[] = [
  [
    'a room with 3 items at three depths',
    BEDROOM,
    'Bedroom',
    'Change the room',
    deletedWords('Bedroom', 3),
    '/rooms',
    'Rooms',
  ],
  [
    'a place with 2 items',
    CLOSET,
    'Closet',
    'Change the place',
    deletedWords('Closet', 2),
    IN_BEDROOM,
    'Bedroom',
  ],
  [
    'a place with 1 item',
    NIGHTSTAND,
    'Nightstand',
    'Change the place',
    deletedWords('Nightstand', 1),
    `/rooms/${CLOSET}`,
    'Closet',
  ],
  [
    'a device with 1 item',
    HUMIDIFIER,
    'Humidifier',
    'Change the device',
    deletedWords('Humidifier', 1),
    `/rooms/${NIGHTSTAND}`,
    'Nightstand',
  ],
  [
    'a part with 1 item',
    CASSETTE,
    'Cassette',
    'Change the part',
    deletedWords('Cassette', 1),
    `/rooms/${HUMIDIFIER}`,
    'Humidifier',
  ],
  [
    'a place with an item deleted before and another that is not',
    DRESSER,
    'Dresser',
    'Change the place',
    deletedWords('Dresser', 1),
    IN_BEDROOM,
    'Bedroom',
  ],
  [
    'a place with nothing in it',
    BASKET,
    'Basket',
    'Change the place',
    deletedWords('Basket', 0),
    IN_BEDROOM,
    'Bedroom',
  ],
  [
    'a room with nothing in it',
    STUDY,
    'Study',
    'Change the room',
    deletedWords('Study', 0),
    '/rooms',
    'Rooms',
  ],
  [
    'a place whose one price is 0',
    CUPBOARD,
    'Cupboard',
    'Change the place',
    deletedWords('Cupboard', 1),
    `/rooms/${GARAGE}`,
    'Garage',
  ],
  [
    'a place whose prices were taken out of the spending by an earlier delete',
    LOCKER,
    'Locker',
    'Change the place',
    deletedWords('Locker', 0),
    `/rooms/${GARAGE}`,
    'Garage',
  ],
];

// What is asked where there are prices to take out.
//   [what it is, id, name, form, live items inside, the sum written, the page that opens, its title]
type Asked = [string, string, string, string, number, string, string, string];
const ASKED: Asked[] = [
  ['a room with 14 items', KITCHEN, 'Kitchen', 'Change the room', 14, '₴4,230', '/rooms', 'Rooms'],
  [
    'a place with 1 item',
    PANTRY,
    'Pantry',
    'Change the place',
    1,
    '₴3,000',
    `/rooms/${KITCHEN}`,
    'Kitchen',
  ],
  [
    'a place with 1 item and kopecks',
    WORKBENCH,
    'Workbench',
    'Change the place',
    1,
    '₴1,149.50',
    `/rooms/${GARAGE}`,
    'Garage',
  ],
  [
    'a place with 2 items in two currencies',
    RACK,
    'Rack',
    'Change the place',
    2,
    '₴2,500 + $35',
    `/rooms/${GARAGE}`,
    'Garage',
  ],
  [
    'a place with 2 items, the euros after the home’s hryvnias though they sort before them',
    PEGBOARD,
    'Pegboard',
    'Change the place',
    2,
    '₴300 + €12.50',
    `/rooms/${GARAGE}`,
    'Garage',
  ],
  [
    'a place with no live item left, only one deleted before',
    SHELF,
    'Shelf',
    'Change the place',
    0,
    '₴1,149.50',
    `/rooms/${GARAGE}`,
    'Garage',
  ],
];

describe('the form of a thing', () => {
  const KINDS: [string, string, string, string][] = [
    ['a room', BEDROOM, 'Bedroom', 'Change the room'],
    ['a place', CLOSET, 'Closet', 'Change the place'],
    ['a device', HUMIDIFIER, 'Humidifier', 'Change the device'],
    ['a part', CASSETTE, 'Cassette', 'Change the part'],
  ];

  it.each(KINDS)('has Delete beside Save in the form of %s', async (_, nodeId, name, heading) => {
    await open(`/rooms/${nodeId}`, name);
    const form = await openEdit(heading);
    expect(within(form).getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(await eraser(form)).toBeTruthy();
  });

  it.each([360, 1440])(
    'has Delete beside Save in the form of an item, opened by Edit on its card, at %i',
    async (width) => {
      const { card } = await openCard(`/supplies?item=${MOTH}`, 'Moth balls', width, 'Supplies');
      const form = await editItem(card);
      expect(within(form).getByRole('button', { name: 'Save' })).toBeTruthy();
      expect(await eraser(form)).toBeTruthy();
    },
  );

  it('has no Delete in the form of Add a room', async () => {
    await load('/rooms', 'Rooms');
    press(await within(main()).findByRole('button', { name: 'Add a room', hidden: true }));
    const form = await formOf('New room');
    await pass(1000);
    expect(within(form).getByRole('button', { name: 'Add' })).toBeTruthy();
    expect(within(form).queryByRole('button', { name: DELETE })).toBeNull();
  });

  it('has no Delete in the form of Add on a level, whichever kind the switch is on', async () => {
    await open(IN_BEDROOM, 'Bedroom');
    press(inMain('Add'));
    const form = await formOf('New item');
    await pass(1000);
    expect(within(form).queryByRole('button', { name: DELETE })).toBeNull();
    fireEvent.click(within(form).getByRole('radio', { name: 'Place' }));
    await formOf('New place');
    expect(within(form).queryByRole('button', { name: DELETE })).toBeNull();
  });

  describe('of a level whose history has not answered', () => {
    /** Bedroom's page, which is there without its history, and its form opened. */
    async function opened() {
      server.before = ({ path }) => (path.endsWith('/replacements') ? 'silent' : undefined);
      show(IN_BEDROOM);
      await title('Bedroom');
      return openEdit('Change the room');
    }

    it('has no Delete, for whether there are prices in it is not known', async () => {
      const form = await opened();
      await pass(1500);
      expect(within(form).getByRole('button', { name: 'Save' })).toBeTruthy();
      expect(within(form).queryByRole('button', { name: DELETE })).toBeNull();
    });

    it('gets Delete in the form that is open once the history has arrived', async () => {
      const form = await opened();
      server.before = () => undefined;
      await pass(GIVEN_UP);
      // The list is drawn from the history, so it has arrived when the grouping is there.
      await screen.findByRole('button', { name: GROUPING, hidden: true }, LEAVES);
      expect(await eraser(form)).toBeTruthy();
    });
  });
});

describe('deleting a room, a place, a device or a part with no price in it', () => {
  it.each(AT_ONCE)(
    'deletes %s at once, with one node.delete and no answer about spending [R-REPL-2]',
    async (_, nodeId, name, heading, said) => {
      const user = person();
      await open(`/rooms/${nodeId}`, name);
      await erase(user, await openEdit(heading));
      await formGone();
      expect(screen.queryByRole('dialog', { name: ASKS, hidden: true })).toBeNull();

      const bar = await barOf();
      expect(plain(bar.textContent ?? '')).toContain(said);
      if (!said.includes('(')) expect(plain(bar.textContent ?? '')).not.toContain('(');
      expect(within(bar).getByRole('button', { name: UNDO })).toBeTruthy();
      expect(within(bar).getByRole('button', { name: CLOSE })).toBeTruthy();
      await waitFor(() => expect(isDeleted(nodeId)).toBe(true), LEAVES);
      expect(sentKinds()).toEqual(['node.delete']);
      expect(sentOf('node.delete')[0]).toMatchObject({ nodeId });
      expect(sentOf('node.delete')[0]).not.toHaveProperty('removedFromSpending');
    },
  );

  it('is at once: the form closes before the server has answered, and the message is there [R-REPL-2]', async () => {
    const user = person();
    const app = await open(IN_BEDROOM, 'Bedroom');
    server.before = ({ path }) => (path === '/mutations' ? 'silent' : undefined);
    await erase(user, await openEdit('Change the room'));
    await formGone();
    expect(await barSays()).toContain('Bedroom deleted (3 items inside)');
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/rooms'), LEAVES);
    await title('Rooms');
    expect(within(main()).queryByRole('link', { name: /^Bedroom/, hidden: true })).toBeNull();
    expect(isDeleted(BEDROOM)).toBe(false);
  });

  it('counts the items at every depth, and not those that are gone: Bedroom has 3 of its 5 things', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    await erase(user, await openEdit('Change the room'));
    // Cartridge is five levels down, Old mat was deleted, and Quilt is in the Trunk that was.
    expect(await barSays()).toContain('Bedroom deleted (3 items inside)');
  });
});

describe('deleting an item', () => {
  const WHERE: [string, number, boolean][] = [
    ['over Supplies at 1440', 1440, false],
    ['over Supplies at 360', 360, false],
    ['over its level at 1440', 1440, true],
    ['over its level at 360', 360, true],
  ];
  /** The address of an item's card, and the page behind it. */
  const at = (itemId: string, level: string, levelName: string, isOverLevel: boolean) =>
    isOverLevel
      ? { address: `/rooms/${level}?item=${itemId}`, heading: levelName, to: `/rooms/${level}` }
      : { address: `/supplies?item=${itemId}`, heading: 'Supplies', to: '/supplies' };

  it.each(WHERE)(
    'is at once for an item with no price, %s: one node.delete, and no brackets in the message [R-REPL-2]',
    async (_, width, isOverLevel) => {
      const user = person();
      const { address, heading } = at(MOTH, CLOSET, 'Closet', isOverLevel);
      const { card } = await openCard(address, 'Moth balls', width, heading);
      await erase(user, await editItem(card));
      await formGone();
      expect(screen.queryByRole('dialog', { name: ASKS, hidden: true })).toBeNull();

      expect(await barSays()).toContain('Moth balls deleted');
      expect(await barSays()).not.toContain('(');
      await waitFor(() => expect(isDeleted(MOTH)).toBe(true), LEAVES);
      expect(sentKinds()).toEqual(['node.delete']);
      expect(sentOf('node.delete')[0]).toMatchObject({ nodeId: MOTH });
      expect(sentOf('node.delete')[0]).not.toHaveProperty('removedFromSpending');
    },
  );

  it('is at once for an item whose prices add up to 0', async () => {
    const user = person();
    const { card } = await openCard(
      `/rooms/${CUPBOARD}?item=${SAMPLE}`,
      'Sample',
      1440,
      'Cupboard',
    );
    await erase(user, await editItem(card));
    await formGone();
    expect(await barSays()).toContain('Sample deleted');
    expect(sentOf('node.delete')[0]).not.toHaveProperty('removedFromSpending');
  });

  it.each(WHERE)(
    'closes its card, %s, and the page behind it stays where it was, and never says it is no longer here',
    async (_, width, isOverLevel) => {
      const user = person();
      const { address, heading, to } = at(MOTH, CLOSET, 'Closet', isOverLevel);
      const { app, card } = await openCard(address, 'Moth balls', width, heading);
      const watched = watching();
      await erase(user, await editItem(card));
      await formGone();
      await cardGone('Moth balls', width);
      await pass(500);

      expect(app.router.state.location.pathname).toBe(to);
      expect(app.router.state.location.search).not.toHaveProperty('item');
      expect(watched()).toEqual([]);
    },
  );
});

describe('the question', () => {
  it.each(ASKED)(
    'is asked for %s, in the form’s place, with what is inside it and the box unticked',
    async (_, nodeId, name, heading, count, sum) => {
      const user = person();
      await open(`/rooms/${nodeId}`, name);
      await erase(user, await openEdit(heading));
      const question = await screen.findByRole('dialog', { name: titled(name) }, LEAVES);

      expect(screen.queryByRole('dialog', { name: heading })).toBeNull();
      const words = wordsOf(question);
      expect(words).toContain(insideWords(count));
      if (count === 0) expect(words).not.toContain('inside');
      const { box, named } = tickOf(question);
      expect(box.checked).toBe(false);
      expect(named).toBe(`Also remove ${sum} from spending`);
      for (const button of [DELETE, 'Keep it', CLOSE])
        expect(within(question).getByRole('button', { name: button })).toBeTruthy();

      // Asking is not deleting.
      await pass(1500);
      expect(server.batches).toEqual([]);
      expect(screen.queryByRole('button', { name: UNDO })).toBeNull();
    },
  );

  it('is asked for an item with prices in its history, from its card, with no count', async () => {
    const user = person();
    const { card } = await openCard(`/supplies?item=${SIEVE}`, 'Sieve', 1440, 'Supplies');
    await erase(user, await editItem(card));
    const question = await screen.findByRole('dialog', { name: titled('Sieve') }, LEAVES);

    expect(wordsOf(question)).toContain(ITS);
    expect(wordsOf(question)).not.toContain('inside');
    expect(tickOf(question).box.checked).toBe(false);
    expect(tickOf(question).named).toBe('Also remove ₴3,000 from spending');
    expect(server.batches).toEqual([]);
  });

  const UNPRICED: [string, string, string, string][] = [
    ['a room with nothing priced in it', BEDROOM, 'Bedroom', 'Change the room'],
    ['a place whose one price is 0', CUPBOARD, 'Cupboard', 'Change the place'],
    ['a place whose prices an earlier delete took out', LOCKER, 'Locker', 'Change the place'],
  ];
  it.each(UNPRICED)(
    'is not asked for %s: there is nothing to take out of the spending',
    async (_, nodeId, name, heading) => {
      const user = person();
      await open(`/rooms/${nodeId}`, name);
      await erase(user, await openEdit(heading));
      await formGone();
      expect(screen.queryByRole('dialog', { name: ASKS, hidden: true })).toBeNull();
      await waitFor(() => expect(sentOf('node.delete')).toHaveLength(1), LEAVES);
      expect(sentOf('node.delete')[0]).not.toHaveProperty('removedFromSpending');
    },
  );

  describe('with the box ticked', () => {
    it.each(ASKED)(
      'takes out of History exactly the sum it asks about, for %s',
      async (_, nodeId, name, heading, count, sum) => {
        const user = person();
        const app = await load('/rooms', 'Rooms');
        const before = await toHistory(app);
        await toLevel(app, nodeId, name);
        await erase(user, await openEdit(heading));
        const question = await screen.findByRole('dialog', { name: titled(name) }, LEAVES);
        const { box, named } = tickOf(question);
        expect(named).toBe(`Also remove ${sum} from spending`);
        const asked = moneyIn(named);
        expect(Object.keys(asked).length).toBeGreaterThan(0);

        await user.click(box);
        expect(box.checked).toBe(true);
        await user.click(within(question).getByRole('button', { name: DELETE }));
        await formGone();
        expect(await barSays()).toContain(deletedWords(name, count));
        await waitFor(() => expect(sentOf('node.delete')).toHaveLength(1), LEAVES);
        expect(sentOf('node.delete')[0]).toMatchObject({ nodeId, removedFromSpending: true });
        expect(sentKinds()).toEqual(['node.delete']);

        const after = await toHistory(app);
        expect(drop(before, after)).toEqual(asked);
      },
    );
  });

  describe('with the box left alone', () => {
    it('sends no answer about spending, and History’s sum stays as it was', async () => {
      const user = person();
      const app = await load('/rooms', 'Rooms');
      const before = await toHistory(app);
      await toLevel(app, KITCHEN, 'Kitchen');
      await erase(user, await openEdit('Change the room'));
      await answer(user);
      await formGone();
      expect(await barSays()).toContain('Kitchen deleted (14 items inside)');
      await waitFor(() => expect(sentOf('node.delete')).toHaveLength(1), LEAVES);
      expect(sentOf('node.delete')[0]).toMatchObject({ nodeId: KITCHEN });
      expect(sentOf('node.delete')[0]).not.toHaveProperty('removedFromSpending');

      expect(await toHistory(app)).toEqual(before);
      expect(before).toEqual({ '₴': 932_900, '€': 1_250, $: 3_500 });
    });

    it('sends nothing for an item either, and says its name alone', async () => {
      const user = person();
      const { card } = await openCard(`/supplies?item=${SIEVE}`, 'Sieve', 1440, 'Supplies');
      await erase(user, await editItem(card));
      await answer(user);
      await formGone();
      expect(await barSays()).toContain('Sieve deleted');
      expect(await barSays()).not.toContain('(');
      await waitFor(() => expect(sentOf('node.delete')).toHaveLength(1), LEAVES);
      expect(sentOf('node.delete')[0]).not.toHaveProperty('removedFromSpending');
    });
  });

  it('takes an item out of the spending too, when the box is ticked', async () => {
    const user = person();
    const { card } = await openCard(`/supplies?item=${SIEVE}`, 'Sieve', 1440, 'Supplies');
    await erase(user, await editItem(card));
    await answer(user, { ticked: true });
    await formGone();
    await waitFor(() => expect(sentOf('node.delete')).toHaveLength(1), LEAVES);
    expect(sentOf('node.delete')[0]).toMatchObject({ nodeId: SIEVE, removedFromSpending: true });
  });

  describe('answered with Keep it, Close or Escape', () => {
    const WAYS: [string, (user: User, question: HTMLElement) => Promise<void>][] = [
      [
        'Keep it',
        (user, question) => user.click(within(question).getByRole('button', { name: 'Keep it' })),
      ],
      [
        'Close',
        (user, question) => user.click(within(question).getByRole('button', { name: CLOSE })),
      ],
      ['Escape', (user) => user.keyboard('{Escape}')],
    ];

    it.each(WAYS)(
      '%s gives the form back with what was typed in it, and sends nothing',
      async (_, leave) => {
        const user = person();
        await open(`/rooms/${KITCHEN}`, 'Kitchen');
        const form = await openEdit('Change the room');
        await typeInto(user, nameBox(form), 'Galley');
        await erase(user, form);
        await leave(user, await asking());

        const back = await formOf('Change the room');
        expect(nameBox(back).value).toBe('Galley');
        await waitFor(
          () => expect(screen.queryByRole('dialog', { name: ASKS })).toBeNull(),
          LEAVES,
        );
        await pass(1500);
        expect(server.batches).toEqual([]);
        expect(screen.queryByRole('button', { name: UNDO })).toBeNull();
        expect(screen.queryByText(/not saved/)).toBeNull();
      },
    );

    it('leaves the form the one it was, so that Save still saves what was typed', async () => {
      const user = person();
      await open(`/rooms/${KITCHEN}`, 'Kitchen');
      const form = await openEdit('Change the room');
      await typeInto(user, nameBox(form), 'Galley');
      await erase(user, form);
      const question = await asking();
      await user.click(within(question).getByRole('button', { name: 'Keep it' }));

      await submit(user, await formOf('Change the room'));
      await formGone();
      await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
      expect(sentKinds()).toEqual(['node.update']);
      expect(sentOf('node.update')[0]).toMatchObject({
        nodeId: KITCHEN,
        fields: { name: 'Galley' },
      });
    });

    it('does the same for an item, whose form is over its card', async () => {
      const user = person();
      const { card } = await openCard(`/supplies?item=${SIEVE}`, 'Sieve', 1440, 'Supplies');
      const form = await editItem(card);
      await typeInto(user, nameBox(form), 'Strainer');
      await erase(user, form);
      await user.click(within(await asking()).getByRole('button', { name: 'Keep it' }));

      expect(nameBox(await formOf('Change the item')).value).toBe('Strainer');
      expect(server.batches).toEqual([]);
    });
  });
});

describe('a delete refused at once for the page’s clock', () => {
  const CLOCK = "This device's clock is fast. Correct it and try again.";

  /** The server is ten minutes behind the page, so it refuses the first change, and the page holds
   *  every one after it. */
  async function held(user: User, nodeId: string, name: string, heading: string) {
    await open(`/rooms/${nodeId}`, name);
    server.now = Date.now() - 10 * 60_000;
    const form = await openEdit(heading);
    await typeInto(user, nameBox(form), 'Galley');
    await submit(user, form);
    await formGone();
    await screen.findAllByText(CLOCK, {}, LEAVES);
    return server.batches.length;
  }

  it('is said inside the question, as "Not deleted.", and nothing closes', async () => {
    const user = person();
    const sent = await held(user, KITCHEN, 'Kitchen', 'Change the room');
    await erase(user, await openEdit('Change the room'));
    const question = await asking();
    await user.click(within(question).getByRole('button', { name: DELETE }));

    await waitFor(() => expect(wordsOf(question)).toContain('Not deleted.'), LEAVES);
    expect(wordsOf(question)).toContain(CLOCK);
    expect(screen.getByRole('dialog', { name: titled('Kitchen') })).toBe(question);
    expect(server.batches).toHaveLength(sent);
    expect(isDeleted(KITCHEN)).toBe(false);
    expect(screen.queryByRole('button', { name: UNDO })).toBeNull();
  });

  it('is said in the form where no question is asked, and the form stays', async () => {
    const user = person();
    const sent = await held(user, BEDROOM, 'Bedroom', 'Change the room');
    const form = await openEdit('Change the room');
    await erase(user, form);

    await waitFor(() => expect(plain(form.textContent ?? '')).toContain('Not deleted.'), LEAVES);
    expect(screen.getByRole('dialog', { name: 'Change the room' })).toBe(form);
    expect(server.batches).toHaveLength(sent);
    expect(screen.queryByRole('button', { name: UNDO })).toBeNull();
  });
});

describe('after a level is deleted', () => {
  it.each(AT_ONCE)(
    'the one above it is open: %s',
    async (_, nodeId, name, heading, __, to, lands) => {
      const user = person();
      const app = await open(`/rooms/${nodeId}`, name);
      const watched = watching();
      await erase(user, await openEdit(heading));
      await formGone();

      await waitFor(() => expect(app.router.state.location.pathname).toBe(to), LEAVES);
      await title(lands);
      await pass(500);
      expect(watched()).toEqual([]);
    },
  );

  it.each(ASKED)(
    'the one above it is open once the question is answered: %s',
    async (_, nodeId, name, heading, __, ___, to, lands) => {
      const user = person();
      const app = await open(`/rooms/${nodeId}`, name);
      const watched = watching();
      await erase(user, await openEdit(heading));
      await answer(user);
      await formGone();

      await waitFor(() => expect(app.router.state.location.pathname).toBe(to), LEAVES);
      await title(lands);
      await pass(500);
      expect(watched()).toEqual([]);
    },
  );

  it.each([360, 1440])('the one above is open at %i too', async (width) => {
    const user = person();
    const app = await open(`/rooms/${CLOSET}`, 'Closet', width);
    const watched = watching();
    await erase(user, await openEdit('Change the place'));
    await formGone();
    await waitFor(() => expect(app.router.state.location.pathname).toBe(IN_BEDROOM), LEAVES);
    await title('Bedroom');
    await pass(500);
    expect(watched()).toEqual([]);
  });

  const CARDS: [string, number, string, string, string][] = [
    ['over Supplies at 1440', 1440, `/supplies?item=${SIEVE}`, 'Supplies', '/supplies'],
    ['over its level at 360', 360, `/rooms/${PANTRY}?item=${SIEVE}`, 'Pantry', `/rooms/${PANTRY}`],
  ];
  it.each(CARDS)(
    'an item’s card closes once the question about it is answered, %s',
    async (_, width, address, heading, to) => {
      const user = person();
      const { app, card } = await openCard(address, 'Sieve', width, heading);
      const watched = watching();
      await erase(user, await editItem(card));
      await answer(user, { ticked: true });
      await formGone();
      await cardGone('Sieve', width);
      await pass(500);

      expect(app.router.state.location.pathname).toBe(to);
      expect(app.router.state.location.search).not.toHaveProperty('item');
      expect(watched()).toEqual([]);
    },
  );
});

describe('the undo of a delete [R-REPL-2]', () => {
  it('brings an item back with its history: its row, History’s rows and its sums are as they were', async () => {
    const user = person();
    const app = await load('/rooms', 'Rooms');
    const before = await survey(app);

    await act(() => app.router.navigate({ to: '/supplies', search: { item: CARTRIDGE } }));
    const card = await screen.findByRole('region', { name: 'Cartridge' }, LEAVES);
    await erase(user, await editItem(card));
    await formGone();
    await waitFor(() => expect(isDeleted(CARTRIDGE)).toBe(true), LEAVES);
    expect((await survey(app)).supplies).not.toEqual(before.supplies);

    press(await undoButton());
    await waitFor(() => expect(sentKinds()).toEqual(['node.delete', 'node.restore']), LEAVES);
    expect(sentOf('node.restore')).toMatchObject([{ nodeId: CARTRIDGE }]);
    await waitFor(() => expect(isDeleted(CARTRIDGE)).toBe(false), LEAVES);
    expect(await survey(app)).toEqual(before);
  });

  it('brings a room back with everything in it, and its history: rows and sums are as they were', async () => {
    const user = person();
    const app = await load('/rooms', 'Rooms');
    const before = await survey(app);

    await toLevel(app, BEDROOM, 'Bedroom');
    await erase(user, await openEdit('Change the room'));
    await formGone();
    await waitFor(() => expect(isDeleted(BEDROOM)).toBe(true), LEAVES);
    const during = await survey(app);
    expect(during.rooms).not.toContain('Bedroom');
    expect(during.supplies).not.toEqual(before.supplies);

    press(await undoButton());
    await waitFor(() => expect(sentKinds()).toEqual(['node.delete', 'node.restore']), LEAVES);
    expect(sentOf('node.restore')).toMatchObject([{ nodeId: BEDROOM }]);
    await waitFor(() => expect(isDeleted(BEDROOM)).toBe(false), LEAVES);
    expect(await survey(app)).toEqual(before);
  });

  it('brings back a room whose prices were taken out of the spending, and the sum with them', async () => {
    const user = person();
    const app = await load('/rooms', 'Rooms');
    const before = await survey(app);

    await toLevel(app, KITCHEN, 'Kitchen');
    await erase(user, await openEdit('Change the room'));
    await answer(user, { ticked: true });
    await formGone();
    await waitFor(() => expect(isDeleted(KITCHEN)).toBe(true), LEAVES);
    const during = await survey(app);
    expect(drop(before.paid, during.paid)).toEqual({ '₴': 423_000 });

    press(await undoButton());
    await waitFor(() => expect(sentKinds()).toEqual(['node.delete', 'node.restore']), LEAVES);
    await waitFor(() => expect(isDeleted(KITCHEN)).toBe(false), LEAVES);
    const after = await survey(app);
    expect(after.paid).toEqual(before.paid);
    expect(after).toEqual(before);
  });
});

describe('the message of a delete', () => {
  it('stays, after 6 s, and goes with its Close', async () => {
    const user = person();
    await open(`/rooms/${STUDY}`, 'Study');
    await erase(user, await openEdit('Change the room'));
    await formGone();
    const bar = await barOf();

    await pass(6000);
    expect(isGone()).toBe(false);
    press(within(bar).getByRole('button', { name: CLOSE }));
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
  });

  it('stays, after 6 s, when the question was asked first', async () => {
    const user = person();
    await open(`/rooms/${KITCHEN}`, 'Kitchen');
    await erase(user, await openEdit('Change the room'));
    await answer(user);
    await formGone();
    await undoButton();

    await pass(6000);
    expect(isGone()).toBe(false);
  });

  it('goes with the next change, such as another thing renamed', async () => {
    const user = person();
    await open(`/rooms/${BASKET}`, 'Basket');
    await erase(user, await openEdit('Change the place'));
    await formGone();
    // The room above is open, and the message came along.
    await title('Bedroom');
    await listed();
    await undoButton();
    await pass(6000);
    expect(isGone()).toBe(false);

    const form = await openEdit('Change the room');
    await typeInto(user, nameBox(form), 'Master bedroom');
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
  });
});

describe('Back, after a delete', () => {
  const back = (app: Page) => act(() => app.router.history.back());

  it('does not open a level that was deleted, from a link that opened it first', async () => {
    const user = person();
    const app = await open(`/rooms/${CLOSET}`, 'Closet');
    const watched = watching();
    await erase(user, await openEdit('Change the place'));
    await formGone();
    await title('Bedroom');
    await back(app);
    await pass(500);
    expect(document.activeElement).toBe(await title('Bedroom'));
    expect(app.router.state.location.pathname).toBe(IN_BEDROOM);
    expect(watched()).toEqual([]);
  });

  it('does not open either of two levels deleted one after the other', async () => {
    const user = person();
    const app = await open(IN_BEDROOM, 'Bedroom');
    await toLevel(app, CLOSET, 'Closet');
    await toLevel(app, NIGHTSTAND, 'Nightstand');
    const watched = watching();
    await erase(user, await openEdit('Change the place'));
    await formGone();
    await title('Closet');
    await listed();
    await erase(user, await openEdit('Change the place'));
    await formGone();
    await title('Bedroom');
    await back(app);
    await pass(500);
    await title('Bedroom');
    expect(watched()).toEqual([]);
  });

  it.each([
    ['a list', `/supplies?item=${MOTH}`, 'Supplies', '/supplies'],
    ['its level', `/rooms/${CLOSET}?item=${MOTH}`, 'Closet', `/rooms/${CLOSET}`],
  ])(
    'does not open the card of a deleted item over %s, its message closed',
    async (_, address, heading, to) => {
      const user = person();
      const { app, card } = await openCard(address, 'Moth balls', 1440, heading);
      const watched = watching();
      await erase(user, await editItem(card));
      await formGone();
      press(within(await barOf()).getByRole('button', { name: CLOSE }));
      await waitFor(() => expect(isGone()).toBe(true), LEAVES);
      await back(app);
      await pass(500);
      expect(app.router.state.location.pathname).toBe(to);
      expect(app.router.state.location.search).not.toHaveProperty('item');
      expect(watched()).toEqual([]);
    },
  );

  it('does not open a level deleted under the card of an item in it', async () => {
    const user = person();
    const app = await open(`/rooms/${CLOSET}`, 'Closet');
    // Pressed open, the card closes by going back.
    press(main().querySelector<HTMLElement>(`[data-item="${MOTH}"]`)!);
    await screen.findByRole('region', { name: 'Moth balls' }, LEAVES);
    const watched = watching();
    const ways: string[] = [];
    const stop = app.router.history.subscribe(({ action }) => void ways.push(action.type));
    // The first Edit is the level's, and the card's comes after it.
    press(within(main()).getAllByRole('button', { name: EDIT, hidden: true })[0]!);
    await erase(user, await formOf('Change the place'));
    await formGone();
    await title('Bedroom');
    await pass(500);
    // The level goes up, and the card in it does not go back beside it.
    expect(ways).toEqual(['REPLACE']);
    stop();
    await back(app);
    await pass(500);
    await title('Bedroom');
    expect(app.router.state.location.pathname).toBe(IN_BEDROOM);
    expect(watched()).toEqual([]);
  });

  it('still says a place is gone when it was another device that deleted it', async () => {
    const user = person();
    const app = await open(`/rooms/${CLOSET}`, 'Closet');
    await toLevel(app, BASKET, 'Basket');
    await erase(user, await openEdit('Change the place'));
    await formGone();
    write(server, { op: 'node.delete', nodeId: CLOSET });
    await act(() => window.dispatchEvent(new Event('visibilitychange')));
    await back(app);
    await screen.findByText('This place is no longer here.', {}, LEAVES);
  });
});

describe('a home that changes under the form', () => {
  const readAgain = async () => {
    await act(() => window.dispatchEvent(new Event('visibilitychange')));
    await pass(200);
  };

  it('has the question say what the tick takes out by then', async () => {
    const user = person();
    const app = await load('/rooms', 'Rooms');
    await toLevel(app, KITCHEN, 'Kitchen');
    await erase(user, await openEdit('Change the room'));
    const question = await asking();
    expect(tickOf(question).named).toContain('₴4,230');
    write(server, {
      op: 'replacement.log',
      replacement: {
        id: crypto.randomUUID(),
        consumableId: TAP,
        date: ago(1),
        product: {},
        price: { amountMinor: 500_000, currency: 'UAH' },
      },
    });
    await readAgain();
    await waitFor(() => expect(tickOf(question).named).toContain('₴9,230'), LEAVES);
  });

  it('is not deleted twice: the answer of the device that was first stands', async () => {
    const user = person();
    await open(`/rooms/${KITCHEN}`, 'Kitchen');
    const form = await openEdit('Change the room');
    write(server, { op: 'node.delete', nodeId: KITCHEN, removedFromSpending: true });
    await readAgain();
    await erase(user, form);
    await waitFor(() => expect(plain(form.textContent ?? '')).toContain('Not deleted.'), LEAVES);
    expect(sentOf('node.delete')).toEqual([]);
    expect(screen.queryByRole('button', { name: UNDO })).toBeNull();
  });

  async function typePrice(user: User, card: HTMLElement, price: string) {
    const row = within(card)
      .getAllByRole('button')
      .find((button) => button.closest('[data-replacement]'))!;
    press(row);
    const form = await screen.findByRole('dialog', {}, LEAVES);
    await typeInto(user, within(form).getByRole('textbox', { name: /^Price/ }), price);
    await submit(user, form);
    await formGone();
  }

  /** A price typed while the page's clock is fast: refused, and held until the person tries again. */
  async function holdPrice(user: User, itemId: string, name: string, price: string) {
    const shown = await openCard(`/supplies?item=${itemId}`, name, 1440, 'Supplies');
    server.now = Date.now() - 10 * 60_000;
    await typePrice(user, shown.card, price);
    await screen.findAllByText(/This device's clock is fast/, {}, LEAVES);
    return shown;
  }

  it('asks when Try again brings back a price that was held', async () => {
    const user = person();
    const { card } = await holdPrice(user, MOTH, 'Moth balls', '500');
    const form = await editItem(card);
    await erase(user, form);
    await waitFor(() => expect(plain(form.textContent ?? '')).toContain('Not deleted.'), LEAVES);
    server.now = Date.now();
    await user.click(within(form).getByRole('button', { name: 'Try again' }));
    expect(tickOf(await asking()).named).toContain('₴500');
    expect(sentOf('node.delete')).toEqual([]);
  });

  it('does not take out another sum than the one that was ticked', async () => {
    const user = person();
    const { card } = await holdPrice(user, TAP, 'Tap filter', '2000');
    await erase(user, await editItem(card));
    const question = await asking();
    await user.click(tickOf(question).box);
    expect(tickOf(question).named).toContain('₴1,230');
    await user.click(within(question).getByRole('button', { name: DELETE }));
    await waitFor(() => expect(wordsOf(question)).toContain('Not deleted.'), LEAVES);
    server.now = Date.now();
    await user.click(within(question).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(tickOf(question).named).toContain('₴2,000'), LEAVES);
    expect(sentOf('node.delete')).toEqual([]);
    // The tick was given to another sum.
    expect(tickOf(question).box.checked).toBe(false);
    await user.click(within(question).getByRole('button', { name: DELETE }));
    await formGone();
    await waitFor(() => expect(sentOf('node.delete')).toHaveLength(1), LEAVES);
    expect(sentOf('node.delete')[0]).not.toHaveProperty('removedFromSpending');
  });

  it('has no box once nothing is left to take out, and still deletes', async () => {
    const user = person();
    const { card } = await openCard(`/supplies?item=${TAP}`, 'Tap filter', 1440, 'Supplies');
    await erase(user, await editItem(card));
    const question = await asking();
    await user.click(tickOf(question).box);
    const [paid] = Object.values(server.state.replacements).filter(
      ({ value }) => value.consumableId === TAP,
    );
    write(server, { op: 'replacement.delete', replacementId: paid!.value.id });
    await readAgain();
    await waitFor(() => expect(within(question).queryByRole('checkbox')).toBeNull(), LEAVES);
    expect(wordsOf(question)).not.toContain('Also remove');
    await user.click(within(question).getByRole('button', { name: DELETE }));
    await formGone();
    await waitFor(() => expect(sentOf('node.delete')).toHaveLength(1), LEAVES);
    expect(sentOf('node.delete')[0]).not.toHaveProperty('removedFromSpending');
  });

  it('keeps the words of the question when another device deletes it, and says so at the press', async () => {
    const user = person();
    const app = await load('/rooms', 'Rooms');
    await toLevel(app, KITCHEN, 'Kitchen');
    await erase(user, await openEdit('Change the room'));
    const question = await asking();
    write(server, { op: 'node.delete', nodeId: KITCHEN, removedFromSpending: true });
    await readAgain();
    expect(wordsOf(question)).toContain(insideWords(14));
    expect(tickOf(question).named).toContain('₴4,230');
    await user.click(within(question).getByRole('button', { name: DELETE }));
    await waitFor(() => expect(wordsOf(question)).toContain('Not deleted.'), LEAVES);
    expect(sentOf('node.delete')).toEqual([]);
  });

  describe('with a delete of its own that was taken back', () => {
    /** The delete is held for a fast clock, so the place is back, and its page is open again. */
    async function heldDelete(user: User) {
      const app = await open(`/rooms/${CLOSET}`, 'Closet');
      server.now = Date.now() - 10 * 60_000;
      await erase(user, await openEdit('Change the place'));
      await formGone();
      await title('Bedroom');
      await screen.findAllByText(/This device's clock is fast/, {}, LEAVES);
      await toLevel(app, CLOSET, 'Closet');
      return app;
    }

    it.each(['held for the clock', 'refused by the server'])(
      'still goes up when Try again deletes it, %s',
      async (how) => {
        const user = person();
        let app: Page;
        if (how === 'held for the clock') app = await heldDelete(user);
        else {
          app = await open(`/rooms/${CLOSET}`, 'Closet');
          server.before = ({ path }) =>
            path === '/mutations'
              ? new Response(
                  JSON.stringify({
                    results: server.batches
                      .at(-1)!
                      .map((op) => ({ id: op.id, error: 'api.internal' })),
                  }),
                )
              : undefined;
          await erase(user, await openEdit('Change the place'));
          await formGone();
          await title('Bedroom');
          await screen.findAllByText('Not deleted.', {}, LEAVES);
          await toLevel(app, CLOSET, 'Closet');
        }
        const watched = watching();
        server.now = Date.now();
        server.before = () => undefined;
        await user.click(within(main()).getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(app.router.state.location.pathname).toBe(IN_BEDROOM), LEAVES);
        await waitFor(() => expect(isDeleted(CLOSET)).toBe(true), LEAVES);
        expect(watched()).toEqual([]);
      },
    );

    it('deletes it once when Try again is pressed in the form, and offers its undo', async () => {
      const user = person();
      const app = await heldDelete(user);
      const form = await openEdit('Change the place');
      await erase(user, form);
      await waitFor(() => expect(plain(form.textContent ?? '')).toContain('Not deleted.'), LEAVES);
      server.now = Date.now();
      await user.click(within(form).getByRole('button', { name: 'Try again' }));
      await formGone();
      await waitFor(() => expect(app.router.state.location.pathname).toBe(IN_BEDROOM), LEAVES);
      await waitFor(() => expect(isDeleted(CLOSET)).toBe(true), LEAVES);
      expect(plain((await barOf()).textContent ?? '')).toContain('Closet');
      // The one that was refused for the clock, and the one that the press made.
      expect(sentOf('node.delete')).toHaveLength(2);
    });

    it('offers its undo, though another delete was held after it', async () => {
      const user = person();
      const app = await open(`/rooms/${CLOSET}`, 'Closet');
      act(() => onlineManager.setOnline(false));
      await erase(user, await openEdit('Change the place'));
      await formGone();
      await title('Bedroom');
      await toLevel(app, BASKET, 'Basket');
      await erase(user, await openEdit('Change the place'));
      await formGone();
      await title('Bedroom');
      await heldNow();
      await toLevel(app, CLOSET, 'Closet');
      const form = await openEdit('Change the place');
      await erase(user, form);
      await waitFor(() => expect(plain(form.textContent ?? '')).toContain('Not deleted.'), LEAVES);
      server.now = Date.now();
      await user.click(within(form).getByRole('button', { name: 'Try again' }));
      await formGone();
      await waitFor(() => expect(isDeleted(BASKET) && isDeleted(CLOSET)).toBe(true), LEAVES);
      await waitFor(async () => expect(await barSays()).toContain('Closet'), LEAVES);
    });

    it('asks again when a price that was held with it makes another sum', async () => {
      const user = person();
      const { card } = await openCard(`/supplies?item=${TAP}`, 'Tap filter', 1440, 'Supplies');
      act(() => onlineManager.setOnline(false));
      await typePrice(user, card, '2000');
      await erase(user, await editItem(card));
      await user.click(within(await asking()).getByRole('button', { name: DELETE }));
      await formGone();
      await heldNow();
      const question = await answerTap(user, true);
      server.now = Date.now();
      await user.click(within(question).getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(tickOf(question).named).toContain('₴2,000'), LEAVES);
      expect(tickOf(question).box.checked).toBe(false);
      expect(isDeleted(TAP)).toBe(false);
    });

    /** What was made with no connection goes out, and is held for a fast clock. */
    async function heldNow() {
      server.now = Date.now() - 10 * 60_000;
      act(() => onlineManager.setOnline(true));
      await screen.findAllByText(/This device's clock is fast/, {}, LEAVES);
    }

    /** The question about the priced item, which is back, answered and refused. */
    async function answerTap(user: User, isTicked: boolean) {
      const row = () => main().querySelector<HTMLElement>(`[data-item="${TAP}"]`);
      await waitFor(() => expect(row()).toBeTruthy(), LEAVES);
      press(row()!);
      const card = await screen.findByRole('region', { name: 'Tap filter' }, LEAVES);
      await erase(user, await editItem(card));
      const question = await asking();
      if (isTicked) await user.click(tickOf(question).box);
      await user.click(within(question).getByRole('button', { name: DELETE }));
      await waitFor(() => expect(wordsOf(question)).toContain('Not deleted.'), LEAVES);
      return question;
    }
    /** The same, its delete being held. */
    async function askedAgain(user: User, isTicked: boolean) {
      const { card } = await openCard(`/supplies?item=${TAP}`, 'Tap filter', 1440, 'Supplies');
      server.now = Date.now() - 10 * 60_000;
      await erase(user, await editItem(card));
      await user.click(within(await asking()).getByRole('button', { name: DELETE }));
      await formGone();
      await screen.findAllByText(/This device's clock is fast/, {}, LEAVES);
      return answerTap(user, isTicked);
    }

    it('leaves the answer of another device that deleted it meanwhile', async () => {
      const user = person();
      const question = await askedAgain(user, false);
      server.now = Date.now();
      write(server, { op: 'node.delete', nodeId: TAP, removedFromSpending: true });
      await readAgain();
      await user.click(within(question).getByRole('button', { name: 'Try again' }));
      await pass(500);
      expect(server.state.nodes[TAP]!.value.removedFromSpending).toBe(true);
      expect(wordsOf(question)).toContain('Not deleted.');
    });

    it('takes the later answer, given in the question', async () => {
      const user = person();
      const question = await askedAgain(user, true);
      server.now = Date.now();
      await user.click(within(question).getByRole('button', { name: 'Try again' }));
      await formGone();
      await waitFor(() => expect(isDeleted(TAP)).toBe(true), LEAVES);
      expect(server.state.nodes[TAP]!.value.removedFromSpending).toBe(true);
    });

    it('keeps the thing when it is a new name that is tried again', async () => {
      const user = person();
      await heldDelete(user);
      const form = await openEdit('Change the place');
      await typeInto(user, nameBox(form), 'Wardrobe');
      await submit(user, form);
      await waitFor(() => expect(plain(form.textContent ?? '')).toContain('clock is fast'), LEAVES);
      server.now = Date.now();
      await user.click(within(form).getByRole('button', { name: 'Try again' }));
      await formGone();
      await waitFor(() => expect(server.state.nodes[CLOSET]!.value.name).toBe('Wardrobe'), LEAVES);
      expect(isDeleted(CLOSET)).toBe(false);
    });
  });
});

describe('what the server does not take', () => {
  /** It answers every op with `error`, or the whole request where there is a `status`. */
  const refuse = (error: string, status = 200) => {
    server.before = ({ path }) => {
      if (path !== '/mutations') return undefined;
      const results = server.batches.at(-1)!.map((op) => ({ id: op.id, error }));
      return new Response(JSON.stringify(status === 200 ? { results } : { error }), { status });
    };
  };
  const alertSaying = (said: string) =>
    waitFor(() => {
      const found = within(main())
        .getAllByRole('alert')
        .find((alert) => alert.textContent?.includes(said));
      expect(found).toBeDefined();
      return found!;
    }, LEAVES);

  it('a delete that is refused: the room is back, its row says so, and the message goes', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    refuse('op.invalidEntity');
    await erase(user, await openEdit('Change the room'));
    await formGone();
    await title('Rooms');
    const alert = await alertSaying('Not deleted.');
    expect(alert.closest('li')!.textContent).toContain('Bedroom');
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
  });

  it('a delete that is not sent: its name says so over the page, since its row is gone', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    refuse('auth.sessionExpired', 401);
    await erase(user, await openEdit('Change the room'));
    await formGone();
    await title('Rooms');
    const alert = await alertSaying('Not saved.');
    expect(alert.closest('li')).toBeNull();
    expect(alert.parentElement!.textContent).toContain('Bedroom');
  });

  it('an undo that is refused: its name says so over the page, and Try again brings it back', async () => {
    const user = person();
    await open(IN_BEDROOM, 'Bedroom');
    await erase(user, await openEdit('Change the room'));
    await formGone();
    await waitFor(() => expect(isDeleted(BEDROOM)).toBe(true), LEAVES);
    await title('Rooms');
    refuse('api.internal');
    press(await undoButton());
    const alert = await alertSaying("Couldn't undo.");
    expect(alert.parentElement!.textContent).toContain('Bedroom');

    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(isDeleted(BEDROOM)).toBe(false), LEAVES);
    await waitFor(() => expect(screen.queryByText("Couldn't undo.")).toBeNull(), LEAVES);
  });
});

describe('the focus', () => {
  const focused = () => document.activeElement;

  it('is on Delete again after Keep it, where the question was asked', async () => {
    const user = person();
    await open(`/rooms/${KITCHEN}`, 'Kitchen');
    await erase(user, await openEdit('Change the room'));
    await user.click(within(await asking()).getByRole('button', { name: 'Keep it' }));
    const button = await eraser(await formOf('Change the room'));
    await waitFor(() => expect(focused()).toBe(button), LEAVES);
  });

  it.each([
    ['at once', MOTH, 'Moth balls', 1440],
    ['at once', MOTH, 'Moth balls', 360],
    ['once asked', SIEVE, 'Sieve', 1440],
    ['once asked', SIEVE, 'Sieve', 360],
  ])(
    'is on another row of the list after an item is deleted %s (%s, %s) at %i',
    async (how, itemId, name, width) => {
      const user = person();
      const app = await load('/supplies', 'Supplies', width);
      await waitFor(() => expect(rowLinks().length).toBeGreaterThan(0), LEAVES);
      press(main().querySelector<HTMLElement>(`[data-item="${itemId}"]`)!);
      const card = await screen.findByRole(width >= 1200 ? 'region' : 'dialog', { name }, LEAVES);
      await erase(user, await editItem(card));
      if (how === 'once asked') await answer(user);
      await formGone();
      await cardGone(name, width);
      await waitFor(
        () => expect(app.router.state.location.search).not.toHaveProperty('item'),
        LEAVES,
      );
      await waitFor(() => expect(focused()?.getAttribute('data-item')).toBeTruthy(), LEAVES);
    },
  );

  it('is on the row of a place that an undo brought back to the level above', async () => {
    const user = person();
    await open(`/rooms/${CLOSET}`, 'Closet');
    await erase(user, await openEdit('Change the place'));
    await formGone();
    await title('Bedroom');
    await listed();
    press(await undoButton());
    await waitFor(
      () =>
        expect(focused()?.closest('[data-nodes]')?.getAttribute('data-nodes')).toContain(CLOSET),
      LEAVES,
    );
  });
});

describe('a form given back over a page inside what it is about', () => {
  it('leaves the page for the one above what was deleted', async () => {
    const user = person();
    const app = await open(`/rooms/${CLOSET}`, 'Closet');
    const form = await openEdit('Change the place');
    await typeInto(user, nameBox(form), 'Wardrobe');
    await user.click(within(form).getByRole('button', { name: CLOSE }));
    await toLevel(app, NIGHTSTAND, 'Nightstand');
    const watched = watching();
    press(await undoButton());
    await erase(user, await formOf('Change the place'));
    await formGone();
    await waitFor(() => expect(app.router.state.location.pathname).toBe(IN_BEDROOM), LEAVES);
    await title('Bedroom');
    expect(watched()).toEqual([]);
  });
});

describe('in Ukrainian', () => {
  const NAMES: [string, string][] = [
    [BEDROOM, 'Спальня'],
    [KITCHEN, 'Кухня'],
    [STUDY, 'Кабінет'],
    [NIGHTSTAND, 'Тумба'],
    [WORKBENCH, 'Верстак'],
    [SHELF, 'Полиця'],
  ];
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    for (const [nodeId, name] of NAMES)
      write(server, { op: 'node.update', nodeId, fields: { name } });
  });

  const MESSAGES: [string, string, string, string, string][] = [
    [
      'a room with 3 items',
      BEDROOM,
      'Спальня',
      'Змінити кімнату',
      'Видалено: Спальня (усередині 3 речі)',
    ],
    [
      'a place with 1 item',
      NIGHTSTAND,
      'Тумба',
      'Змінити місце',
      'Видалено: Тумба (усередині 1 річ)',
    ],
    ['a room with nothing in it', STUDY, 'Кабінет', 'Змінити кімнату', 'Видалено: Кабінет'],
  ];
  it.each(MESSAGES)(
    'says %s deleted, and how many items were inside',
    async (_, nodeId, name, heading, said) => {
      const user = person();
      await open(`/rooms/${nodeId}`, name);
      await erase(user, await openEdit(heading));
      await formGone();
      const bar = await barOf();
      expect(plain(bar.textContent ?? '')).toContain(said);
      if (!said.includes('(')) expect(plain(bar.textContent ?? '')).not.toContain('(');
      expect(within(bar).getByRole('button', { name: 'Повернути' })).toBeTruthy();
      expect(within(bar).getByRole('button', { name: 'Закрити' })).toBeTruthy();
    },
  );

  it('says an item deleted with no brackets', async () => {
    const user = person();
    const { card } = await openCard(`/supplies?item=${MOTH}`, 'Moth balls', 1440, 'Запаси');
    await erase(user, await editItem(card, 'Змінити річ'));
    await formGone();
    expect(await barSays()).toContain('Видалено: Moth balls');
    expect(await barSays()).not.toContain('(');
  });

  const UK_14 = 'Усередині 14 речей. Їхні заміни лишаться в історії закресленими.';
  const UK_1 = 'Усередині 1 річ. Її заміни лишаться в історії закресленими.';
  const UK_ITS = 'Заміни лишаться в історії закресленими.';

  const QUESTIONS: [string, string, string, string, string, string][] = [
    ['a room with 14 items', KITCHEN, 'Кухня', 'Змінити кімнату', UK_14, '4 230 ₴'],
    ['a place with 1 item and kopecks', WORKBENCH, 'Верстак', 'Змінити місце', UK_1, '1 149,50 ₴'],
    ['a place with no live item left', SHELF, 'Полиця', 'Змінити місце', UK_ITS, '1 149,50 ₴'],
  ];
  it.each(QUESTIONS)(
    'asks about %s in its words, with the box and the three buttons',
    async (_, nodeId, name, heading, inside, sum) => {
      const user = person();
      await open(`/rooms/${nodeId}`, name);
      await erase(user, await openEdit(heading));
      const question = await screen.findByRole('dialog', { name: `Видалити «${name}»?` }, LEAVES);

      const words = wordsOf(question);
      expect(words).toContain(inside);
      if (inside === UK_ITS) expect(words).not.toContain('Усередині');
      const { box, named } = tickOf(question);
      expect(box.checked).toBe(false);
      expect(named).toBe(`Також видалити з витрат ${sum}`);
      for (const button of ['Видалити', 'Не видаляти', 'Закрити'])
        expect(within(question).getByRole('button', { name: button })).toBeTruthy();
    },
  );

  it('asks about an item in its words, from its card', async () => {
    const user = person();
    const { card } = await openCard(`/supplies?item=${SIEVE}`, 'Sieve', 1440, 'Запаси');
    await erase(user, await editItem(card, 'Змінити річ'));
    const question = await screen.findByRole('dialog', { name: 'Видалити «Sieve»?' }, LEAVES);

    expect(wordsOf(question)).toContain(UK_ITS);
    expect(wordsOf(question)).not.toContain('Усередині');
    expect(tickOf(question).named).toBe('Також видалити з витрат 3 000 ₴');
  });

  it('says it deleted and how many items were inside once the question is answered', async () => {
    const user = person();
    await open(`/rooms/${KITCHEN}`, 'Кухня');
    await erase(user, await openEdit('Змінити кімнату'));
    await answer(user, { ticked: true });
    await formGone();
    expect(await barSays()).toContain('Видалено: Кухня (усередині 14 речей)');
  });
});

describe('the helpers of this file', () => {
  it('read the year’s sum on History, and the world is the one its table draws', async () => {
    const app = await load('/rooms', 'Rooms');
    const seen = await survey(app);
    expect(seen.paid).toEqual({ '₴': 932_900, '€': 1_250, $: 3_500 });
    expect(seen.rooms).toEqual(ROOMS);
    expect(seen.supplies.filter((href) => href?.includes('item='))).toHaveLength(23);
    expect(seen.history.map(([name]) => name)).toEqual(['2026']);
  });

  it('see the words of a place that is gone when a page draws them', async () => {
    write(server, { op: 'node.delete', nodeId: CLOSET });
    const watched = watching();
    show(`/rooms/${CLOSET}`);
    await screen.findByText('This place is no longer here.', {}, LEAVES);
    await pass(100);
    expect(watched()).toEqual(['This place is no longer here.']);
  });

  it('see the words of an item that is gone when a card draws them', async () => {
    write(server, { op: 'node.delete', nodeId: MOTH });
    const watched = watching();
    show(`/supplies?item=${MOTH}`);
    await screen.findByText('This item is no longer here.', {}, LEAVES);
    await pass(100);
    expect(watched()).toEqual(['This item is no longer here.']);
  });

  it('read the sums of a question, in either language', () => {
    expect(moneyIn('Also remove ₴1,149.50 + $35 from spending')).toEqual({
      '₴': 114_950,
      $: 3_500,
    });
    expect(moneyIn(plain('₴9,329.00 + €12.50 + $35.00'))).toEqual({
      '₴': 932_900,
      '€': 1_250,
      $: 3_500,
    });
    expect(drop({ '₴': 500, $: 100 }, { '₴': 200 })).toEqual({ '₴': 300, $: 100 });
  });

  it('read the box of a question by the name a screen reader gives it', () => {
    render(
      <div role="dialog" aria-label="Delete “Kitchen”?">
        <label>
          <input type="checkbox" />
          Also remove ₴4,230{'\u00a0'}+ $35 from spending
        </label>
      </div>,
    );
    const { box, named } = tickOf(screen.getByRole('dialog'));
    expect(box.checked).toBe(false);
    expect(named).toBe('Also remove ₴4,230 + $35 from spending');
    expect(ASKS.test(titled('Kitchen'))).toBe(true);
  });
});
