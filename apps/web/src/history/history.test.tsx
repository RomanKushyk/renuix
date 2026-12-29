// @vitest-environment jsdom
import { OpSchema, homeHistory, send, spent, startClock, type Clock, type Op } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, OLENA, T, fakeServer } from '../home/fake-server';
import { forgetHomes, resumeHomes } from '../home/use-home';

// A test walks several controls by the keys, and a row that leaves is waited for up to 3 s.
vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = (first: number, count: number) =>
  Array.from({ length: count }, (_, i) => id(first + i));
const [KITCHEN, GARAGE, HALLWAY, OLD_KITCHEN, BEDROOM] = ids(10, 5) as [
  string,
  string,
  string,
  string,
  string,
];
const [FILTER, BATTERY_K, BATTERY_H, BAG, LAMP, MAT, SPONGE, HOSE, CAP, FRESH] = ids(20, 10) as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
// The replacements a test reaches by their ids.
const ON_BAG = id(41);
const ON_FILTER_IN_AUGUST = id(43);
const ON_HOSE = id(49);

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const room = (server: Server, nodeId: string, name: string) =>
  write(server, { op: 'node.create', node: { id: nodeId, kind: 'room', parentId: HOME, name } });
const item = (server: Server, nodeId: string, parentId: string, name: string) =>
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
const replaced = (
  server: Server,
  rowId: string,
  consumableId: string,
  date: string,
  extra: object = {},
) =>
  write(server, {
    op: 'replacement.log',
    replacement: { id: rowId, consumableId, date, product: {}, doneBy: OLENA.userId, ...extra },
  });
const fitted = (brand: string, partNumber: string) => ({ product: { brand, partNumber } });
const cost = (amountMinor: number, currency = 'UAH') => ({ price: { amountMinor, currency } });

/** A home with two rooms, an item and nothing replaced yet. */
function bare(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  room(server, KITCHEN, 'Kitchen');
  room(server, HALLWAY, 'Hallway');
  item(server, FILTER, KITCHEN, 'Filter');
  return server;
}

