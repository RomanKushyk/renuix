// @vitest-environment jsdom
import { OpSchema, send, startClock, type Clock, type Op } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, OLENA, T, fakeServer } from '../home/fake-server';
import { forgetHomes, resumeHomes } from '../home/use-home';

// A test walks several controls by the keys, and a refused change is waited for up to 3 s.
vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KITCHEN = id(10);
const SHELF = id(11);
const HALLWAY = id(12);
const FILTER = id(20);
const SALT = id(21);
const TOWEL = id(22);
const BATTERY = id(23);
const CARTRIDGE = id(24);
const BAG = id(25);
const BRUSH = id(26);
const BULB = id(27);
const HARD = id(30);
const HEAVY = id(31);
const GHOST = id(99);

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * 86_400_000).toISOString().slice(0, 10);
/** An ISO date as dd.MM.yyyy. */
const written = (iso: string) => iso.split('-').reverse().join('.');

// The kitchen holds a shelf, and the hallway holds items only. Every "ago" is counted in days from
// the fake clock.
//   Kitchen > Shelf > Filter     180 days, replaced 200 ago: overdue 111%, 2 spares, a shop, what to
//                                fit is not what it was made with
//   Kitchen > Shelf > Cartridge  180 days, two coefficients of its own make it 100.8, replaced 50 ago
//   Kitchen > Salt               100 days, replaced 90 ago: due soon 90%, no spare
//   Kitchen > Towel              100 days, replaced 10 ago: OK 10%, nothing else known
//   Hallway > Battery            no data
//   Hallway > Bag                365 days, twelve replacements
//   Hallway > Brush              365 days, three replacements
//   Hallway > Bulb               365 days, replaced today
const BAG_ROWS: object[] = [
  {
    product: { brand: 'Bagco', partNumber: 'P701' },
    price: { amountMinor: 18900, currency: 'UAH' },
  },
  // The name stays out of the row while there is a part number.
  { product: { brand: 'Bagco', productName: 'Strong', partNumber: 'P702' } },
  { product: { brand: 'Bagco', productName: 'Soft' } },
  { product: {} },
  ...[5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({
    product: { brand: 'Bagco', partNumber: `P7${String(n).padStart(2, '0')}` },
  })),
];

