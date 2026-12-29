// @vitest-environment jsdom
import type { Op } from '@renuix/core';
import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, T, fakeServer } from '../home/fake-server';
import { forgetHomes, useMyHome } from '../home/use-home';

// A test walks several controls by the keys, and a refusal is waited for up to 3 s.
vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KITCHEN = id(10);
const BEDROOM = id(11);
const FILTER = id(20);
const TOWEL = id(21);
const BRUSH = id(22);
const BATTERY = id(23);
const OLD_BULB = id(24);
const HARD = id(50);
const FAMILY = id(51);
const HEAT = id(52);

const DAY = 86_400_000;
const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * DAY).toISOString().slice(0, 10);
/** An ISO date as dd.MM.yyyy. */
const written = (iso: string) => iso.split('-').reverse().join('.');
/** The day an item replaced `replaced` days ago is due, with an interval of `days`. */
const dueOn = (replaced: number, days: number) => written(ago(replaced - days));

// Read on 23.12.2026: name, id, room, interval in days, and how long ago it was replaced.
const ITEMS = [
  ['Filter', FILTER, KITCHEN, 100, 50],
  ['Towel', TOWEL, KITCHEN, 60, 10],
  ['Brush', BRUSH, BEDROOM, 360, 100],
  ['Battery', BATTERY, BEDROOM, 200, 100],
] as const;
const dueDates = (by: (interval: number) => number) =>
  Object.fromEntries(
    ITEMS.map(([name, , , interval, replaced]) => [name, dueOn(replaced, by(interval))]),
  );
/** Every due date with no coefficient, and with a factor of 0.5 on every item. */
const BASE = dueDates((days) => days);
const HALVED = dueDates((days) => days / 2);

/** A home of four items and a deleted fifth, and no coefficient yet. */
function bare(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  for (const [nodeId, name] of [
    [KITCHEN, 'Kitchen'],
    [BEDROOM, 'Bedroom'],
  ] as const)
    write(server, { op: 'node.create', node: { id: nodeId, kind: 'room', parentId: HOME, name } });
  const item = (nodeId: string, parentId: string, name: string, days: number) =>
    write(server, {
      op: 'node.create',
      node: {
        id: nodeId,
        kind: 'consumable',
        parentId,
        name,
        interval: { value: days, unit: 'days' },
      },
    });
  for (const [name, nodeId, parentId, days, replaced] of ITEMS) {
    item(nodeId, parentId, name, days);
    write(server, {
      op: 'replacement.log',
      replacement: {
        id: crypto.randomUUID(),
        consumableId: nodeId,
        date: ago(replaced),
        product: {},
      },
    });
  }
  // Not counted by any coefficient.
  item(OLD_BULB, KITCHEN, 'Old bulb', 90);
  write(server, { op: 'node.delete', nodeId: OLD_BULB });
  return server;
}

const coefficient = (
  server: Server,
  coefficientId: string,
  name: string,
  factor: number,
  scope: 'home' | 'item',
) =>
  write(server, {
    op: 'coefficient.create',
    coefficient: { id: coefficientId, name, factor, scope },
  });

interface Names {
  hard: string;
  heat: string;
  family: string;
}
const EN: Names = { hard: 'Hard water', heat: 'Hot weather', family: 'Large family' };
const UK: Names = { hard: 'Жорстка вода', heat: 'Спека', family: 'Велика сім’я' };

