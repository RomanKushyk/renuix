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
const KITCHEN = id(10);
const FILTER = id(20);
const NAME = 'Flat in Podil';
const ADDRESS = 'Lypova 5, Kyiv';
const PAGE = '/home/settings/home';
const HINT = 'Prices already written keep their own currency.';
const TOO_MUCH = 'There is too much text. Make it shorter.';

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);

/** A home with a name and a currency, and an address when it is given. */
function homeOf(extra: object = {}, currency = 'UAH'): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: NAME, currency, ...extra } });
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
  serve(homeOf({ addressLabel: ADDRESS }));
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

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
const press = (target: HTMLElement) => {
  act(() => target.focus());
  fireEvent.click(target);
};
type User = ReturnType<typeof userEvent.setup>;
// Radix sets pointer-events: none on the body while a form is open, and the check, which looks up
// the tree, would refuse a click inside the form.
const person = (): User =>
  userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms), pointerEventsCheck: 0 });
/** What a person does to a field: empties it, then types. */
async function typeInto(user: User, input: HTMLElement, text: string) {
  await user.clear(input);
  if (text) await user.type(input, text);
}

/** The app at an address, with nothing waited for. */
function show(address = PAGE, width = 1440) {
  view.width = width;
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  pages.push(app);
  render(<App {...app} />);
  return app;
}
// A form over the page makes it inaccessible to a screen reader, so the page is asked for `hidden`.
const main = () => screen.getByRole('main', { hidden: true });
const opener = (name = 'Change the home') =>
  within(main()).getByRole('button', { name, hidden: true });
/** The page, once the home is on it. */
async function open(address = PAGE, width = 1440, name = 'Change the home') {
  const app = show(address, width);
  await screen.findByRole('button', { name, hidden: true }, LEAVES);
  return app;
}

/** The line of the card where a label has its value beside it. */
function lineOf(label: string, value: string) {
  const start = within(main()).getByText(label, { ignore: 'script' });
  for (let box = start.parentElement; box && box !== main(); box = box.parentElement)
    if (box.textContent?.includes(value)) return box;
  throw new Error(`No line of ${label} holds ${value}`);
}
const LABELS = ['Name', 'Address', 'Currency for prices'];

// What is in the form.
const formOf = (name = 'Change the home') => screen.findByRole('dialog', { name }, LEAVES);
const formGone = () =>
  waitFor(() => expect(screen.queryAllByRole('dialog', { hidden: true })).toHaveLength(0), LEAVES);
const nameBox = (form: HTMLElement, label = 'Name') =>
  within(form).getByRole<HTMLInputElement>('textbox', { name: label });
const addressBox = (form: HTMLElement, label = 'Address (optional)') =>
  within(form).getByRole<HTMLInputElement>('textbox', { name: label });
const currencyBox = (form: HTMLElement, label = /^Currency for prices/) =>
  within(form).getByRole('button', { name: label });
const save = (user: User, form: HTMLElement, name = 'Save') =>
  user.click(within(form).getByRole('button', { name }));
async function openForm() {
  press(opener());
  return formOf();
}
/** Chooses a currency in the open form by its name, as a person does: press, find, press. */
function choose(form: HTMLElement, option: RegExp) {
  fireEvent.click(currencyBox(form));
  fireEvent.click(screen.getByRole('option', { name: option }));
}

// What the server was sent.
const sent = () => server.batches.flat();
const updates = () =>
  sent().filter((op): op is Extract<Op, { op: 'home.update' }> => op.op === 'home.update');
const stored = () => server.state.home!.value;

/** The server answers each op with `error`, so that nothing is stored. */
function refuse(error: string) {
  server.before = ({ path }) => {
    const batch = server.batches.at(-1);
    if (path !== '/mutations' || !batch) return undefined;
    return new Response(JSON.stringify({ results: batch.map((op) => ({ id: op.id, error })) }));
  };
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
const undoButton = (name = 'Undo') => screen.findByRole('button', { name });

describe('the page', () => {
  it.each([360, 768, 1440])(
    'says the name, the address and the currency, each beside its label, at %i',
    async (width) => {
      await open(PAGE, width);
      for (const [label, value] of [
        ['Name', NAME],
        ['Address', ADDRESS],
        ['Currency for prices', 'Ukrainian Hryvnia, ₴'],
      ] as const) {
        const line = lineOf(label, value);
        for (const other of LABELS.filter((one) => one !== label))
          expect(line.textContent).not.toContain(other);
      }
      expect(follows(lineOf('Currency for prices', '₴'), opener())).toBe(true);
    },
  );

  it('has no line at all for an address that was never given', async () => {
    serve(homeOf());
    await open();
    lineOf('Name', NAME);
    expect(within(main()).queryByText('Address', { ignore: 'script' })).toBeNull();
    expect(main().textContent).not.toContain(ADDRESS);
  });

  it('says the currency by its name and sign', async () => {
    serve(homeOf({}, 'EUR'));
    await open();
    lineOf('Currency for prices', 'Euro, €');
  });

  it('says it all in Ukrainian', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    await open(PAGE, 1440, 'Змінити дім');
    lineOf('Назва', NAME);
    lineOf('Адреса', ADDRESS);
    lineOf('Валюта цін', 'Українська гривня, ₴');
  });
});

