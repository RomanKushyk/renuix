// @vitest-environment jsdom
import { OpSchema, send, startClock, type Clock, type Op, type Replacement } from '@renuix/core';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, OLENA, T, fakeServer } from '../home/fake-server';
import { forgetHomes, resumeHomes } from '../home/use-home';
import { FormPlace } from '../parts/form';
import { type Changed, ReplacementForm } from './replacement-form';

// A test walks several controls by the keys, and a refused change is waited for up to 3 s.
vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KITCHEN = id(10);
const HALLWAY = id(11);
const FILTER = id(20);
const TOWEL = id(21);
const BATTERY = id(22);
const BRUSH = id(23);
const BULB = id(24);
const BAG = id(25);
// The replacements a test reaches by their ids.
const PAID = id(40);
const IN_EUROS = id(41);
const NO_PRICE = id(42);
const NO_PRODUCT = id(43);
const TODAYS = id(44);
const TOMORROWS = id(45);
const EAN = '4006381333931';

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const ago = (days: number) => new Date(T - days * 86_400_000).toISOString().slice(0, 10);
/** An ISO date as dd.MM.yyyy. */
const written = (iso: string) => iso.split('-').reverse().join('.');

// Every "ago" is counted in days from the fake clock.
//   Kitchen > Filter   180 days, 2 spares, replaced 200 ago: overdue 111%, paid ₴189.00, noted, has
//                      a barcode and took a spare; and once 380 ago, with nothing else known
//   Kitchen > Towel    100 days, replaced tomorrow: logged on a device in an earlier time zone
//   Hallway > Battery  no data, 3 spares
//   Hallway > Brush    365 days, three replacements: one paid in euros, one with no price, one with
//                      no product known
//   Hallway > Bulb     365 days, replaced today, and 100 days ago
function world(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  const room = (nodeId: string, name: string) =>
    write(server, { op: 'node.create', node: { id: nodeId, kind: 'room', parentId: HOME, name } });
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

  room(KITCHEN, 'Kitchen');
  room(HALLWAY, 'Hallway');

  item(FILTER, KITCHEN, 'Filter', 180, {
    brand: 'Aquafilter',
    partNumber: 'AF-100',
    spareStock: 2,
  });
  replaced(FILTER, 200, {
    id: PAID,
    product: { brand: 'Aquafilter', productName: 'Standard', partNumber: 'AF-200', ean: EAN },
    price: { amountMinor: 18900, currency: 'UAH' },
    note: 'Old one',
    tookSpare: true,
  });
  replaced(FILTER, 380, { product: { brand: 'Aquafilter', partNumber: 'AF-100' } });
  item(TOWEL, KITCHEN, 'Towel', 100);
  replaced(TOWEL, -1, { id: TOMORROWS, price: { amountMinor: 18900, currency: 'UAH' } });
  item(BATTERY, HALLWAY, 'Battery', 90, { spareStock: 3 });
  item(BRUSH, HALLWAY, 'Brush', 365);
  replaced(BRUSH, 5, {
    id: IN_EUROS,
    product: { brand: 'Brushco', partNumber: 'P801' },
    price: { amountMinor: 120050, currency: 'EUR' },
  });
  replaced(BRUSH, 15, { id: NO_PRICE, product: { brand: 'Brushco', partNumber: 'P802' } });
  replaced(BRUSH, 25, { id: NO_PRODUCT });
  item(BULB, HALLWAY, 'Bulb', 365);
  replaced(BULB, 0, {
    id: TODAYS,
    product: { brand: 'Lumen', partNumber: 'L-9', ean: EAN },
    price: { amountMinor: 18900, currency: 'UAH' },
    note: 'Fits the hall',
  });
  replaced(BULB, 100, { product: { brand: 'Lumen', partNumber: 'L-8' } });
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
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What waits for the server to answer, or a message to go. */
const LEAVES = { timeout: 3000 };
const QUESTION = 'When was this part last replaced? Its wear is counted from that date.';
const FORM = 'Change the replacement';
const CLOCK = "This device's clock is fast. Correct it and try again.";
const NO_DATE = 'Enter the date like this: 22.12.2026.';
const NOT_YET = "That day hasn't come yet. Enter today or an earlier one.";

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** The person comes back to the page, so it reads again. */
const look = () => act(() => void window.dispatchEvent(new Event('visibilitychange')));

type User = ReturnType<typeof userEvent.setup>;
// Radix sets pointer-events: none on the body while a form is open, and the check, which looks up
// the tree, would refuse a click inside the form.
const person = (): User =>
  userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms), pointerEventsCheck: 0 });
const press = (target: HTMLElement) => {
  act(() => target.focus());
  fireEvent.click(target);
};

/** The app at an address, as wide as the window is. */
async function load(address: string, width = 1440, title = 'Supplies') {
  view.width = width;
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  pages.push(app);
  render(<App {...app} />);
  // A card that opens with the screen makes the title inaccessible a moment later.
  await screen.findByRole('heading', { level: 1, name: title, hidden: true });
  return app;
}
const shapeOf = () => (view.width >= 1200 ? 'region' : 'dialog');
const cardOf = (name: string) => screen.findByRole(shapeOf(), { name }, { timeout: 2000 });
/** The app at an address that has an item open, and the card once it is there. */
async function openCard(name: string, address: string, width = 1440, title = 'Supplies') {
  const app = await load(address, width, title);
  return { app, card: await cardOf(name) };
}
const itemAt = (itemId: string) => `/supplies?item=${itemId}`;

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
/** Everything the card is counted from. */
const looks = (card: HTMLElement) => ({
  percent: percentOf(card),
  bar: barOf(card),
  due: facts(card).Due,
  spares: facts(card).Spares,
  rows: rowsOf(card).length,
});
/** The history row of a day: a button named by its product and the day. */
const rowOn = (card: HTMLElement, iso: string) =>
  within(card).getByRole('button', { name: new RegExp(written(iso)) });