// Read on 23.12.2026, in hryvnias. Rooms are made as Kitchen, Garage, Hallway, a second Kitchen and
// Bedroom, so the home's own order is Kitchen, Hallway, Bedroom; the garage and the second kitchen
// are deleted, and so are their items. The bedroom, and the spare cap in it, have no replacement.
//   2026  Battery in the hallway    14.11  Duracell AA-4          €35.00
//         Vacuum bag, deleted       28.10  Bagco P701             ₴250.40, still in the spending
//         Lamp, deleted             12.09  Lumen L-9              ₴777.00, taken out of the spending
//         Filter                    29.08  Aquafilter AF-200      ₴1,149.00
//         Battery in the kitchen    03.08  Energizer E-91, deleted, no price
//         Mat                       20.07  nothing named, no price
//         Filter                    10.02  Aquafilter AF-100      ₴1,000.00
//   2025  Filter                    05.12  Aquafilter AF-100      ₴900.00
//         Sponge, in the old kitchen 02.03 nothing named, no price
//   2024  Hose, in the garage       10.06  Gardena G-1, no price, the only one of an item
// So 2026 is ₴2,399.40 and €35.00, August 2026 is ₴1,149.00, and September 2026, July 2026 and 2024
// have no sum: the lamp's price does not count, and the others have none.
function world(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  room(server, KITCHEN, 'Kitchen');
  room(server, GARAGE, 'Garage');
  room(server, HALLWAY, 'Hallway');
  room(server, OLD_KITCHEN, 'Kitchen');
  room(server, BEDROOM, 'Bedroom');
  item(server, FILTER, KITCHEN, 'Filter');
  item(server, BATTERY_K, KITCHEN, 'Battery');
  item(server, BAG, KITCHEN, 'Vacuum bag');
  item(server, LAMP, KITCHEN, 'Lamp');
  item(server, BATTERY_H, HALLWAY, 'Battery');
  item(server, MAT, HALLWAY, 'Mat');
  item(server, SPONGE, OLD_KITCHEN, 'Sponge');
  item(server, HOSE, GARAGE, 'Hose');
  item(server, CAP, BEDROOM, 'Spare cap');
  replaced(server, id(40), BATTERY_H, '2026-11-14', {
    ...fitted('Duracell', 'AA-4'),
    ...cost(3500, 'EUR'),
  });
  replaced(server, ON_BAG, BAG, '2026-10-28', { ...fitted('Bagco', 'P701'), ...cost(25_040) });
  replaced(server, id(42), LAMP, '2026-09-12', { ...fitted('Lumen', 'L-9'), ...cost(77_700) });
  replaced(server, ON_FILTER_IN_AUGUST, FILTER, '2026-08-29', {
    ...fitted('Aquafilter', 'AF-200'),
    ...cost(114_900),
  });
  replaced(server, id(44), BATTERY_K, '2026-08-03', fitted('Energizer', 'E-91'));
  replaced(server, id(45), MAT, '2026-07-20');
  replaced(server, id(46), FILTER, '2026-02-10', {
    ...fitted('Aquafilter', 'AF-100'),
    ...cost(100_000),
  });
  replaced(server, id(47), FILTER, '2025-12-05', {
    ...fitted('Aquafilter', 'AF-100'),
    ...cost(90_000),
  });
  replaced(server, id(48), SPONGE, '2025-03-02');
  replaced(server, ON_HOSE, HOSE, '2024-06-10', fitted('Gardena', 'G-1'));
  write(server, { op: 'node.delete', nodeId: BATTERY_K });
  write(server, { op: 'node.delete', nodeId: BAG });
  write(server, { op: 'node.delete', nodeId: LAMP, removedFromSpending: true });
  write(server, { op: 'node.delete', nodeId: GARAGE });
  write(server, { op: 'node.delete', nodeId: OLD_KITCHEN });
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
/** A row that leaves, or a change that is refused, takes a moment. */
const LEAVES = { timeout: 3000 };
const FORM = 'Change the replacement';

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const connection = (is: 'online' | 'offline') =>
  act(() => void window.dispatchEvent(new Event(is)));
/** The person comes back to the page, so it reads again. */
const look = () => act(() => void window.dispatchEvent(new Event('visibilitychange')));
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
/** `Intl` parts its groups and signs with no-break spaces. */
const plain = (text: string) => text.replace(/\s+/g, ' ');
const sameAs = (wanted: string) => (found: string) => plain(found) === wanted;

/** The app at an address, as wide as the window is. */
async function load(address: string | string[], width = 1440, title = 'History') {
  view.width = width;
  const app = createApp(createMemoryHistory({ initialEntries: [address].flat() }));
  pages.push(app);
  render(<App {...app} />);
  // A form that opens with the screen makes the title inaccessible a moment later.
  await screen.findByRole('heading', { level: 1, name: title, hidden: true });
  return app;
}
/** The same, once the filters are there. */
async function open(address = '/history', width = 1440) {
  const app = await load(address, width);
  await screen.findByRole('button', { name: 'Filters' }, { timeout: 2000 });
  return app;
}

// What is on the page. A form over it makes the page inaccessible to a screen reader, so the page is
// asked for with `hidden`.
const main = () => screen.getByRole('main', { hidden: true });
const DAY = /\d{2}\.\d{2}\.\d{4}/;
const isRow = (element: Element) =>
  element.matches('li') &&
  element.querySelector('button') !== null &&
  DAY.test(element.textContent ?? '');
/** A row as its button is named: the item and the day. */
const keyOf = (row: Element) =>
  `${row.querySelector('button')!.textContent} ${DAY.exec(row.textContent!)![0]}`;
const rowItems = () => [...main().querySelectorAll('li')].filter(isRow);
const rowItem = (key: string) => rowItems().find((row) => keyOf(row) === key)!;
const rowButton = (key: string) => within(main()).getByRole('button', { name: key, hidden: true });
const filtersButton = () => screen.getByRole('button', { name: 'Filters' });
const pageTitle = () => screen.getByRole('heading', { level: 1, name: 'History', hidden: true });

interface Group {
  readonly name: string;
  /** The heading's line, which holds the sum. */
  readonly line: HTMLElement;
  readonly rows: readonly HTMLElement[];
}
function groupsOf() {
  const groups: { name: string; line: HTMLElement; rows: HTMLElement[] }[] = [];
  for (const element of main().querySelectorAll<HTMLElement>('h2, li')) {
    if (element.matches('h2'))
      groups.push({ name: element.textContent ?? '', line: element.parentElement!, rows: [] });
    else if (isRow(element)) groups.at(-1)?.rows.push(element);
  }
  return groups;
}
type Outline = [string, string[]][];
const outline = (): Outline => groupsOf().map(({ name, rows }) => [name, rows.map(keyOf)]);
const names = () => outline().flatMap(([, rows]) => rows);

/** The text of an element, with a space where two things stand apart. */
const spaced = (node: Node): string =>
  node.nodeType === Node.TEXT_NODE
    ? (node.textContent ?? '')
    : [...node.childNodes].map(spaced).join(' ');
const said = (node: Node) => spaced(node).replace(/\s+/g, ' ').trim();
/** What stands on the heading's line besides its name; empty when there is no sum. */
const sumOf = ({ name, line }: Group) => said(line).replace(name, '').trim();
const MONEY = /([₴€$])(\d[\d,]*)\.(\d{2})/g;
/** The amounts written in a text, in minor units, by their sign. */
function paidIn(text: string) {
  const paid: Record<string, number> = {};
  for (const [, sign, whole, cents] of text.matchAll(MONEY))
    paid[sign!] = (paid[sign!] ?? 0) + Number(whole!.replaceAll(',', '')) * 100 + Number(cents);
  return paid;
}
/** What the rows show as paid, the crossed-out prices left out. */
const shownPaid = (rows: readonly Element[]) =>
  paidIn(
    rows
      .map((row) => {
        const copy = row.cloneNode(true) as Element;
        copy.querySelectorAll('s').forEach((struck) => struck.remove());
        return copy.textContent ?? '';
      })
      .join(' '),
  );
/** What a card says on a line of its own: the element that holds the whole of it. */
function lineOf(container: Element, text: string) {
  const line = [...container.querySelectorAll('*')].find(
    (element) => plain(element.textContent ?? '').trim() === text,
  );
  if (!line) throw new Error(`No line "${text}" in "${plain(container.textContent ?? '')}".`);
  return line;
}

const tags = () =>
  screen
    .queryAllByRole('button', { name: /^Remove: /, hidden: true })
    .map((tag) => tag.textContent)
    .sort();
const searchOf = ({ router }: Page) => router.state.location.search;

const dialog = (name = 'Filters') => screen.getByRole('dialog', { name });
const field = (name: string) => within(screen.getByRole('dialog')).getByRole('combobox', { name });
async function openForm(name = 'Filters') {
  fireEvent.click(screen.getByRole('button', { name }));
  await screen.findByRole('dialog', { name });
}
async function closeForm(name = 'Filters', show = 'Show') {
  fireEvent.click(within(dialog(name)).getByRole('button', { name: show }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name })).toBeNull());
}

type User = ReturnType<typeof userEvent.setup>;
// Radix sets pointer-events: none on the body while a form is open, and the check, which looks up
// the tree, would refuse a click inside the form.
const person = () =>
  userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms), pointerEventsCheck: 0 });
