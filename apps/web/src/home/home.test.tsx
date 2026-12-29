// @vitest-environment jsdom
import { homeHistory, spent, type Op, type Price } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, T, fakeServer } from './fake-server';
import { forgetHomes } from './use-home';

vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;
/** Replaced that many days ago, with a price or without. */
type Replaced = readonly [daysAgo: number, price?: Price];

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KITCHEN = id(10);
const HALLWAY = id(11);
const BEDROOM = id(12);
const CLOSET = id(13);
/** Not "Home", which the title is, so that the two are told apart. */
const NAME = 'Flat in Podil';

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * 86_400_000).toISOString().slice(0, 10);
const paid = (amountMinor: number, currency = 'UAH'): Price => ({ amountMinor, currency });
const room = (server: Server, nodeId: string, name: string) =>
  write(server, { op: 'node.create', node: { id: nodeId, kind: 'room', parentId: HOME, name } });
const place = (server: Server, nodeId: string, parentId: string, name: string) =>
  write(server, { op: 'node.create', node: { id: nodeId, kind: 'place', parentId, name } });
let made = 100;
/** An item with a new id, replaced on the days given. */
function item(
  server: Server,
  parentId: string,
  name: string,
  interval: number,
  replaced: readonly Replaced[] = [],
  extra: object = {},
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
      ...extra,
    },
  });
  for (const [days, cost] of replaced)
    write(server, {
      op: 'replacement.log',
      replacement: {
        id: crypto.randomUUID(),
        consumableId: nodeId,
        date: ago(days),
        product: {},
        ...(cost && { price: cost }),
      },
    });
  return nodeId;
}
/** A home with nothing in it yet. */
function emptyHome(currency = 'UAH'): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: NAME, currency } });
  return server;
}
/** A home with rooms and no items. */
function noItems(): Server {
  const server = emptyHome();
  room(server, KITCHEN, 'Kitchen');
  return server;
}
/** A home with one item, replaced as told. */
function spending(replaced: readonly Replaced[]): Server {
  made = 100;
  const server = noItems();
  item(server, KITCHEN, 'Filter', 365, replaced);
  return server;
}

// Overdue: the filter, the spray and the cartridge, a level down. Due within 30 days: the salt and the
// mat; the three overdue were due before today too. Out of spares: the salt alone, the bulb has two.
// Paid in 2026: 12 840 with the tap, deleted and left in the spending. Not in it: the lamp, deleted
// and taken out of it, and the towel's price of last year.
function world(): Server {
  made = 100;
  const server = emptyHome();
  room(server, KITCHEN, 'Kitchen');
  room(server, HALLWAY, 'Hallway');
  room(server, BEDROOM, 'Bedroom');
  place(server, CLOSET, BEDROOM, 'Closet');
  item(server, KITCHEN, 'Filter', 180, [[200, paid(800_000)]]);
  item(server, KITCHEN, 'Salt', 100, [[90, paid(399_000)]], { spareStock: 0 });
  item(server, KITCHEN, 'Towel', 100, [[10], [400, paid(5_000_000)]]);
  item(server, HALLWAY, 'Mat', 20, [[15, paid(84_000)]]);
  item(server, HALLWAY, 'Bulb', 365, [[30]], { spareStock: 2 });
  item(server, HALLWAY, 'Battery', 90);
  item(server, BEDROOM, 'Spray', 100, [[120]]);
  item(server, CLOSET, 'Cartridge', 100, [[150]]);
  const tap = item(server, KITCHEN, 'Tap', 365, [[30, paid(1000)]]);
  const lamp = item(server, HALLWAY, 'Lamp', 365, [[60, paid(777_700)]]);
  write(server, { op: 'node.delete', nodeId: tap });
  write(server, { op: 'node.delete', nodeId: lamp, removedFromSpending: true });
  return server;
}