// What is in a form.
const formOf = (name = FORM) => screen.findByRole('dialog', { name }, LEAVES);
const formGone = (name = FORM) =>
  waitFor(() => expect(screen.queryByRole('dialog', { name })).toBeNull());
/** The form of the replacement of a day, opened from its row in the card. */
async function openRow(card: HTMLElement, iso: string, name = FORM) {
  press(rowOn(card, iso));
  return formOf(name);
}
const box = (form: HTMLElement, name: string) =>
  within(form).getByRole<HTMLInputElement>('textbox', { name });
/** What a person does to a field: empties it, then types. */
async function typeInto(user: User, input: HTMLElement, text: string) {
  await user.clear(input);
  if (text) await user.type(input, text);
}
const save = (user: User, form: HTMLElement, name = 'Save') =>
  user.click(within(form).getByRole('button', { name }));
const erase = (user: User, form: HTMLElement) =>
  user.click(within(form).getByRole('button', { name: 'Delete' }));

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

/** What the server holds of an item's replacements, those that were not undone. */
const loggedOn = (consumableId: string) =>
  Object.values(server.state.replacements)
    .filter(({ deleted, value }) => !deleted && value.consumableId === consumableId)
    .map(({ value }) => value);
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

describe('opening the form', () => {
  it.each([360, 768, 1440])(
    'from a history row, a button named by its product and day, shows what was kept, at %i',
    async (width) => {
      const { card } = await openCard('Filter', itemAt(FILTER), width);
      press(within(card).getByRole('button', { name: `Aquafilter AF-200 ${written(ago(200))}` }));
      const form = await formOf();
      expect(box(form, 'Date').value).toBe(written(ago(200)));
      expect(box(form, 'Price, ₴').value).toBe('189.00');
      expect(box(form, 'Note').value).toBe('Old one');
      // The product is text, not a field, until it is said to be another.
      expect(within(form).getByText('What was fitted')).toBeTruthy();
      expect(form.textContent).toContain('AF-200');
      expect(within(form).queryByRole('textbox', { name: 'Part number' })).toBeNull();
      expect(within(form).getByRole('button', { name: 'Something else was fitted' })).toBeTruthy();
      expect(within(form).getByRole('button', { name: 'Save' })).toBeTruthy();
      expect(within(form).getByRole('button', { name: 'Delete' })).toBeTruthy();
    },
  );

  it("from Change, the foot while the newest is today's, and a date moved to an earlier day counts the card anew and brings Replaced back", async () => {
    const user = person();
    const { card } = await openCard('Bulb', itemAt(BULB));
    expect(within(card).queryByRole('button', { name: 'Replaced' })).toBeNull();
    press(within(card).getByRole('button', { name: 'Change' }));
    const form = await formOf();
    expect(box(form, 'Date').value).toBe(written(ago(0)));
    expect(box(form, 'Note').value).toBe('Fits the hall');

    await typeInto(user, box(form, 'Date'), written(ago(73)));
    await save(user, form);
    await formGone();
    await waitFor(() =>
      expect(looks(card)).toMatchObject({
        percent: '20%',
        bar: '20',
        due: '11.10.2027',
        rows: 2,
      }),
    );
    expect(within(card).queryByText('Replaced today')).toBeNull();
    expect(replacedButton(card)).toBeTruthy();
    await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.edit')[0]).toMatchObject({
      replacementId: TODAYS,
      fields: { date: ago(73) },
    });
  });

  it('puts three fields where the product stood with Something else was fitted, holding what was fitted, with focus on Brand', async () => {
    const { card } = await openCard('Filter', itemAt(FILTER));
    const form = await openRow(card, ago(200));
    press(within(form).getByRole('button', { name: 'Something else was fitted' }));
    const brand = await within(form).findByRole<HTMLInputElement>('textbox', { name: 'Brand' });
    expect(
      [brand, box(form, 'Name'), box(form, 'Part number')].map((input) => input.value),
    ).toEqual(['Aquafilter', 'Standard', 'AF-200']);
    await waitFor(() => expect(document.activeElement).toBe(brand));
    expect(within(form).queryByRole('button', { name: 'Something else was fitted' })).toBeNull();
  });

  it('offers Say what was fitted when no brand, name or part number is known, and sends what is said whole, with no barcode', async () => {
    const user = person();
    const { card } = await openCard('Brush', itemAt(BRUSH));
    const form = await openRow(card, ago(25));
    expect(within(form).queryByRole('button', { name: 'Something else was fitted' })).toBeNull();
    press(within(form).getByRole('button', { name: 'Say what was fitted' }));
    const brand = await within(form).findByRole<HTMLInputElement>('textbox', { name: 'Brand' });
    expect(
      [brand, box(form, 'Name'), box(form, 'Part number')].map((input) => input.value),
    ).toEqual(['', '', '']);
    await waitFor(() => expect(document.activeElement).toBe(brand));

    await user.type(brand, 'Newco');
    await user.type(box(form, 'Part number'), 'N-1');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.edit')[0]!.fields).toEqual({
      product: { brand: 'Newco', partNumber: 'N-1' },
    });
  });
});