/** The keys alone, as a person would: open the select, walk to the option, choose it. */
async function pick(user: User, select: HTMLElement, option: string) {
  act(() => select.focus());
  await user.keyboard('{Enter}');
  const list = await screen.findByRole('listbox');
  await waitFor(() => expect(list.contains(document.activeElement)).toBe(true));
  await user.keyboard('{Home}');
  for (let steps = 0; steps < 12; steps++) {
    if (document.activeElement === screen.getByRole('option', { name: option })) break;
    await user.keyboard('{ArrowDown}');
  }
  await user.keyboard('{Enter}');
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}
/** What a select offers, in its order; the list is closed again. */
async function optionsOf(user: User, select: HTMLElement) {
  act(() => select.focus());
  await user.keyboard('{Enter}');
  await screen.findByRole('listbox');
  const labels = screen.getAllByRole('option').map((option) => option.textContent ?? '');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  return labels;
}
async function regroup(user: User, to: string, now = /^By (year|month)$/) {
  const button = screen.getByRole('button', { name: now });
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
const scrolled = (top: number) => {
  vi.stubGlobal('scrollY', top);
  fireEvent.scroll(document);
};

// What is in a form.
const formOf = (name = FORM) => screen.findByRole('dialog', { name }, LEAVES);
const formGone = (name = FORM) =>
  waitFor(() => expect(screen.queryByRole('dialog', { name })).toBeNull());
const box = (form: HTMLElement, name: string) =>
  within(form).getByRole<HTMLInputElement>('textbox', { name });
/** What a person does to a field: empties it, then types. */
async function typeInto(user: User, input: HTMLElement, text: string) {
  await user.clear(input);
  if (text) await user.type(input, text);
}
const save = (user: User, form: HTMLElement) =>
  user.click(within(form).getByRole('button', { name: 'Save' }));
const erase = (user: User, form: HTMLElement) =>
  user.click(within(form).getByRole('button', { name: 'Delete' }));
const undoButton = () => screen.findByRole('button', { name: 'Undo' });
/** The form of the replacement that a row opens. */
async function openRow(key: string) {
  press(rowButton(key));
  return formOf();
}

/** What the server holds of a replacement. */
const stored = (replacementId: string) => server.state.replacements[replacementId]!;
/** The ops of one kind that reached the server, in their order. */
const sentOf = <Kind extends Op['op']>(kind: Kind) =>
  server.batches.flat().filter((op): op is Extract<Op, { op: Kind }> => op.op === kind);
/** The server answers every batch of changes with `error` for each, until it is told otherwise. */
const refuseChanges = (error: string) => {
  server.before = ({ path }) => {
    const batch = server.batches.at(-1);
    return path === '/mutations' && batch
      ? new Response(
          JSON.stringify({ results: batch.map(({ id: opId }) => ({ id: opId, error })) }),
        )
      : undefined;
  };
};
/** What a message stands on: the smallest thing around it that has the name of its item. */
function cardOf(message: HTMLElement, name: string) {
  let card: HTMLElement | null = message;
  while (card && within(card).queryAllByText(name).length === 0) card = card.parentElement;
  if (!card) throw new Error(`No card with "${name}" around "${message.textContent}".`);
  return card;
}

let pageClock: Clock = startClock('00000000000000E5');
/** A change made on this page that no screen of this tab makes: it is put in the page's own outbox. */
function change(page: Page, about: string, body: object) {
  const sent = send(pageClock, Date.now());
  pageClock = sent.clock;
  const op = OpSchema.parse({ id: crypto.randomUUID(), stamp: sent.stamp, ...body });
  act(() =>
    resumeHomes(page.queryClient, {
      [HOME]: { changes: [{ op, about }], isHeld: false },
    }),
  );
}

const BY_YEAR: Outline = [
  [
    '2026',
    [
      'Battery 14.11.2026',
      'Vacuum bag 28.10.2026',
      'Lamp 12.09.2026',
      'Filter 29.08.2026',
      'Battery 03.08.2026',
      'Mat 20.07.2026',
      'Filter 10.02.2026',
    ],
  ],
  ['2025', ['Filter 05.12.2025', 'Sponge 02.03.2025']],
  ['2024', ['Hose 10.06.2024']],
];
const EVERY_ROW = BY_YEAR.flatMap(([, rows]) => rows);
const KITCHEN_IN_2026 = [
  'Vacuum bag 28.10.2026',
  'Lamp 12.09.2026',
  'Filter 29.08.2026',
  'Battery 03.08.2026',
  'Filter 10.02.2026',
];
const BY_MONTH: Outline = [
  ['November 2026', ['Battery 14.11.2026']],
  ['October 2026', ['Vacuum bag 28.10.2026']],
  ['September 2026', ['Lamp 12.09.2026']],
  ['August 2026', ['Filter 29.08.2026', 'Battery 03.08.2026']],
  ['July 2026', ['Mat 20.07.2026']],
  ['February 2026', ['Filter 10.02.2026']],
  ['December 2025', ['Filter 05.12.2025']],
  ['March 2025', ['Sponge 02.03.2025']],
  ['June 2024', ['Hose 10.06.2024']],
];

describe('the list', () => {
  it.each([360, 768, 1440])(
    'has every replacement of the home, those of deleted items too, newest first by year, at %i',
    async (width) => {
      await open('/history', width);
      expect(outline()).toEqual(BY_YEAR);
      expect(screen.getByRole('button', { name: 'By year' })).toBeTruthy();
      expect(tags()).toEqual([]);
    },
  );

  it('writes a row as its item, the day, the product and the price, and names its button by the item and the day', async () => {
    await open();
    expect(rowItem('Filter 29.08.2026').textContent).toBe(
      'Filter29.08.2026Aquafilter AF-200₴1,149.00',
    );
    expect(rowItem('Battery 14.11.2026').textContent).toBe('Battery14.11.2026Duracell AA-4€35.00');
    expect(rowItem('Mat 20.07.2026').textContent).toBe('Mat20.07.2026');
    expect(
      screen.getAllByRole('button', { name: /^Battery \d\d\.\d\d\.2026$/, hidden: true }),
    ).toHaveLength(2);
  });

  it('marks the rows of deleted items, and crosses out a price that was taken out of the spending', async () => {
    await open();
    const living = rowItem('Filter 29.08.2026');
    expect(living.querySelector('.line-through')).toBeNull();
    expect(living.querySelector('s')).toBeNull();
    expect(living.textContent).not.toMatch(/item deleted|not in spending/);

    // Deleted, its price still in the spending.
    const bag = rowItem('Vacuum bag 28.10.2026');
    expect(within(bag).getByText('Vacuum bag').closest('.line-through')).not.toBeNull();
    expect(bag.textContent).toContain('Bagco P701 · item deleted');
    expect(bag.textContent).toContain('₴250.40');
    expect(bag.querySelector('s')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Vacuum bag 28.10.2026', hidden: true }),
    ).toBeTruthy();

    // Deleted, its price taken out: struck through, and said so to a reader that skips what is struck.
    const lamp = rowItem('Lamp 12.09.2026');
    expect(within(lamp).getByText('Lamp').closest('.line-through')).not.toBeNull();
    expect(lamp.textContent).toContain('Lumen L-9 · item deleted');
    expect(lamp.querySelector('s')!.textContent).toBe('₴777.00');
    const words = within(lamp).getByText('not in spending');
    expect(words.closest('s')).toBeNull();
    expect(words.closest('.sr-only')).not.toBeNull();

    // Deleted with its room, no product named: the words stand alone.
    expect(rowItem('Sponge 02.03.2025').textContent).toBe('Sponge02.03.2025item deleted');
  });

  it('has no name of a person in any row while the home has one member', async () => {
    await open();
    for (const row of rowItems()) {
      const text = row.textContent!;
      expect(text).not.toMatch(/olena/i);
      expect(text).not.toContain(OLENA.userId);
      // What follows the product is only that the item is deleted.
      expect(text.replace(' · item deleted', '')).not.toContain(' · ');
    }
  });
});

describe('the sum of a group', () => {
  it('is the exact sum of the rows in sight, each currency apart and the home’s first, and none for a year with no price', async () => {
    await open();
    const groups = groupsOf();
    expect(Object.fromEntries(groups.map((group) => [group.name, sumOf(group)]))).toEqual({
      '2026': '₴2,399.40 + €35.00',
      '2025': '₴900.00',
      '2024': '',
    });
    // The second currency has a line of its own, under the first.
    const [first] = groups;
    const [own, other] = [lineOf(first!.line, '₴2,399.40'), lineOf(first!.line, '+ €35.00')];
    expect(own.contains(other) || other.contains(own)).toBe(false);
    expect(follows(own, other)).toBe(true);
    // The heading says no more than the prices under it do.
    for (const group of groups) expect(paidIn(sumOf(group))).toEqual(shownPaid(group.rows));
  });

  it('is that of a month by month, and a month in which nothing has a price that counts has none', async () => {
    await open('/history?by=month');
    expect(outline()).toEqual(BY_MONTH);
    expect(Object.fromEntries(groupsOf().map((group) => [group.name, sumOf(group)]))).toEqual({
      'November 2026': '€35.00',
      'October 2026': '₴250.40',
      'September 2026': '',
      'August 2026': '₴1,149.00',
      'July 2026': '',
      'February 2026': '₴1,000.00',
      'December 2025': '₴900.00',
      'March 2025': '',
      'June 2024': '',
    });
    expect(screen.getByRole('button', { name: 'By month' })).toBeTruthy();
    for (const group of groupsOf()) expect(paidIn(sumOf(group))).toEqual(shownPaid(group.rows));
  });

  it('leaves out a price that was taken out of the spending, and crosses it out in its row', async () => {
    await open('/history?by=month');
    const lamp = groupsOf().find(({ name }) => name === 'September 2026')!;
    expect(lamp.rows.map(keyOf)).toEqual(['Lamp 12.09.2026']);
    expect(lamp.rows[0]!.querySelector('s')!.textContent).toBe('₴777.00');
    expect(sumOf(lamp)).toBe('');
    // Nor is it in the year, which would be ₴3,176.40 with it.
    await regroup(person(), 'By year');
    await waitFor(() => expect(sumOf(groupsOf()[0]!)).toBe('₴2,399.40 + €35.00'));
  });

  it.each([
    [`about=${FILTER}`, { '2026': '₴2,149.00', '2025': '₴900.00' }],
    [`year=2026&room=${KITCHEN}`, { '2026': '₴2,399.40' }],
    [`about=${HOSE}`, { '2024': '' }],
    [`room=${HALLWAY}`, { '2026': '€35.00' }],
  ])('follows the rows that are in sight, as with %s', async (search, sums) => {
    await open(`/history?${search}`);
    expect(Object.fromEntries(groupsOf().map((group) => [group.name, sumOf(group)]))).toEqual(sums);
  });
});

describe('the filters', () => {
  it.each([360, 768, 1440])(
    'are a form of three selects that begin at all, and Show closes it, at %i',
    async (width) => {
      await open('/history', width);
      await openForm();
      expect(['Year', 'Room', 'Item'].map((name) => field(name).textContent)).toEqual([
        'All years',
        'All rooms',
        'All items',
      ]);
      expect(within(dialog()).getAllByRole('combobox')).toHaveLength(3);
      await closeForm();
    },
  );

  it('offer the years newest first, the rooms in the home’s order and the deleted ones last, and the items by name; those with replacements alone', async () => {
    const user = person();
    await open();
    await openForm();
    expect(await optionsOf(user, field('Year'))).toEqual(['All years', '2026', '2025', '2024']);

    // The bedroom has no replacement, and the garage and the old kitchen were deleted.
    const rooms = await optionsOf(user, field('Room'));
    expect(rooms.slice(0, 3)).toEqual(['All rooms', 'Kitchen', 'Hallway']);
    expect(rooms.slice(3).sort()).toEqual(['Garage', 'Kitchen · deleted']);

    // The spare cap has none either; the two batteries are told apart, a deleted item's name that
    // nobody shares stays bare.
    const items = await optionsOf(user, field('Item'));
    expect(items.map((label) => label.split(' · ')[0])).toEqual([
      'All items',
      'Battery',
      'Battery',
      'Filter',
      'Hose',
      'Lamp',
      'Mat',
      'Sponge',
      'Vacuum bag',
    ]);
    expect(items.filter((label) => label.startsWith('Battery')).sort()).toEqual([
      'Battery · Hallway',
      'Battery · Kitchen · item deleted',
    ]);
    expect(items.filter((label) => !label.startsWith('Battery')).slice(1)).toEqual([
      'Filter',
      'Hose',
      'Lamp',
      'Mat',
      'Sponge',
      'Vacuum bag',
    ]);
  });

  it('tell the items that share a name apart by their rooms, and a room that shares one, in the select and in the tag', async () => {
    const user = person();
    const app = await open();
    await openForm();
    await pick(user, field('Item'), 'Battery · Kitchen · item deleted');
    await waitFor(() => expect(searchOf(app)).toEqual({ about: BATTERY_K }));
    expect(tags()).toEqual(['Battery · Kitchen · item deleted']);
    expect(names()).toEqual(['Battery 03.08.2026']);

    await pick(user, field('Item'), 'Battery · Hallway');
    await waitFor(() => expect(searchOf(app)).toEqual({ about: BATTERY_H }));
    expect(tags()).toEqual(['Battery · Hallway']);
    expect(names()).toEqual(['Battery 14.11.2026']);

    // A deleted item whose name nobody shares has it bare.
    await pick(user, field('Item'), 'Vacuum bag');
    await waitFor(() => expect(searchOf(app)).toEqual({ about: BAG }));
    expect(tags()).toEqual(['Vacuum bag']);

    // And so has a deleted room that has its own name, while one that shares it says it is deleted.
    await pick(user, field('Room'), 'Kitchen · deleted');
    await waitFor(() => expect(searchOf(app)).toEqual({ room: OLD_KITCHEN }));
    expect(tags()).toEqual(['Kitchen · deleted']);
    expect(names()).toEqual(['Sponge 02.03.2025']);
    await pick(user, field('Room'), 'Garage');
    await waitFor(() => expect(searchOf(app)).toEqual({ room: GARAGE }));
    expect(tags()).toEqual(['Garage']);
    expect(names()).toEqual(['Hose 10.06.2024']);
  });

  it('leave a chosen room its own items to choose from', async () => {
    const user = person();
    const app = await open();
    await openForm();
    await pick(user, field('Room'), 'Garage');
    await waitFor(() => expect(searchOf(app)).toEqual({ room: GARAGE }));
    expect(await optionsOf(user, field('Item'))).toEqual(['All items', 'Hose']);
    await pick(user, field('Room'), 'Kitchen · deleted');
    await waitFor(() => expect(searchOf(app)).toEqual({ room: OLD_KITCHEN }));
    expect(await optionsOf(user, field('Item'))).toEqual(['All items', 'Sponge']);
    // The other battery is out of sight, and this one is called what its tag calls it anywhere.
    await pick(user, field('Room'), 'Kitchen');
    await waitFor(() => expect(searchOf(app)).toEqual({ room: KITCHEN }));
    expect(await optionsOf(user, field('Item'))).toEqual([
      'All items',
      'Battery · Kitchen · item deleted',
      'Filter',
      'Lamp',
      'Vacuum bag',
    ]);
    await pick(user, field('Room'), 'All rooms');
    await waitFor(() => expect(searchOf(app)).toEqual({}));
    expect(await optionsOf(user, field('Item'))).toHaveLength(9);
  });

  it('take off an item that is not in the room that is chosen, and keep one that is', async () => {
    const user = person();
    const app = await open(`/history?about=${MAT}`);
    await openForm();
    await pick(user, field('Room'), 'Hallway');
    await waitFor(() => expect(searchOf(app)).toEqual({ room: HALLWAY, about: MAT }));
    expect(field('Item').textContent).toBe('Mat');
    expect(names()).toEqual(['Mat 20.07.2026']);

    await pick(user, field('Room'), 'Garage');
    await waitFor(() => expect(searchOf(app)).toEqual({ room: GARAGE }));
    expect(field('Item').textContent).toBe('All items');
    expect(tags()).toEqual(['Garage']);
    expect(names()).toEqual(['Hose 10.06.2024']);
  });

  it('are shown as a tag for each, and Remove takes one off and Clear all of them', async () => {
    const app = await open(`/history?year=2026&room=${KITCHEN}&about=${FILTER}`);
    expect(tags()).toEqual(['2026', 'Filter', 'Kitchen']);
    expect(screen.getByRole('button', { name: 'Remove: 2026' })).toBeTruthy();
    expect(names()).toEqual(['Filter 29.08.2026', 'Filter 10.02.2026']);

    fireEvent.click(screen.getByRole('button', { name: 'Remove: Filter' }));
    await waitFor(() => expect(searchOf(app)).toEqual({ year: 2026, room: KITCHEN }));
    expect(tags()).toEqual(['2026', 'Kitchen']);
    expect(names()).toEqual(KITCHEN_IN_2026);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(searchOf(app)).toEqual({}));
    expect(tags()).toEqual([]);
    expect(names()).toEqual(EVERY_ROW);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });
});