// The home with three coefficients, written in an order that is neither that of their names nor of
// their ids: one for the whole home (× 0.8), and two for single items, of which the second (× 0.7)
// is ticked on the Filter, the Towel and the Brush, and the first (× 1.25) on none.
function stocked(names: Names = EN): Server {
  const server = bare();
  coefficient(server, HARD, names.hard, 0.8, 'home');
  coefficient(server, FAMILY, names.family, 1.25, 'item');
  coefficient(server, HEAT, names.heat, 0.7, 'item');
  for (const nodeId of [FILTER, TOWEL, BRUSH])
    write(server, { op: 'node.update', nodeId, fields: { coefficientIds: [HEAT] } });
  return server;
}
/** The home with one coefficient for each name, written in the order given. */
function named(whole: string[], single: string[] = []): Server {
  const server = bare();
  [
    ...whole.map((name) => [name, 'home'] as const),
    ...single.map((name) => [name, 'item'] as const),
  ].forEach(([name, scope], i) => coefficient(server, id(60 + i), name, 1.5, scope));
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
  serve(stocked());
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
const ADDRESS = '/home/coefficients';
const ADD = 'Add a coefficient';
const FACTOR_MISTAKE = 'Enter a number from 0.1 to 10, such as 0.8.';
const NO_NAME = 'Enter a name.';
const HINT = 'Under 1: replace sooner. Over 1: later.';
const TOO_MUCH = 'There is too much text. Make it shorter.';

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const connection = (is: 'online' | 'offline') =>
  act(() => void window.dispatchEvent(new Event(is)));
/** The person comes back to the page, so it reads again. */
const look = () => act(() => void window.dispatchEvent(new Event('visibilitychange')));
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

const title = (name: string) => screen.findByRole('heading', { level: 1, name, hidden: true });
/** The home as another part of the page has it, for a change made elsewhere on it. */
let myHome: ReturnType<typeof useMyHome>;
function Other() {
  const home = useMyHome();
  useEffect(() => {
    myHome = home;
  });
  return null;
}
/** The app at an address, with nothing waited for. */
function show(address = ADDRESS, width = 1440) {
  view.width = width;
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  pages.push(app);
  render(
    <>
      <App {...app} />
      <QueryClientProvider client={app.queryClient}>
        <Other />
      </QueryClientProvider>
    </>,
  );
  return app;
}
/** The library, once its rows are there. */
async function open(width = 1440, name = 'Coefficients') {
  const app = show(ADDRESS, width);
  await title(name);
  await waitFor(() => expect(rowButtons().length).toBeGreaterThan(0), { timeout: 2000 });
  return app;
}
/** Another screen of the app, by its link in the navigation. */
async function goTo(link: string, name: string) {
  press(screen.getAllByRole('link', { name: new RegExp(`^${link}`) })[0]!);
  await title(name);
}

// What is on the page. A form over it makes the page inaccessible to a screen reader, so the page is
// asked for with `hidden`.
const main = () => screen.getByRole('main', { hidden: true });
const inMain = (name: string) => within(main()).getByRole('button', { name, hidden: true });
const addButtons = (name = ADD) => within(main()).queryAllByRole('button', { name, hidden: true });
const h1 = () => screen.getByRole('heading', { level: 1, hidden: true });
const headingOf = (name: string) => screen.getByRole('heading', { level: 2, name, hidden: true });

/** What a row says besides its name: where it applies, in either language. */
const DETAIL = /(Every item|Not applied|\d+ items?|Усі речі|Не застосовано|\d+ реч\p{L}*)[\s\S]*$/u;
const nameOf = (row: Element) => (row.textContent ?? '').replace(DETAIL, '').trim();
/** A row is one button, which holds the factor. */
const rowButtons = () =>
  [...main().querySelectorAll<HTMLElement>('li button')].filter((button) =>
    button.textContent?.includes('×'),
  );
function rowButton(name: string) {
  const found = rowButtons().find((button) => nameOf(button) === name);
  if (!found) throw new Error(`No row is named ${name}`);
  return found;
}
/** The groups on the page, each with the names of its rows. */
function outline() {
  const groups: [string, string[]][] = [];
  for (const element of main().querySelectorAll<HTMLElement>('h2, li button')) {
    if (element.matches('h2')) groups.push([(element.textContent ?? '').trim(), []]);
    else if (element.textContent?.includes('×')) groups.at(-1)?.[1].push(nameOf(element));
  }
  return groups;
}
const groupOf = (name: string) => outline().find(([, names]) => names.includes(name))?.[0];
/** The one row of an item on Supplies is a link, and says when it is due. */
const DUE = /Due (\d\d\.\d\d\.\d{4})/;
const dues = () =>
  Object.fromEntries(
    ITEMS.map(([name]) => {
      const row = within(main()).getByRole('link', { name, hidden: true }).closest('li')!;
      return [name, DUE.exec(row.textContent ?? '')?.[1]];
    }),
  );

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
const factorBox = (form: HTMLElement, label = 'Factor') =>
  within(form).getByRole<HTMLInputElement>('textbox', { name: label });
const radio = (form: HTMLElement, name: string) => within(form).getByRole('radio', { name });
const isOn = (form: HTMLElement, name: string) =>
  radio(form, name).getAttribute('aria-checked') === 'true';
const submit = (user: User, form: HTMLElement, name = 'Add') =>
  user.click(within(form).getByRole('button', { name }));
/** The words a field is described by, once they hold `said`. */
const describedBy = (form: HTMLElement, label: string, said: string) =>
  within(form).getByRole('textbox', { name: label, description: (text) => text.includes(said) });
/** What is said of how many items a coefficient is for, once there is a line to say it. */
const counted = (form: HTMLElement) =>
  within(form).queryAllByText(
    /^(Applies to \d+ items?\.|Not applied\.|Діє на \d+ \p{L}+\.|Не застосовано\.)$/u,
  )[0] ?? null;
const openNew = (heading = 'New coefficient', add = ADD) => {
  press(inMain(add));
  return formOf(heading);
};
const openChange = (name: string, heading = 'Change the coefficient') => {
  press(rowButton(name));
  return formOf(heading);
};
/** Adds one from the open library: its name, the factor as typed, and the switch if it is pressed. */
async function add(user: User, name: string, typed = '0.7', scope?: string) {
  const form = await openNew();
  await user.type(nameBox(form), name);
  await typeInto(user, factorBox(form), typed);
  if (scope) await user.click(radio(form, scope));
  await submit(user, form);
  await formGone();
}

// What the server holds and was sent.
const stored = (name: string) =>
  Object.values(server.state.coefficients).find(({ value }) => value.name === name);
/** The ops of one kind that reached the server, in their order. */
const sentOf = <Kind extends Op['op']>(kind: Kind) =>
  server.batches.flat().filter((op): op is Extract<Op, { op: Kind }> => op.op === kind);
const sentKinds = () => server.batches.flat().map(({ op }) => op);
const created = () => sentOf('coefficient.create').at(-1)!.coefficient.id;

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

// The undo message stands in the page, or in the sheet that is open over it.
const undoButton = (name = 'Undo') => screen.findByRole('button', { name });
const barOf = async (name = 'Undo') =>
  (await undoButton(name)).closest<HTMLElement>('[data-state]')!;
/** Whether the message is gone. jsdom plays no animation, so the end of one is told, by the name
 *  React listens for where there is no AnimationEvent. */
function isGone(action = 'Undo') {
  const bar = screen.queryByRole('button', { name: action, hidden: true })?.closest('[data-state]');
  if (!bar) return true;
  if (bar.getAttribute('data-state') === 'open') return false;
  fireEvent(bar, new Event('webkitAnimationEnd', { bubbles: true }));
  return screen.queryByRole('button', { name: action, hidden: true }) === null;
}

// What is said of what was added. The words of a row that landed in sight are said to a screen reader
// alone, in a polite region; what lands out of sight has a message, and Show.
const isAnnounced = (said: string) =>
  screen
    .queryAllByText(said)
    .some((one) => one.closest('.sr-only') && one.closest('[role="status"], [aria-live="polite"]'));
const showButton = (name = 'Show') => screen.queryByRole('button', { name });
const shown = (said: string, name = 'Show') =>
  waitFor(() => {
    const button = screen.getByRole('button', { name });
    expect(button.closest('[data-state]')?.textContent ?? '').toContain(said);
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

describe('the screen', () => {
  it.each([360, 768, 1440])(
    'has the title Coefficients, and one Add a coefficient on its line, at %i',
    async (width) => {
      await open(width);
      expect(h1().textContent).toBe('Coefficients');
      expect(addButtons()).toHaveLength(1);
      expect(h1().parentElement!.contains(inMain(ADD))).toBe(true);
    },
  );

  it.each([360, 767])('puts a link to Home over the title below 768, at %i', async (width) => {
    const app = await open(width);
    const link = within(main()).getByRole('link', { name: 'Home', hidden: true });
    expect(link.getAttribute('href')).toBe('/home');
    expect(follows(link, h1())).toBe(true);
    fireEvent.click(link);
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/home'), LEAVES);
  });

  it.each([768, 1440])('has no link to Home in the page from 768, at %i', async (width) => {
    await open(width);
    expect(within(main()).queryByRole('link', { name: 'Home', hidden: true })).toBeNull();
  });
});

describe('the library', () => {
  it.each([360, 768, 1440])('stands in two groups, the whole home first, at %i', async (width) => {
    await open(width);
    expect(outline()).toEqual([
      ['For the whole home', ['Hard water']],
      ['For single items', ['Hot weather', 'Large family']],
    ]);
  });

  it.each([
    ['Hard water', 'Every item', '0.8'],
    ['Hot weather', '3 items', '0.7'],
    ['Large family', 'Not applied', '1.25'],
  ])('says of %s %s and × %s, in the one button of its row', async (name, where, factor) => {
    await open();
    const row = rowButton(name);
    const text = row.textContent ?? '';
    expect(text).toContain(where);
    // A no-break space, so the factor is never broken.
    expect(text).toContain(`×\u00a0${factor}`);
    const sign = new RegExp(`${name}.*${where}.*×\\s${factor.replace('.', '\\.')}`, 's');
    expect(within(main()).getByRole('button', { name: sign, hidden: true })).toBe(row);
  });

  it.each<[string, string[], string[], string, string]>([
    ['single items alone', [], ['Cold snap'], 'For single items', 'For the whole home'],
    ['the whole home alone', ['Water'], [], 'For the whole home', 'For single items'],
  ])('leaves out the group that has no rows: %s', async (_, whole, single, kept, left) => {
    serve(named(whole, single));
    await open();
    expect(outline()).toEqual([[kept, [...whole, ...single]]]);
    expect(screen.queryByRole('heading', { name: left, hidden: true })).toBeNull();
  });

  it('orders the rows of each group by name, numbers by their value, not as they were added', async () => {
    serve(named(['Water 10', 'Water 2', 'Water 1'], ['Filter 10', 'Filter 2', 'Filter 1']));
    await open();
    expect(outline()).toEqual([
      ['For the whole home', ['Water 1', 'Water 2', 'Water 10']],
      ['For single items', ['Filter 1', 'Filter 2', 'Filter 10']],
    ]);
  });

  it('counts the live items that have it now: one that another device deleted is gone from the count', async () => {
    await open();
    expect(rowButton('Hot weather').textContent).toContain('3 items');
    write(server, { op: 'node.delete', nodeId: BRUSH });
    look();
    await waitFor(() => expect(rowButton('Hot weather').textContent).toContain('2 items'), LEAVES);
  });

  it('drops a coefficient that another device deleted, and its group when it was the last', async () => {
    await open();
    write(server, { op: 'coefficient.delete', coefficientId: HARD });
    look();
    await waitFor(
      () => expect(outline()).toEqual([['For single items', ['Hot weather', 'Large family']]]),
      LEAVES,
    );
  });
});

describe('the states', () => {
  it.each(['nodes', 'coefficients'])(
    'show no row, no Add and no word while the %s load, and Loading after a second',
    async (part) => {
      server.before = ({ path }) => (path.endsWith(`/${part}`) ? 'silent' : undefined);
      show();
      await title('Coefficients');
      expect(screen.queryByText('Loading')).toBeNull();
      await pass(1500);
      expect(screen.getByText('Loading')).toBeTruthy();
      expect(rowButtons()).toEqual([]);
      expect(addButtons()).toHaveLength(0);
      expect(screen.queryByText('No coefficients yet')).toBeNull();
    },
  );

  it('say there are none yet, with the one Add in the card and none on the title', async () => {
    serve(bare());
    show();
    const head = await screen.findByRole(
      'heading',
      { level: 2, name: 'No coefficients yet', hidden: true },
      LEAVES,
    );
    const card = head.parentElement!;
    expect(
      within(card).getByText(
        'A coefficient makes an interval shorter or longer: for hard water, for a large family.',
      ),
    ).toBeTruthy();
    expect(addButtons()).toHaveLength(1);
    expect(card.contains(inMain(ADD))).toBe(true);
    expect(h1().parentElement!.contains(inMain(ADD))).toBe(false);
    expect(screen.queryByRole('heading', { name: 'For single items', hidden: true })).toBeNull();

    press(inMain(ADD));
    await formOf('New coefficient');
  });

  it('make the title’s Add stand in place of the card’s once the first one is added', async () => {
    const user = person();
    serve(bare());
    show();
    await screen.findByText('No coefficients yet');
    await add(user, 'Cold snap');
    await waitFor(() => expect(rowButtons()).toHaveLength(1), LEAVES);
    expect(screen.queryByText('No coefficients yet')).toBeNull();
    expect(addButtons()).toHaveLength(1);
    expect(h1().parentElement!.contains(inMain(ADD))).toBe(true);
  });

  it.each(['nodes', 'coefficients'])(
    'say Not loaded. with Try again under the title when the %s did not come, with no row and no Add',
    async (part) => {
      server.before = ({ path }) => (path.endsWith(`/${part}`) ? 'down' : undefined);
      show();
      await pass(SILENCE);
      const line = await screen.findByText('Not loaded.');
      expect(follows(h1(), line)).toBe(true);
      expect(rowButtons()).toEqual([]);
      expect(addButtons()).toHaveLength(0);

      server.before = () => undefined;
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(rowButtons().length).toBeGreaterThan(0), LEAVES);
      expect(screen.queryByText('Not loaded.')).toBeNull();
      expect(addButtons()).toHaveLength(1);
    },
  );

  it.each(['nodes', 'coefficients'])(
    'say Not updated. over the rows, which stay, with Add, when a later read of the %s failed',
    async (part) => {
      await open();
      server.before = ({ path }) => (path.endsWith(`/${part}`) ? 'down' : undefined);
      look();
      await pass(SILENCE);
      const line = await screen.findByText('Not updated.');
      expect(follows(line, rowButton('Hard water'))).toBe(true);
      expect(rowButtons().map(nameOf)).toEqual(['Hard water', 'Hot weather', 'Large family']);
      expect(addButtons()).toHaveLength(1);
    },
  );

  it('say nothing of a history that did not come, and still count what each applies to', async () => {
    server.before = ({ path }) => (path.endsWith('/replacements') ? 'down' : undefined);
    await open();
    await pass(SILENCE);
    expect(screen.queryByText(/Not loaded|Not updated/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(rowButton('Hot weather').textContent).toContain('3 items');
    expect(addButtons()).toHaveLength(1);
  });

  it('say that the person has no access to the home, with no row and no Add', async () => {
    server.before = ({ path }) =>
      path.endsWith('/coefficients')
        ? new Response('{"error":"api.notAMember"}', { status: 403 })
        : undefined;
    show();
    await title('Coefficients');
    await screen.findByText('You no longer have access to this home.');
    expect(rowButtons()).toEqual([]);
    expect(addButtons()).toHaveLength(0);
  });

  it('say there is no connection over the rows, which stay', async () => {
    await open();
    connection('offline');
    const line = await screen.findByText('No connection.');
    expect(follows(line, rowButton('Hard water'))).toBe(true);
    expect(rowButtons()).toHaveLength(3);
    expect(addButtons()).toHaveLength(1);
  });

  it('keep Add working with no connection: the row stands, waits, and is sent once it is back', async () => {
    const user = person();
    await open();
    connection('offline');
    await add(user, 'Cold snap', '1,5');

    const row = rowButton('Cold snap');
    expect(within(row.closest('li')!).getByText('Waiting for a connection')).toBeTruthy();
    expect(screen.getAllByText('Waiting for a connection')).toHaveLength(1);
    await pass(1500);
    expect(sentOf('coefficient.create')).toEqual([]);

    connection('online');
    await waitFor(() => expect(sentOf('coefficient.create')).toHaveLength(1), LEAVES);
    await waitFor(() => expect(stored('Cold snap')?.value.factor).toBe(1.5), LEAVES);
    await waitFor(() => expect(screen.queryByText('Waiting for a connection')).toBeNull(), LEAVES);
  });

  it('keep Save working with no connection: the row shows the change and says it waits', async () => {
    const user = person();
    await open();
    connection('offline');
    const form = await openChange('Hot weather');
    await typeInto(user, factorBox(form), '0,75');
    await submit(user, form, 'Save');
    await formGone();

    expect(rowButton('Hot weather').textContent).toContain('×\u00a00.75');
    expect(
      within(rowButton('Hot weather').closest('li')!).getByText('Waiting for a connection'),
    ).toBeTruthy();
    expect(sentOf('coefficient.update')).toEqual([]);
    connection('online');
    await waitFor(() => expect(stored('Hot weather')?.value.factor).toBe(0.75), LEAVES);
  });

  it('keep Delete working with no connection: the row goes at once, and the delete is sent later', async () => {
    const user = person();
    await open();
    connection('offline');
    await submit(user, await openChange('Hot weather'), 'Delete');
    await formGone();

    expect(rowButtons().map(nameOf)).not.toContain('Hot weather');
    expect((await barOf()).textContent).toContain('Hot weather deleted (applied to 3 items)');
    expect(sentOf('coefficient.delete')).toEqual([]);
    connection('online');
    await waitFor(() => expect(stored('Hot weather')?.deleted).toBe(true), LEAVES);
  });
});

describe('adding a coefficient', () => {
  it.each([360, 768, 1440])(
    'opens New coefficient at %i: Name in focus, Factor with its hint and a decimal keypad, the switch on Single items, Add',
    async (width) => {
      await open(width);
      const form = await openNew();
      await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));
      expect(nameBox(form).value).toBe('');
      const field = within(form).getByRole('textbox', { name: 'Factor', description: HINT });
      expect(field.getAttribute('inputmode')).toBe('decimal');
      expect((field as HTMLInputElement).value).toBe('');

      const group = within(form).getByRole('radiogroup', { name: 'What it is for' });
      expect(
        within(group)
          .getAllByRole('radio')
          .map((one) => one.textContent?.trim()),
      ).toEqual(['The whole home', 'Single items']);
      expect(isOn(form, 'Single items')).toBe(true);
      expect(isOn(form, 'The whole home')).toBe(false);
      expect(within(form).getByRole('button', { name: 'Add' })).toBeTruthy();
      expect(within(form).queryByRole('button', { name: 'Save' })).toBeNull();
      expect(within(form).queryByRole('button', { name: 'Delete' })).toBeNull();
    },
  );

  it.each([
    ['0,7', 0.7],
    ['0.7', 0.7],
    ['0.1', 0.1],
    ['10', 10],
  ])(
    'sends one coefficient.create of the factor %s as %d, for single items',
    async (typed, factor) => {
      const user = person();
      await open();
      await add(user, '  Cold snap ', typed);
      await waitFor(() => expect(sentOf('coefficient.create')).toHaveLength(1), LEAVES);
      expect(sentKinds()).toEqual(['coefficient.create']);
      expect(sentOf('coefficient.create')[0]!.coefficient).toEqual({
        id: expect.any(String),
        name: 'Cold snap',
        factor,
        scope: 'item',
      });
      await waitFor(() => expect(stored('Cold snap')?.value.factor).toBe(factor), LEAVES);
      expect(groupOf('Cold snap')).toBe('For single items');
    },
  );

  it('sends scope home when The whole home is pressed, and the row stands in its group', async () => {
    const user = person();
    await open();
    await add(user, 'Cold snap', '0.9', 'The whole home');
    await waitFor(() => expect(sentOf('coefficient.create')).toHaveLength(1), LEAVES);
    expect(sentOf('coefficient.create')[0]!.coefficient).toMatchObject({ scope: 'home' });
    expect(groupOf('Cold snap')).toBe('For the whole home');
    expect(rowButton('Cold snap').textContent).toContain('Every item');
  });

  it('shows the new row before the server has answered', async () => {
    const user = person();
    await open();
    server.before = ({ path }) => (path === '/mutations' ? 'silent' : undefined);
    await add(user, 'Cold snap');
    expect(rowButton('Cold snap').textContent).toContain('Not applied');
    expect(stored('Cold snap')).toBeUndefined();
  });
});

describe('a mistake in the form', () => {
  it.each(['0,05', '11', 'abc', ''])(
    'of the factor %j is said under Factor on Add, takes the focus, and nothing is sent',
    async (typed) => {
      const user = person();
      await open();
      const form = await openNew();
      await user.type(nameBox(form), 'Cold snap');
      await typeInto(user, factorBox(form), typed);
      await submit(user, form);

      await waitFor(() => expect(describedBy(form, 'Factor', FACTOR_MISTAKE)).toBeTruthy());
      expect(factorBox(form).getAttribute('aria-invalid')).toBe('true');
      expect(follows(factorBox(form), within(form).getByText(FACTOR_MISTAKE))).toBe(true);
      await waitFor(() => expect(document.activeElement).toBe(factorBox(form)));
      await pass(1500);
      expect(server.batches).toEqual([]);
      expect(screen.getByRole('dialog', { name: 'New coefficient' })).toBe(form);
    },
  );

  it.each(['0,05', '11', 'abc', ''])(
    'of the factor %j is said under Factor on Save, and nothing is sent',
    async (typed) => {
      const user = person();
      await open();
      const form = await openChange('Hot weather');
      await typeInto(user, factorBox(form), typed);
      await submit(user, form, 'Save');

      await waitFor(() => expect(describedBy(form, 'Factor', FACTOR_MISTAKE)).toBeTruthy());
      expect(factorBox(form).getAttribute('aria-invalid')).toBe('true');
      await pass(1500);
      expect(server.batches).toEqual([]);
      expect(screen.getByRole('dialog', { name: 'Change the coefficient' })).toBe(form);
    },
  );

  it('goes once the factor is corrected, and Add then sends', async () => {
    const user = person();
    await open();
    const form = await openNew();
    await user.type(nameBox(form), 'Cold snap');
    await user.type(factorBox(form), '11');
    await submit(user, form);
    await within(form).findByText(FACTOR_MISTAKE);

    await typeInto(user, factorBox(form), '1.1');
    await waitFor(() => expect(within(form).queryByText(FACTOR_MISTAKE)).toBeNull());
    expect(factorBox(form).getAttribute('aria-invalid')).toBeNull();
    await submit(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('coefficient.create')).toHaveLength(1), LEAVES);
  });

  it('of an empty name is said under Name, and nothing is sent', async () => {
    const user = person();
    await open();
    const form = await openNew();
    await typeInto(user, factorBox(form), '0.8');
    await submit(user, form);

    await waitFor(() => expect(describedBy(form, 'Name', NO_NAME)).toBeTruthy());
    expect(nameBox(form).getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it('of a name and a factor both wrong is said under both, with the focus on the name', async () => {
    const user = person();
    await open();
    const form = await openNew();
    await typeInto(user, factorBox(form), 'abc');
    await submit(user, form);

    await waitFor(() => expect(describedBy(form, 'Name', NO_NAME)).toBeTruthy());
    expect(describedBy(form, 'Factor', FACTOR_MISTAKE)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));
    expect(server.batches).toEqual([]);
  });

  it('of text the server could never store is told under Name at once, and nothing is sent', async () => {
    const user = person();
    await open();
    const form = await openNew();
    fireEvent.change(nameBox(form), { target: { value: 'cut \u0000' } });
    await typeInto(user, factorBox(form), '0.8');
    await submit(user, form);

    await waitFor(() =>
      expect(
        describedBy(form, 'Name', "The text has a character that can't be saved. Type it again."),
      ).toBeTruthy(),
    );
    await pass(1500);
    expect(server.batches).toEqual([]);
  });
});

describe('changing a coefficient', () => {
  it.each([
    ['Hard water', '0.8', 'The whole home'],
    ['Hot weather', '0.7', 'Single items'],
    ['Large family', '1.25', 'Single items'],
  ])(
    'opens %s as Change the coefficient with its name, its factor as English writes it (%s), and its scope (%s)',
    async (name, factor, scope) => {
      await open();
      const form = await openChange(name);
      expect(nameBox(form).value).toBe(name);
      await waitFor(() => expect(document.activeElement).toBe(nameBox(form)));
      expect(factorBox(form).value).toBe(factor);
      expect(within(form).getByRole('textbox', { name: 'Factor', description: HINT })).toBeTruthy();
      expect(isOn(form, scope)).toBe(true);
      expect(within(form).getByRole('button', { name: 'Save' })).toBeTruthy();
      expect(within(form).getByRole('button', { name: 'Delete' })).toBeTruthy();
      expect(within(form).queryByRole('button', { name: 'Add' })).toBeNull();
    },
  );

  it('saves a new name alone with one coefficient.update of the name', async () => {
    const user = person();
    await open();
    const form = await openChange('Hot weather');
    await typeInto(user, nameBox(form), '  Heat wave ');
    await submit(user, form, 'Save');
    await formGone();

    await waitFor(() => expect(sentOf('coefficient.update')).toHaveLength(1), LEAVES);
    expect(sentKinds()).toEqual(['coefficient.update']);
    expect(sentOf('coefficient.update')[0]).toMatchObject({ coefficientId: HEAT });
    expect(sentOf('coefficient.update')[0]!.fields).toEqual({ name: 'Heat wave' });
    await waitFor(() => expect(server.state.coefficients[HEAT]!.value.name).toBe('Heat wave'));
  });

  it.each([
    ['0,75', 0.75],
    ['0.75', 0.75],
  ])('saves the factor %s alone as %d', async (typed, factor) => {
    const user = person();
    await open();
    const form = await openChange('Hot weather');
    await typeInto(user, factorBox(form), typed);
    await submit(user, form, 'Save');
    await formGone();

    await waitFor(() => expect(sentOf('coefficient.update')).toHaveLength(1), LEAVES);
    expect(sentOf('coefficient.update')[0]!.fields).toEqual({ factor });
    expect(rowButton('Hot weather').textContent).toContain('×\u00a00.75');
  });

  it('saves the scope alone, and the row moves to the other group', async () => {
    const user = person();
    await open();
    const form = await openChange('Hot weather');
    await user.click(radio(form, 'The whole home'));
    await submit(user, form, 'Save');
    await formGone();

    await waitFor(() => expect(sentOf('coefficient.update')).toHaveLength(1), LEAVES);
    expect(sentOf('coefficient.update')[0]!.fields).toEqual({ scope: 'home' });
    expect(groupOf('Hot weather')).toBe('For the whole home');
    expect(rowButton('Hot weather').textContent).toContain('Every item');
  });

  it('saves a name, a factor and a scope changed together in one op', async () => {
    const user = person();
    await open();
    const form = await openChange('Large family');
    await typeInto(user, nameBox(form), 'Big family');
    await typeInto(user, factorBox(form), '1,5');
    await user.click(radio(form, 'The whole home'));
    await submit(user, form, 'Save');
    await formGone();

    await waitFor(() => expect(sentOf('coefficient.update')).toHaveLength(1), LEAVES);
    expect(sentKinds()).toEqual(['coefficient.update']);
    expect(sentOf('coefficient.update')[0]).toMatchObject({
      coefficientId: FAMILY,
      fields: { name: 'Big family', factor: 1.5, scope: 'home' },
    });
  });

  it('sends nothing, and closes, when nothing was changed', async () => {
    const user = person();
    await open();
    await submit(user, await openChange('Hot weather'), 'Save');
    await formGone();
    await pass(2000);

    expect(server.batches).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByText(/not saved/)).toBeNull();
  });

  it('counts spaces round the name, and the same factor written another way, as no change', async () => {
    const user = person();
    await open();
    const form = await openChange('Hot weather');
    await typeInto(user, nameBox(form), '  Hot weather ');
    await typeInto(user, factorBox(form), '0,70');
    await submit(user, form, 'Save');
    await formGone();
    await pass(2000);
    expect(server.batches).toEqual([]);
  });
});

describe('what a coefficient is for, counted in the form', () => {
  it('says how many items Hot weather applies to, and for the choice in sight: the whole home counts every live item, and back restores it', async () => {
    const user = person();
    await open();
    const form = await openChange('Hot weather');
    expect(counted(form)?.textContent).toBe('Applies to 3 items.');
    expect(
      follows(within(form).getByRole('radiogroup', { name: 'What it is for' }), counted(form)!),
    ).toBe(true);

    await user.click(radio(form, 'The whole home'));
    await waitFor(() => expect(counted(form)?.textContent).toBe('Applies to 4 items.'));
    await user.click(radio(form, 'Single items'));
    await waitFor(() => expect(counted(form)?.textContent).toBe('Applies to 3 items.'));
    // Looking is no change.
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it('says Not applied. for one that no item has, and 4 items once it is for the whole home', async () => {
    const user = person();
    await open();
    const form = await openChange('Large family');
    expect(counted(form)?.textContent).toBe('Not applied.');
    await user.click(radio(form, 'The whole home'));
    await waitFor(() => expect(counted(form)?.textContent).toBe('Applies to 4 items.'));
    await user.click(radio(form, 'Single items'));
    await waitFor(() => expect(counted(form)?.textContent).toBe('Not applied.'));
  });

  it('says 4 items of one for the whole home, and Not applied. once Single items is in sight, since no item has it', async () => {
    const user = person();
    await open();
    const form = await openChange('Hard water');
    expect(counted(form)?.textContent).toBe('Applies to 4 items.');
    await user.click(radio(form, 'Single items'));
    await waitFor(() => expect(counted(form)?.textContent).toBe('Not applied.'));
    await user.click(radio(form, 'The whole home'));
    await waitFor(() => expect(counted(form)?.textContent).toBe('Applies to 4 items.'));
  });

  it('counts the live items only, as they are now', async () => {
    const user = person();
    await open();
    write(server, { op: 'node.delete', nodeId: BRUSH });
    look();
    await waitFor(() => expect(rowButton('Hot weather').textContent).toContain('2 items'), LEAVES);
    const form = await openChange('Hot weather');
    expect(counted(form)?.textContent).toBe('Applies to 2 items.');
    await user.click(radio(form, 'The whole home'));
    await waitFor(() => expect(counted(form)?.textContent).toBe('Applies to 3 items.'));
  });

  it('is not in the form of a new one, whatever is pressed', async () => {
    const user = person();
    await open();
    const form = await openNew();
    expect(counted(form)).toBeNull();
    await user.click(radio(form, 'The whole home'));
    await pass(300);
    expect(counted(form)).toBeNull();
  });
});

describe('what a coefficient does to the due dates [R-ITEM-4]', () => {
  /** Supplies, then the library from it, empty. */
  async function beginAtSupplies() {
    serve(bare());
    const app = show('/supplies');
    await title('Supplies');
    await waitFor(() => expect(dues()).toEqual(BASE), LEAVES);
    await act(() => app.router.navigate({ to: ADDRESS }));
    await title('Coefficients');
    await screen.findByText('No coefficients yet');
    return app;
  }

  it('for the whole home changes the due date of every item', async () => {
    const user = person();
    await beginAtSupplies();
    await add(user, 'Hard water', '0,5', 'The whole home');
    await waitFor(() => expect(sentOf('coefficient.create')).toHaveLength(1), LEAVES);
    expect(sentOf('coefficient.create')[0]!.coefficient).toMatchObject({
      factor: 0.5,
      scope: 'home',
    });

    await goTo('Supplies', 'Supplies');
    await waitFor(() => expect(dues()).toEqual(HALVED), LEAVES);
  });

  it('for single items changes none, until another device ticks it for an item: that one alone changes', async () => {
    const user = person();
    await beginAtSupplies();
    await add(user, 'Cold snap', '0,5');
    await waitFor(() => expect(stored('Cold snap')).toBeDefined(), LEAVES);

    await goTo('Supplies', 'Supplies');
    await pass(1500);
    expect(dues()).toEqual(BASE);

    write(server, { op: 'node.update', nodeId: FILTER, fields: { coefficientIds: [created()] } });
    look();
    await waitFor(() => expect(dues()).toEqual({ ...BASE, Filter: HALVED.Filter }), LEAVES);
  });
});

describe('deleting a coefficient', () => {
  it('is at once: the form closes with no question, the row goes, and the message says how many items it applied to', async () => {
    const user = person();
    await open();
    server.before = ({ path }) => (path === '/mutations' ? 'silent' : undefined);
    await submit(user, await openChange('Hot weather'), 'Delete');
    await formGone();
    expect(screen.queryByRole('alertdialog')).toBeNull();

    expect(rowButtons().map(nameOf)).not.toContain('Hot weather');
    const bar = await barOf();
    expect(bar.textContent).toContain('Hot weather deleted (applied to 3 items)');
    expect(within(bar).getByRole('button', { name: 'Undo' })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(server.state.coefficients[HEAT]!.deleted).toBe(false);
    // A delete waits, as every one does.
    await pass(6000);
    expect(isGone()).toBe(false);
    press(within(bar).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
  });

  it('sends one coefficient.delete', async () => {
    const user = person();
    await open();
    await submit(user, await openChange('Hot weather'), 'Delete');
    await formGone();
    await waitFor(() => expect(stored('Hot weather')?.deleted).toBe(true), LEAVES);
    expect(sentKinds()).toEqual(['coefficient.delete']);
    expect(sentOf('coefficient.delete')[0]).toMatchObject({ coefficientId: HEAT });
  });

  it('counts the items at the moment it is deleted', async () => {
    const user = person();
    await open();
    write(server, { op: 'node.update', nodeId: BATTERY, fields: { coefficientIds: [HEAT] } });
    look();
    await waitFor(() => expect(rowButton('Hot weather').textContent).toContain('4 items'), LEAVES);
    await submit(user, await openChange('Hot weather'), 'Delete');
    await formGone();
    expect((await barOf()).textContent).toContain('Hot weather deleted (applied to 4 items)');
  });

  it.each([
    ['one that applies to nothing', 'Large family'],
    ['one for the whole home', 'Hard water'],
  ])('says %s with no brackets', async (_, name) => {
    const user = person();
    await open();
    await submit(user, await openChange(name), 'Delete');
    await formGone();
    const said = (await barOf()).textContent ?? '';
    expect(said).toContain(`${name} deleted`);
    expect(said).not.toContain('(');
  });

  it('is taken back by Undo with one coefficient.restore: the row is back, as it was, with the focus', async () => {
    const user = person();
    await open();
    const before = outline();
    await submit(user, await openChange('Hot weather'), 'Delete');
    await formGone();
    await waitFor(() => expect(stored('Hot weather')?.deleted).toBe(true), LEAVES);

    press(await undoButton());
    await waitFor(() => expect(outline()).toEqual(before));
    expect(rowButton('Hot weather').textContent).toContain('3 items');
    await waitFor(() => expect(document.activeElement).toBe(rowButton('Hot weather')));
    await waitFor(() => expect(stored('Hot weather')?.deleted).toBe(false), LEAVES);
    expect(sentOf('coefficient.restore')).toMatchObject([{ coefficientId: HEAT }]);
    await waitFor(() => expect(isGone()).toBe(true));
  });

  it('is taken back by Undo over another screen, and applies to the same items again [R-ITEM-4]', async () => {
    const user = person();
    const app = show('/supplies');
    await title('Supplies');
    // Every row has its date once the list is drawn.
    await waitFor(() => expect(Object.values(dues()).every(Boolean)).toBe(true), LEAVES);
    const before = dues();

    await act(() => app.router.navigate({ to: ADDRESS }));
    await title('Coefficients');
    await waitFor(() => expect(rowButtons().length).toBeGreaterThan(0), LEAVES);
    await submit(user, await openChange('Hot weather'), 'Delete');
    await formGone();

    await goTo('Supplies', 'Supplies');
    // The three it was ticked on come back to their own interval, and the fourth never changed.
    await waitFor(() => {
      const now = dues();
      expect(now.Battery).toBe(before.Battery);
      for (const name of ['Filter', 'Towel', 'Brush']) expect(now[name]).not.toBe(before[name]);
    }, LEAVES);

    press(await undoButton());
    await waitFor(() => expect(dues()).toEqual(before), LEAVES);
    expect(sentOf('coefficient.restore')).toMatchObject([{ coefficientId: HEAT }]);
  });
});

describe('a delete that has not reached the server', () => {
  it.each([
    ['the session has ended', 401, 'auth.sessionExpired', 'Sign in'],
    ['the server does not answer', 503, 'api.unavailable', 'Try again'],
  ])(
    'says Not saved. by its name over the rows when %s, since its row is gone',
    async (_, status, error, step) => {
      const user = person();
      await open();
      server.before = ({ path }) =>
        path === '/mutations'
          ? new Response(JSON.stringify({ error }), { status: status as number })
          : undefined;
      await submit(user, await openChange('Hot weather'), 'Delete');
      await formGone();
      await pass(SILENCE);

      const alert = await alertSaying('Not saved.');
      expect(boxOf(alert, 'Hot weather')).not.toBeNull();
      expect(within(alert).getByRole('button', { name: step as string })).toBeTruthy();
      expect(follows(alert, rowButton('Hard water'))).toBe(true);
      expect(rowButtons().map(nameOf)).not.toContain('Hot weather');
    },
  );

  it('says it over the empty card too, once the last one is deleted', async () => {
    const user = person();
    serve(named([], ['Cold snap']));
    await open();
    server.before = ({ path }) => (path === '/mutations' ? 'down' : undefined);
    await submit(user, await openChange('Cold snap'), 'Delete');
    await formGone();
    await pass(SILENCE);

    const alert = await alertSaying('Not saved.');
    expect(boxOf(alert, 'Cold snap')).not.toBeNull();
    expect(follows(alert, headingOf('No coefficients yet'))).toBe(true);
  });

  it('waits by its name with no connection, and says nothing once it is sent', async () => {
    const user = person();
    await open();
    connection('offline');
    await submit(user, await openChange('Hot weather'), 'Delete');
    await formGone();
    expect(
      boxOf(await screen.findByText('Waiting for a connection'), 'Hot weather'),
    ).not.toBeNull();

    connection('online');
    await waitFor(() => expect(stored('Hot weather')?.deleted).toBe(true), LEAVES);
    await waitFor(() => expect(screen.queryByText('Waiting for a connection')).toBeNull(), LEAVES);
  });
});

describe('the message of a delete', () => {
  const CLOCK = "This device's clock is fast. Correct it and try again.";

  it('says over any screen that its undo was refused, and Try again brings the coefficient back', async () => {
    const user = person();
    const app = await open();
    await submit(user, await openChange('Hot weather'), 'Delete');
    await formGone();
    await waitFor(() => expect(stored('Hot weather')?.deleted).toBe(true), LEAVES);
    // Another change is refused for the clock, and holds every one after it.
    refuse('op.stampAhead');
    await act(async () => {
      myHome.change((base) => ({ ...base, op: 'home.update', fields: { name: 'Flat' } }));
    });
    await waitFor(() => expect(server.batches.at(-1)?.[0]?.op).toBe('home.update'), LEAVES);
    await pass(100);
    await act(() => app.router.navigate({ to: '/supplies' }));
    await title('Supplies');

    press(await undoButton());
    const alert = await alertSaying("Couldn't undo.");
    expect(alert.textContent).toContain(CLOCK);
    expect(sentOf('coefficient.restore')).toEqual([]);

    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(stored('Hot weather')?.deleted).toBe(false), LEAVES);
  });

  it('goes once the server refuses the delete, since the row is back and says so', async () => {
    const user = person();
    await open();
    refuse('op.invalidEntity', 'coefficient.delete');
    await submit(user, await openChange('Hot weather'), 'Delete');
    await formGone();

    const alert = await alertSaying('Not deleted.');
    expect(rowButton('Hot weather').closest('li')!.contains(alert)).toBe(true);
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
  });

  it('goes with the next change', async () => {
    const user = person();
    await open();
    await submit(user, await openChange('Hot weather'), 'Delete');
    await formGone();
    await undoButton();
    const form = await openChange('Large family');
    await typeInto(user, factorBox(form), '2');
    await submit(user, form, 'Save');
    await formGone();
    await waitFor(() => expect(isGone()).toBe(true), LEAVES);
  });
});

describe('what an add says of where it went', () => {
  it('marks its row when it lands in sight: no message, and the words are told to a screen reader alone', async () => {
    const user = person();
    await open();
    await add(user, 'Cold snap');
    await waitFor(() => expect(sentOf('coefficient.create')).toHaveLength(1), LEAVES);

    const row = main().querySelector(`[data-nodes~="${created()}"]`);
    expect(row).not.toBeNull();
    expect(row!.contains(rowButton('Cold snap'))).toBe(true);
    await waitFor(() => expect(isAnnounced('Cold snap added')).toBe(true), LEAVES);
    await pass(1000);
    expect(showButton()).toBeNull();
    // Told once, and in no message on screen.
    expect(screen.queryAllByText('Cold snap added')).toHaveLength(1);
  });

  it('gives a message with Show when it lands out of sight, which brings the focus to its row', async () => {
    const user = person();
    const app = await open();
    belowTheFold();
    await add(user, 'Cold snap');

    const button = await shown('Cold snap added');
    // It has no close button: it goes by itself.
    expect(
      within(button.closest('[data-state]') as HTMLElement).getAllByRole('button'),
    ).toHaveLength(1);
    press(button);
    await waitFor(() => expect(app.router.state.location.pathname).toBe(ADDRESS), LEAVES);
    await waitFor(() => expect(document.activeElement).toBe(rowButton('Cold snap')), LEAVES);
    await waitFor(() => expect(isGone('Show')).toBe(true), LEAVES);
  });

  it('is shown from another screen: Show opens the library, with the focus on its row', async () => {
    const user = person();
    const app = await open();
    belowTheFold();
    await add(user, 'Cold snap');
    await shown('Cold snap added');
    await act(() => app.router.navigate({ to: '/supplies' }));
    await title('Supplies');

    press(await shown('Cold snap added'));
    await waitFor(() => expect(app.router.state.location.pathname).toBe(ADDRESS), LEAVES);
    await waitFor(() => expect(document.activeElement).toBe(rowButton('Cold snap')), LEAVES);
  });
});

describe('where focus goes once a form is closed', () => {
  it('is on the row after Save, which stands where its new name puts it', async () => {
    const user = person();
    await open();
    const form = await openChange('Hot weather');
    await typeInto(user, nameBox(form), 'Zero frost');
    await submit(user, form, 'Save');
    await formGone();
    await waitFor(() => expect(document.activeElement).toBe(rowButton('Zero frost')));
    expect(rowButtons().map(nameOf)).toEqual(['Hard water', 'Large family', 'Zero frost']);
  });

  it('is on the row after Save even when its new scope has moved it to the other group', async () => {
    const user = person();
    await open();
    const form = await openChange('Hot weather');
    await user.click(radio(form, 'The whole home'));
    await submit(user, form, 'Save');
    await formGone();
    await waitFor(() => expect(groupOf('Hot weather')).toBe('For the whole home'));
    await waitFor(() => expect(document.activeElement).toBe(rowButton('Hot weather')));
  });

  it.each([
    ['the first of its group', 'Hot weather', 'Large family'],
    ['the last', 'Large family', 'Hot weather'],
    ['the only one of its group', 'Hard water', 'Hot weather'],
  ])('is on the next row, else the one before, once %s is deleted', async (_, deleted, next) => {
    const user = person();
    await open();
    await submit(user, await openChange(deleted), 'Delete');
    await formGone();
    await waitFor(() => expect(document.activeElement).toBe(rowButton(next)));
  });
});

describe('a form closed with something typed in it', () => {
  it('says the name was not saved, and Undo gives the form back as it was, its switch included', async () => {
    const user = person();
    await open();
    const form = await openNew();
    await user.click(radio(form, 'The whole home'));
    await user.type(nameBox(form), 'Cold snap');
    await user.type(factorBox(form), '0.9');
    await user.keyboard('{Escape}');
    await formGone();

    expect(await screen.findByText('Cold snap not saved')).toBeTruthy();
    await pass(1500);
    expect(server.batches).toEqual([]);
    press(await undoButton());
    const again = await formOf('New coefficient');
    expect(nameBox(again).value).toBe('Cold snap');
    expect(factorBox(again).value).toBe('0.9');
    expect(isOn(again, 'The whole home')).toBe(true);
  });

  it('names the form when no name was typed', async () => {
    const user = person();
    await open();
    const form = await openNew();
    await user.type(factorBox(form), '0.9');
    await user.keyboard('{Escape}');
    await formGone();
    expect(await screen.findByText('New coefficient not saved')).toBeTruthy();
  });

  it('says the same of a change, and Undo gives back the new name', async () => {
    const user = person();
    await open();
    const form = await openChange('Hot weather');
    await typeInto(user, nameBox(form), 'Heat wave');
    await user.keyboard('{Escape}');
    await formGone();

    expect(await screen.findByText('Heat wave not saved')).toBeTruthy();
    press(await undoButton());
    const again = await formOf('Change the coefficient');
    expect(nameBox(again).value).toBe('Heat wave');
    await pass(1500);
    expect(server.batches).toEqual([]);
  });

  it.each([
    ['Add', 'New coefficient'],
    ['Hot weather', 'Change the coefficient'],
  ])('says nothing when nothing was typed in the form opened from %s', async (opener, heading) => {
    await open();
    press(opener === 'Add' ? inMain(ADD) : rowButton(opener));
    await formOf(heading);
    await userEvent.keyboard('{Escape}');
    await formGone();
    await pass(1500);
    expect(screen.queryByText(/not saved/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});

describe('a change the server refused', () => {
  it('stands under its row as The change was undone. with the reason, the row as it was, and Edit gives the form back as typed', async () => {
    const user = person();
    await open();
    refuse('op.tooLarge', 'coefficient.update');
    const form = await openChange('Hot weather');
    await typeInto(user, nameBox(form), 'Hot summer');
    await submit(user, form, 'Save');
    await formGone();

    const alert = await alertSaying('The change was undone.');
    expect(alert.textContent).toContain(TOO_MUCH);
    expect(rowButton('Hot weather').closest('li')!.contains(alert)).toBe(true);
    expect(rowButtons().map(nameOf)).not.toContain('Hot summer');

    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Edit' }));
    const again = await formOf('Change the coefficient');
    expect(nameBox(again).value).toBe('Hot summer');
  });

  it('is an add that has no row to stand on: a card named by what was typed, on whichever screen is open', async () => {
    const user = person();
    const app = await open();
    refuse('op.tooLarge', 'coefficient.create');
    await add(user, 'Cold snap', '0.7', 'The whole home');

    const alert = await alertSaying('Not added.');
    expect(alert.textContent).toContain(TOO_MUCH);
    const card = boxOf(alert, 'Cold snap');
    expect(card).not.toBeNull();
    expect(rowButtons().map(nameOf)).not.toContain('Cold snap');
    expect(follows(card!, headingOf('For single items'))).toBe(true);

    await act(() => app.router.navigate({ to: '/supplies' }));
    await title('Supplies');
    const there = await alertSaying('Not added.');
    expect(boxOf(there, 'Cold snap')).not.toBeNull();
  });

  it('gives the form back from its card with everything typed, and what is sent then is added', async () => {
    const user = person();
    await open();
    refuse('op.tooLarge', 'coefficient.create');
    await add(user, 'Cold snap', '0.7', 'The whole home');
    const alert = await alertSaying('Not added.');
    server.before = () => undefined;
    press(within(boxOf(alert, 'Cold snap')!).getByRole('button', { name: 'Edit' }));

    const form = await formOf('New coefficient');
    expect(nameBox(form).value).toBe('Cold snap');
    expect(factorBox(form).value).toBe('0.7');
    expect(isOn(form, 'The whole home')).toBe(true);
    await submit(user, form);
    await formGone();
    await waitFor(
      () => expect(stored('Cold snap')?.value).toMatchObject({ scope: 'home' }),
      LEAVES,
    );
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });
});

describe('a coefficient deleted on another device while its form is open', () => {
  it('keeps the form open on Save and says the refusal in it, and sends nothing', async () => {
    const user = person();
    await open();
    const form = await openChange('Hot weather');
    write(server, { op: 'coefficient.delete', coefficientId: HEAT });
    look();
    await waitFor(() => expect(rowButtons().map(nameOf)).not.toContain('Hot weather'), LEAVES);

    await typeInto(user, nameBox(form), 'Hot summer');
    await submit(user, form, 'Save');
    const alert = await within(form).findByRole('alert');
    expect(alert.textContent).toContain('The change was undone.');
    expect(alert.textContent).toContain("The server couldn't find this record.");
    expect(nameBox(form).value).toBe('Hot summer');
    expect(screen.getByRole('dialog', { name: 'Change the coefficient' })).toBe(form);
    expect(sentOf('coefficient.update')).toEqual([]);
  });
});

describe('in Ukrainian', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    serve(stocked(UK));
  });
  const ADD_UK = 'Додати коефіцієнт';

  it('has the title, Додати коефіцієнт on its line, and Дім over it on a phone', async () => {
    await open(360, 'Коефіцієнти');
    expect(h1().parentElement!.contains(inMain(ADD_UK))).toBe(true);
    const link = within(main()).getByRole('link', { name: 'Дім', hidden: true });
    expect(link.getAttribute('href')).toBe('/home');
  });

  it('has the groups and the rows in its words, the factor with a comma and a no-break space', async () => {
    await open(1440, 'Коефіцієнти');
    expect(outline()).toEqual([
      ['Для всього дому', ['Жорстка вода']],
      ['Для окремих речей', ['Велика сім’я', 'Спека']],
    ]);
    const says = (name: string, where: string, factor: string) => {
      const text = rowButton(name).textContent ?? '';
      expect(text).toContain(where);
      expect(text).toContain(`×\u00a0${factor}`);
    };
    says('Жорстка вода', 'Усі речі', '0,8');
    says('Спека', '3 речі', '0,7');
    says('Велика сім’я', 'Не застосовано', '1,25');
  });

  it('orders the rows by the Ukrainian alphabet, not by code point nor as they were added', async () => {
    serve(named([], ['Їжа', 'Алергія', 'Басейн']));
    await open(1440, 'Коефіцієнти');
    expect(outline()).toEqual([['Для окремих речей', ['Алергія', 'Басейн', 'Їжа']]]);
  });

  it('says there are none yet in its words, with one Додати коефіцієнт', async () => {
    serve(bare());
    show();
    const head = await screen.findByRole(
      'heading',
      { level: 2, name: 'Коефіцієнтів ще немає', hidden: true },
      LEAVES,
    );
    expect(
      within(head.parentElement!).getByText(
        'Коефіцієнт робить строк коротшим чи довшим: для жорсткої води, для великої сім’ї.',
      ),
    ).toBeTruthy();
    expect(addButtons(ADD_UK)).toHaveLength(1);
  });

  it('says Не завантажено. with Спробувати ще раз when the coefficients did not come', async () => {
    server.before = ({ path }) => (path.endsWith('/coefficients') ? 'down' : undefined);
    show();
    await pass(SILENCE);
    await screen.findByText('Не завантажено.');
    expect(screen.getByRole('button', { name: 'Спробувати ще раз' })).toBeTruthy();
    expect(addButtons(ADD_UK)).toHaveLength(0);
  });

  it('has the form in its words: Назва, Множник with its hint, Для чого, Додати', async () => {
    await open(1440, 'Коефіцієнти');
    const form = await openNew('Новий коефіцієнт', ADD_UK);
    expect(nameBox(form, 'Назва')).toBeTruthy();
    expect(
      within(form).getByRole('textbox', {
        name: 'Множник',
        description: 'Менше 1: міняти частіше. Більше 1: рідше.',
      }),
    ).toBeTruthy();
    const group = within(form).getByRole('radiogroup', { name: 'Для чого' });
    expect(
      within(group)
        .getAllByRole('radio')
        .map((one) => one.textContent?.trim()),
    ).toEqual(['Весь дім', 'Окремі речі']);
    expect(isOn(form, 'Окремі речі')).toBe(true);
    expect(within(form).getByRole('button', { name: 'Додати' })).toBeTruthy();
  });

  it.each(['0,05', '11', 'abc', ''])(
    'says a factor of %j in its words, and a comma or a point is taken when typed',
    async (typed) => {
      const user = person();
      await open(1440, 'Коефіцієнти');
      const form = await openNew('Новий коефіцієнт', ADD_UK);
      await user.type(nameBox(form, 'Назва'), 'Холод');
      await typeInto(user, factorBox(form, 'Множник'), typed);
      await submit(user, form, 'Додати');
      await waitFor(() =>
        expect(
          describedBy(form, 'Множник', 'Вкажіть число від 0,1 до 10, як-от 0,8.'),
        ).toBeTruthy(),
      );
      expect(server.batches).toEqual([]);

      await typeInto(user, factorBox(form, 'Множник'), '0.9');
      await submit(user, form, 'Додати');
      await formGone();
      await waitFor(() => expect(sentOf('coefficient.create')).toHaveLength(1), LEAVES);
      expect(sentOf('coefficient.create')[0]!.coefficient).toMatchObject({
        name: 'Холод',
        factor: 0.9,
      });
    },
  );

  it('says an empty name in its words', async () => {
    const user = person();
    await open(1440, 'Коефіцієнти');
    const form = await openNew('Новий коефіцієнт', ADD_UK);
    await typeInto(user, factorBox(form, 'Множник'), '0,8');
    await submit(user, form, 'Додати');
    await waitFor(() => expect(describedBy(form, 'Назва', 'Вкажіть назву.')).toBeTruthy());
  });

  it('writes the factor of a change with a comma, counts in its words, and has Зберегти and Видалити', async () => {
    const user = person();
    await open(1440, 'Коефіцієнти');
    const form = await openChange('Жорстка вода', 'Змінити коефіцієнт');
    expect(nameBox(form, 'Назва').value).toBe('Жорстка вода');
    expect(factorBox(form, 'Множник').value).toBe('0,8');
    expect(isOn(form, 'Весь дім')).toBe(true);
    expect(counted(form)?.textContent).toBe('Діє на 4 речі.');
    expect(within(form).getByRole('button', { name: 'Зберегти' })).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'Видалити' })).toBeTruthy();

    await user.click(radio(form, 'Окремі речі'));
    await waitFor(() => expect(counted(form)?.textContent).toBe('Не застосовано.'));
  });

  it('counts three items in its words for the one on three', async () => {
    await open(1440, 'Коефіцієнти');
    const form = await openChange('Спека', 'Змінити коефіцієнт');
    expect(counted(form)?.textContent).toBe('Діє на 3 речі.');
  });

  it('says what was deleted in its words, with the count in brackets and Повернути', async () => {
    const user = person();
    await open(1440, 'Коефіцієнти');
    await submit(user, await openChange('Спека', 'Змінити коефіцієнт'), 'Видалити');
    await formGone();
    expect((await barOf('Повернути')).textContent).toContain('Видалено: Спека (діяв на 3 речі)');

    press(await undoButton('Повернути'));
    await waitFor(() => expect(rowButton('Спека').textContent).toContain('3 речі'));
    await waitFor(() => expect(sentOf('coefficient.restore')).toHaveLength(1), LEAVES);
  });

  it.each(['Велика сім’я', 'Жорстка вода'])('says %s deleted with no brackets', async (name) => {
    const user = person();
    await open(1440, 'Коефіцієнти');
    await submit(user, await openChange(name, 'Змінити коефіцієнт'), 'Видалити');
    await formGone();
    const said = (await barOf('Повернути')).textContent ?? '';
    expect(said).toContain(`Видалено: ${name}`);
    expect(said).not.toContain('(');
  });

  it('says what was not saved in its words, and Повернути gives the form back', async () => {
    const user = person();
    await open(1440, 'Коефіцієнти');
    const form = await openNew('Новий коефіцієнт', ADD_UK);
    await user.type(nameBox(form, 'Назва'), 'Холод');
    await user.keyboard('{Escape}');
    await formGone();
    expect(await screen.findByText('Не збережено: Холод')).toBeTruthy();
    press(await undoButton('Повернути'));
    expect(nameBox(await formOf('Новий коефіцієнт'), 'Назва').value).toBe('Холод');
  });

  it('says what was added in sight to a screen reader alone, and out of sight with Показати', async () => {
    const user = person();
    await open(1440, 'Коефіцієнти');
    const first = await openNew('Новий коефіцієнт', ADD_UK);
    await user.type(nameBox(first, 'Назва'), 'Холод');
    await typeInto(user, factorBox(first, 'Множник'), '0,9');
    await submit(user, first, 'Додати');
    await formGone();
    await waitFor(() => expect(isAnnounced('Додано: Холод')).toBe(true), LEAVES);
    expect(showButton('Показати')).toBeNull();

    belowTheFold();
    const second = await openNew('Новий коефіцієнт', ADD_UK);
    await user.type(nameBox(second, 'Назва'), 'Дощ');
    await typeInto(user, factorBox(second, 'Множник'), '0,9');
    await submit(user, second, 'Додати');
    await formGone();
    await shown('Додано: Дощ', 'Показати');
  });
});