describe('a replacement changed in its form', () => {
  it.each([360, 768, 1440])(
    'by its date counts the card anew, and sends the date alone, at %i',
    async (width) => {
      const user = person();
      const { card } = await openCard('Filter', itemAt(FILTER), width);
      expect(looks(card)).toEqual({
        percent: '111%',
        bar: '100',
        due: '03.12.2026',
        spares: '1',
        rows: 2,
      });
      const form = await openRow(card, ago(200));
      await typeInto(user, box(form, 'Date'), written(ago(18)));
      await save(user, form);
      await formGone();

      await waitFor(() =>
        expect(looks(card)).toEqual({
          percent: '10%',
          bar: '10',
          due: '03.06.2027',
          spares: '1',
          rows: 2,
        }),
      );
      expect(rowsOf(card)[0]!.textContent).toContain(written(ago(18)));
      await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
      expect(sentOf('replacement.edit')[0]).toMatchObject({ replacementId: PAID });
      expect(sentOf('replacement.edit')[0]!.fields).toEqual({ date: ago(18) });
      // The spec has no message after a change that was saved.
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    },
  );

  it.each([
    ['Brand', 'Brandex', { brand: 'Brandex', productName: 'Standard', partNumber: 'AF-200' }],
    ['Name', 'Premium', { brand: 'Aquafilter', productName: 'Premium', partNumber: 'AF-200' }],
    [
      'Part number',
      'AF-300',
      { brand: 'Aquafilter', productName: 'Standard', partNumber: 'AF-300' },
    ],
  ])(
    'by its %s sends the whole product with no barcode, and what to fit follows',
    async (name, typed, product) => {
      const user = person();
      const { card } = await openCard('Filter', itemAt(FILTER));
      const form = await openRow(card, ago(200));
      press(within(form).getByRole('button', { name: 'Something else was fitted' }));
      await typeInto(user, await within(form).findByRole('textbox', { name }), typed);
      await save(user, form);
      await formGone();

      await waitFor(() => expect(facts(card)['What to fit']).toContain(typed));
      expect(rowsOf(card)[0]!.textContent).toContain(product.brand);
      expect(rowsOf(card)[0]!.textContent).toContain(product.partNumber);
      await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
      expect(sentOf('replacement.edit')[0]!.fields).toEqual({ product });
      expect(stored(PAID).value.product).toEqual(product);
    },
  );

  it.each([
    ['Price, ₴', '250.50', { price: { amountMinor: 25050, currency: 'UAH' } }, '₴250.50'],
    ['Note', 'Bought on sale', { note: 'Bought on sale' }, 'Bought on sale'],
  ])(
    'by its %s alone sends that alone, shows it in the row, and keeps the barcode',
    async (label, typed, fields, shown) => {
      const user = person();
      const { card } = await openCard('Filter', itemAt(FILTER));
      const form = await openRow(card, ago(200));
      await typeInto(user, box(form, label), typed);
      await save(user, form);
      await formGone();

      await waitFor(() => expect(rowsOf(card)[0]!.textContent).toContain(shown));
      await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
      expect(sentOf('replacement.edit')[0]!.fields).toEqual(fields);
      expect(stored(PAID).value.product.ean).toBe(EAN);
    },
  );

  it('by an emptied price and an emptied note sends both as null, and the row loses them', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    expect(rowsOf(card)[0]!.textContent).toContain('₴189.00');
    const form = await openRow(card, ago(200));
    await typeInto(user, box(form, 'Price, ₴'), '');
    await typeInto(user, box(form, 'Note'), '');
    await save(user, form);
    await formGone();

    await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.edit')[0]!.fields).toEqual({ price: null, note: null });
    expect(stored(PAID).value.price).toBeUndefined();
    expect(stored(PAID).value.note).toBeUndefined();
    await waitFor(() => expect(rowsOf(card)[0]!.textContent).not.toContain('₴189.00'));
    expect(rowsOf(card)[0]!.textContent).not.toContain('Old one');
  });

  it('by nothing closes the form, sends nothing, and says nothing, with the three fields open too', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    const form = await openRow(card, ago(200));
    press(within(form).getByRole('button', { name: 'Something else was fitted' }));
    await save(user, form);
    await formGone();
    await pass(2000);

    expect(server.batches.flat().filter(({ op }) => op.startsWith('replacement.'))).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/not saved/)).toBeNull();
    expect(stored(PAID).value.product.ean).toBe(EAN);
  });

  it('sends what changed alone, so what another device changed meanwhile stays', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    const form = await openRow(card, ago(200));
    write(server, {
      op: 'replacement.edit',
      replacementId: PAID,
      fields: { note: 'From elsewhere' },
    });
    look();
    await waitFor(() => expect(card.textContent).toContain('From elsewhere'), LEAVES);

    await typeInto(user, box(form, 'Price, ₴'), '250');
    await save(user, form);
    await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.edit')[0]!.fields).toEqual({
      price: { amountMinor: 25000, currency: 'UAH' },
    });
    expect(stored(PAID).value).toMatchObject({
      note: 'From elsewhere',
      price: { amountMinor: 25000, currency: 'UAH' },
    });
  });

  it("dated the reader's tomorrow has its price changed, and the date is left out of what is sent", async () => {
    const user = person();
    const { card } = await openCard('Towel', itemAt(TOWEL));
    expect(within(card).getByText('Replaced today')).toBeTruthy();
    press(within(card).getByRole('button', { name: 'Change' }));
    const form = await formOf();
    expect(box(form, 'Date').value).toBe(written(ago(-1)));

    await typeInto(user, box(form, 'Price, ₴'), '200');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.edit')[0]!.fields).toEqual({
      price: { amountMinor: 20000, currency: 'UAH' },
    });
    expect(stored(TOMORROWS).value.date).toBe(ago(-1));
  });
});