describe('the form', () => {
  it.each([360, 768, 1440])(
    'opens as Change the home with the home as it is: name, address, currency and its hint, Save, at %i',
    async (width) => {
      await open(PAGE, width);
      const form = await openForm();
      expect(nameBox(form).value).toBe(NAME);
      expect(addressBox(form).value).toBe(ADDRESS);
      expect(currencyBox(form).textContent).toBe('Ukrainian Hryvnia, ₴');
      expect(
        within(form).getByRole('button', { name: /^Currency for prices/, description: HINT }),
      ).toBeTruthy();
      expect(within(form).getByRole('button', { name: 'Save' })).toBeTruthy();
    },
  );

  it('has an empty address field for a home with no address', async () => {
    serve(homeOf());
    await open();
    expect(addressBox(await openForm()).value).toBe('');
  });

  it('searches the currencies in a field called Find a currency, and takes the one pressed', async () => {
    await open();
    const form = await openForm();
    fireEvent.click(currencyBox(form));
    const search = await screen.findByRole('combobox', { name: 'Find a currency' });
    fireEvent.change(search, { target: { value: 'eur' } });
    fireEvent.click(screen.getByRole('option', { name: /Euro/ }));
    await waitFor(() => expect(currencyBox(form).textContent).toBe('Euro, €'));
  });

  it('says it all in Ukrainian', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    await open(PAGE, 1440, 'Змінити дім');
    press(opener('Змінити дім'));
    const form = await formOf('Змінити дім');
    expect(nameBox(form, 'Назва').value).toBe(NAME);
    expect(addressBox(form, 'Адреса (необов’язково)').value).toBe(ADDRESS);
    expect(
      within(form).getByRole('button', {
        name: /^Валюта цін/,
        description: 'Уже записані ціни лишаться у своїй валюті.',
      }),
    ).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'Зберегти' })).toBeTruthy();
  });
});

