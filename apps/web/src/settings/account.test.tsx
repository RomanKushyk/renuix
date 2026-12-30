// @vitest-environment jsdom
import type { Op } from '@renuix/core';
import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { ADD_OPTIONS, CODE, HOME, OLENA, TARAS, furnished } from '../home/fake-server';
import { forgetHomes, useHome } from '../home/use-home';
import { language, passkeyOffered } from '../preferences';
import {
  MADE,
  WITHOUT,
  browser,
  credential,
  thrown,
  type Lacks,
  type Passkeys,
} from '../sign-in/fake-passkeys';

// A test walks a page through several presses, and what is read is waited for up to 3 s.
vi.setConfig({ testTimeout: 20_000 });

/** A page, and where it is now. */
type Loaded = ReturnType<typeof createApp> & { at: () => string };
interface Key {
  id: string;
  name: string | null;
  addedAt: string;
}

const PAGE = '/home/settings/account';
/** What the relay gives a key it made, so a key that was just added is named so. */
const NEW_NAME = 'Google Password Manager';
const GOOGLE = { id: 'a2V5LW9uZQ', name: NEW_NAME, addedAt: '2026-10-14T12:00:00.000Z' };
const ICLOUD = { id: 'a2V5LXR3bw', name: 'iCloud Keychain', addedAt: '2026-11-02T12:00:00.000Z' };
const WINDOWS = { id: 'a2V5LXRocg', name: 'Windows Hello', addedAt: '2026-12-01T12:00:00.000Z' };
/** What only a signed-in page says. */
const OF_THE_HOME = [
  'Kitchen',
  'Supplies',
  'Rooms',
  'History',
  'Settings',
  'Passkeys',
  GOOGLE.name,
  OLENA.email,
];

const WORDS = {
  empty: 'No passkeys yet. With one, a fingerprint, a face or a PIN is enough.',
  notLoaded: "Not loaded. The server isn't responding.",
  notAdded: 'The passkey was not added. Try again.',
  notAddedSilent: "The passkey was not added. The server isn't responding.",
  notDeletedSilent: "The passkey was not deleted. The server isn't responding.",
  notSignedOutSilent: "Couldn't sign out. The server isn't responding.",
  throttled: 'Too many attempts. Wait a little and try again.',
  sessionEnded: 'Your session has ended. Sign in again.',
  already: 'This device already has a passkey.',
  most: 'You have 20 passkeys, the most there can be. Delete one first.',
  willNot: "It will no longer sign you in to Renuix. It can't be brought back, only added anew.",
  last: "This is the last one: you'll sign in with a code or with Google.",
};

let server: ReturnType<typeof furnished>;
/** Every request the page made, and what it carried. */
const calls: { method: string; path: string; body?: Record<string, unknown> }[] = [];
/** What a request is answered by: the server, unless a test holds an answer. */
let wire: (path: string, init?: RequestInit) => Promise<Response>;
/** Whether the question of signing out was asked at any moment since the test began. */
let questioned: boolean;
let watch: MutationObserver;
const pages: Loaded[] = [];
const view = { width: 360 };
const matches = (query: string) => {
  const found = /([\d.]+)(rem|px)/.exec(query);
  return found ? view.width >= Number(found[1]) * (found[2] === 'rem' ? 16 : 1) : false;
};
const machineZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

beforeEach(() => {
  // A fixed zone, so that a day written here is the day the page should write.
  process.env.TZ = 'Europe/Kyiv';
  server = furnished();
  // The page keeps the real time, and one ahead of the server's has its changes held.
  server.now = Date.now();
  view.width = 360;
  calls.length = 0;
  wire = (path, init) => server.fetch(path, init);
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    const body = init?.body
      ? (JSON.parse(init.body as string) as Record<string, unknown>)
      : undefined;
    calls.push({ method: init?.method ?? 'GET', path, body });
    return wire(path, init);
  });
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
  // Radix asks the pointer questions jsdom has no answer for.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
  // input-otp looks for a password manager's badge over the field; jsdom has no layout to ask.
  document.elementFromPoint = () => null;
  // A passkey was offered in this browser long ago, so a sign-in with a code is followed by none.
  passkeyOffered.choose('yes');
  questioned = false;
  watch = new MutationObserver(() => {
    questioned ||= !!document.body.textContent?.includes('Sign out now?');
  });
  watch.observe(document.body, { childList: true, subtree: true, characterData: true });
});
afterEach(() => {
  watch.disconnect();
  cleanup();
  // A closed page takes its unsent changes with it, or the next test's server would get them.
  pages.splice(0).forEach(({ queryClient }) => forgetHomes(queryClient));
  onlineManager.setOnline(true);
  sessionStorage.clear();
  localStorage.clear();
  window.location.hash = '';
  Reflect.deleteProperty(navigator, 'credentials');
  process.env.TZ = machineZone;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What waits for the server to answer, or for the page to read again. */
const LEAVES = { timeout: 3000 };
/** Longer than a read that does not answer is asked again in silence. */
const SILENCE = 10_000;

const plain = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
const pad = (n: number) => String(n).padStart(2, '0');
/** The day a moment is, here, as the page writes it. */
const written = (moment: number) => {
  const day = new Date(moment);
  return `${pad(day.getDate())}.${pad(day.getMonth() + 1)}.${day.getFullYear()}`;
};

/** A page of its own, as a reload makes one: nothing in memory, and what the tab keeps. */
function load(address: string): Loaded {
  cleanup();
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  const loaded = { ...app, at: () => app.router.state.location.href };
  pages.push(loaded);
  render(
    <StrictMode>
      <App {...app} />
    </StrictMode>,
  );
  return loaded;
}

type Outcome = () => Response | 'down' | 'silent';
const refused: Outcome = () => new Response('{"error":"auth.passkeyRefused"}', { status: 401 });
const unanswered: Outcome = () => 'down';
const faulty: Outcome = () => new Response('{"error":"auth.unavailable"}', { status: 500 });
const throttled: Outcome = () => new Response('{"message":"Too Many Requests"}', { status: 429 });
/** What the relay does at one route, whatever is asked there. */
const relay = (route: string, outcome: Outcome) => {
  server.before = ({ path }) => (path === route ? outcome() : undefined);
};

const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const heading = (name: string) => screen.findByRole('heading', { level: 2, name }, LEAVES);
const button = (name: string) => screen.getByRole('button', { name });
const busy = (name: string) => button(name).getAttribute('aria-busy') === 'true';
const said = async () => (await screen.findByRole('alert')).textContent;
/** The alert that says `words`, wherever it stands: a sheet over the page hides the page from a reader. */
const alertSaying = (words: string) =>
  waitFor(() => {
    const found = screen
      .getAllByRole('alert', { hidden: true })
      .find(({ textContent }) => textContent?.includes(words));
    expect(found).toBeDefined();
    return found!;
  }, LEAVES);
const noDialog = () =>
  waitFor(() => expect(screen.queryByRole('dialog', { hidden: true })).toBeNull(), LEAVES);
const sent = (method: string, path: string) =>
  calls.filter((call) => call.method === method && call.path === path);
const bodiesOf = (path: string) => sent('POST', path).map(({ body }) => body);
/** Lets what is on its way arrive, and what must not happen show. */
const settle = (ms = 50) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
/** The person comes back to the tab. */
const look = () => act(() => window.dispatchEvent(new Event('visibilitychange')));
/** What a page holds in memory. */
const held = (app: Loaded) =>
  JSON.stringify(
    app.queryClient
      .getQueryCache()
      .getAll()
      .map((query) => query.state),
  );

const email = () => screen.getByLabelText<HTMLInputElement>('Email');
async function signInWithCode(address = OLENA.email) {
  await title('Sign in to Renuix');
  fireEvent.change(email(), { target: { value: address } });
  fireEvent.click(button('Get a code'));
  fireEvent.change(await screen.findByLabelText('Code from the email, 8 digits'), {
    target: { value: CODE },
  });
}

const deleteOf = (name: string) => `Delete: ${name}`;
const rowOf = (name: string) => button(deleteOf(name)).closest('li')!;
const keyShown = (name: string) => screen.findByRole('button', { name: deleteOf(name) }, LEAVES);
const goneFromView = (name: string) =>
  waitFor(
    () => expect(screen.queryByRole('button', { name: deleteOf(name), hidden: true })).toBeNull(),
    LEAVES,
  );
const question = (name: string) => `Delete the passkey “${name}”?`;
const asked = (name: string) => screen.findByRole('dialog', { name: question(name) });
const answer = (dialog: HTMLElement, name: string) =>
  fireEvent.click(within(dialog).getByRole('button', { name }));
async function askToDelete(name: string) {
  fireEvent.click(button(deleteOf(name)));
  return asked(name);
}
/** Presses Delete on the question, which stands open, or is opened if the failure closed it. */
async function pressDelete(name: string) {
  const standing = screen.queryByRole('dialog', { name: question(name) });
  if (!standing) fireEvent.click(button(deleteOf(name)));
  answer(await asked(name), 'Delete');
}

/** The page at its address, with the keys the relay lists, once they are shown. */
async function open(keys: readonly Key[] = [GOOGLE], lacks?: Lacks) {
  server.passkeys = keys.map((key) => ({ ...key }));
  const passkeys = browser(lacks);
  const app = load(PAGE);
  await title(view.width < 768 ? 'Account' : 'Settings');
  if (keys.length === 0) await screen.findByText(WORDS.empty, {}, LEAVES);
  for (const { name } of keys) await keyShown(name ?? 'Passkey');
  return { app, ...passkeys };
}

/** What a screen will do once one can: change the home, over the same cache. */
function rename(app: Loaded, name: string) {
  let change!: ReturnType<typeof useHome>['change'];
  const Screen = () => {
    change = useHome(HOME).change;
    return null;
  };
  const screenOf = render(<Screen />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={app.queryClient}>{children}</QueryClientProvider>
    ),
  });
  let result!: ReturnType<typeof change>;
  act(() => {
    result = change((base) => ({ ...base, op: 'home.update', fields: { name } }) as Op);
  });
  screenOf.unmount();
  return result;
}
/** The server takes no changes, and the page makes `count` of them. */
function unsent(app: Loaded, count: number) {
  server.before = ({ path }) => (path === '/mutations' ? 'down' : undefined);
  for (let n = 1; n <= count; n++) expect(rename(app, `Pantry ${n}`)).toEqual({ ok: true });
}
/** The connection goes and comes back, which sends at once what waited for it. */
function reconnect() {
  act(() => onlineManager.setOnline(false));
  act(() => onlineManager.setOnline(true));
}