describe('the currency of a price', () => {
  it('stays the one it was paid in: its sign is in the label, with no thousands separator in the field', async () => {
    const user = person();
    const { card } = await openCard('Brush', itemAt(BRUSH));
    const form = await openRow(card, ago(5));
    expect(within(form).queryByRole('textbox', { name: 'Price, ₴' })).toBeNull();
    expect(box(form, 'Price, €').value).toBe('1200.50');

    await typeInto(user, box(form, 'Price, €'), '1300');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.edit')[0]!.fields).toEqual({
      price: { amountMinor: 130000, currency: 'EUR' },
    });
    expect(stored(IN_EUROS).value.price).toEqual({ amountMinor: 130000, currency: 'EUR' });
    await waitFor(() => expect(rowsOf(card)[0]!.textContent).toContain('€1,300.00'));
  });

  it("is the home's when the replacement had no price", async () => {
    const user = person();
    const { card } = await openCard('Brush', itemAt(BRUSH));
    const form = await openRow(card, ago(15));
    expect(box(form, 'Price, ₴').value).toBe('');

    await user.type(box(form, 'Price, ₴'), '250');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.edit')[0]!.fields).toEqual({
      price: { amountMinor: 25000, currency: 'UAH' },
    });
    expect(stored(NO_PRICE).value.price).toEqual({ amountMinor: 25000, currency: 'UAH' });
  });
});

describe('a mistake in the form', () => {
  it.each([
    ['no date', '', NO_DATE],
    ['not a date', 'soon', NO_DATE],
    ['a day to come', written(ago(-1)), NOT_YET],
  ])('of %s is said under Date, keeps the form open, and sends nothing', async (_, typed, said) => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    const form = await openRow(card, ago(200));
    await typeInto(user, box(form, 'Date'), typed);
    await save(user, form);

    await waitFor(() =>
      expect(within(form).getByRole('textbox', { name: 'Date', description: said })).toBeTruthy(),
    );
    expect(box(form, 'Date').getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(box(form, 'Date')));
    await pass(1500);
    expect(sentOf('replacement.edit')).toEqual([]);
    expect(screen.getByRole('dialog', { name: FORM })).toBe(form);
  });

  it('of a price that is not a number is said under Price, goes once it is corrected, and nothing is sent before', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    const form = await openRow(card, ago(200));
    await typeInto(user, box(form, 'Price, ₴'), 'abc');
    await save(user, form);

    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', {
          name: 'Price, ₴',
          description: 'Enter a number such as 189.00',
        }),
      ).toBeTruthy(),
    );
    await waitFor(() => expect(document.activeElement).toBe(box(form, 'Price, ₴')));
    await pass(1500);
    expect(sentOf('replacement.edit')).toEqual([]);

    await typeInto(user, box(form, 'Price, ₴'), '189.50');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(sentOf('replacement.edit')).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.edit')[0]!.fields).toEqual({
      price: { amountMinor: 18950, currency: 'UAH' },
    });
  });
});

describe('deleting a replacement', () => {
  const deleted = `Replacement of ${written(ago(200))} deleted`;

  it.each([360, 1440])(
    'is at once: the form closes, the card is counted anew and says so, before the server has answered, at %i',
    async (width) => {
      const user = person();
      const { card } = await openCard('Filter', itemAt(FILTER), width);
      server.before = ({ path }) => (path === '/mutations' ? 'silent' : undefined);
      const form = await openRow(card, ago(200));
      await erase(user, form);
      await formGone();

      await waitFor(() =>
        expect(looks(card)).toEqual({
          percent: '211%',
          bar: '100',
          due: '06.06.2026',
          spares: '2',
          rows: 1,
        }),
      );
      expect(await screen.findByText(deleted)).toBeTruthy();
      expect(stored(PAID).deleted).toBe(false);
      // A delete waits, as every one does.
      await pass(6000);
      expect(isGone(deleted)).toBe(false);
    },
  );

  it('is taken back by Undo with its spare, and the server takes both the delete and its undo', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    const before = looks(card);
    expect(before.spares).toBe('1');
    const form = await openRow(card, ago(200));
    await erase(user, form);
    await formGone();
    await waitFor(() => expect(stored(PAID).deleted).toBe(true), LEAVES);
    expect(sentOf('replacement.delete')).toMatchObject([{ replacementId: PAID }]);
    await waitFor(() => expect(facts(card).Spares).toBe('2'));

    press(await undoButton());
    await waitFor(() => expect(looks(card)).toEqual(before));
    expect(rowsOf(card)[0]!.textContent).toContain(written(ago(200)));
    await waitFor(() => expect(stored(PAID).deleted).toBe(false), LEAVES);
    expect(sentOf('replacement.restore')).toMatchObject([{ replacementId: PAID }]);
    await waitFor(() => expect(isGone(deleted)).toBe(true));
  });
});