describe('the filters and the grouping in the address', () => {
  it('are written one choice at a time, and a default is left out', async () => {
    const user = person();
    const app = await open();
    await openForm();
    await pick(user, field('Year'), '2026');
    await waitFor(() => expect(searchOf(app)).toEqual({ year: 2026 }));
    expect(app.router.state.location.href).toBe('/history?year=2026');
    await pick(user, field('Room'), 'Kitchen');
    await waitFor(() => expect(searchOf(app)).toEqual({ year: 2026, room: KITCHEN }));
    await pick(user, field('Item'), 'Filter');
    await waitFor(() =>
      expect(searchOf(app)).toEqual({ year: 2026, room: KITCHEN, about: FILTER }),
    );
    await closeForm();

    await regroup(user, 'By month');
    await waitFor(() =>
      expect(searchOf(app)).toEqual({ year: 2026, room: KITCHEN, about: FILTER, by: 'month' }),
    );
    await regroup(user, 'By year', /^By month$/);
    await waitFor(() =>
      expect(searchOf(app)).toEqual({ year: 2026, room: KITCHEN, about: FILTER }),
    );

    await openForm();
    await pick(user, field('Item'), 'All items');
    await waitFor(() => expect(searchOf(app)).toEqual({ year: 2026, room: KITCHEN }));
    await pick(user, field('Room'), 'All rooms');
    await waitFor(() => expect(searchOf(app)).toEqual({ year: 2026 }));
    await pick(user, field('Year'), 'All years');
    await closeForm();
    await waitFor(() => expect(searchOf(app)).toEqual({}));
    expect(app.router.state.location.href).toBe('/history');
  });

  it('are gone through by Back, one choice at a time, and no choice scrolls the page', async () => {
    const user = person();
    const app = await open();
    scrollTo.mockClear();
    const entries = app.router.history.length;
    // Each is pressed where the page is scrolled to, and the router has to leave it there.
    const choose = async (make: () => Promise<void>, search: object, top: number) => {
      scrolled(top);
      await make();
      await waitFor(() => expect(searchOf(app)).toEqual(search));
      await pass(50);
      expect(scrollTo).not.toHaveBeenCalled();
    };
    await openForm();
    await choose(() => pick(user, field('Year'), '2026'), { year: 2026 }, 300);
    await choose(() => pick(user, field('Room'), 'Kitchen'), { year: 2026, room: KITCHEN }, 600);
    await choose(
      () => pick(user, field('Item'), 'Filter'),
      { year: 2026, room: KITCHEN, about: FILTER },
      900,
    );
    await closeForm();
    await choose(
      () => regroup(user, 'By month'),
      { year: 2026, room: KITCHEN, about: FILTER, by: 'month' },
      1200,
    );
    expect(app.router.history.length).toBe(entries + 4);
    expect(outline()).toEqual([
      ['August 2026', ['Filter 29.08.2026']],
      ['February 2026', ['Filter 10.02.2026']],
    ]);

    const back = async (search: object, rows: Outline) => {
      act(() => app.router.history.back());
      await waitFor(() => expect(searchOf(app)).toEqual(search));
      await waitFor(() => expect(outline()).toEqual(rows));
    };
    await back({ year: 2026, room: KITCHEN, about: FILTER }, [
      ['2026', ['Filter 29.08.2026', 'Filter 10.02.2026']],
    ]);
    await back({ year: 2026, room: KITCHEN }, [['2026', KITCHEN_IN_2026]]);
    await back({ year: 2026 }, [BY_YEAR[0]!]);
    expect(tags()).toEqual(['2026']);
    await back({}, BY_YEAR);
    expect(tags()).toEqual([]);
  });

  it('count an item or a room that never was as no filter, and give it no tag', async () => {
    await open('/history?room=nobody&about=nobody');
    expect(outline()).toEqual(BY_YEAR);
    expect(tags()).toEqual([]);
  });

  it.each([
    ['a year with no replacement', '?year=2023', '2023'],
    ['a room with none', `?room=${BEDROOM}`, 'Bedroom'],
    ['an item with none', `?about=${CAP}`, 'Spare cap'],
  ])(
    'keep %s as a tag over an empty card, and "Clear the filters" takes it off and gives focus to the title',
    async (_, search, tag) => {
      const app = await open(`/history${search}`);
      expect(tags()).toEqual([tag]);
      expect(screen.getByRole('button', { name: `Remove: ${tag}` })).toBeTruthy();
      expect(screen.getByRole('heading', { level: 2, name: 'No such replacements' })).toBeTruthy();
      expect(screen.getByText('Remove a filter to see more.')).toBeTruthy();
      expect(screen.queryByText('Your replacements will be here')).toBeNull();
      expect(names()).toEqual([]);

      fireEvent.click(screen.getByRole('button', { name: 'Clear the filters' }));
      await waitFor(() => expect(searchOf(app)).toEqual({}));
      await waitFor(() => expect(names()).toEqual(EVERY_ROW));
      expect(document.activeElement).toBe(pageTitle());
      expect(tags()).toEqual([]);
    },
  );

  it('keeps a year that nobody replaced in as a choice, after the others', async () => {
    const user = person();
    await open('/history?year=2023');
    await openForm();
    expect(field('Year').textContent).toBe('2023');
    expect(await optionsOf(user, field('Year'))).toEqual([
      'All years',
      '2026',
      '2025',
      '2024',
      '2023',
    ]);
  });
});