describe('Save', () => {
  it('sends the name alone as one home.update, and the page and the server have it', async () => {
    const user = person();
    await open();
    const form = await openForm();
    await typeInto(user, nameBox(form), '  Lypova flat ');
    await save(user, form);
    await formGone();

    await waitFor(() => expect(updates()).toHaveLength(1), LEAVES);
    expect(sent().map(({ op }) => op)).toEqual(['home.update']);
    expect(updates()[0]!.fields).toEqual({ name: 'Lypova flat' });
    lineOf('Name', 'Lypova flat');
    await waitFor(() => expect(stored().name).toBe('Lypova flat'), LEAVES);
    expect(stored()).toMatchObject({ addressLabel: ADDRESS, currency: 'UAH' });
  });

  it('sends the address alone, and the currency alone', async () => {
    const user = person();
    await open();
    let form = await openForm();
    await typeInto(user, addressBox(form), 'Mazepy 1');
    await save(user, form);
    await formGone();
    await waitFor(() => expect(updates()).toHaveLength(1), LEAVES);
    expect(updates()[0]!.fields).toEqual({ addressLabel: 'Mazepy 1' });
    lineOf('Address', 'Mazepy 1');

    form = await openForm();
    choose(form, /Euro/);
    await save(user, form);
    await formGone();
    await waitFor(() => expect(updates()).toHaveLength(2), LEAVES);
    expect(updates()[1]!.fields).toEqual({ currency: 'EUR' });
    lineOf('Currency for prices', 'Euro, €');
    await waitFor(
      () => expect(stored()).toMatchObject({ addressLabel: 'Mazepy 1', currency: 'EUR' }),
      LEAVES,
    );
  });

  it('sends what changed together in one op, and nothing of what did not', async () => {
    const user = person();
    serve(homeOf());
    await open();
    const form = await openForm();
    await typeInto(user, nameBox(form), 'Lypova flat');
    await typeInto(user, addressBox(form), 'Mazepy 1');
    choose(form, /Polish/);
    await save(user, form);
    await formGone();

    await waitFor(() => expect(updates()).toHaveLength(1), LEAVES);
    expect(sent()).toHaveLength(1);
    expect(updates()[0]!.fields).toEqual({
      name: 'Lypova flat',
      addressLabel: 'Mazepy 1',
      currency: 'PLN',
    });
  });

  it('sends an emptied address as null, and the page has no line for it any more', async () => {
    const user = person();
    await open();
    const form = await openForm();
    await typeInto(user, addressBox(form), '');
    await save(user, form);
    await formGone();

    await waitFor(() => expect(updates()).toHaveLength(1), LEAVES);
    expect(updates()[0]!.fields).toEqual({ addressLabel: null });
    expect(within(main()).queryByText('Address', { ignore: 'script' })).toBeNull();
    await waitFor(() => expect(Object.hasOwn(stored(), 'addressLabel')).toBe(false), LEAVES);
  });

  it('sends nothing, and closes, when nothing was changed', async () => {
    const user = person();
    await open();
    const form = await openForm();
    await save(user, form);
    await formGone();
    await pass(2000);

    expect(server.batches).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByText(/not saved/)).toBeNull();
  });

  it('counts spaces round the name as no change', async () => {
    const user = person();
    await open();
    const form = await openForm();
    await typeInto(user, nameBox(form), `  ${NAME} `);
    await save(user, form);
    await formGone();
    await pass(2000);
    expect(server.batches).toEqual([]);
  });

  it('says Enter a name. under Name when it is empty, and sends nothing', async () => {
    const user = person();
    await open();
    const form = await openForm();
    await typeInto(user, nameBox(form), '');
    await save(user, form);

    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: 'Name', description: 'Enter a name.' }),
      ).toBeTruthy(),
    );
    expect(nameBox(form).getAttribute('aria-invalid')).toBe('true');
    await pass(1500);
    expect(server.batches).toEqual([]);
    expect(screen.getByRole('dialog', { name: 'Change the home' })).toBe(form);
  });

  it('says it in Ukrainian when the name is empty', async () => {
    const user = person();
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    await open(PAGE, 1440, 'Змінити дім');
    press(opener('Змінити дім'));
    const form = await formOf('Змінити дім');
    await typeInto(user, nameBox(form, 'Назва'), '');
    await save(user, form, 'Зберегти');
    await waitFor(() =>
      expect(
        within(form).getByRole('textbox', { name: 'Назва', description: 'Вкажіть назву.' }),
      ).toBeTruthy(),
    );
  });
});

describe('a form closed with something typed in it', () => {
  it('says it was not saved, and Undo gives the form back with the text', async () => {
    const user = person();
    await open();
    const form = await openForm();
    await typeInto(user, addressBox(form), 'Mazepy 1');
    await user.keyboard('{Escape}');
    await formGone();

    expect(await screen.findByText(/not saved$/)).toBeTruthy();
    await pass(1500);
    expect(server.batches).toEqual([]);
    press(await undoButton());
    const again = await formOf();
    expect(addressBox(again).value).toBe('Mazepy 1');
    expect(nameBox(again).value).toBe(NAME);
  });

  it('says nothing when nothing was typed', async () => {
    const user = person();
    await open();
    await openForm();
    await user.keyboard('{Escape}');
    await formGone();
    await pass(1500);
    expect(screen.queryByText(/not saved/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});

describe('what Save says of how it went, in the card', () => {
  /** Saves a new name and waits for the form to go. */
  async function rename(user: User, name = 'Lypova flat') {
    const form = await openForm();
    await typeInto(user, nameBox(form), name);
    await save(user, form);
    await formGone();
  }

  it('says Waiting for a connection with no connection, and sends it once it is back', async () => {
    const user = person();
    await open();
    act(() => onlineManager.setOnline(false));
    lineOf('Name', NAME);
    await rename(user);

    expect(await screen.findByText('Waiting for a connection')).toBeTruthy();
    expect(screen.getAllByText('Waiting for a connection')).toHaveLength(1);
    lineOf('Name', 'Lypova flat');
    await pass(1500);
    expect(updates()).toEqual([]);

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(stored().name).toBe('Lypova flat'), LEAVES);
    await waitFor(() => expect(screen.queryByText('Waiting for a connection')).toBeNull(), LEAVES);
  });

  it('says Not saved. The server isn’t responding. with Try again, and a press that works saves', async () => {
    const user = person();
    await open();
    server.before = ({ path }) => (path === '/mutations' ? 'down' : undefined);
    await rename(user);
    await pass(SILENCE);

    const alert = await alertSaying('Not saved.');
    expect(alert.textContent).toContain("Not saved. The server isn't responding.");
    expect(follows(lineOf('Name', 'Lypova flat'), alert)).toBe(true);

    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(stored().name).toBe('Lypova flat'), LEAVES);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });

  it('says The change was undone. with its reason and Edit when refused, and Edit gives the form back with what was typed', async () => {
    const user = person();
    await open();
    refuse('op.tooLarge');
    await rename(user);

    const alert = await alertSaying('The change was undone.');
    expect(alert.textContent).toContain(TOO_MUCH);
    expect(follows(lineOf('Name', NAME), alert)).toBe(true);
    expect(stored().name).toBe(NAME);

    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Edit' }));
    const again = await formOf();
    expect(nameBox(again).value).toBe('Lypova flat');

    await save(user, again);
    await formGone();
    await waitFor(() => expect(stored().name).toBe('Lypova flat'), LEAVES);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), LEAVES);
  });

  it('gives an address that was emptied back empty when it was refused', async () => {
    const user = person();
    await open();
    refuse('op.tooLarge');
    const form = await openForm();
    await typeInto(user, addressBox(form), '');
    await save(user, form);
    await formGone();
    press(
      within(await alertSaying('The change was undone.')).getByRole('button', { name: 'Edit' }),
    );
    const again = await formOf();
    expect(addressBox(again).value).toBe('');
    expect(nameBox(again).value).toBe(NAME);
  });

  it('is said on a card on Supplies too, where Edit opens the same form with what was typed', async () => {
    const user = person();
    const app = await open();
    refuse('op.tooLarge');
    await rename(user, 'Lypova flat');
    await alertSaying('The change was undone.');

    await act(() => app.router.navigate({ to: '/supplies' }));
    await screen.findByRole('heading', { level: 1, name: 'Supplies', hidden: true }, LEAVES);
    const alert = await alertSaying('The change was undone.');
    expect(alert.textContent).toContain(TOO_MUCH);

    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Edit' }));
    const form = await formOf();
    expect(nameBox(form).value).toBe('Lypova flat');
  });
});