/** Something happens at the relay before the key is asked for, or while the browser makes it. */
const WHEN = ['before the key is asked for', 'while the browser makes the key'] as const;
function happens(when: (typeof WHEN)[number], { create }: Passkeys, change: () => void) {
  if (when === WHEN[0]) {
    change();
  } else {
    create.mockImplementationOnce(async () => {
      change();
      return credential(MADE);
    });
  }
}

describe('the page', () => {
  it.each([360, 768, 1440])(
    'has the address and Sign out under Email, and the keys and Add a passkey under Passkeys, at %i',
    async (width) => {
      view.width = width;
      await open([GOOGLE, ICLOUD]);
      const [emailSection, passkeysSection] = [await heading('Email'), await heading('Passkeys')];
      const address = screen.getByText(OLENA.email);
      expect(follows(emailSection, address)).toBe(true);
      expect(follows(address, button('Sign out'))).toBe(true);
      expect(follows(button('Sign out'), passkeysSection)).toBe(true);
      expect(follows(passkeysSection, rowOf(GOOGLE.name))).toBe(true);
      expect(follows(rowOf(ICLOUD.name), button('Add a passkey'))).toBe(true);
    },
  );

  it('lists each key by its name and the day it was added, with a Delete of its own', async () => {
    await open([GOOGLE, ICLOUD]);
    expect(plain(rowOf(GOOGLE.name).textContent)).toContain(GOOGLE.name);
    expect(plain(rowOf(GOOGLE.name).textContent)).toContain('Added 14.10.2026');
    expect(plain(rowOf(GOOGLE.name).textContent)).not.toContain('02.11.2026');
    expect(plain(rowOf(ICLOUD.name).textContent)).toContain('Added 02.11.2026');
    expect(plain(rowOf(ICLOUD.name).textContent)).not.toContain('14.10.2026');
    expect(screen.getAllByRole('button', { name: /^Delete: / })).toHaveLength(2);
  });

  it('names a key whose place is not known Passkey', async () => {
    await open([{ id: 'dW5uYW1lZA', name: null, addedAt: GOOGLE.addedAt }]);
    expect(plain(rowOf('Passkey').textContent)).toContain('Passkey');
    expect(plain(rowOf('Passkey').textContent)).toContain('Added 14.10.2026');
  });

  it.each([
    ['Pacific/Pago_Pago', '2026-10-14T05:00:00.000Z', '13.10.2026'],
    ['Pacific/Kiritimati', '2026-10-14T12:00:00.000Z', '15.10.2026'],
  ])('writes the day in the person’s own time zone: %s', async (zone, addedAt, day) => {
    // One far west of the date line and one far east: the day in UTC is the 14th in both.
    process.env.TZ = zone;
    await open([{ ...GOOGLE, addedAt }]);
    expect(plain(rowOf(GOOGLE.name).textContent)).toContain(`Added ${day}`);
  });

  it('says there are no keys yet, with the button to add one', async () => {
    await open([]);
    expect(screen.getByText(WORDS.empty)).toBeTruthy();
    expect(button('Add a passkey')).toBeTruthy();
    expect(button('Sign out')).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^Delete: / })).toEqual([]);
  });

  it('says nothing as an error while the keys are read, and gives the shapes after a second', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.passkeys = [{ ...GOOGLE }];
    browser();
    let arrive = () => {};
    server.late = ({ path }) =>
      path === '/auth/passkeys' ? new Promise((resolve) => (arrive = resolve)) : Promise.resolve();
    load(PAGE);
    await title('Account');
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect((await screen.findAllByText('Loading', {}, LEAVES)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('Add a passkey')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Delete: / })).toBeNull();

    act(() => arrive());
    await keyShown(GOOGLE.name);
    await waitFor(() => expect(screen.queryAllByText('Loading')).toEqual([]), LEAVES);
  });

  it.each([
    ['does not answer', '/auth/passkeys', unanswered],
    ['answers that it could not', '/auth/passkeys', faulty],
    ['answers that it could not say whose they are', '/auth/session', faulty],
  ])(
    'says so in the card of the keys when the relay %s, and Try again reads them',
    async (_, route, outcome) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      server.passkeys = [{ ...GOOGLE }];
      browser();
      const app = load('/home/settings/appearance');
      await title('Appearance');
      relay(route, outcome);
      await act(() => app.router.navigate({ to: PAGE }));
      await title('Account');
      await act(() => vi.advanceTimersByTimeAsync(SILENCE));
      const alert = await screen.findByRole('alert', {}, LEAVES);
      expect(plain(alert.textContent)).toContain(WORDS.notLoaded);
      expect(screen.getByText(OLENA.email)).toBeTruthy();
      expect(button('Sign out')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Delete: / })).toBeNull();

      server.before = () => undefined;
      fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
      await keyShown(GOOGLE.name);
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('with no connection says so at once and keeps the address, and reads the keys once there is one', async () => {
    server.passkeys = [{ ...GOOGLE }];
    browser();
    const app = load('/supplies');
    await title('Supplies');
    server.before = () => 'down';
    onlineManager.setOnline(false);
    await act(() => app.router.navigate({ to: PAGE }));
    await title('Account');
    expect(plain((await screen.findByRole('alert')).textContent)).toContain(WORDS.notLoaded);
    expect(screen.getByText(OLENA.email)).toBeTruthy();
    expect(button('Sign out')).toBeTruthy();
    expect(app.at()).toBe(PAGE);

    server.before = () => undefined;
    act(() => onlineManager.setOnline(true));
    await keyShown(GOOGLE.name);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says the session has ended, with the way to sign in, and the sign-in leads back to the keys', async () => {
    server.passkeys = [{ ...GOOGLE }];
    browser();
    const app = load('/supplies');
    await title('Supplies');
    server.who = null;
    await act(() => app.router.navigate({ to: PAGE }));
    const alert = await alertSaying(WORDS.sessionEnded);
    expect(app.at()).toBe(PAGE);

    fireEvent.click(within(alert).getByRole('button', { name: 'Sign in' }));
    await signInWithCode();
    await title('Account');
    expect(app.at()).toBe(PAGE);
    await keyShown(GOOGLE.name);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('never shows the keys of one person to another who signs in from another window', async () => {
    const { app } = await open([GOOGLE]);
    server.who = TARAS;
    server.owner = TARAS.userId;
    server.passkeys = [{ ...WINDOWS }];
    look();
    await waitFor(() => expect(document.body.textContent).not.toContain(GOOGLE.name), LEAVES);

    let leaked = false;
    const seen = new MutationObserver(() => {
      leaked ||= !!document.body.textContent?.includes(GOOGLE.name);
    });
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    await act(() => app.router.navigate({ to: PAGE }));
    await keyShown(WINDOWS.name);
    await settle();
    seen.disconnect();
    expect(leaked).toBe(false);
    expect(document.body.textContent).not.toContain(GOOGLE.name);
    expect(held(app)).not.toContain(GOOGLE.name);
  });

  it('never shows the keys of another person under the address of this one', async () => {
    await open([GOOGLE]);
    let mixed = false;
    const seen = new MutationObserver(() => {
      const text = document.body.textContent ?? '';
      mixed ||= text.includes(OLENA.email) && text.includes(WINDOWS.name);
    });
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    // The list answers before the page learns who is signed in now.
    server.who = TARAS;
    server.owner = TARAS.userId;
    server.passkeys = [{ ...WINDOWS }];
    server.late = ({ path }) =>
      new Promise((resolve) => setTimeout(resolve, path === '/auth/session' ? 100 : 0));
    reconnect();
    await keyShown(WINDOWS.name);
    seen.disconnect();
    expect(mixed).toBe(false);
    expect(document.body.textContent).toContain(TARAS.email);
  });
});