const FIGURES = [
  ['Overdue, 3', '/supplies?show=overdue'],
  ['In 30 days, 2', '/supplies?show=in30days'],
  ['No spare, 1', '/supplies?show=noSpare'],
  ['Spent in 2026, ₴12,840', '/history?year=2026'],
] as const;
const ZEROS = [
  ['Overdue, 0', '/supplies?show=overdue'],
  ['In 30 days, 0', '/supplies?show=in30days'],
  ['No spare, 0', '/supplies?show=noSpare'],
  ['Spent in 2026, ₴0', '/history?year=2026'],
] as const;
const ROWS = [
  ['Coefficients', '/home/coefficients'],
  ['Settings', '/home/settings'],
] as const;
const ROW_HREFS: string[] = ROWS.map(([, href]) => href);
const EVERY_HREF: string[] = [...FIGURES, ...ROWS].map(([, href]) => href);
const PARTS = ['nodes', 'replacements', 'coefficients'] as const;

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
  vi.stubGlobal('scrollTo', vi.fn());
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
  // Radix Select asks the pointer questions jsdom has no answer for, and Supplies has one.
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

/** Longer than a read that does not answer is asked again in silence. */
const SILENCE = 10_000;

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const connection = (is: 'online' | 'offline') =>
  act(() => void window.dispatchEvent(new Event(is)));