describe('the message of a delete', () => {
  const deleted = `Replacement of ${written(ago(200))} deleted`;
  const NOT_UNDONE = "Couldn't undo.";

  it('says over any screen that its undo was refused, and Try again brings the replacement back', async () => {
    const user = person();
    const { app, card } = await openCard('Filter', itemAt(FILTER));
    await erase(user, await openRow(card, ago(200)));
    await formGone();
    await waitFor(() => expect(stored(PAID).deleted).toBe(true), LEAVES);
    refuseChanges('op.stampAhead');
    replaceNow(app, BATTERY);
    await screen.findAllByText(CLOCK);
    await act(() => app.router.navigate({ to: '/' }));

    press(await undoButton());
    const alert = await screen.findByText(NOT_UNDONE);
    expect(alert.closest('[role="alert"]')!.textContent).toContain(CLOCK);
    expect(stored(PAID).deleted).toBe(true);

    server.before = () => undefined;
    const bar = alert.closest<HTMLElement>('[data-state]')!;
    press(within(bar).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(stored(PAID).deleted).toBe(false), LEAVES);
    await waitFor(() => expect(isGone(NOT_UNDONE)).toBe(true));
  });

  it('goes once the server refuses the delete, since the replacement is back', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    refuseChanges('api.notAMember');
    await erase(user, await openRow(card, ago(200)));
    await formGone();
    await waitFor(() => expect(card.textContent).toContain('Not deleted.'), LEAVES);
    expect(rowOn(card, ago(200))).toBeTruthy();
    await waitFor(() => expect(isGone(deleted)).toBe(true));
  });

  it('goes with the next change, which has no message of its own', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    await erase(user, await openRow(card, ago(200)));
    await formGone();
    expect(await screen.findByText(deleted)).toBeTruthy();

    const form = await openRow(card, ago(380));
    await user.type(box(form, 'Note'), 'Stiff');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(isGone(deleted)).toBe(true));
  });
});

describe('a replacement deleted elsewhere while its form is open', () => {
  it('is not said to be saved: the form stays with what was typed', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    const form = await openRow(card, ago(200));
    write(server, { op: 'replacement.delete', replacementId: PAID });
    look();
    await waitFor(() => expect(card.textContent).not.toContain('Old one'), LEAVES);

    await user.type(box(form, 'Note'), ' too');
    await save(user, form);
    expect((await within(form).findByRole('alert')).textContent).toContain(
      "The server couldn't find this record.",
    );
    expect(box(form, 'Note').value).toBe('Old one too');
    expect(sentOf('replacement.edit')).toEqual([]);
  });
});

describe('the first date of an item with no data', () => {
  it.each([360, 768, 1440])(
    'opens from Set the date as Last replacement: the date alone, empty, and Save, at %i',
    async (width) => {
      const { card } = await openCard('Battery', itemAt(BATTERY), width);
      press(within(card).getByRole('button', { name: 'Set the date' }));
      const form = await formOf('Last replacement');
      expect(within(form).getAllByRole('textbox')).toHaveLength(1);
      expect(box(form, 'Date').value).toBe('');
      expect(within(form).getByRole('button', { name: 'Save' })).toBeTruthy();
      expect(within(form).queryByRole('button', { name: 'Delete' })).toBeNull();
      expect(within(form).queryByText('What was fitted')).toBeNull();
    },
  );

  it('is logged by the person with no spare taken, and the card is counted from it', async () => {
    const user = person();
    const { card } = await openCard('Battery', itemAt(BATTERY));
    expect(facts(card).Spares).toBe('3');
    press(within(card).getByRole('button', { name: 'Set the date' }));
    const form = await formOf('Last replacement');
    await user.type(box(form, 'Date'), written(ago(45)));
    await save(user, form);
    await formGone('Last replacement');

    await waitFor(() =>
      expect(looks(card)).toEqual({
        percent: '50%',
        bar: '50',
        due: '06.02.2027',
        spares: '3',
        rows: 1,
      }),
    );
    expect(within(card).queryByText(QUESTION)).toBeNull();
    await waitFor(() => expect(loggedOn(BATTERY)).toHaveLength(1), LEAVES);
    expect(sentOf('replacement.log')).toHaveLength(1);
    expect(loggedOn(BATTERY)[0]).toMatchObject({
      consumableId: BATTERY,
      date: ago(45),
      doneBy: OLENA.userId,
      tookSpare: false,
    });
  });

  it.each([
    ['no date', '', NO_DATE],
    ['a day to come', written(ago(-1)), NOT_YET],
  ])('with %s is refused under Date, and nothing is logged', async (_, typed, said) => {
    const user = person();
    const { card } = await openCard('Battery', itemAt(BATTERY));
    press(within(card).getByRole('button', { name: 'Set the date' }));
    const form = await formOf('Last replacement');
    if (typed) await user.type(box(form, 'Date'), typed);
    await save(user, form);

    await waitFor(() =>
      expect(within(form).getByRole('textbox', { name: 'Date', description: said })).toBeTruthy(),
    );
    await waitFor(() => expect(document.activeElement).toBe(box(form, 'Date')));
    await pass(1500);
    expect(sentOf('replacement.log')).toEqual([]);
  });
});

describe('a form closed with something typed in it', () => {
  it('says which replacement was not saved and on which day, and Undo gives the form back as it was', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    const form = await openRow(card, ago(200));
    await user.type(box(form, 'Note'), ' too');
    await user.keyboard('{Escape}');
    await formGone();

    expect(await screen.findByText(`Replacement of ${written(ago(200))} not saved`)).toBeTruthy();
    await pass(1500);
    expect(sentOf('replacement.edit')).toEqual([]);

    press(await undoButton());
    const again = await formOf();
    expect(box(again, 'Note').value).toBe('Old one too');
    expect(box(again, 'Date').value).toBe(written(ago(200)));
  });

  it('of the first date says Last replacement was not saved, and Undo gives it back with what was typed', async () => {
    const user = person();
    const { card } = await openCard('Battery', itemAt(BATTERY));
    press(within(card).getByRole('button', { name: 'Set the date' }));
    const form = await formOf('Last replacement');
    await user.type(box(form, 'Date'), '15.12.2026');
    await user.keyboard('{Escape}');
    await formGone('Last replacement');

    expect(await screen.findByText('Last replacement not saved')).toBeTruthy();
    press(await undoButton());
    const again = await formOf('Last replacement');
    expect(box(again, 'Date').value).toBe('15.12.2026');
  });
});