describe('adding a passkey', () => {
  it('gives the browser the options the relay made, and the relay the key it made, and the key is listed', async () => {
    const { create } = await open([ICLOUD]);
    fireEvent.click(button('Add a passkey'));
    await keyShown(NEW_NAME);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ publicKey: { parsed: 'creation', options: ADD_OPTIONS } }),
    );
    expect(bodiesOf('/auth/passkey/register/start')).toEqual([{}]);
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([{ credential: MADE }]);
    expect(plain(rowOf(NEW_NAME).textContent)).toContain(`Added ${written(server.now)}`);
    expect(button(deleteOf(ICLOUD.name))).toBeTruthy();
    expect(busy('Add a passkey')).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['NotAllowedError', 'SecurityError'])(
    'says a closed window, a %s, and is free to be tried again',
    async (name) => {
      const { create } = await open([ICLOUD]);
      create.mockRejectedValueOnce(thrown(name));
      fireEvent.click(button('Add a passkey'));
      expect(await said()).toBe(WORDS.notAdded);
      expect(bodiesOf('/auth/passkey/register/verify')).toEqual([]);
      expect(busy('Add a passkey')).toBe(false);
      expect(screen.getAllByRole('button', { name: /^Delete: / })).toHaveLength(1);

      fireEvent.click(button('Add a passkey'));
      await keyShown(NEW_NAME);
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  describe.each([
    ['the key is asked for', '/auth/passkey/register/start', 0],
    ['the key is checked', '/auth/passkey/register/verify', 1],
  ])('when %s', (_, route, keysMade) => {
    it.each([
      ['refuses', refused, WORDS.notAdded],
      ['does not answer', unanswered, WORDS.notAddedSilent],
      ['is held back by the gateway', throttled, WORDS.throttled],
    ])('and the relay %s, that is said, and it can be tried again', async (_, outcome, words) => {
      const { create } = await open([ICLOUD]);
      relay(route, outcome);
      fireEvent.click(button('Add a passkey'));
      expect(await said()).toBe(words);
      expect(create).toHaveBeenCalledTimes(keysMade);
      expect(busy('Add a passkey')).toBe(false);
      expect(screen.getAllByRole('button', { name: /^Delete: / })).toHaveLength(1);

      server.before = () => undefined;
      fireEvent.click(button('Add a passkey'));
      await keyShown(NEW_NAME);
    });
  });

  it('says in a muted line that this device has a passkey already, and changes nothing in the list', async () => {
    const { create } = await open([ICLOUD]);
    create.mockRejectedValueOnce(thrown('InvalidStateError'));
    fireEvent.click(button('Add a passkey'));
    const line = await screen.findByText(WORDS.already, {}, LEAVES);
    expect(follows(line, button('Add a passkey'))).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([]);
    expect(screen.getAllByRole('button', { name: /^Delete: / })).toHaveLength(1);
    expect(busy('Add a passkey')).toBe(false);
  });

  it('with 20 keys says there can be no more, and asks neither the relay nor the browser', async () => {
    const twenty = Array.from({ length: 20 }, (_, n) => ({
      id: `key-${n + 1}`,
      name: `Key ${n + 1}`,
      addedAt: GOOGLE.addedAt,
    }));
    const { create } = await open(twenty);
    fireEvent.click(button('Add a passkey'));
    expect(await said()).toBe(WORDS.most);
    await settle();
    expect(create).not.toHaveBeenCalled();
    expect(bodiesOf('/auth/passkey/register/start')).toEqual([]);
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([]);
    expect(screen.getAllByRole('button', { name: /^Delete: / })).toHaveLength(20);
  });

  it('with 19 keys adds the twentieth', async () => {
    const nineteen = Array.from({ length: 19 }, (_, n) => ({
      id: `key-${n + 1}`,
      name: `Key ${n + 1}`,
      addedAt: GOOGLE.addedAt,
    }));
    await open(nineteen);
    fireEvent.click(button('Add a passkey'));
    await keyShown(NEW_NAME);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Delete: / })).toHaveLength(20);
  });

  it('does one thing at a time: while the key is made a second press does nothing', async () => {
    const { create } = await open([ICLOUD]);
    let finish!: (key: ReturnType<typeof credential>) => void;
    create.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    fireEvent.click(button('Add a passkey'));
    await waitFor(() => expect(busy('Add a passkey')).toBe(true));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    fireEvent.click(button('Add a passkey'));
    await settle();
    expect(create).toHaveBeenCalledTimes(1);
    expect(bodiesOf('/auth/passkey/register/start')).toEqual([{}]);

    finish(credential(MADE));
    await keyShown(NEW_NAME);
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([{ credential: MADE }]);
  });

  it('adds nothing to the account of someone who signed in from another window meanwhile', async () => {
    const { create } = await open([ICLOUD]);
    server.who = TARAS;
    server.owner = TARAS.userId;
    const reads = sent('GET', '/auth/session').length;
    fireEvent.click(button('Add a passkey'));
    // The page asks who is signed in before it asks for a key.
    await waitFor(() => expect(sent('GET', '/auth/session').length).toBeGreaterThan(reads), LEAVES);
    await settle();
    expect(create).not.toHaveBeenCalled();
    expect(bodiesOf('/auth/passkey/register/start')).toEqual([]);
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([]);
    expect(server.passkeys.map(({ id }) => id)).toEqual([ICLOUD.id]);
  });

  describe('pressed while the keys are read', () => {
    async function pressed(keys: readonly Key[]) {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      server.passkeys = keys.map((key) => ({ ...key }));
      const passkeys = browser();
      let arrive = () => {};
      const arrived = new Promise<void>((resolve) => (arrive = resolve));
      server.late = ({ path }) => (path === '/auth/passkeys' ? arrived : Promise.resolve());
      const app = load(PAGE);
      await title('Account');
      await act(() => vi.advanceTimersByTimeAsync(1500));
      fireEvent.click(await screen.findByRole('button', { name: 'Add a passkey' }, LEAVES));
      await settle();
      expect(busy('Add a passkey')).toBe(true);
      return { app, ...passkeys, arrive: () => act(() => arrive()) };
    }

    it('adds the key once they are, and lists it', async () => {
      const { arrive } = await pressed([ICLOUD]);
      expect(bodiesOf('/auth/passkey/register/start')).toEqual([]);
      arrive();
      await keyShown(NEW_NAME);
      expect(button(deleteOf(ICLOUD.name))).toBeTruthy();
    });

    it('adds nothing once the page is left', async () => {
      const { app, arrive, create } = await pressed([ICLOUD]);
      await act(() => app.router.navigate({ to: '/rooms' }));
      await title('Rooms');
      arrive();
      await settle(200);
      expect(bodiesOf('/auth/passkey/register/start')).toEqual([]);
      expect(create).not.toHaveBeenCalled();
    });

    it('with 20 keys says there can be no more', async () => {
      const twenty = Array.from({ length: 20 }, (_, n) => ({
        ...ICLOUD,
        id: `k${n}`,
        name: `Key ${n}`,
      }));
      const { arrive, create } = await pressed(twenty);
      arrive();
      expect((await alertSaying(WORDS.most)).textContent).toBe(WORDS.most);
      expect(bodiesOf('/auth/passkey/register/start')).toEqual([]);
      expect(create).not.toHaveBeenCalled();
    });
  });

  it('closes the browser’s window when the page is left', async () => {
    const { app, create } = await open([ICLOUD]);
    let isGivenUp = false;
    create.mockImplementationOnce(
      ({ signal }) =>
        new Promise<never>((_, reject) =>
          signal?.addEventListener('abort', () => {
            isGivenUp = true;
            reject(thrown('AbortError'));
          }),
        ),
    );
    fireEvent.click(button('Add a passkey'));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(isGivenUp).toBe(false);
    await act(() => app.router.navigate({ to: '/rooms' }));
    await title('Rooms');
    expect(isGivenUp).toBe(true);
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([]);
  });

  it('gives the key to nobody when someone signs in from another window while it is made', async () => {
    const passkeys = await open([ICLOUD]);
    happens('while the browser makes the key', passkeys, () => {
      server.who = TARAS;
      server.owner = TARAS.userId;
      server.passkeys = [{ ...WINDOWS }];
    });
    fireEvent.click(button('Add a passkey'));
    await keyShown(WINDOWS.name);
    await settle();
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([]);
    expect(server.passkeys.map(({ id }) => id)).toEqual([WINDOWS.id]);
  });

  describe.each(WHEN)('when the session ends %s', (when) => {
    it('says so, with a way in, and the sign-in leads back to the page, where adding then works', async () => {
      const passkeys = await open([ICLOUD]);
      happens(when, passkeys, () => {
        server.who = null;
      });
      fireEvent.click(button('Add a passkey'));
      const alert = await alertSaying(WORDS.sessionEnded);
      expect(passkeys.app.at()).toBe(PAGE);

      fireEvent.click(within(alert).getByRole('button', { name: 'Sign in' }));
      await signInWithCode();
      await title('Account');
      expect(passkeys.app.at()).toBe(PAGE);
      await keyShown(ICLOUD.name);
      fireEvent.click(button('Add a passkey'));
      await keyShown(NEW_NAME);
      expect(bodiesOf('/auth/passkey/register/verify').at(-1)).toEqual({ credential: MADE });
    });
  });

  it.each(WITHOUT)(
    'is not there in a browser without %s, and the keys, their Delete and Sign out are',
    async (lacks) => {
      await open([GOOGLE, ICLOUD], lacks);
      await settle();
      expect(screen.queryByRole('button', { name: 'Add a passkey' })).toBeNull();
      expect(button('Sign out')).toBeTruthy();
      expect(button(deleteOf(ICLOUD.name))).toBeTruthy();

      answer(await askToDelete(GOOGLE.name), 'Delete');
      await goneFromView(GOOGLE.name);
      expect(bodiesOf('/auth/passkey/delete')).toEqual([{ id: GOOGLE.id }]);
    },
  );
});