/** The person comes back to the page, so it reads again and takes the day anew. */
const look = () =>
  act(() => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
/** `Intl` parts its groups and signs with no-break spaces. */
const plain = (text: string) => text.replace(/\s+/g, ' ');
const textOf = (element: Element) => plain(element.textContent ?? '').trim();
const sameAs = (wanted: string) => (found: string) => plain(found) === wanted;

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
const linkOf = (name: string) =>
  within(main()).getByRole('link', { name: sameAs(name), hidden: true });
const findLink = (name: string) =>
  within(main()).findByRole('link', { name: sameAs(name), hidden: true }, { timeout: 2000 });
const hrefs = () =>
  within(main())
    .queryAllByRole('link', { hidden: true })
    .map((link) => link.getAttribute('href'));
/** Home, once the figure named is there. */
async function open(first = 'Overdue, 3', width = 1440) {
  const app = show('/home', width);
  await title('Home');
  await findLink(first);
  return app;
}

/** What a card says on a line of its own: the element that holds the whole of it. */
function lineOf(card: HTMLElement, text: string) {
  const line = [...card.querySelectorAll('*')].find((element) => textOf(element) === text);
  if (!line) throw new Error(`No line "${text}" in the card "${textOf(card)}".`);
  return line;
}
/** Only the two rows are on the page: no figure, and no zero standing in for one. */
function expectNoFigures() {
  expect(hrefs()).toEqual(ROW_HREFS);
  for (const [name, href] of ROWS) expect(linkOf(name).getAttribute('href')).toBe(href);
  expect(within(main()).queryByText(/^₴?0$/)).toBeNull();
}
/** The rows of Supplies, by name. */
const rowNames = () =>
  [...main().querySelectorAll('li')].flatMap((row) => row.querySelector('a')?.textContent ?? []);

describe('the figures', () => {
  it.each([360, 768, 1440])(
    'stand as four, in their order, with the two rows after them, at %i',
    async (width) => {
      await open('Overdue, 3', width);
      expect(hrefs()).toEqual(EVERY_HREF);
    },
  );

  it.each([...FIGURES, ...ROWS])('lead from "%s" to %s', async (name, href) => {
    await open();
    expect(linkOf(name).getAttribute('href')).toBe(href);
  });

  it('put the name of the home on a line under the title, above them', async () => {
    await open();
    const line = within(main()).getByText(NAME);
    expect(follows(screen.getByRole('heading', { level: 1, hidden: true }), line)).toBe(true);
    expect(follows(line, linkOf('Overdue, 3'))).toBe(true);
  });

  it.each([
    ['Overdue', 3, '/supplies?show=overdue', ['Cartridge', 'Filter', 'Spray']],
    // The overdue were due before today too, and are not among the 2.
    ['In 30 days', 2, '/supplies?show=in30days', ['Mat', 'Salt']],
    ['No spare', 1, '/supplies?show=noSpare', ['Salt']],
  ] as const)(
    'open Supplies at "%s", %i, with as many rows as that',
    async (caption, count, href, names) => {
      const app = await open();
      fireEvent.click(linkOf(`${caption}, ${count}`));
      await title('Supplies');
      await screen.findByRole('button', { name: 'Filters' }, { timeout: 2000 });
      expect(app.router.state.location.href).toBe(href);
      expect(rowNames()).toHaveLength(count);
      expect([...rowNames()].sort()).toEqual(names);
    },
  );

  it('open History at the year with a sum that is core’s own for it', async () => {
    const app = await open();
    const { state } = server;
    const total = spent(state, homeHistory(state, { year: 2026 }));
    // The deleted tap is in it, the lamp taken out of it, and the towel of last year is not.
    expect(total).toEqual([paid(1_284_000)]);
    const worth = `₴${(total[0]!.amountMinor / 100).toLocaleString('en')}`;
    fireEvent.click(linkOf(`Spent in 2026, ${worth}`));
    await title('History');
    expect(app.router.state.location.href).toBe('/history?year=2026');
  });

  it.each([
    [
      'a minute passes',
      () => {
        vi.setSystemTime(Date.parse('2027-01-02T12:00:00Z'));
        return pass(60_000);
      },
    ],
    [
      'the person comes back to the page',
      () => {
        vi.setSystemTime(Date.parse('2027-01-02T12:00:00Z'));
        look();
      },
    ],
  ])('turn the sum to the new year when %s', async (_, turn) => {
    serve(spending([[200, paid(800_000)]]));
    await open('Spent in 2026, ₴8,000');
    await turn();
    // Nothing is replaced in the new year yet, and the old year's money is not counted in it.
    const card = await findLink('Spent in 2027, ₴0');
    expect(card.getAttribute('href')).toBe('/history?year=2027');
    expect(within(main()).queryByRole('link', { name: /^Spent in 2026/, hidden: true })).toBeNull();
  });
});

describe('the money', () => {
  it('shows a true 0 as 0 in each of the four, and ₴0 for the money', async () => {
    serve(spending([]));
    await open('Spent in 2026, ₴0');
    for (const [name, href] of ZEROS) expect(linkOf(name).getAttribute('href')).toBe(href);
  });

  it.each([
    ['of last year alone is no money of this one', [[400, paid(5_000_000)]], '₴0'],
    ['of 0 is a price, and a sum', [[10, paid(0)]], '₴0'],
    [
      'of this year are added, those of last year left out',
      [
        [200, paid(800_000)],
        [90, paid(399_000)],
        [400, paid(5_000_000)],
      ],
      '₴11,990',
    ],
    ['some priced and some not are a sum', [[200], [90, paid(150_000)]], '₴1,500'],
    [
      'not 0 that would round to 0 keep their decimals',
      [
        [10, paid(25)],
        [20, paid(15)],
      ],
      '₴0.40',
    ],
  ] as const)('Prices %s', async (_, replaced, sum) => {
    serve(spending(replaced));
    await open(`Spent in 2026, ${sum}`);
    expect(linkOf(`Spent in 2026, ${sum}`).getAttribute('href')).toBe('/history?year=2026');
    expect(within(main()).queryByText('No prices in 2026')).toBeNull();
  });

  it.each([
    ['a delete took out of the spending', '₴0', true],
    ['a delete left in the spending', '₴7,787', false],
  ])('shows every price of the year that %s as %s, never a dash', async (_, sum, removed) => {
    serve(spending([]));
    const lamp = item(server, KITCHEN, 'Lamp', 365, [
      [30, paid(777_700)],
      [60, paid(1000)],
    ]);
    write(server, { op: 'node.delete', nodeId: lamp, removedFromSpending: removed });
    await open(`Spent in 2026, ${sum}`);
    expect(within(main()).queryByText('No prices in 2026')).toBeNull();
  });

  it.each([
    ['replaced with no price entered', [[10], [20]]],
    ['replaced with a price only last year', [[10], [400, paid(5000)]]],
  ] as const)('puts a dash over "No prices in 2026" for what is %s', async (_, replaced) => {
    serve(spending(replaced));
    await open('No prices in 2026');
    const card = linkOf('No prices in 2026');
    expect(card.getAttribute('href')).toBe('/history?year=2026');
    expect(follows(lineOf(card, '—'), lineOf(card, 'No prices in 2026'))).toBe(true);
    expect(within(main()).queryByRole('link', { name: /^Spent in/, hidden: true })).toBeNull();
    expect(hrefs()).toHaveLength(EVERY_HREF.length);
  });

  it.each([
    // What the filter cost is not known, whatever became of the lamp.
    ['a dash while what still counts has no price', [[10]], [[30, paid(777_700)]], undefined],
    ['₴0 when nothing that is left out had to be known', [], [[30, paid(777_700)], [60]], '₴0'],
    ['a dash when what was left out had no price either', [], [[30]], undefined],
  ] as const)('shows %s, beside an item taken out of the spending', async (_, kept, out, sum) => {
    serve(spending(kept));
    const lamp = item(server, KITCHEN, 'Lamp', 365, out);
    write(server, { op: 'node.delete', nodeId: lamp, removedFromSpending: true });
    await open(sum ? `Spent in 2026, ${sum}` : 'No prices in 2026');
    expect(hrefs()).toHaveLength(EVERY_HREF.length);
  });

  it('puts a second currency on a line of its own with a plus, the home’s own first', async () => {
    // EUR comes before UAH in the alphabet, and the home's currency does not wait for it.
    serve(
      spending([
        [10, paid(1_284_000)],
        [20, paid(3500, 'EUR')],
      ]),
    );
    await open('Spent in 2026, ₴12,840 + €35');
    const card = linkOf('Spent in 2026, ₴12,840 + €35');
    expect(card.getAttribute('href')).toBe('/history?year=2026');
    const [own, other] = [lineOf(card, '₴12,840'), lineOf(card, '+ €35')];
    expect(own.contains(other) || other.contains(own)).toBe(false);
    expect(follows(own, other)).toBe(true);
  });

  it.each([
    [
      'only a currency that is not the home’s was paid, that one leads',
      [[10, paid(3500, 'EUR')]],
      '€35',
    ],
    [
      'two that are not the home’s were paid, in the order of their codes',
      [
        [10, paid(12_000, 'USD')],
        [20, paid(3500, 'EUR')],
      ],
      '€35 + $120',
    ],
    [
      'two that share a sign were paid, each by its symbol',
      [
        [10, paid(12_000, 'USD')],
        [20, paid(3500, 'CAD')],
      ],
      'CA$35 + $120',
    ],
  ] as const)('writes the sum when %s', async (_, replaced, sum) => {
    serve(spending(replaced));
    await open(`Spent in 2026, ${sum}`);
    expect(textOf(linkOf(`Spent in 2026, ${sum}`))).not.toContain('₴');
  });
});

describe('the states', () => {
  it.each(PARTS)(
    'show no figure while the %s are on their way, and say "Loading" after a second',
    async (part) => {
      server.before = ({ path }) => (path.endsWith(`/${part}`) ? 'silent' : undefined);
      show('/home');
      await title('Home');
      expect(screen.queryByText('Loading')).toBeNull();
      await pass(1500);
      expect(screen.getByText('Loading')).toBeTruthy();
      expectNoFigures();
    },
  );

  it.each(PARTS)(
    'say "Not loaded." with no figure when the %s did not come, and show them after "Try again"',
    async (part) => {
      server.before = ({ path }) => (path.endsWith(`/${part}`) ? 'down' : undefined);
      show('/home');
      await pass(SILENCE);
      await screen.findByText('Not loaded.');
      expectNoFigures();
      server.before = () => undefined;
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await findLink('Overdue, 3');
      expect(screen.queryByText('Not loaded.')).toBeNull();
      expect(hrefs()).toEqual(EVERY_HREF);
    },
  );

  it.each(PARTS)(
    'say that the person has no access, with no figure and no name, when the %s refuse',
    async (part) => {
      server.before = ({ path }) =>
        path.endsWith(`/${part}`)
          ? new Response('{"error":"api.notAMember"}', { status: 403 })
          : undefined;
      show('/home');
      await screen.findByText('You no longer have access to this home.');
      expectNoFigures();
      expect(within(main()).queryByText(NAME)).toBeNull();
    },
  );

  it('say that the session has ended, with no figure', async () => {
    server.before = ({ path }) =>
      path.endsWith('/nodes')
        ? new Response('{"error":"auth.sessionExpired"}', { status: 401 })
        : undefined;
    show('/home');
    await screen.findByText(/Your session has ended\./);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expectNoFigures();
  });

  it.each(PARTS)(
    'say "Not updated." above the figures when a refresh of the %s failed, which stay',
    async (part) => {
      await open();
      server.before = ({ path }) => (path.endsWith(`/${part}`) ? 'down' : undefined);
      look();
      await pass(SILENCE);
      const line = await screen.findByText('Not updated.');
      expect(follows(line, linkOf('Overdue, 3'))).toBe(true);
      expect(hrefs()).toEqual(EVERY_HREF);
    },
  );

  it('say "No connection." above the figures, which stay', async () => {
    await open();
    connection('offline');
    const line = await screen.findByText('No connection.');
    expect(follows(line, linkOf('Overdue, 3'))).toBe(true);
    expect(hrefs()).toEqual(EVERY_HREF);
  });

  it('say "No connection." alone when nothing has arrived, with no figure', async () => {
    act(() => onlineManager.setOnline(false));
    show('/home');
    await title('Home');
    await screen.findByText('No connection.');
    await pass(1500);
    expect(screen.queryByText('Loading')).toBeNull();
    expect(screen.queryByText(/Not loaded/)).toBeNull();
    expectNoFigures();
  });

  it.each([
    ['no items', noItems, 'Add the first item, and Renuix will tell you when to replace it.'],
    ['no rooms', emptyHome, 'Add a room first, then the items in it.'],
  ] as const)('put the empty card in place of the figures with %s', async (_, home, text) => {
    serve(home());
    show('/home');
    await title('Home');
    await screen.findByRole('heading', {
      level: 2,
      name: 'Your supplies will be here',
      hidden: true,
    });
    expect(within(main()).getByText(text)).toBeTruthy();
    expectNoFigures();
  });
});

describe('the name of the home', () => {
  it('is not there while the homes are on their way', async () => {
    server.before = ({ path }) => (path === '/homes' ? 'silent' : undefined);
    show('/home');
    await title('Home');
    await pass(1500);
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(within(main()).queryByText(NAME)).toBeNull();
    expectNoFigures();
  });

  it('is not there when the homes did not come, and comes with them', async () => {
    server.before = ({ path }) => (path === '/homes' ? 'down' : undefined);
    show('/home');
    await pass(SILENCE);
    await screen.findByText('Not loaded.');
    expect(within(main()).queryByText(NAME)).toBeNull();
    expectNoFigures();
    server.before = () => undefined;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await findLink('Overdue, 3');
    expect(within(main()).getByText(NAME)).toBeTruthy();
  });
});

describe('in Ukrainian', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  });

  it('has the title, the four figures and the two rows in its words', async () => {
    show('/home');
    await title('Дім');
    await findLink('Прострочено, 3');
    expect(linkOf('За 30 днів, 2').getAttribute('href')).toBe('/supplies?show=in30days');
    expect(linkOf('Без запасу, 1').getAttribute('href')).toBe('/supplies?show=noSpare');
    expect(linkOf('Витрачено за 2026, 12 840 ₴').getAttribute('href')).toBe('/history?year=2026');
    expect(linkOf('Коефіцієнти').getAttribute('href')).toBe('/home/coefficients');
    expect(linkOf('Налаштування').getAttribute('href')).toBe('/home/settings');
  });

  it('says a second currency on a line of its own in its words', async () => {
    serve(
      spending([
        [10, paid(1_284_000)],
        [20, paid(3500, 'EUR')],
      ]),
    );
    show('/home');
    await title('Дім');
    const card = await findLink('Витрачено за 2026, 12 840 ₴ + 35 €');
    expect(follows(lineOf(card, '12 840 ₴'), lineOf(card, '+ 35 €'))).toBe(true);
  });

  it('says a missing price in its words', async () => {
    serve(spending([[10]]));
    show('/home');
    await title('Дім');
    const card = await findLink('Немає цін за 2026');
    expect(follows(lineOf(card, '—'), lineOf(card, 'Немає цін за 2026'))).toBe(true);
  });
});