function world(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  const make = (kind: string, nodeId: string, parentId: string, name: string) =>
    write(server, { op: 'node.create', node: { id: nodeId, kind, parentId, name } });
  const item = (nodeId: string, parentId: string, name: string, days: number, extra: object = {}) =>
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
  const replaced = (consumableId: string, daysAgo: number, extra: object = {}) =>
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

  make('room', KITCHEN, HOME, 'Kitchen');
  make('place', SHELF, KITCHEN, 'Shelf');
  make('room', HALLWAY, HOME, 'Hallway');
  for (const [coefficientId, name, factor] of [
    [HARD, 'Hard water', 0.7],
    [HEAVY, 'Heavy use', 0.8],
  ] as const)
    write(server, {
      op: 'coefficient.create',
      coefficient: { id: coefficientId, name, factor, scope: 'item' },
    });

  item(FILTER, SHELF, 'Filter', 180, {
    brand: 'Aquafilter',
    partNumber: 'AF-100',
    spareStock: 2,
    buyLink: 'https://www.aquafilter.example/shop/af-100',
  });
  replaced(FILTER, 200, { product: { brand: 'Aquafilter', partNumber: 'AF-200' } });
  item(CARTRIDGE, SHELF, 'Cartridge', 180, { coefficientIds: [HARD, HEAVY] });
  replaced(CARTRIDGE, 50);
  item(SALT, KITCHEN, 'Salt', 100, { spareStock: 0 });
  replaced(SALT, 90);
  item(TOWEL, KITCHEN, 'Towel', 100);
  replaced(TOWEL, 10);
  item(BATTERY, HALLWAY, 'Battery', 90, { spareStock: 3 });
  item(BAG, HALLWAY, 'Bag', 365);
  BAG_ROWS.forEach((row, i) => replaced(BAG, 10 * (i + 1), row));
  item(BRUSH, HALLWAY, 'Brush', 365);
  [5, 15, 25].forEach((days, i) =>
    replaced(BRUSH, days, { product: { brand: 'Brushco', partNumber: `P80${i + 1}` } }),
  );
  item(BULB, HALLWAY, 'Bulb', 365);
  replaced(BULB, 0, { product: { brand: 'Lumen', partNumber: 'L-9' } });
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
/** What waits for the server to answer, or a message to go. */
const LEAVES = { timeout: 3000 };
const QUESTION = 'When was this part last replaced? Its wear is counted from that date.';

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const connection = (is: 'online' | 'offline') =>
  act(() => void window.dispatchEvent(new Event(is)));
/** The person comes back to the page, so it reads again. */
const look = () => act(() => void window.dispatchEvent(new Event('visibilitychange')));

type User = ReturnType<typeof userEvent.setup>;
const person = (): User => userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
const press = (target: HTMLElement) => {
  act(() => target.focus());
  fireEvent.click(target);
};
const searchOf = ({ router }: Page) => router.state.location.search;
const scrolled = (top: number) => {
  vi.stubGlobal('scrollY', top);
  fireEvent.scroll(document);
};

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
async function open(address: string, width = 1440) {
  const app = await load(address, width);
  await screen.findByRole('button', { name: 'Filters' }, { timeout: 2000 });
  return app;
}

const shapeOf = () => (view.width >= 1200 ? 'region' : 'dialog');
const cardOf = (name: string) => screen.findByRole(shapeOf(), { name }, { timeout: 2000 });
const cardGone = (name: string) =>
  waitFor(() => expect(screen.queryByRole(shapeOf(), { name })).toBeNull());
/** The app at an address that has an item open, and the card once it is there. */
async function openCard(name: string, address: string, width = 1440, title = 'Supplies') {
  const app = await load(address, width, title);
  return { app, card: await cardOf(name) };
}
const itemAt = (itemId: string) => `/supplies?item=${itemId}`;
/** A row of a list, which a card over the page leaves out of reach of a screen reader. */
const rowLink = (name: string) =>
  screen.findByRole('link', { name, hidden: true }, { timeout: 2000 });
const main = () => screen.getByRole('main', { hidden: true });
const linkOf = (name: string) => within(main()).getByRole('link', { name, hidden: true });

// What is in a card.
const words = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
/** The facts by their labels, in their order. */
function facts(card: HTMLElement) {
  const labels = within(card).queryAllByRole('term');
  const values = within(card).queryAllByRole('definition');
  return Object.fromEntries(
    labels.map((label, i) => [words(label.textContent), words(values[i]?.textContent)]),
  );
}
/** The replacements in the card, newest first. The levels of the path are a list too. */
const rowsOf = (card: HTMLElement) =>
  within(card)
    .queryAllByRole('listitem')
    .filter((row) => !row.closest('nav'));
const replacedButton = (card: HTMLElement) =>
  within(card).getByRole('button', { name: 'Replaced' });
const percentOf = (card: HTMLElement) => within(card).getByText(/^\d+%$/).textContent;
const barOf = (card: HTMLElement) =>
  within(card).getByRole('meter', { name: 'Wear' }).getAttribute('aria-valuenow');
/** Everything a press of Replaced changes. */
const looks = (card: HTMLElement) => ({
  percent: percentOf(card),
  bar: barOf(card),
  due: facts(card).Due,
  spares: facts(card).Spares,
  rows: rowsOf(card).length,
});

// The undo message stands in the page, or in the sheet that is open over it.
const undoButton = () => screen.findByRole('button', { name: 'Undo' });
/** Whether a message is gone. jsdom plays no animation, so the end of one is told, by the name
 *  React listens for where there is no AnimationEvent. */
function isGone(text: string) {
  const found = screen.queryByText(text);
  const bar = found?.closest('[data-state]');
  if (!found || !bar) return true;
  if (bar.getAttribute('data-state') === 'open') return false;
  fireEvent(bar, new Event('webkitAnimationEnd', { bubbles: true }));
  return screen.queryByText(text) === null;
}

/** What the server holds of the replacements, those that were not undone. */
const logged = () =>
  Object.values(server.state.replacements)
    .filter(({ deleted }) => !deleted)
    .map(({ value }) => value);
const loggedOn = (consumableId: string) =>
  logged().filter((replacement) => replacement.consumableId === consumableId);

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
/** The server holds back what it answers a read of `part`, until the gate is opened. */
function holdReads(part: string) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.late = async ({ path }) => {
    if (path.endsWith(`/${part}`)) await gate;
  };
  return release;
}

let pageClock: Clock = startClock('00000000000000E5');
/** A replacement made on this page, which a card does not make here: it is put in the page's own
 *  outbox. */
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