describe('where focus goes once the form is closed', () => {
  it('is back on the row that opened it, after a save and after Escape with nothing typed', async () => {
    const user = person();
    const { card } = await openCard('Brush', itemAt(BRUSH));
    const row = rowOn(card, ago(15));
    const form = await openRow(card, ago(15));
    await user.type(box(form, 'Note'), 'Stiff');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(document.activeElement).toBe(row));

    press(row);
    await formOf();
    await user.keyboard('{Escape}');
    await formGone();
    await waitFor(() => expect(document.activeElement).toBe(row));
    expect(screen.queryByText(/not saved/)).toBeNull();
  });

  it('stays with the row when its new date moves it to the rest of the history', async () => {
    [30, 40, 50].forEach((day) =>
      write(server, {
        op: 'replacement.log',
        replacement: {
          id: crypto.randomUUID(),
          consumableId: BRUSH,
          date: ago(day),
          product: {},
        },
      }),
    );
    const user = person();
    const { card } = await openCard('Brush', itemAt(BRUSH));
    press(within(card).getByRole('button', { name: 'All 6 replacements' }));
    const form = await openRow(card, ago(15));
    await typeInto(user, box(form, 'Date'), written(ago(45)));
    await save(user, form);
    await formGone();
    await waitFor(() => expect(document.activeElement).toBe(rowOn(card, ago(45))));
  });

  it('is back on Change after a save', async () => {
    const user = person();
    const { card } = await openCard('Bulb', itemAt(BULB));
    const change = within(card).getByRole('button', { name: 'Change' });
    press(change);
    const form = await formOf();
    await typeInto(user, box(form, 'Price, ₴'), '200');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(document.activeElement).toBe(change));
  });

  it.each([
    [
      'moved to an earlier day',
      async (user: User, form: HTMLElement) => {
        await typeInto(user, box(form, 'Date'), written(ago(73)));
        await save(user, form);
      },
    ],
    ['deleted', (user: User, form: HTMLElement) => erase(user, form)],
  ])(
    'is on Replaced, which comes back, when Change was pressed and the replacement is %s',
    async (_, leave) => {
      const user = person();
      const { card } = await openCard('Bulb', itemAt(BULB));
      press(within(card).getByRole('button', { name: 'Change' }));
      await leave(user, await formOf());
      await formGone();
      await waitFor(() => expect(document.activeElement).toBe(replacedButton(card)));
    },
  );

  it.each([
    ['the first', 5, 15],
    ['the middle', 15, 25],
    ['the last', 25, 15],
  ])(
    'is on the next row, else the previous, once %s row is deleted',
    async (_, deletedDay, next) => {
      const user = person();
      const { card } = await openCard('Brush', itemAt(BRUSH));
      const after = rowOn(card, ago(next));
      await erase(user, await openRow(card, ago(deletedDay)));
      await formGone();
      await waitFor(() => expect(document.activeElement).toBe(after));
    },
  );

  it('is on the name of the item once the first date is saved, since Set the date is gone', async () => {
    const user = person();
    const { card } = await openCard('Battery', itemAt(BATTERY));
    press(within(card).getByRole('button', { name: 'Set the date' }));
    const form = await formOf('Last replacement');
    await user.type(box(form, 'Date'), written(ago(45)));
    await save(user, form);
    await formGone('Last replacement');
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(card).getByRole('heading', { level: 2, name: 'Battery' }),
      ),
    );
  });

  it('is back on Set the date when the first date is closed with nothing typed', async () => {
    const user = person();
    const { card } = await openCard('Battery', itemAt(BATTERY));
    const set = within(card).getByRole('button', { name: 'Set the date' });
    press(set);
    await formOf('Last replacement');
    await user.keyboard('{Escape}');
    await formGone('Last replacement');
    await waitFor(() => expect(document.activeElement).toBe(set));
  });
});

describe('focus after Undo', () => {
  it.each([
    ['its row', 'Filter', FILTER, 200],
    // Change was there when it was deleted, and Replaced, which had the focus since, is gone.
    ['its row, today’s too', 'Bulb', BULB, 0],
  ])('is on %s, which is back', async (_, name, itemId, day) => {
    const user = person();
    const { card } = await openCard(name, itemAt(itemId));
    await erase(user, await openRow(card, ago(day)));
    await formGone();
    press(await undoButton());
    await waitFor(() => expect(document.activeElement).toBe(rowOn(card, ago(day))));
  });
});

describe('a text that cannot be kept', () => {
  it('is said under its field at once, and nothing is sent', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    const form = await openRow(card, ago(200));
    // Half of a surrogate pair: PostgreSQL cannot store it.
    fireEvent.change(box(form, 'Note'), { target: { value: 'cut \ud83d' } });
    await save(user, form);
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', {
          name: 'Note',
          description: "The text has a character that can't be saved. Type it again.",
        }),
      ).toBeTruthy(),
    );
    expect(document.activeElement).toBe(box(form, 'Note'));
    expect(within(form).queryByRole('alert')).toBeNull();
    expect(sentOf('replacement.edit')).toEqual([]);
  });
});