describe('nothing replaced yet', () => {
  it.each([
    ['at /history', '/history'],
    ['whatever the address says', `/history?year=2026&room=${KITCHEN}&about=${FILTER}&by=month`],
  ])('says so, with no filters, and leads to Supplies, %s', async (_, address) => {
    serve(bare());
    const app = await load(address);
    await screen.findByRole('heading', { level: 2, name: 'Your replacements will be here' });
    expect(screen.getByText('Press Replaced on an item, and it will show here.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^By (year|month)$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove: / })).toBeNull();
    expect(names()).toEqual([]);

    // A link, not a button that goes: it can be opened in a new tab.
    const link = screen.getByRole('link', { name: 'Go to Supplies' });
    expect(link.getAttribute('href')).toBe('/supplies');
    fireEvent.click(link);
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/supplies'));
  });
});

describe('what is read', () => {
  it('shows no filters while it loads, and says "Loading" after a second', async () => {
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'silent' : undefined);
    await load('/history');
    expect(screen.queryByText('Loading')).toBeNull();
    await pass(1500);
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^By (year|month)$/ })).toBeNull();
    expect(names()).toEqual([]);
  });

  it.each(['nodes', 'replacements'])(
    'says "Not loaded." and offers to try again when the %s did not come, and shows nothing else',
    async (part) => {
      server.before = ({ path }) => (path.endsWith(`/${part}`) ? 'down' : undefined);
      await load('/history');
      await pass(SILENCE);
      await screen.findByText('Not loaded.');
      expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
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
    expect(follows(line, filtersButton())).toBe(true);
    expect(names()).toEqual(EVERY_ROW);
  });

  it('says that the person has no access to the home, and nothing else', async () => {
    server.before = ({ path }) =>
      path.endsWith('/nodes')
        ? new Response('{"error":"api.notAMember"}', { status: 403 })
        : undefined;
    await load('/history');
    await screen.findByText('You no longer have access to this home.');
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
    expect(names()).toEqual([]);
  });

  it('says there is no connection over the filters, with the rows kept', async () => {
    await open();
    connection('offline');
    const line = await screen.findByText('No connection.');
    expect(follows(line, filtersButton())).toBe(true);
    expect(names()).toEqual(EVERY_ROW);
  });

  it('says there is no connection alone when nothing has arrived', async () => {
    act(() => onlineManager.setOnline(false));
    await load('/history');
    await screen.findByText('No connection.');
    await pass(1500);
    expect(screen.queryByText('Loading')).toBeNull();
    expect(screen.queryByText(/Not loaded/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
  });

  it('leaves out a replacement whose item is not among the nodes read yet, and shows it once they are', async () => {
    // The nodes come as they were before the item was made, the replacements as they are.
    const older = server.state.nodes;
    item(server, FRESH, KITCHEN, 'Fresh');
    replaced(server, id(60), FRESH, '2026-12-01', cost(1000));
    server.before = ({ path }) =>
      path.endsWith('/nodes') ? new Response(JSON.stringify({ nodes: older })) : undefined;
    await open();
    expect(outline()).toEqual(BY_YEAR);
    expect(sumOf(groupsOf()[0]!)).toBe('₴2,399.40 + €35.00');

    server.before = () => undefined;
    look();
    await waitFor(() => expect(names()[0]).toBe('Fresh 01.12.2026'), LEAVES);
    expect(sumOf(groupsOf()[0]!)).toBe('₴2,409.40 + €35.00');
  });
});