describe('deleting a passkey', () => {
  it('asks once, by the key’s name, and says what it means', async () => {
    await open([GOOGLE, ICLOUD]);
    const dialog = await askToDelete(GOOGLE.name);
    expect(plain(dialog.textContent)).toContain(WORDS.willNot);
    expect(plain(dialog.textContent)).not.toContain(WORDS.last);
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Keep it' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(bodiesOf('/auth/passkey/delete')).toEqual([]);
  });

  it('says it is the last one only of the last one', async () => {
    await open([GOOGLE]);
    const dialog = await askToDelete(GOOGLE.name);
    expect(plain(dialog.textContent)).toContain(WORDS.willNot);
    expect(plain(dialog.textContent)).toContain(WORDS.last);
  });

  it.each(['Keep it', 'Close'])('deletes nothing when %s is pressed', async (name) => {
    const { signalUnknownCredential } = await open([GOOGLE, ICLOUD]);
    answer(await askToDelete(GOOGLE.name), name);
    await noDialog();
    expect(button(deleteOf(GOOGLE.name))).toBeTruthy();
    expect(button(deleteOf(ICLOUD.name))).toBeTruthy();
    await settle();
    expect(bodiesOf('/auth/passkey/delete')).toEqual([]);
    expect(signalUnknownCredential).not.toHaveBeenCalled();
    expect(server.passkeys).toHaveLength(2);
  });

  it('deletes the key with one request, and tells the browser it is gone', async () => {
    const { signalUnknownCredential } = await open([GOOGLE, ICLOUD]);
    const dialog = await askToDelete(GOOGLE.name);
    const yes = within(dialog).getByRole('button', { name: 'Delete' });
    fireEvent.click(yes);
    fireEvent.click(yes);
    await goneFromView(GOOGLE.name);
    await noDialog();
    expect(bodiesOf('/auth/passkey/delete')).toEqual([{ id: GOOGLE.id }]);
    expect(server.passkeys.map(({ id }) => id)).toEqual([ICLOUD.id]);
    expect(button(deleteOf(ICLOUD.name))).toBeTruthy();
    expect(signalUnknownCredential).toHaveBeenCalledTimes(1);
    expect(signalUnknownCredential).toHaveBeenCalledWith({
      rpId: window.location.hostname,
      credentialId: GOOGLE.id,
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('leaves focus on the page when the row it was on is gone', async () => {
    await open([GOOGLE, ICLOUD]);
    answer(await askToDelete(GOOGLE.name), 'Delete');
    await goneFromView(GOOGLE.name);
    await noDialog();
    await settle();
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.getByRole('main').contains(document.activeElement)).toBe(true);
  });

  it('adds a key, deletes it after one question, and the relay lists nothing, also on the next page', async () => {
    const { signalUnknownCredential } = await open([]);
    fireEvent.click(button('Add a passkey'));
    await keyShown(NEW_NAME);
    expect(plain(rowOf(NEW_NAME).textContent)).toContain(`Added ${written(server.now)}`);

    answer(await askToDelete(NEW_NAME), 'Delete');
    await goneFromView(NEW_NAME);
    await screen.findByText(WORDS.empty, {}, LEAVES);
    expect(server.passkeys).toEqual([]);
    expect(signalUnknownCredential).toHaveBeenCalledWith({
      rpId: window.location.hostname,
      credentialId: MADE.id,
    });

    load(PAGE);
    await screen.findByText(WORDS.empty, {}, LEAVES);
    expect(screen.queryByRole('button', { name: /^Delete: / })).toBeNull();
  });

  it.each([
    ['cannot be told that a key is gone', 'signalUnknownCredential'],
    ['has no passkeys at all', 'PublicKeyCredential'],
  ] as const)('does not fail when the browser %s', async (_, lacks) => {
    const { signalUnknownCredential } = await open([GOOGLE, ICLOUD], lacks);
    answer(await askToDelete(GOOGLE.name), 'Delete');
    await goneFromView(GOOGLE.name);
    await noDialog();
    await settle();
    expect(signalUnknownCredential).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(bodiesOf('/auth/passkey/delete')).toEqual([{ id: GOOGLE.id }]);
  });

  it.each([
    [
      'refuses',
      (call: Passkeys['signalUnknownCredential']) =>
        call.mockRejectedValueOnce(new DOMException('', 'NotAllowedError')),
    ],
    [
      'throws',
      (call: Passkeys['signalUnknownCredential']) =>
        call.mockImplementationOnce(() => {
          throw new TypeError('Illegal invocation');
        }),
    ],
  ])('does not fail when the browser %s the word that the key is gone', async (_, fail) => {
    const { signalUnknownCredential } = await open([GOOGLE, ICLOUD]);
    fail(signalUnknownCredential);
    answer(await askToDelete(GOOGLE.name), 'Delete');
    await goneFromView(GOOGLE.name);
    await noDialog();
    await settle();
    expect(signalUnknownCredential).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button(deleteOf(ICLOUD.name))).toBeTruthy();
  });

  it.each([
    ['does not answer', unanswered, WORDS.notDeletedSilent],
    ['is held back by the gateway', throttled, WORDS.throttled],
  ])(
    'says so when the relay %s, keeps the row, and it can be tried again',
    async (_, outcome, words) => {
      const { signalUnknownCredential } = await open([GOOGLE, ICLOUD]);
      relay('/auth/passkey/delete', outcome);
      answer(await askToDelete(GOOGLE.name), 'Delete');
      const alert = await alertSaying(words);
      expect(plain(alert.textContent)).toContain(words);
      expect(
        screen.getByRole('button', { name: deleteOf(GOOGLE.name), hidden: true }),
      ).toBeTruthy();
      expect(signalUnknownCredential).not.toHaveBeenCalled();
      expect(server.passkeys).toHaveLength(2);

      server.before = () => undefined;
      await pressDelete(GOOGLE.name);
      await goneFromView(GOOGLE.name);
      await noDialog();
      expect(bodiesOf('/auth/passkey/delete')).toEqual([{ id: GOOGLE.id }, { id: GOOGLE.id }]);
      expect(server.passkeys.map(({ id }) => id)).toEqual([ICLOUD.id]);
      expect(signalUnknownCredential).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('says that the session has ended when it has, with the way in', async () => {
    await open([GOOGLE, ICLOUD]);
    server.who = null;
    answer(await askToDelete(GOOGLE.name), 'Delete');
    const alert = await alertSaying(WORDS.sessionEnded);
    expect(within(alert).getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: deleteOf(GOOGLE.name), hidden: true })).toBeTruthy();
  });

  it('asks nothing in the name of someone who signed in from another window meanwhile', async () => {
    const { signalUnknownCredential } = await open([GOOGLE]);
    server.who = TARAS;
    server.owner = TARAS.userId;
    server.passkeys = [{ ...WINDOWS }];
    await pressDelete(GOOGLE.name);
    // The page finds out whose session it is, and is theirs from then on.
    await keyShown(WINDOWS.name);
    await settle();
    expect(bodiesOf('/auth/passkey/delete')).toEqual([]);
    expect(signalUnknownCredential).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says nothing of a key that is gone already, and reads the list again', async () => {
    await open([GOOGLE, ICLOUD]);
    const dialog = await askToDelete(GOOGLE.name);
    // Another device took it out.
    server.passkeys = server.passkeys.filter(({ id }) => id !== GOOGLE.id);
    const reads = sent('GET', '/auth/passkeys').length;
    answer(dialog, 'Delete');
    await goneFromView(GOOGLE.name);
    await noDialog();
    expect(bodiesOf('/auth/passkey/delete')).toEqual([{ id: GOOGLE.id }]);
    expect(sent('GET', '/auth/passkeys').length).toBeGreaterThan(reads);
    expect(screen.queryByRole('alert', { hidden: true })).toBeNull();
    expect(button(deleteOf(ICLOUD.name))).toBeTruthy();
  });
});

describe.each(['add', 'delete'] as const)('signing in again to %s a passkey', (what) => {
  const SHEETS = {
    add: 'Sign in again to add a passkey.',
    delete: 'Sign in again to delete a passkey.',
  };
  const sheet = () => screen.findByRole('dialog', { name: SHEETS[what] });
  const keys = what === 'add' ? [ICLOUD] : [GOOGLE, ICLOUD];
  /** The press that needs a sign-in of the last hour. */
  async function attempt() {
    if (what === 'add') fireEvent.click(button('Add a passkey'));
    else await pressDelete(GOOGLE.name);
  }
  /** The hour has passed, and the press is answered with the sheet. */
  async function atTheSheet() {
    const passkeys = await open(keys);
    server.overAnHour = true;
    await attempt();
    await sheet();
    return passkeys;
  }
  /** The sheet's one button leads to the way in. */
  async function signInAgain() {
    fireEvent.click(within(await sheet()).getByRole('button', { name: 'Sign in' }));
    await title('Sign in to Renuix');
  }
  /** Back on the page, the same press works: the sign-in cleared the hour. */
  async function works() {
    await keyShown(ICLOUD.name);
    await attempt();
    if (what === 'add') {
      await keyShown(NEW_NAME);
      expect(bodiesOf('/auth/passkey/register/verify').at(-1)).toEqual({ credential: MADE });
    } else {
      await goneFromView(GOOGLE.name);
      expect(server.passkeys.map(({ id }) => id)).toEqual([ICLOUD.id]);
    }
  }

  it('opens a sheet with one button and its own Close, and leaves the page where it is', async () => {
    const { app } = await atTheSheet();
    const dialog = await sheet();
    expect(within(dialog).getAllByRole('button')).toHaveLength(2);
    expect(within(dialog).getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(app.at()).toBe(PAGE);
    expect(server.passkeys).toHaveLength(keys.length);
  });

  it.each([
    ['at once', () => {}],
    ['after the session was read again', look],
  ])(
    'leads to the way in with the address filled in, though the session is alive, %s',
    async (_, read) => {
      const { app } = await atTheSheet();
      await signInAgain();
      expect(app.at()).toBe('/sign-in');
      expect(email().value).toBe(OLENA.email);

      read();
      await settle();
      expect(app.at()).toBe('/sign-in');
      expect(email().value).toBe(OLENA.email);
      expect(screen.getByRole('heading', { level: 1, name: 'Sign in to Renuix' })).toBeTruthy();
    },
  );

  it('a code leads back to the page, where the same press then works', async () => {
    const { app } = await atTheSheet();
    await signInAgain();
    await signInWithCode();
    await title('Account');
    expect(app.at()).toBe(PAGE);
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
    await works();
  });

  it('Close leaves the page as it was', async () => {
    const { app } = await atTheSheet();
    answer(await sheet(), 'Close');
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: SHEETS[what], hidden: true })).toBeNull(),
      LEAVES,
    );
    expect(app.at()).toBe(PAGE);
    expect(screen.getByRole('button', { name: 'Sign out', hidden: true })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Delete: /, hidden: true })).toHaveLength(
      keys.length,
    );
    expect(screen.queryByRole('alert', { hidden: true })).toBeNull();
    expect(server.passkeys).toHaveLength(keys.length);
  });
});