describe('a change the server refused for what was typed', () => {
  const REFUSED = "The text has a character that can't be saved. Type it again.";

  it('is given back by Edit in the card as it was typed, and is offered back when it is closed', async () => {
    const user = person();
    const { card } = await openCard('Filter', itemAt(FILTER));
    refuseChanges('op.unstorableText');
    const form = await openRow(card, ago(200));
    press(within(form).getByRole('button', { name: 'Something else was fitted' }));
    await typeInto(user, box(form, 'Part number'), 'AF-300');
    await typeInto(user, box(form, 'Price, ₴'), '');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(card.textContent).toContain(REFUSED), LEAVES);
    expect(rowsOf(card)[0]!.textContent).toContain('AF-200');

    server.before = () => undefined;
    press(within(within(card).getByRole('alert')).getByRole('button', { name: 'Edit' }));
    const again = await formOf();
    expect(box(again, 'Part number').value).toBe('AF-300');
    expect(box(again, 'Price, ₴').value).toBe('');
    expect(box(again, 'Note').value).toBe('Old one');
    await user.keyboard('{Escape}');
    await formGone();
    // Edit went as it was pressed.
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(card).getByRole('heading', { level: 2, name: 'Filter' }),
      ),
    );
    press(await undoButton());
    await save(user, await formOf());
    await waitFor(() => expect(stored(PAID).value.product.partNumber).toBe('AF-300'), LEAVES);
    expect(stored(PAID).value.price).toBeUndefined();
  });

  it('is given back by Edit for a first date too', async () => {
    const user = person();
    const { card } = await openCard('Battery', itemAt(BATTERY));
    refuseChanges('date.inFuture');
    press(within(card).getByRole('button', { name: 'Set the date' }));
    const form = await formOf('Last replacement');
    await user.type(box(form, 'Date'), written(ago(45)));
    await save(user, form);
    await within(card).findByRole('alert', {}, LEAVES);
    press(within(within(card).getByRole('alert')).getByRole('button', { name: 'Edit' }));
    expect(box(await formOf('Last replacement'), 'Date').value).toBe(written(ago(45)));
  });
});

describe('a change refused at once for a fast clock', () => {
  /** Another change was refused for its time and waits, so none is taken in. */
  async function held() {
    const user = person();
    const { app, card } = await openCard('Filter', itemAt(FILTER));
    refuseChanges('op.stampAhead');
    replaceNow(app, BATTERY);
    await screen.findByText(CLOCK);
    return { user, card, sent: server.batches.length };
  }

  it('keeps a save in the form, with an alert there, and Try again saves it once the clock is right', async () => {
    const { user, card, sent } = await held();
    const form = await openRow(card, ago(200));
    await typeInto(user, box(form, 'Note'), 'Bought on sale');
    await save(user, form);

    const alert = await within(form).findByRole('alert');
    expect(alert.textContent).toContain(CLOCK);
    expect(screen.getByRole('dialog', { name: FORM })).toBe(form);
    expect(server.batches).toHaveLength(sent);

    server.before = () => undefined;
    await user.click(within(form).getByRole('button', { name: 'Try again' }));
    await formGone();
    await waitFor(() => expect(stored(PAID).value.note).toBe('Bought on sale'), LEAVES);
    expect(sentOf('replacement.edit')).toHaveLength(1);
  });

  it('keeps a delete in the form, with an alert there, and Try again deletes it once the clock is right', async () => {
    const { user, card, sent } = await held();
    const form = await openRow(card, ago(200));
    await erase(user, form);

    const alert = await within(form).findByRole('alert');
    expect(alert.textContent).toContain(CLOCK);
    expect(screen.getByRole('dialog', { name: FORM })).toBe(form);
    expect(server.batches).toHaveLength(sent);
    expect(stored(PAID).deleted).toBe(false);

    server.before = () => undefined;
    await user.click(within(form).getByRole('button', { name: 'Try again' }));
    await formGone();
    await waitFor(() => expect(stored(PAID).deleted).toBe(true), LEAVES);
    expect(await screen.findByText(`Replacement of ${written(ago(200))} deleted`)).toBeTruthy();
  });
});

/** The form as the History tab opens it, in a router of its own that has Supplies. */
function showForm({ name, gone }: { name: string; gone: boolean }) {
  view.width = 360;
  const replacement: Replacement = {
    id: id(50),
    consumableId: BAG,
    date: '2026-08-29',
    product: { brand: 'Bagco', partNumber: 'P701' },
    note: 'Soft',
  };
  const onSave = vi.fn<(changed: Changed) => { ok: true }>(() => ({ ok: true }));
  const onDelete = vi.fn<() => { ok: true }>(() => ({ ok: true }));
  const onLeave = vi.fn<(typed?: { name: string }) => void>();
  const root = createRootRoute({
    component: () => (
      <FormPlace value={{ open: true, onLeave }}>
        <ReplacementForm
          replacement={replacement}
          currency="UAH"
          item={{ id: BAG, name, gone }}
          onSave={onSave}
          onDelete={onDelete}
        />
      </FormPlace>
    ),
  });
  const supplies = createRoute({ getParentRoute: () => root, path: '/supplies' });
  const router = createRouter({
    routeTree: root.addChildren([supplies]),
    history: createMemoryHistory({ initialEntries: ['/supplies'] }),
  });
  render(<RouterProvider router={router} />);
  return { onSave, onDelete, onLeave };
}