describe('a row that is pressed', () => {
  it.each([360, 768, 1440])(
    'opens the form of its replacement, with the item over the title as a link to Supplies, at %i',
    async (width) => {
      await open('/history', width);
      const form = await openRow('Filter 29.08.2026');
      const link = within(form).getByRole('link', { name: 'Filter' });
      expect(link.getAttribute('href')).toBe(`/supplies?item=${FILTER}`);
      // Over the title, not under it.
      expect(follows(link, within(form).getByRole('heading', { name: FORM }))).toBe(true);
      expect(box(form, 'Date').value).toBe('29.08.2026');
      expect(box(form, 'Price, ₴').value).toBe('1149.00');
    },
  );

  it('opens that of a deleted item with its name as text, and Save changes it', async () => {
    const user = person();
    await open();
    const form = await openRow('Vacuum bag 28.10.2026');
    expect(within(form).queryByRole('link')).toBeNull();
    expect(plain(form.textContent!)).toContain('Vacuum bag · item deleted');

    await user.type(box(form, 'Note'), 'Soft');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.edit')[0]).toMatchObject({
      replacementId: ON_BAG,
      fields: { note: 'Soft' },
    });
    expect(stored(ON_BAG).value.note).toBe('Soft');
    expect(rowItem('Vacuum bag 28.10.2026').textContent).toContain('Soft');
    await waitFor(() => expect(document.activeElement).toBe(rowButton('Vacuum bag 28.10.2026')));
  });

  it('is deleted from its form for a deleted item too, says so with Undo, and Undo brings the row, its focus and the sum back', async () => {
    const user = person();
    await open();
    const sum = () => sumOf(groupsOf()[0]!);
    expect(sum()).toBe('₴2,399.40 + €35.00');
    await erase(user, await openRow('Vacuum bag 28.10.2026'));
    await formGone();

    expect(await screen.findByText('Replacement of 28.10.2026 deleted')).toBeTruthy();
    expect(names()).not.toContain('Vacuum bag 28.10.2026');
    expect(sum()).toBe('₴2,149.00 + €35.00');
    await waitFor(() => expect(stored(ON_BAG).deleted).toBe(true), LEAVES);

    press(await undoButton());
    await waitFor(() => expect(document.activeElement).toBe(rowButton('Vacuum bag 28.10.2026')));
    expect(names()).toEqual(EVERY_ROW);
    expect(sum()).toBe('₴2,399.40 + €35.00');
    await waitFor(() => expect(stored(ON_BAG).deleted).toBe(false), LEAVES);
  });

  it.each([
    ['across a group, the next row in sight', '/history', 'Filter 10.02.2026', 'Filter 05.12.2025'],
    ['the one before when it was the last', '/history', 'Hose 10.06.2024', 'Sponge 02.03.2025'],
    [
      'the next one in a narrowed list',
      `/history?year=2026&room=${KITCHEN}`,
      'Lamp 12.09.2026',
      'Filter 29.08.2026',
    ],
  ])('gives focus, once a row is deleted, to %s', async (_, address, deleted, successor) => {
    const user = person();
    await open(address);
    await erase(user, await openRow(deleted));
    await formGone();
    await waitFor(() => expect(document.activeElement).toBe(rowButton(successor)), LEAVES);
  });

  it('gives focus to the title when no row is left', async () => {
    const user = person();
    await open(`/history?about=${HOSE}`);
    await erase(user, await openRow('Hose 10.06.2024'));
    await formGone();
    await waitFor(() => expect(document.activeElement).toBe(pageTitle()), LEAVES);
    expect(screen.getByRole('heading', { level: 2, name: 'No such replacements' })).toBeTruthy();
  });

  it('gives focus to the next row when a new date takes the row out of the filter, and keeps it on a row that only moved', async () => {
    const user = person();
    await open('/history?year=2026');
    let form = await openRow('Filter 29.08.2026');
    await typeInto(user, box(form, 'Date'), '01.06.2025');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(names()).not.toContain('Filter 29.08.2026'));
    expect(names()).toEqual([
      'Battery 14.11.2026',
      'Vacuum bag 28.10.2026',
      'Lamp 12.09.2026',
      'Battery 03.08.2026',
      'Mat 20.07.2026',
      'Filter 10.02.2026',
    ]);
    await waitFor(
      () => expect(document.activeElement).toBe(rowButton('Battery 03.08.2026')),
      LEAVES,
    );

    form = await openRow('Mat 20.07.2026');
    await typeInto(user, box(form, 'Date'), '30.11.2026');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(names()[0]).toBe('Mat 30.11.2026'));
    await waitFor(() => expect(document.activeElement).toBe(rowButton('Mat 30.11.2026')), LEAVES);
  });
});