describe('the card', () => {
  it.each([
    [360, 'dialog'],
    [768, 'dialog'],
    [1199, 'dialog'],
    [1200, 'region'],
    [1440, 'region'],
  ] as const)('is a %i wide %s named by the item, with its wear in it', async (width, role) => {
    const { card } = await openCard('Filter', itemAt(FILTER), width);
    // The other shape is not drawn beside it.
    const other = role === 'region' ? 'dialog' : 'region';
    expect(screen.queryByRole(other, { name: 'Filter' })).toBeNull();
    expect(within(card).getByRole('heading', { level: 2, name: 'Filter' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(percentOf(card)).toBe('111%');
    expect(barOf(card)).toBe('100');
    expect(within(card).getByRole('button', { name: 'Replaced' })).toBeTruthy();
  });

  it.each([
    ['overdue', 'Filter', FILTER, '111%', 'Overdue by 20 days', '100', '03.12.2026'],
    ['due soon', 'Salt', SALT, '90%', 'Due soon', '90', '02.01.2027'],
    ['OK', 'Towel', TOWEL, '10%', 'OK', '10', '23.03.2027'],
  ])(
    'shows the percentage, the status, the bar and the due date of an item that is %s',
    async (_, name, itemId, percent, status, bar, due) => {
      const { card } = await openCard(name, itemAt(itemId));
      expect(percentOf(card)).toBe(percent);
      expect(within(card).getByText(status)).toBeTruthy();
      expect(barOf(card)).toBe(bar);
      expect(facts(card).Due).toBe(due);
    },
  );

  it('lists what is known in its order, with what to fit as Replaced will log it', async () => {
    const { card } = await openCard('Filter', itemAt(FILTER));
    expect(Object.keys(facts(card))).toEqual([
      'Due',
      'What to fit',
      'Spares',
      'Where to buy',
      'Interval',
    ]);
    const known = facts(card);
    // The newest replacement's product, not the one the item was made with.
    expect(known['What to fit']).toMatch(/Aquafilter\s*AF-200/);
    expect(known['What to fit']).not.toContain('AF-100');
    expect(known.Spares).toBe('2');
    expect(known.Interval).toBe('180 days');
  });

  it('leaves out a fact that was not entered, and spares that are not tracked', async () => {
    const { card } = await openCard('Towel', itemAt(TOWEL));
    expect(Object.keys(facts(card))).toEqual(['Due', 'Interval']);
  });

  it('says None for a spare that is not there, and keeps the rows around it', async () => {
    const { card } = await openCard('Salt', itemAt(SALT));
    expect(Object.keys(facts(card))).toEqual(['Due', 'Spares', 'Interval']);
    expect(facts(card).Spares).toBe('None');
  });

  it('leads to the shop by its address without www., in a new tab that the link says it opens', async () => {
    const { card } = await openCard('Filter', itemAt(FILTER));
    const shop = within(card).getByRole('link', {
      name: /^aquafilter\.example\s*opens in a new tab$/,
    });
    expect(shop.getAttribute('href')).toBe('https://www.aquafilter.example/shop/af-100');
    expect(shop.getAttribute('target')).toBe('_blank');
    expect(shop.getAttribute('rel')).toContain('noreferrer');
  });

  it.each([
    ['in a room of its own', itemAt(FILTER), 'Supplies'],
    ['over the level of another room', `/rooms/${HALLWAY}?item=${FILTER}`, 'Hallway'],
    [
      'over a list narrowed to another room',
      `/supplies?room=${HALLWAY}&item=${FILTER}`,
      'Supplies',
    ],
  ])('has its true path as links, %s', async (_, address, title) => {
    const { card } = await openCard('Filter', address, 1440, title);
    const path = within(card).getByRole('navigation', { name: 'Path' });
    const links = within(path).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Kitchen', 'Shelf']);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      `/rooms/${KITCHEN}`,
      `/rooms/${SHELF}`,
    ]);
  });

  it.each([360, 1440])(
    'opens the level of a link of its path, and is gone, at %i',
    async (width) => {
      const { app, card } = await openCard('Filter', itemAt(FILTER), width);
      const path = within(card).getByRole('navigation', { name: 'Path' });
      press(within(path).getByRole('link', { name: 'Shelf' }));
      await screen.findByRole('heading', { level: 1, name: 'Shelf', hidden: true });
      expect(app.router.state.location.pathname).toBe(`/rooms/${SHELF}`);
      expect(searchOf(app)).toEqual({});
      await cardGone('Filter');
    },
  );
});

describe('the interval', () => {
  it('is plain text, whole days, when no coefficient made it', async () => {
    const { card } = await openCard('Filter', itemAt(FILTER));
    expect(facts(card).Interval).toBe('180 days');
    expect(within(card).queryByRole('button', { name: /days$/ })).toBeNull();
  });

  it('is rounded up to whole days, and opens to the base and each coefficient with its factor', async () => {
    const { card } = await openCard('Cartridge', itemAt(CARTRIDGE));
    // 180 × 0.7 × 0.8 is 100.8.
    const interval = within(card).getByRole('button', { name: '101 days' });
    expect(interval.getAttribute('aria-expanded')).toBe('false');
    const ledger = ['Base interval', '180 days', 'Hard water', '× 0.7', 'Heavy use', '× 0.8'];
    const listed = () =>
      within(card)
        .queryAllByText((content) => ledger.includes(content))
        .map((entry) => words(entry.textContent));
    expect(listed()).toEqual([]);

    press(interval);
    expect(interval.getAttribute('aria-expanded')).toBe('true');
    expect(listed()).toEqual(ledger);

    press(interval);
    expect(interval.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(listed()).toEqual([]));
  });
});

describe('the history in the card', () => {
  it('has a heading, and the last three replacements, newest first, each named by what was fitted', async () => {
    const { card } = await openCard('Bag', itemAt(BAG));
    expect(within(card).getByRole('heading', { level: 3, name: 'History' })).toBeTruthy();
    const rows = rowsOf(card);
    expect(rows).toHaveLength(3);
    const [first, second, third] = rows.map((row) => row.textContent ?? '');
    expect(first).toContain('Bagco');
    expect(first).toContain('P701');
    expect(first).toContain(written(ago(10)));
    expect(first).toContain('₴189.00');
    // The product's name is only for a row that has no part number.
    expect(second).toContain('P702');
    expect(second).not.toContain('Strong');
    expect(second).toContain(written(ago(20)));
    expect(third).toContain('Bagco');
    expect(third).toContain('Soft');
    expect(third).toContain(written(ago(30)));
  });

  it('opens the rest in place with its button, which goes, and gives focus to the fourth row', async () => {
    const { card } = await openCard('Bag', itemAt(BAG));
    press(within(card).getByRole('button', { name: 'All 12 replacements' }));
    const rows = rowsOf(card);
    expect(rows).toHaveLength(12);
    rows.forEach((row, i) => expect(row.textContent).toContain(written(ago(10 * (i + 1)))));
    // No product is known of the fourth.
    expect(rows[3]!.textContent).toContain('Replaced');
    expect(rows[3]!.textContent).not.toContain('Bagco');
    expect(within(card).queryByRole('button', { name: 'All 12 replacements' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(rowsOf(card)[3]));
  });

  it('has no button to open more when there are three or fewer', async () => {
    const { card } = await openCard('Brush', itemAt(BRUSH));
    expect(rowsOf(card)).toHaveLength(3);
    expect(within(card).queryByRole('button', { name: /^All \d+ replacements$/ })).toBeNull();
    expect(within(card).getByRole('button', { name: 'Replaced' })).toBeTruthy();
  });
});

describe('Replaced', () => {
  it.each([360, 768, 1440])(
    'is one press: the bar, the date, the spares and the history change at once, and Undo puts them back, at %i',
    async (width) => {
      const { card } = await openCard('Filter', itemAt(FILTER), width);
      const before = looks(card);
      expect(before).toEqual({
        percent: '111%',
        bar: '100',
        due: '03.12.2026',
        spares: '2',
        rows: 1,
      });

      press(replacedButton(card));
      expect(looks(card)).toEqual({
        percent: '0%',
        bar: '0',
        due: '21.06.2027',
        spares: '1',
        rows: 2,
      });
      expect(rowsOf(card)[0]!.textContent).toContain('23.12.2026');
      expect(within(card).getByText('Replaced today')).toBeTruthy();
      expect(within(card).queryByRole('button', { name: 'Replaced' })).toBeNull();
      expect(await screen.findByText('Filter replaced')).toBeTruthy();

      press(await undoButton());
      await waitFor(() => expect(looks(card)).toEqual(before));
      expect(rowsOf(card)[0]!.textContent).toContain(written(ago(200)));
      expect(within(card).queryByText('Replaced today')).toBeNull();
      expect(replacedButton(card)).toBeTruthy();
      await waitFor(() => expect(isGone('Filter replaced')).toBe(true));
    },
  );

  it.each([360, 1440])(
    'is one press and one Undo over the level of a room too, at %i',
    async (width) => {
      const { card } = await openCard(
        'Filter',
        `/rooms/${KITCHEN}?item=${FILTER}`,
        width,
        'Kitchen',
      );
      const before = looks(card);
      expect(before.percent).toBe('111%');

      press(replacedButton(card));
      expect(looks(card)).toMatchObject({ percent: '0%', spares: '1', rows: 2 });
      expect(within(card).getByText('Replaced today')).toBeTruthy();

      press(await undoButton());
      await waitFor(() => expect(looks(card)).toEqual(before));
    },
  );

  it('logs the replacement by the person, for today, of what to fit, with the spare it took', async () => {
    const { card } = await openCard('Filter', itemAt(FILTER));
    press(replacedButton(card));
    await waitFor(() => expect(loggedOn(FILTER)).toHaveLength(2), LEAVES);
    const today = loggedOn(FILTER).find(({ date }) => date === ago(0));
    expect(today).toMatchObject({ consumableId: FILTER, doneBy: OLENA.userId, tookSpare: true });
    expect(today?.product).toEqual({ brand: 'Aquafilter', partNumber: 'AF-200' });
  });

  it('takes no spare when there is none', async () => {
    const { card } = await openCard('Salt', itemAt(SALT));
    press(replacedButton(card));
    await waitFor(() => expect(loggedOn(SALT)).toHaveLength(2), LEAVES);
    expect(loggedOn(SALT).find(({ date }) => date === ago(0))?.tookSpare).not.toBe(true);
    expect(within(card).getByText('Replaced today')).toBeTruthy();
    expect(facts(card).Spares).toBe('None');
  });

  it('logs one replacement for a double click', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    await user.dblClick(replacedButton(card));
    await waitFor(() => expect(loggedOn(FILTER)).toHaveLength(2), LEAVES);
    await pass(1000);
    expect(loggedOn(FILTER)).toHaveLength(2);
    expect(facts(card).Spares).toBe('1');
  });

  it('shows "Replaced today" in place of the button while the newest replacement is today\'s', async () => {
    const { card } = await openCard('Bulb', itemAt(BULB));
    expect(within(card).getByText('Replaced today')).toBeTruthy();
    expect(within(card).queryByRole('button', { name: 'Replaced' })).toBeNull();
    expect(percentOf(card)).toBe('0%');
  });

  it.each([360, 1440])(
    'gives focus to "Replaced today" after the press, and back to Replaced after Undo, at %i',
    async (width) => {
      const user = person();
      const { card } = await openCard('Filter', itemAt(FILTER), width);
      act(() => replacedButton(card).focus());
      await user.keyboard('{Enter}');
      const done = await within(card).findByText('Replaced today');
      await waitFor(() => expect(document.activeElement).toBe(done));

      const undo = await undoButton();
      act(() => undo.focus());
      await user.keyboard('{Enter}');
      const button = await within(card).findByRole('button', { name: 'Replaced' });
      await waitFor(() => expect(document.activeElement).toBe(button));
    },
  );

  it('says "<name> replaced" with Undo, and takes the message away after 5 seconds', async () => {
    const { card } = await openCard('Filter', itemAt(FILTER));
    press(replacedButton(card));
    expect(await screen.findByText('Filter replaced')).toBeTruthy();
    expect(await undoButton()).toBeTruthy();
    await pass(4000);
    expect(isGone('Filter replaced')).toBe(false);
    await pass(1500);
    await waitFor(() => expect(isGone('Filter replaced')).toBe(true));
    // What was done stays done.
    expect(within(card).getByText('Replaced today')).toBeTruthy();
  });

  it('is undone when the server refuses it: an alert in the card, the old figures, and a way to try again', async () => {
    const { card } = await openCard('Filter', itemAt(FILTER));
    const before = looks(card);
    refuseChanges('op.invalidEntity');
    press(replacedButton(card));

    const alert = await within(card).findByRole('alert');
    expect(alert.textContent).toContain('The replacement was undone.');
    expect(within(card).getByRole('button', { name: 'Try again' })).toBeTruthy();
    await waitFor(() => expect(looks(card)).toEqual(before));
    expect(replacedButton(card)).toBeTruthy();
    expect(within(card).queryByText('Replaced today')).toBeNull();
    // The message that offered to undo it goes at once.
    await waitFor(() => expect(isGone('Filter replaced')).toBe(true));

    // The same replacement is made once more, and this time the server takes it.
    server.before = () => undefined;
    fireEvent.click(within(card).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(loggedOn(FILTER)).toHaveLength(2), LEAVES);
    expect(within(card).getByText('Replaced today')).toBeTruthy();
    expect(within(card).queryByRole('alert')).toBeNull();
  });

  it('logs nothing while a fast clock holds the changes, says so in the card, and logs it once the server accepts again', async () => {
    const { app, card } = await openCard('Filter', itemAt(FILTER));
    // Another item's change was refused for its time, and waits for the person.
    refuseChanges('op.stampAhead');
    replaceNow(app, SALT);
    const clock = "This device's clock is fast. Correct it and try again.";
    await screen.findByText(clock);
    const sent = server.batches.length;

    press(replacedButton(card));
    const alert = await within(card).findByRole('alert');
    expect(alert.textContent).toContain(clock);
    expect(percentOf(card)).toBe('111%');
    expect(within(card).queryByText('Replaced today')).toBeNull();
    expect(server.batches).toHaveLength(sent);
    expect(loggedOn(FILTER)).toHaveLength(1);

    server.before = () => undefined;
    fireEvent.click(within(card).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(loggedOn(FILTER)).toHaveLength(2), LEAVES);
    await waitFor(() => expect(loggedOn(SALT)).toHaveLength(2), LEAVES);
    expect(within(card).getByText('Replaced today')).toBeTruthy();
    await waitFor(() => expect(within(card).queryByRole('alert')).toBeNull());
  });

  describe('refused at once for a fast clock', () => {
    async function refused() {
      const { app, card } = await openCard('Filter', itemAt(FILTER));
      refuseChanges('op.stampAhead');
      replaceNow(app, SALT);
      await screen.findByText(/This device's clock is fast/);
      press(replacedButton(card));
      await within(card).findByRole('alert');
      server.before = () => undefined;
      return card;
    }

    it('is logged for the day it is tried again', async () => {
      const card = await refused();
      const tomorrow = T + 86_400_000;
      vi.setSystemTime(tomorrow);
      server.now = tomorrow;
      fireEvent.click(within(card).getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(loggedOn(FILTER)).toHaveLength(2), LEAVES);
      expect(loggedOn(FILTER).map(({ date }) => date)).toContain(ago(-1));
    });

    it('is not offered again once another device has logged it', async () => {
      const card = await refused();
      write(server, {
        op: 'replacement.log',
        replacement: { id: crypto.randomUUID(), consumableId: FILTER, date: ago(0), product: {} },
      });
      look();
      await within(card).findByText('Replaced today');
      expect(within(card).queryByRole('alert')).toBeNull();
    });
  });

  it.each([360, 1440])(
    'shows the new figures and says it waits for a connection, in the card alone, at %i',
    async (width) => {
      const { card } = await openCard('Filter', itemAt(FILTER), width);
      connection('offline');
      press(replacedButton(card));
      expect(percentOf(card)).toBe('0%');
      expect(within(card).getByText('Replaced today')).toBeTruthy();
      await within(card).findByText('Waiting for a connection');
      // The line about the app is the list's, not the card's.
      expect(await screen.findByText('No connection.')).toBeTruthy();
      expect(within(card).queryByText('No connection.')).toBeNull();
    },
  );
});

describe('an item with no data', () => {
  it.each([360, 1440])(
    'asks when it was last replaced, with no bar, due date or history, and Replaced works, at %i',
    async (width) => {
      const { card } = await openCard('Battery', itemAt(BATTERY), width);
      expect(within(card).getByText(QUESTION)).toBeTruthy();
      expect(within(card).getByText('No data')).toBeTruthy();
      expect(within(card).queryByRole('meter')).toBeNull();
      expect(within(card).queryByText(/%/)).toBeNull();
      expect(facts(card).Due).toBeUndefined();
      expect(facts(card).Interval).toBe('90 days');
      expect(within(card).queryByRole('heading', { level: 3, name: 'History' })).toBeNull();

      press(replacedButton(card));
      expect(percentOf(card)).toBe('0%');
      expect(within(card).getByText('Replaced today')).toBeTruthy();
      expect(within(card).queryByText(QUESTION)).toBeNull();
      await waitFor(() => expect(loggedOn(BATTERY)).toHaveLength(1), LEAVES);
    },
  );
});

describe('the controls whose forms come later', () => {
  it('are not in the app: no Change, Edit or Set the date, and no history row that is a button', async () => {
    await open('/supplies');
    press(await rowLink('Bulb'));
    const replacedToday = await cardOf('Bulb');
    expect(within(replacedToday).getByText('Replaced today')).toBeTruthy();
    const rows = rowsOf(replacedToday);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain('L-9');
    rows.forEach((row) => expect(within(row).queryByRole('button')).toBeNull());
    for (const name of ['Change', 'Edit'])
      expect(within(replacedToday).queryByRole('button', { name })).toBeNull();

    press(linkOf('Battery'));
    const noData = await cardOf('Battery');
    expect(within(noData).getByText(QUESTION)).toBeTruthy();
    expect(within(noData).getByRole('button', { name: 'Replaced' })).toBeTruthy();
    for (const name of ['Set the date', 'Edit'])
      expect(within(noData).queryByRole('button', { name })).toBeNull();
  });
});

describe('what is read', () => {
  it.each([360, 1440])(
    'has no card for the first second, then one with only Close, then the item, at %i',
    async (width) => {
      const release = holdReads('nodes');
      await load(itemAt(FILTER), width);
      await pass(500);
      expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
      await pass(1000);
      const close = screen.getByRole('button', { name: 'Close' });
      // A sheet makes the rest of the page inaccessible, and the card has no other button of its own.
      if (width < 1200) {
        expect(screen.getAllByRole('button')).toHaveLength(1);
        expect(screen.getAllByRole('button')[0]).toBe(close);
      }

      release();
      const card = await cardOf('Filter');
      expect(percentOf(card)).toBe('111%');
      expect(within(card).getByRole('button', { name: 'Close' })).toBeTruthy();
    },
  );

  it.each([360, 1440])(
    'keeps the one card from the shapes to the item over a room as well, at %i',
    async (width) => {
      const release = holdReads('nodes');
      view.width = width;
      const app = createApp(
        createMemoryHistory({ initialEntries: [`/rooms/${KITCHEN}?item=${FILTER}`] }),
      );
      pages.push(app);
      render(<App {...app} />);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy(), {
        timeout: 3000,
      });
      const shapes = screen.getByRole(shapeOf(), { name: 'Item' });
      expect(document.activeElement).toBe(within(shapes).getByRole('heading', { level: 2 }));

      release();
      const card = await cardOf('Filter');
      expect(card).toBe(shapes);
      expect(document.activeElement).toBe(within(card).getByRole('heading', { level: 2 }));
    },
  );

  it.each([360, 1440])(
    'is titled "Item" with "Not loaded." and a way to try again when the reads did not come, at %i',
    async (width) => {
      server.before = ({ path }) => (path.endsWith('/nodes') ? 'down' : undefined);
      await load(itemAt(FILTER), width);
      await pass(SILENCE);
      const card = await cardOf('Item');
      expect(within(card).getByText('Not loaded.')).toBeTruthy();

      server.before = () => undefined;
      fireEvent.click(within(card).getByRole('button', { name: 'Try again' }));
      const loaded = await cardOf('Filter');
      expect(percentOf(loaded)).toBe('111%');
    },
  );

  it.each([
    ['an item that is not in the home', 360, itemAt(GHOST), 'Supplies'],
    ['an item that is not in the home', 1440, itemAt(GHOST), 'Supplies'],
    [
      'an item that is not in the home, over a room',
      1440,
      `/rooms/${HALLWAY}?item=${GHOST}`,
      'Hallway',
    ],
  ])(
    'is titled "Item" and says it is no longer here, with a link to Supplies, for %s, at %i',
    async (_, width, address, title) => {
      const app = await load(address, width, title);
      const card = await cardOf('Item');
      expect(within(card).getByText('This item is no longer here.')).toBeTruthy();
      const link = within(card).getByRole('link', { name: 'Go to Supplies' });
      expect(link.getAttribute('href')).toBe('/supplies');

      press(link);
      await cardGone('Item');
      expect(app.router.state.location.pathname).toBe('/supplies');
      expect(searchOf(app)).toEqual({});
    },
  );

  it('is titled "Item" and says it is no longer here once another device deleted the item and it was read again', async () => {
    const { card } = await openCard('Filter', itemAt(FILTER));
    expect(percentOf(card)).toBe('111%');
    write(server, { op: 'node.delete', nodeId: FILTER });
    look();
    const gone = await cardOf('Item');
    expect(within(gone).getByText('This item is no longer here.')).toBeTruthy();
    expect(within(gone).getByRole('link', { name: 'Go to Supplies' })).toBeTruthy();
  });

  it.each([360, 1440])(
    'has no card once the person has no access to the home, at %i',
    async (width) => {
      const { card } = await openCard('Filter', itemAt(FILTER), width);
      expect(percentOf(card)).toBe('111%');
      server.before = ({ path }) =>
        path.endsWith('/nodes')
          ? new Response('{"error":"api.notAMember"}', { status: 403 })
          : undefined;
      look();
      await screen.findByText('You no longer have access to this home.');
      await cardGone('Filter');
      expect(screen.queryByRole(shapeOf())).toBeNull();
      expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    },
  );

  it.each([360, 1440])('has no card while offline with nothing read, at %i', async (width) => {
    act(() => onlineManager.setOnline(false));
    await load(itemAt(FILTER), width);
    await screen.findByText('No connection.');
    await pass(1500);
    expect(screen.queryByRole(shapeOf())).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });
});

describe('a reload and Back', () => {
  it.each([
    ['stands in another room', FILTER, 'Filter'],
    ['is no longer there', GHOST, 'Item'],
  ])('closes at once an item opened in the place of one that %s', async (_, itemId, name) => {
    const { app } = await openCard(name, `/rooms/${HALLWAY}?item=${itemId}`, 1440, 'Hallway');
    press(await rowLink('Bag'));
    const card = await cardOf('Bag');
    fireEvent.click(within(card).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(searchOf(app)).toEqual({}));
    expect(screen.queryByRole('region')).toBeNull();
  });

  /** The same address in a page that starts anew. */
  function reload(app: Page, width: number, title: string) {
    const { href } = app.router.state.location;
    cleanup();
    forgetHomes(app.queryClient);
    return load(href, width, title);
  }

  it.each([
    ['/supplies', 360, 'Supplies'],
    ['/supplies', 1440, 'Supplies'],
    [`/rooms/${KITCHEN}`, 360, 'Kitchen'],
    [`/rooms/${KITCHEN}`, 1440, 'Kitchen'],
  ])('opens the same item again after a reload, from %s at %i', async (list, width, title) => {
    const app = await load(list, width, title);
    press(await rowLink('Filter'));
    const card = await cardOf('Filter');
    expect(percentOf(card)).toBe('111%');
    expect(searchOf(app)).toMatchObject({ item: FILTER });

    const again = await reload(app, width, title);
    const reloaded = await cardOf('Filter');
    expect(searchOf(again)).toMatchObject({ item: FILTER });
    expect(percentOf(reloaded)).toBe('111%');
    expect(replacedButton(reloaded)).toBeTruthy();
  });

  it.each([360, 1440])(
    'closes with Back to the list as it was, narrowed and scrolled, at %i',
    async (width) => {
      const app = await open('/supplies?show=overdue&by=room', width);
      scrolled(400);
      press(linkOf('Filter'));
      const card = await cardOf('Filter');
      expect(percentOf(card)).toBe('111%');

      act(() => app.router.history.back());
      await cardGone('Filter');
      expect(searchOf(app)).toEqual({ show: 'overdue', by: 'room' });
      expect(linkOf('Filter')).toBeTruthy();
      expect(within(main()).queryByRole('link', { name: 'Salt', hidden: true })).toBeNull();
      // Where the list is put last is where it stays.
      expect(scrollTo.mock.lastCall?.[0].top ?? 400).toBe(400);
    },
  );

  it.each([360, 1440])(
    'has Back close a card that a reload opened, to the list it came from, at %i',
    async (width) => {
      const list = '/supplies?show=overdue&by=room';
      const app = await load([list, `${list}&item=${FILTER}`], width);
      const card = await cardOf('Filter');
      expect(percentOf(card)).toBe('111%');

      act(() => app.router.history.back());
      await cardGone('Filter');
      expect(searchOf(app)).toEqual({ show: 'overdue', by: 'room' });
      expect(await rowLink('Filter')).toBeTruthy();
    },
  );
});

describe('in Ukrainian', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  });
  const openUk = (name: string, itemId: string, width = 1440) =>
    openCard(name, itemAt(itemId), width, 'Запаси');

  it('has the words of an overdue item with spares and a shop, and of Replaced and its undo', async () => {
    const { card } = await openUk('Filter', FILTER);
    expect(percentOf(card)).toBe('111%');
    expect(within(card).getByRole('meter', { name: 'Знос' })).toBeTruthy();
    expect(within(card).getByText('Прострочено на 20 днів')).toBeTruthy();
    expect(Object.keys(facts(card))).toEqual(['До', 'Що ставити', 'Запас', 'Де купити', 'Строк']);
    expect(facts(card).Запас).toBe('2 шт.');
    expect(facts(card).Строк).toBe('180 днів');
    const shop = within(card).getByRole('link', {
      name: /^aquafilter\.example\s*відкриється в новій вкладці$/,
    });
    expect(shop.getAttribute('target')).toBe('_blank');
    expect(within(card).getByRole('navigation', { name: 'Шлях' })).toBeTruthy();
    expect(within(card).getByRole('heading', { level: 3, name: 'Історія' })).toBeTruthy();

    press(within(card).getByRole('button', { name: 'Замінено' }));
    expect(within(card).getByText('Замінено сьогодні')).toBeTruthy();
    expect(await screen.findByText('Замінено: Filter')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Повернути' })).toBeTruthy();
  });

  it('says None as "Немає", and the status of a part that is due soon', async () => {
    const { card } = await openUk('Salt', SALT);
    expect(facts(card).Запас).toBe('Немає');
    expect(within(card).getByText('Скоро')).toBeTruthy();
  });

  it('has no data in its words, with the question', async () => {
    const { card } = await openUk('Battery', BATTERY);
    expect(
      within(card).getByText('Коли цю частину міняли востаннє? Від цієї дати рахується знос.'),
    ).toBeTruthy();
    expect(within(card).getByText('Немає даних')).toBeTruthy();
    expect(within(card).queryByRole('meter')).toBeNull();
  });

  it('opens the interval to its base and its coefficients, with a comma in the factor', async () => {
    const { card } = await openUk('Cartridge', CARTRIDGE);
    press(within(card).getByRole('button', { name: '101 день' }));
    const ledger = ['Базовий строк', '180 днів', 'Hard water', '× 0,7', 'Heavy use', '× 0,8'];
    expect(
      within(card)
        .queryAllByText((content) => ledger.includes(content))
        .map((entry) => words(entry.textContent)),
    ).toEqual(ledger);
  });

  it('counts the replacements to open in its words', async () => {
    const { card } = await openUk('Bag', BAG);
    press(within(card).getByRole('button', { name: 'Усі 12 замін' }));
    expect(rowsOf(card)).toHaveLength(12);
  });

  it('says why a replacement was undone, in its words', async () => {
    const { card } = await openUk('Filter', FILTER);
    refuseChanges('op.invalidEntity');
    press(within(card).getByRole('button', { name: 'Замінено' }));
    const alert = await within(card).findByRole('alert');
    expect(alert.textContent).toContain('Заміну скасовано.');
    expect(within(alert).getByRole('button', { name: 'Спробувати ще раз' })).toBeTruthy();
  });

  it('says that a replacement waits for a connection, in its words', async () => {
    const { card } = await openUk('Filter', FILTER);
    connection('offline');
    press(within(card).getByRole('button', { name: 'Замінено' }));
    await within(card).findByText("Чекає на зв'язок");
    expect(within(card).getByText('Замінено сьогодні')).toBeTruthy();
  });

  it('is titled "Річ" when it did not arrive, and when it is no longer there', async () => {
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'down' : undefined);
    await load(itemAt(FILTER), 1440, 'Запаси');
    await pass(SILENCE);
    const notLoaded = await cardOf('Річ');
    expect(within(notLoaded).getByText('Не завантажено.')).toBeTruthy();
    expect(within(notLoaded).getByRole('button', { name: 'Спробувати ще раз' })).toBeTruthy();

    server.before = () => undefined;
    fireEvent.click(within(notLoaded).getByRole('button', { name: 'Спробувати ще раз' }));
    await cardOf('Filter');
    write(server, { op: 'node.delete', nodeId: FILTER });
    look();
    const gone = await cardOf('Річ');
    expect(within(gone).getByText('Цієї речі вже немає.')).toBeTruthy();
    expect(within(gone).getByRole('link', { name: 'До запасів' })).toBeTruthy();
  });
});