describe('the states of the page', () => {
  it('says Loading after a second while the homes are on their way, with no value', async () => {
    server.before = ({ path }) => (path === '/homes' ? 'silent' : undefined);
    show();
    await screen.findByRole('heading', { level: 1, hidden: true }, LEAVES);
    expect(screen.queryByText('Loading')).toBeNull();
    await pass(1500);
    expect(screen.getByText('Loading').closest('[role="status"]')).toBeTruthy();
    expect(within(main()).queryByText(NAME)).toBeNull();
  });

  it('says Not loaded. The server isn’t responding. with Try again, and the values come with the homes', async () => {
    server.before = ({ path }) => (path === '/homes' ? 'down' : undefined);
    show();
    await pass(SILENCE);
    const alert = await alertSaying('Not loaded.');
    expect(alert.textContent).toContain("Not loaded. The server isn't responding.");
    expect(within(main()).queryByText(NAME)).toBeNull();

    server.before = () => undefined;
    press(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => lineOf('Name', NAME), LEAVES);
    expect(screen.queryByText(/Not loaded/)).toBeNull();
  });

  it('keeps what was read when the connection goes', async () => {
    await open();
    act(() => onlineManager.setOnline(false));
    await pass(1500);
    lineOf('Name', NAME);
    lineOf('Address', ADDRESS);
    expect(opener()).toBeTruthy();
  });
});

describe('the prices already entered', () => {
  it('keep their currency: a price in hryvnias reads with ₴ in History after the home’s becomes euros', async () => {
    const user = person();
    serve(homeOf());
    write(server, {
      op: 'node.create',
      node: { id: KITCHEN, kind: 'room', parentId: HOME, name: 'Kitchen' },
    });
    write(server, {
      op: 'node.create',
      node: {
        id: FILTER,
        kind: 'consumable',
        parentId: KITCHEN,
        name: 'Filter',
        interval: { value: 180, unit: 'days' },
      },
    });
    write(server, {
      op: 'replacement.log',
      replacement: {
        id: id(30),
        consumableId: FILTER,
        date: '2026-12-13',
        product: {},
        price: { amountMinor: 45_000, currency: 'UAH' },
      },
    });
    const app = await open();
    const form = await openForm();
    choose(form, /Euro/);
    await save(user, form);
    await formGone();
    await waitFor(() => expect(stored().currency).toBe('EUR'), LEAVES);

    await act(() => app.router.navigate({ to: '/history' }));
    await screen.findByRole('heading', { level: 1, name: 'History', hidden: true }, LEAVES);
    await waitFor(() => expect(main().textContent).toContain('₴450.00'), LEAVES);
    expect(main().textContent).not.toContain('€');
  });
});