describe('a change of a replacement that waits or was refused', () => {
  it.each([
    [
      'an edit of a deleted item’s replacement',
      'Vacuum bag 28.10.2026',
      'Vacuum bag',
      async (user: User, form: HTMLElement) => {
        await user.type(box(form, 'Note'), 'Soft');
        await save(user, form);
      },
    ],
    [
      'the delete of the only replacement of a deleted item',
      'Hose 10.06.2024',
      'Hose',
      (user: User, form: HTMLElement) => erase(user, form),
    ],
  ])(
    'says %s, while it waits for a connection, on a card under the name of the item over the filters',
    async (_, key, name, make) => {
      const user = person();
      await open();
      connection('offline');
      await screen.findByText('No connection.');
      await make(user, await openRow(key));
      await formGone();

      const waiting = await screen.findByText('Waiting for a connection');
      const card = cardOf(waiting, name);
      expect(within(card).queryByRole('button', { name: 'Filters', hidden: true })).toBeNull();
      expect(follows(card, filtersButton())).toBe(true);
      expect(screen.getAllByText('Waiting for a connection')).toHaveLength(1);
    },
  );

  it.each([
    [
      'an edit',
      'op.unstorableText',
      'The change was undone.',
      async (user: User, form: HTMLElement) => {
        await user.type(box(form, 'Note'), 'Soft');
        await save(user, form);
      },
    ],
    [
      'a delete',
      'api.notAMember',
      'Not deleted.',
      (user: User, form: HTMLElement) => erase(user, form),
    ],
  ])(
    'says in its words that %s of a deleted item’s only replacement was refused, over the filters',
    async (_, error, words, make) => {
      const user = person();
      await open();
      refuseChanges(error);
      await make(user, await openRow('Hose 10.06.2024'));
      await formGone();

      const lead = await screen.findByText(words, {}, LEAVES);
      const card = cardOf(lead, 'Hose');
      expect(within(card).queryByRole('button', { name: 'Filters', hidden: true })).toBeNull();
      expect(follows(card, filtersButton())).toBe(true);
      // The replacement is back, whatever the change was.
      expect(names()).toContain('Hose 10.06.2024');
    },
  );

  it.each([
    ['waits for a connection', 'Waiting for a connection'],
    ['gets no answer', 'Not saved.'],
  ])(
    'says of an edit that it %s, though a Replaced of the same item did so before it',
    async (_, words) => {
      const user = person();
      const app = await open();
      const isOffline = words.startsWith('Waiting');
      if (isOffline) connection('offline');
      else server.before = ({ path }) => (path === '/mutations' ? 'down' : undefined);
      change(app, MAT, {
        op: 'replacement.log',
        replacement: { id: id(62), consumableId: MAT, date: '2026-12-20', product: {} },
      });
      const form = await openRow('Mat 20.12.2026');
      expect(screen.queryByText(words)).toBeNull();
      await user.type(box(form, 'Note'), 'Soft');
      await save(user, form);
      await formGone();
      if (!isOffline) await pass(SILENCE);

      const card = cardOf(await screen.findByText(words, {}, LEAVES), 'Mat');
      expect(follows(card, filtersButton())).toBe(true);
    },
  );

  it('gives the form back, as it was typed and with the item over its title, when its step is Edit', async () => {
    const user = person();
    await open();
    refuseChanges('op.unstorableText');
    const form = await openRow('Vacuum bag 28.10.2026');
    await user.type(box(form, 'Note'), 'Soft');
    await save(user, form);
    await formGone();
    const lead = await screen.findByText('The change was undone.', {}, LEAVES);
    expect(cardOf(lead, 'Vacuum bag')).toBeTruthy();

    server.before = () => undefined;
    press(screen.getByRole('button', { name: 'Edit' }));
    const again = await formOf();
    expect(box(again, 'Note').value).toBe('Soft');
    expect(within(again).queryByRole('link')).toBeNull();
    expect(plain(again.textContent!)).toContain('Vacuum bag · item deleted');

    await save(user, again);
    await formGone();
    await waitFor(() => expect(stored(ON_BAG).value.note).toBe('Soft'), LEAVES);
  });

  it.each([
    [
      'a change of the item itself',
      MAT,
      { op: 'node.update', nodeId: MAT, fields: { name: 'Rug' } },
      'node.update',
    ],
    [
      'a Replaced that was refused',
      MAT,
      {
        op: 'replacement.log',
        replacement: { id: id(61), consumableId: MAT, date: '2026-12-22', product: {} },
      },
      'replacement.log',
    ],
  ])('says nothing here of %s', async (_, about, body, kind) => {
    const app = await open();
    refuseChanges('op.invalidEntity');
    change(app, about, body);
    await waitFor(() => expect(sentOf(kind as Op['op']).length).toBeGreaterThan(0), LEAVES);
    await pass(500);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/was undone|Not saved|Waiting for a connection/)).toBeNull();
  });
});