describe('the form opened from the History tab', () => {
  it('has the name of a living item over its title, as a link to the item in Supplies', async () => {
    showForm({ name: 'Vacuum bag', gone: false });
    const form = await formOf();
    expect(within(form).getByRole('link', { name: 'Vacuum bag' }).getAttribute('href')).toBe(
      `/supplies?item=${BAG}`,
    );
    expect(box(form, 'Date').value).toBe('29.08.2026');
  });

  it('has the name of a deleted item as text, with no link', async () => {
    showForm({ name: 'Vacuum bag', gone: true });
    const form = await formOf();
    expect(within(form).queryByRole('link')).toBeNull();
    expect(words(form.textContent)).toContain('Vacuum bag · item deleted');
  });

  it('gives onSave what changed alone, and leaves', async () => {
    const user = person();
    const { onSave, onLeave } = showForm({ name: 'Vacuum bag', gone: false });
    const form = await formOf();
    await user.type(box(form, 'Note'), ' bag');
    await save(user, form);

    await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]?.[0]).toEqual({ note: 'Soft bag' });
    expect(onLeave.mock.calls[0]?.[0]).toBeUndefined();
  });

  it('calls onDelete, and leaves', async () => {
    const user = person();
    const { onDelete, onSave, onLeave } = showForm({ name: 'Vacuum bag', gone: false });
    await erase(user, await formOf());

    await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('in Ukrainian', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  });
  const openUk = (name: string, itemId: string) => openCard(name, itemAt(itemId), 1440, 'Запаси');
  const FORM_UK = 'Змінити заміну';

  it('has the words of the form, a price as it is written there, and the fields of another product', async () => {
    const { card } = await openUk('Brush', BRUSH);
    const form = await openRow(card, ago(5), FORM_UK);
    expect(box(form, 'Дата').value).toBe(written(ago(5)));
    // The euro it was paid in, with no thousands separator.
    expect(box(form, 'Ціна, €').value).toBe('1200,50');
    expect(box(form, 'Нотатка').value).toBe('');
    expect(within(form).getByText('Що поставили')).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'Зберегти' })).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'Видалити' })).toBeTruthy();

    press(within(form).getByRole('button', { name: 'Поставили інше' }));
    const brand = await within(form).findByRole<HTMLInputElement>('textbox', { name: 'Марка' });
    expect([brand, box(form, 'Назва'), box(form, 'Артикул')].map((input) => input.value)).toEqual([
      'Brushco',
      '',
      'P801',
    ]);
    await waitFor(() => expect(document.activeElement).toBe(brand));
  });

  it('says its mistakes in its words, a price with a comma, and a day to come', async () => {
    const user = person();
    const { card } = await openUk('Filter', FILTER);
    const form = await openRow(card, ago(200), FORM_UK);
    await typeInto(user, box(form, 'Дата'), '');
    await typeInto(user, box(form, 'Ціна, ₴'), 'abc');
    await save(user, form, 'Зберегти');
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', {
          name: 'Дата',
          description: 'Вкажіть дату так: 22.12.2026.',
        }),
      ).toBeTruthy(),
    );
    expect(
      within(form).getByRole('textbox', {
        name: 'Ціна, ₴',
        description: 'Вкажіть число, як-от 189,00',
      }),
    ).toBeTruthy();

    await typeInto(user, box(form, 'Дата'), written(ago(-1)));
    await save(user, form, 'Зберегти');
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', {
          name: 'Дата',
          description: 'Ця дата ще не настала. Вкажіть сьогоднішню або ранішу.',
        }),
      ).toBeTruthy(),
    );
    await pass(1500);
    expect(sentOf('replacement.edit')).toEqual([]);
  });

  it('opens from Змінити, says what was not saved and what was deleted in its words, and Повернути gives each back', async () => {
    const user = person();
    const { card } = await openUk('Bulb', BULB);
    press(within(card).getByRole('button', { name: 'Змінити' }));
    const form = await formOf(FORM_UK);
    await user.type(box(form, 'Нотатка'), '!');
    await user.keyboard('{Escape}');
    await formGone(FORM_UK);
    expect(await screen.findByText(`Не збережено: заміна ${written(ago(0))}`)).toBeTruthy();

    press(await screen.findByRole('button', { name: 'Повернути' }));
    const again = await formOf(FORM_UK);
    expect(box(again, 'Нотатка').value).toBe('Fits the hall!');
    await user.click(within(again).getByRole('button', { name: 'Видалити' }));
    await formGone(FORM_UK);
    expect(await screen.findByText(`Видалено: заміна ${written(ago(0))}`)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Повернути' })).toBeTruthy();
  });

  it('opens the first date from Вказати дату as Остання заміна, with its mistake in its words', async () => {
    const user = person();
    const { card } = await openUk('Battery', BATTERY);
    press(within(card).getByRole('button', { name: 'Вказати дату' }));
    const form = await formOf('Остання заміна');
    expect(box(form, 'Дата').value).toBe('');
    expect(within(form).queryByRole('button', { name: 'Видалити' })).toBeNull();

    await user.click(within(form).getByRole('button', { name: 'Зберегти' }));
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', {
          name: 'Дата',
          description: 'Вкажіть дату так: 22.12.2026.',
        }),
      ).toBeTruthy(),
    );
  });

  it('says a deleted item over the form in its words', async () => {
    showForm({ name: 'Мішок пилососа', gone: true });
    const form = await formOf(FORM_UK);
    expect(within(form).queryByRole('link')).toBeNull();
    expect(words(form.textContent)).toContain('Мішок пилососа · річ видалено');
  });
});