describe('signing in again, while the browser makes the key', () => {
  it('opens the sheet too, after the key was made', async () => {
    const passkeys = await open([ICLOUD]);
    happens(WHEN[1], passkeys, () => {
      server.overAnHour = true;
    });
    fireEvent.click(button('Add a passkey'));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in again to add a passkey.' });
    expect(within(dialog).getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(passkeys.create).toHaveBeenCalledTimes(1);
    expect(passkeys.app.at()).toBe(PAGE);
  });

  it('is never asked for to look at the list', async () => {
    server.overAnHour = true;
    await open([GOOGLE, ICLOUD]);
    await settle();
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('signing out', () => {
  it('signs out at once when everything is sent: one request, the way in, and no question', async () => {
    const { app } = await open([GOOGLE]);
    fireEvent.click(button('Sign out'));
    await title('Sign in to Renuix');
    expect(app.at()).toBe('/sign-in');
    expect(sent('POST', '/auth/sign-out')).toHaveLength(1);
    expect(server.who).toBeNull();
    expect(questioned).toBe(false);
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
  });

  it('signs out also when the session has ended already', async () => {
    const { app } = await open([GOOGLE]);
    server.who = null;
    fireEvent.click(button('Sign out'));
    await title('Sign in to Renuix');
    expect(app.at()).toBe('/sign-in');
    expect(sent('POST', '/auth/sign-out')).toHaveLength(1);
  });

  it('does not sign out someone who signed in from another window meanwhile', async () => {
    const { app } = await open([GOOGLE]);
    server.who = TARAS;
    server.owner = TARAS.userId;
    fireEvent.click(button('Sign out'));
    await screen.findByText(TARAS.email, {}, LEAVES);
    await settle();
    expect(sent('POST', '/auth/sign-out')).toEqual([]);
    expect(server.who).toEqual(TARAS);
    expect(app.at()).toBe(PAGE);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(busy('Sign out')).toBe(false);
  });

  it.each([1, 3])('asks first when %i changes are not sent, with their number', async (count) => {
    const { app } = await open([GOOGLE]);
    unsent(app, count);
    fireEvent.click(button('Sign out'));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out now?' });
    expect(plain(dialog.textContent)).toContain(
      `Changes not sent yet: ${count}. If you sign out now, they will be lost.`,
    );
    expect(within(dialog).getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Stay signed in' })).toBeTruthy();
    expect(sent('POST', '/auth/sign-out')).toEqual([]);
    expect(server.who).toEqual(OLENA);
    expect(app.at()).toBe(PAGE);
  });

  it('says nothing of changes any more once they are sent while it asks', async () => {
    const { app } = await open([GOOGLE]);
    unsent(app, 2);
    fireEvent.click(button('Sign out'));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out now?' });
    expect(plain(dialog.textContent)).toContain('Changes not sent yet: 2.');

    server.before = () => undefined;
    reconnect();
    await waitFor(() => expect(dialog.textContent).not.toContain('Changes not sent yet'), LEAVES);
    expect(server.state.home?.value.name).toBe('Pantry 2');
    expect(sent('POST', '/auth/sign-out')).toEqual([]);
    answer(dialog, 'Sign out');
    await title('Sign in to Renuix');
    expect(server.who).toBeNull();
  });

  it.each(['Stay signed in', 'Close'])(
    'signs out nothing when %s is pressed, and the changes are still counted',
    async (name) => {
      const { app } = await open([GOOGLE]);
      unsent(app, 2);
      fireEvent.click(button('Sign out'));
      answer(await screen.findByRole('dialog', { name: 'Sign out now?' }), name);
      await noDialog();
      await settle();
      expect(sent('POST', '/auth/sign-out')).toEqual([]);
      expect(server.who).toEqual(OLENA);
      expect(app.at()).toBe(PAGE);
      expect(button('Sign out')).toBeTruthy();

      fireEvent.click(button('Sign out'));
      const again = await screen.findByRole('dialog', { name: 'Sign out now?' });
      expect(plain(again.textContent)).toContain('Changes not sent yet: 2.');
    },
  );

  it('signs out when asked to, and the changes are never sent, not even after a sign-in', async () => {
    const { app } = await open([GOOGLE]);
    unsent(app, 2);
    fireEvent.click(button('Sign out'));
    answer(await screen.findByRole('dialog', { name: 'Sign out now?' }), 'Sign out');
    await title('Sign in to Renuix');
    expect(sent('POST', '/auth/sign-out')).toHaveLength(1);
    expect(app.at()).toBe('/sign-in');
    expect(server.who).toBeNull();

    // The server answers again, and the connection comes back.
    const batches = server.batches.length;
    server.before = () => undefined;
    reconnect();
    await settle(200);
    expect(server.batches.length).toBe(batches);

    await signInWithCode();
    await title('Supplies');
    await settle(200);
    expect(server.batches.length).toBe(batches);
    expect(server.state.home?.value.name).toBe('Home');
  });

  it.each([
    ['does not answer', unanswered, WORDS.notSignedOutSilent],
    ['is held back by the gateway', throttled, WORDS.throttled],
  ])('says so when the relay %s: the page stays, signed in', async (_, outcome, words) => {
    const { app } = await open([GOOGLE]);
    relay('/auth/sign-out', outcome);
    fireEvent.click(button('Sign out'));
    const alert = await alertSaying(words);
    expect(alert.textContent).toBe(words);
    expect(follows(button('Sign out'), alert)).toBe(true);
    expect(app.at()).toBe(PAGE);
    expect(server.who).toEqual(OLENA);
    expect(busy('Sign out')).toBe(false);
    expect(button(deleteOf(GOOGLE.name))).toBeTruthy();

    server.before = () => undefined;
    fireEvent.click(button('Sign out'));
    await title('Sign in to Renuix');
    expect(server.who).toBeNull();
  });

  it.each([
    ['ends the session', () => undefined, true],
    ['does not answer', () => 'down' as const, false],
  ])(
    'stays on the page until the relay %s, so that no change is made meanwhile',
    async (_, outcome, isOut) => {
      const { app } = await open([GOOGLE]);
      let answers = () => {};
      server.late = ({ path }) =>
        path === '/auth/sign-out'
          ? new Promise((resolve) => (answers = resolve))
          : Promise.resolve();
      server.before = ({ path }) => (path === '/auth/sign-out' ? outcome() : undefined);
      fireEvent.click(button('Sign out'));
      await waitFor(() => expect(busy('Sign out')).toBe(true));
      fireEvent.click(screen.getAllByRole('link', { name: 'Rooms' })[0]!);
      await settle();
      expect(app.at()).toBe(PAGE);

      act(() => answers());
      if (isOut) {
        await title('Sign in to Renuix');
        return;
      }
      await alertSaying(WORDS.notSignedOutSilent);
      fireEvent.click(screen.getAllByRole('link', { name: 'Rooms' })[0]!);
      await title('Rooms');
    },
  );

  it('keeps what was not sent when the server does not answer, and sends it once it does', async () => {
    const { app } = await open([GOOGLE]);
    unsent(app, 2);
    server.before = ({ path }) =>
      path === '/mutations' || path === '/auth/sign-out' ? 'down' : undefined;
    fireEvent.click(button('Sign out'));
    answer(await screen.findByRole('dialog', { name: 'Sign out now?' }), 'Sign out');
    await noDialog();
    await alertSaying(WORDS.notSignedOutSilent);
    expect(app.at()).toBe(PAGE);
    expect(server.who).toEqual(OLENA);

    // Nothing was lost: the question is asked again with the same number.
    fireEvent.click(button('Sign out'));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out now?' });
    expect(plain(dialog.textContent)).toContain('Changes not sent yet: 2.');
    answer(dialog, 'Stay signed in');
    await noDialog();

    server.before = () => undefined;
    reconnect();
    await waitFor(() => expect(server.state.home?.value.name).toBe('Pantry 2'), LEAVES);
    // All is sent, and the page knows it, so it signs out at once.
    await settle(200);
    questioned = false;
    fireEvent.click(button('Sign out'));
    await title('Sign in to Renuix');
    expect(questioned).toBe(false);
    expect(server.who).toBeNull();
  });
});

describe('after signing out', () => {
  /** Signed out from the account, which is one page on from another, so that Back leads somewhere. */
  async function signedOut(from = '/supplies', name = 'Supplies') {
    server.passkeys = [{ ...GOOGLE }];
    browser();
    const app = load(from);
    await title(name);
    await act(() => app.router.navigate({ to: PAGE }));
    await title('Account');
    await keyShown(GOOGLE.name);
    fireEvent.click(button('Sign out'));
    await title('Sign in to Renuix');
    return app;
  }

  it('shows the way in and nothing of the home when Back is pressed', async () => {
    const app = await signedOut();
    const led: string[] = [];
    app.router.history.subscribe(({ action, location }) =>
      led.push(`${action.type} ${location.pathname}`),
    );
    const seen: (string | null)[] = [];
    const looks = new MutationObserver(() => seen.push(document.body.textContent));
    looks.observe(document.body, { childList: true, subtree: true, characterData: true });
    act(() => app.router.history.back());
    await title('Sign in to Renuix');
    await settle(200);
    looks.disconnect();

    // Back did lead to an address of the home, and the way in was shown instead.
    expect(led[0]).toMatch(/^BACK \/(supplies|home\/settings\/account)$/);
    expect(app.at()).toBe('/sign-in');
    for (const word of OF_THE_HOME) expect(seen.filter((text) => text?.includes(word))).toEqual([]);
    expect(held(app)).not.toContain(GOOGLE.name);
  });

  it('opens the same person who signs in again on Supplies, and not on the page they left', async () => {
    const app = await signedOut();
    await signInWithCode();
    await title('Supplies');
    expect(app.at()).toBe('/supplies');
  });

  it('opens another person who signs in after Back on Supplies, and not on that address', async () => {
    // Not Supplies, or the address Back leads to could not be told from where the app opens.
    const app = await signedOut('/history', 'History');
    act(() => app.router.history.back());
    await title('Sign in to Renuix');
    await settle();
    server.owner = TARAS.userId;
    await signInWithCode(TARAS.email);
    await title('Supplies');
    expect(app.at()).toBe('/supplies');
  });

  it('is not undone by a read of the session that began before and answers after', async () => {
    const { app } = await open([GOOGLE]);
    // One read is on its way with Olena in its answer; a request that is given up stops waiting.
    let letGo!: () => void;
    const waits = new Promise<void>((resolve) => (letGo = resolve));
    let isHeld = false;
    wire = (path, init = {}) => {
      const answered = server.fetch(path, init);
      if (path !== '/auth/session' || isHeld) return answered;
      isHeld = true;
      return new Promise<Response>((resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
        void waits.then(() => answered).then(resolve, reject);
      });
    };
    const reads = sent('GET', '/auth/session').length;
    look();
    await waitFor(() => expect(sent('GET', '/auth/session').length).toBeGreaterThan(reads), LEAVES);

    fireEvent.click(button('Sign out'));
    await title('Sign in to Renuix');
    letGo();
    await settle(200);
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to Renuix' })).toBeTruthy();
    expect(app.at()).toBe('/sign-in');
    expect(server.who).toBeNull();
    expect(document.body.textContent).not.toContain(GOOGLE.name);
  });

  it('shows the way in and nothing of the home on a page the browser kept whole, once its person signed out later', async () => {
    server.passkeys = [{ ...GOOGLE }];
    browser();
    const first = load(PAGE);
    await title('Account');
    await keyShown(GOOGLE.name);

    // Another page of the same tab, which the person signs out of.
    load(PAGE);
    await keyShown(GOOGLE.name);
    fireEvent.click(button('Sign out'));
    await title('Sign in to Renuix');

    // Back brings the first page whole: what it holds in memory is still Olena's.
    cleanup();
    render(
      <StrictMode>
        <App {...first} />
      </StrictMode>,
    );
    act(() => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await title('Sign in to Renuix');
    await settle(200);
    expect(first.at()).toBe('/sign-in');
    for (const word of OF_THE_HOME) expect(document.body.textContent).not.toContain(word);
    expect(held(first)).not.toContain(GOOGLE.name);
    expect(server.who).toBeNull();
  });

  it('keeps the step of the code on a page the browser kept whole', async () => {
    const app = await signedOut();
    fireEvent.change(email(), { target: { value: OLENA.email } });
    fireEvent.click(button('Get a code'));
    await screen.findByLabelText('Code from the email, 8 digits');
    // Off to the mail in the same tab, and Back.
    act(() => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await settle();
    expect(app.at()).toBe('/sign-in/code');
    fireEvent.change(screen.getByLabelText('Code from the email, 8 digits'), {
      target: { value: CODE },
    });
    await title('Supplies');
  });

  it('shows nothing of the one before on a page the browser kept whole, once another has signed in', async () => {
    server.passkeys = [{ ...GOOGLE }];
    browser();
    const first = load(PAGE);
    await keyShown(GOOGLE.name);

    load(PAGE);
    await keyShown(GOOGLE.name);
    fireEvent.click(button('Sign out'));
    server.passkeys = [{ ...WINDOWS }];
    server.owner = TARAS.userId;
    await signInWithCode(TARAS.email);
    await title('Supplies');

    cleanup();
    // The session is asked for as the page comes back, and until it answers nothing may be shown.
    let letGo!: () => void;
    const waits = new Promise<void>((resolve) => (letGo = resolve));
    server.late = ({ path }) => (path === '/auth/session' ? waits : Promise.resolve());
    render(
      <StrictMode>
        <App {...first} />
      </StrictMode>,
    );
    act(() => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await waitFor(() => expect(document.body.textContent).not.toContain(OLENA.email), LEAVES);
    letGo();
    await title('Supplies');
    expect(document.body.textContent).not.toContain(OLENA.email);
    expect(server.who).toEqual(TARAS);
  });
});

describe('in Ukrainian', () => {
  it('says the page, the question of deleting and the question of signing out in its words', async () => {
    language.choose('uk');
    server.passkeys = [{ ...GOOGLE }];
    browser();
    const app = load(PAGE);
    await screen.findByRole('heading', { level: 1, name: 'Акаунт' });
    await screen.findByRole('button', { name: `Видалити: ${GOOGLE.name}` }, LEAVES);
    expect(screen.getByRole('heading', { level: 2, name: 'Електронна пошта' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Ключі доступу' })).toBeTruthy();
    expect(screen.getByText(OLENA.email)).toBeTruthy();
    expect(plain(screen.getByText(GOOGLE.name).closest('li')!.textContent)).toContain(
      'Додано 14.10.2026',
    );
    expect(button('Вийти')).toBeTruthy();
    expect(button('Додати ключ доступу')).toBeTruthy();

    fireEvent.click(button(`Видалити: ${GOOGLE.name}`));
    const dialog = await screen.findByRole('dialog', {
      name: `Видалити ключ «${GOOGLE.name}»?`,
    });
    expect(plain(dialog.textContent)).toContain(
      'Увійти з ним у Renuix більше не вийде. Повернути його не можна, лише додати новий.',
    );
    expect(plain(dialog.textContent)).toContain(
      'Це останній ключ: далі входитимете з кодом або через Google.',
    );
    expect(within(dialog).getByRole('button', { name: 'Видалити' })).toBeTruthy();
    answer(dialog, 'Не видаляти');
    await noDialog();

    unsent(app, 3);
    fireEvent.click(button('Вийти'));
    const leaving = await screen.findByRole('dialog', { name: 'Вийти зараз?' });
    expect(plain(leaving.textContent)).toContain(
      'Не надіслано змін: 3. Якщо вийти зараз, їх буде втрачено.',
    );
    expect(within(leaving).getByRole('button', { name: 'Вийти' })).toBeTruthy();
    expect(within(leaving).getByRole('button', { name: 'Не виходити' })).toBeTruthy();
  });

  it('says that there are no keys, and what did not work, in its words', async () => {
    language.choose('uk');
    server.passkeys = [];
    const { create } = browser();
    load(PAGE);
    await screen.findByText(
      'Ключів ще немає. З ключем доступу вистачить відбитка, обличчя чи PIN.',
      {},
      LEAVES,
    );
    create.mockRejectedValueOnce(thrown('NotAllowedError'));
    fireEvent.click(button('Додати ключ доступу'));
    expect(await said()).toBe('Ключ доступу не додано. Спробуйте ще раз.');

    relay('/auth/sign-out', unanswered);
    fireEvent.click(button('Вийти'));
    await alertSaying('Не вдалося вийти. Сервер не відповідає.');
  });
});