describe('from Home', () => {
  it('opens the tab at this year, with the sum that Home has, rounded to whole units', async () => {
    const app = await load('/home', 1440, 'Home');
    const { state } = server;
    const total = spent(state, homeHistory(state, { year: 2026 }));
    // The bag that was deleted is in it, the lamp that was taken out of the spending and the filter of
    // last year are not.
    expect(total).toEqual([
      { amountMinor: 239_940, currency: 'UAH' },
      { amountMinor: 3500, currency: 'EUR' },
    ]);
    const signs: Record<string, string> = { UAH: '₴', EUR: '€' };
    const writtenAs = (minor: (amountMinor: number) => string) =>
      total
        .map(({ amountMinor, currency }) => `${signs[currency]}${minor(amountMinor)}`)
        .join(' + ');
    const exact = writtenAs((minor) =>
      (minor / 100).toLocaleString('en', { minimumFractionDigits: 2 }),
    );
    const whole = writtenAs((minor) => Math.round(minor / 100).toLocaleString('en'));

    const link = await within(main()).findByRole(
      'link',
      { name: sameAs(`Spent in 2026, ${whole}`), hidden: true },
      { timeout: 2000 },
    );
    fireEvent.click(link);
    await screen.findByRole('heading', { level: 1, name: 'History', hidden: true });
    await waitFor(() => expect(groupsOf().map(({ name }) => name)).toEqual(['2026']));
    expect(app.router.state.location.href).toBe('/history?year=2026');
    expect(sumOf(groupsOf()[0]!)).toBe(exact);
    expect(names()).toEqual(BY_YEAR[0]![1]);
    expect(tags()).toEqual(['2026']);
  });
});

describe('in Ukrainian', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  });
  async function openUk(address = '/history') {
    const app = await load(address, 1440, 'Історія');
    await screen.findByRole('button', { name: 'Фільтри' }, { timeout: 2000 });
    return app;
  }

  it('has the controls, the groups, the marks of a row and the sums in its words', async () => {
    const user = person();
    await openUk();
    expect(screen.getByRole('button', { name: 'За роками' })).toBeTruthy();
    expect(groupsOf().map(sumOf)).toEqual(['2 399,40 ₴ + 35,00 €', '900,00 ₴', '']);
    expect(rowItem('Lamp 12.09.2026').textContent).toContain('річ видалено');
    expect(rowItem('Lamp 12.09.2026').textContent).toContain('не у витратах');
    expect(plain(rowItem('Lamp 12.09.2026').querySelector('s')!.textContent!)).toBe('777,00 ₴');

    await openForm('Фільтри');
    expect(['Рік', 'Кімната', 'Річ'].map((name) => field(name).textContent)).toEqual([
      'Усі роки',
      'Усі кімнати',
      'Усі речі',
    ]);
    await closeForm('Фільтри', 'Показати');

    await regroup(user, 'За місяцями', /^За (роками|місяцями)$/);
    expect(groupsOf().map(({ name }) => name)).toEqual([
      'Листопад 2026',
      'Жовтень 2026',
      'Вересень 2026',
      'Серпень 2026',
      'Липень 2026',
      'Лютий 2026',
      'Грудень 2025',
      'Березень 2025',
      'Червень 2024',
    ]);
    expect(sumOf(groupsOf()[3]!)).toBe('1 149,00 ₴');
  });

  it('orders the items by the alphabet, Ґ before Ж', async () => {
    const user = person();
    const home = bare();
    for (const [n, name] of [
      [70, 'Жир'],
      [71, 'Ґрати'],
      [72, 'Банка'],
    ] as const) {
      item(home, id(n), KITCHEN, name);
      replaced(home, id(n + 10), id(n), '2026-05-01');
    }
    serve(home);
    await openUk();
    await openForm('Фільтри');
    expect(await optionsOf(user, field('Річ'))).toEqual(['Усі речі', 'Банка', 'Ґрати', 'Жир']);
  });

  it.each([
    ['2023', '?year=2023'],
    ['Bedroom', `?room=${BEDROOM}`],
  ])(
    'says nothing was found under %s in its words, and Скинути фільтри takes the filter off',
    async (tag, search) => {
      const app = await openUk(`/history${search}`);
      expect(screen.getByRole('button', { name: `Прибрати: ${tag}` })).toBeTruthy();
      expect(screen.getByRole('heading', { level: 2, name: 'Таких замін немає' })).toBeTruthy();
      expect(screen.getByText('Приберіть один із фільтрів, щоб побачити більше.')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Скинути фільтри' }));
      await waitFor(() => expect(searchOf(app)).toEqual({}));
    },
  );

  it('says nothing is replaced yet in its words, with a link to Запаси', async () => {
    serve(bare());
    await load('/history', 1440, 'Історія');
    await screen.findByRole('heading', { level: 2, name: 'Тут буде історія замін' });
    expect(
      screen.getByText("Натисніть «Замінено» на картці речі, і заміна з'явиться тут."),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Фільтри' })).toBeNull();
    expect(screen.getByRole('link', { name: 'До запасів' }).getAttribute('href')).toBe('/supplies');
  });
});
