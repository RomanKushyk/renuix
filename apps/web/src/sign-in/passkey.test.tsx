// @vitest-environment jsdom
import { StrictMode } from 'react';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import {
  ADD_OPTIONS,
  CODE,
  OLENA,
  SIGN_IN_OPTIONS,
  TARAS,
  fakeServer,
  furnished,
} from '../home/fake-server';
import { forgetHomes } from '../home/use-home';

const OFFER = 'Sign in without a code';
const WORDS = {
  signInRefused: "Couldn't sign in with a passkey. Get a code by email.",
  signInSilent: "Couldn't sign in. The server isn't responding. Try again.",
  throttled: 'Too many attempts. Wait a little and try again.',
  notAdded: 'The passkey was not added. Try again.',
  notAddedSilent: "The passkey was not added. The server isn't responding.",
  sessionEnded: 'Your session has ended. Sign in again.',
};

let server: ReturnType<typeof fakeServer>;
/** Whether the offer was drawn at any moment since the test began, however briefly. */
let offered: boolean;
let watch: MutationObserver;
const pages: ReturnType<typeof createApp>[] = [];

beforeEach(() => {
  server = furnished();
  server.who = null;
  // The page keeps the real time, and one ahead of the server's has its changes held.
  server.now = Date.now();
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => server.fetch(path, init));
  vi.stubGlobal('scrollTo', () => {});
  // The sheet asks whether the window is wide enough to dock, and jsdom has no layout to say.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  // input-otp looks for a password manager's badge over the field; jsdom has no layout to ask.
  document.elementFromPoint = () => null;
  offered = false;
  watch = new MutationObserver(() => {
    offered ||= !!document.body.textContent?.includes(OFFER);
  });
  watch.observe(document.body, { childList: true, subtree: true, characterData: true });
});
afterEach(() => {
  watch.disconnect();
  cleanup();
  // A closed page takes its unsent changes with it, or the next test's server would get them.
  pages.splice(0).forEach(({ queryClient }) => forgetHomes(queryClient));
  sessionStorage.clear();
  localStorage.clear();
  window.location.hash = '';
  Reflect.deleteProperty(navigator, 'credentials');
  vi.unstubAllGlobals();
});

/** A page of its own, as a reload makes one: nothing in memory, and what the tab keeps. */
function load(address: string) {
  cleanup();
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  pages.push(app);
  render(
    <StrictMode>
      <App {...app} />
    </StrictMode>,
  );
  return { ...app, at: () => app.router.state.location.href };
}

/** What a browser with passkeys has and jsdom has not: each case leaves one part out. */
const WITHOUT = [
  'PublicKeyCredential',
  'getClientCapabilities',
  'a platform authenticator',
  'the JSON methods',
] as const;
type Lacks = (typeof WITHOUT)[number];
/** What the relay is sent of a new key, and of one that signs in. */
const MADE = {
  id: 'bmV3LWtleQ',
  rawId: 'bmV3LWtleQ',
  type: 'public-key',
  authenticatorAttachment: 'platform',
  clientExtensionResults: {},
  response: {
    clientDataJSON: 'Y2xpZW50',
    attestationObject: '-_8A',
    authenticatorData: 'YXV0aA',
    transports: ['internal'],
  },
};
const USED = {
  id: 'a2V5LW9uZQ',
  rawId: 'a2V5LW9uZQ',
  type: 'public-key',
  authenticatorAttachment: 'platform',
  clientExtensionResults: {},
  response: {
    clientDataJSON: 'Y2xpZW50',
    authenticatorData: 'YXV0aA',
    signature: '_-8',
    userHandle: 'b2xlbmE',
  },
};
const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'base64url')).buffer;
const illegal = () => {
  throw new TypeError('Illegal invocation');
};
/** The key as 1Password's extension hands it over: the browser's own `toJSON` throws on it. */
const credential = ({ rawId, response, ...key }: typeof MADE | typeof USED) => ({
  ...key,
  rawId: bytes(rawId),
  toJSON: illegal,
  response:
    'signature' in response
      ? {
          clientDataJSON: bytes(response.clientDataJSON),
          authenticatorData: bytes(response.authenticatorData),
          signature: bytes(response.signature),
          userHandle: bytes(response.userHandle),
        }
      : {
          clientDataJSON: bytes(response.clientDataJSON),
          attestationObject: bytes(response.attestationObject),
          getAuthenticatorData: () => bytes(response.authenticatorData),
          getTransports: () => response.transports,
        },
});

function browser(lacks?: Lacks) {
  const create = vi.fn(async () => credential(MADE));
  const get = vi.fn(async () => credential(USED));
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create, get } });
  if (lacks !== 'PublicKeyCredential')
    vi.stubGlobal(
      'PublicKeyCredential',
      Object.assign(class PublicKeyCredential {}, {
        ...(lacks !== 'getClientCapabilities' && {
          getClientCapabilities: async () => ({
            passkeyPlatformAuthenticator: lacks !== 'a platform authenticator',
          }),
        }),
        ...(lacks !== 'the JSON methods' && {
          parseCreationOptionsFromJSON: (options: object) => ({ parsed: 'creation', options }),
          parseRequestOptionsFromJSON: (options: object) => ({ parsed: 'request', options }),
        }),
      }),
    );
  return { create, get };
}
type Passkeys = ReturnType<typeof browser>;

/** The browser gives one error for several causes: a closed window, a failed check, a key here. */
const thrown = (name: string) => new DOMException('', name);

type Outcome = () => Response | 'down' | 'silent';
const refused: Outcome = () => new Response('{"error":"auth.passkeyRefused"}', { status: 401 });
const unanswered: Outcome = () => 'down';
const throttled: Outcome = () => new Response('{"message":"Too Many Requests"}', { status: 429 });
const unheard: Outcome = () => 'silent';
/** What the relay does at one route, whatever is asked there. */
const relay = (route: string, outcome: Outcome) => {
  server.before = ({ path }) => (path === route ? outcome() : undefined);
};

const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const button = (name: string) => screen.getByRole('button', { name });
const busy = (name: string) => button(name).getAttribute('aria-busy') === 'true';
const said = async () => (await screen.findByRole('alert')).textContent;
const askedFor = (path: string) => server.asked.filter((step) => step.path === path);
const bodiesOf = (path: string) => askedFor(path).map(({ body }) => body);
/** Lets what is on its way arrive, and what must not happen show. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
/** The person comes back to the tab. */
const look = () => act(() => window.dispatchEvent(new Event('visibilitychange')));

const email = () => screen.getByLabelText<HTMLInputElement>('Email');
const typeAddress = (address: string) => fireEvent.change(email(), { target: { value: address } });
const passkeyButton = () => screen.findByRole('button', { name: 'Sign in with a passkey' });
const withPasskey = async () => fireEvent.click(await passkeyButton());
async function signInWithCode(address = OLENA.email) {
  await title('Sign in to Renuix');
  typeAddress(address);
  fireEvent.click(button('Get a code'));
  fireEvent.change(await screen.findByLabelText('Code from the email, 8 digits'), {
    target: { value: CODE },
  });
}

const notNow = () => fireEvent.click(button('Not now'));
const add = () => fireEvent.click(button('Add a passkey'));
/** Signs in with a code, from where the person was going, and stops at the offer. */
async function atTheOffer(from = '/sign-in') {
  const passkeys = browser();
  const app = load(from);
  await signInWithCode();
  await title(OFFER);
  return { app, ...passkeys };
}
/** The same browser in another tab, with no one signed in: a tab keeps nothing of the first. */
function inAnotherTab(address: string) {
  sessionStorage.clear();
  server.who = null;
  offered = false;
  return load(address);
}

/** Answers the offer, and waits for the app that opens. */
const answered = (press: () => void) => async () => {
  press();
  await title('Supplies');
};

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

describe('the way in with a passkey', () => {
  it('lets the person in, and the relay is given the address, the challenge and the credential', async () => {
    const { get } = browser();
    const app = load('/sign-in');
    await title('Sign in to Renuix');
    typeAddress(OLENA.email);
    await withPasskey();
    await title('Supplies');
    expect(app.at()).toBe('/supplies');
    expect(get).toHaveBeenCalledWith(
      expect.objectContaining({ publicKey: { parsed: 'request', options: SIGN_IN_OPTIONS } }),
    );
    expect(bodiesOf('/auth/passkey/start')).toEqual([{ email: OLENA.email }]);
    expect(bodiesOf('/auth/passkey/verify')).toEqual([
      { email: OLENA.email, challenge: 'challenge 1', credential: USED },
    ]);
  });

  it.each([
    ['', 'Enter your email.'],
    ['olena@example', 'Enter an address like name@example.com.'],
  ])('asks for an address when there is "%s", and sends nothing', async (value, words) => {
    const { get } = browser();
    load('/sign-in');
    await title('Sign in to Renuix');
    typeAddress(value);
    await withPasskey();
    expect(screen.getByText(words)).toBeTruthy();
    expect(email().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(email());
    expect(server.asked).toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });

  it.each(['the browser waits for the person', 'the relay is being asked'])(
    'does one thing at a time: while %s the other buttons do nothing',
    async (stage) => {
      const { get } = browser();
      if (stage === 'the relay is being asked') relay('/auth/passkey/start', unheard);
      else get.mockImplementation(() => new Promise<never>(() => {}));
      load('/sign-in');
      await title('Sign in to Renuix');
      typeAddress(OLENA.email);
      await withPasskey();
      await waitFor(() => expect(busy('Sign in with a passkey')).toBe(true));
      fireEvent.click(button('Sign in with Google'));
      fireEvent.click(button('Get a code'));
      await settle();
      expect(server.asked.map(({ path }) => path)).toEqual(['/auth/passkey/start']);
      expect(busy('Sign in with Google')).toBe(false);
      expect(busy('Get a code')).toBe(false);
    },
  );

  it.each([
    ['Get a code', '/auth/code/start'],
    ['Sign in with Google', '/auth/google/start'],
  ])('does nothing while "%s" is busy', async (name, route) => {
    const { get } = browser();
    relay(route, unheard);
    load('/sign-in');
    await title('Sign in to Renuix');
    typeAddress(OLENA.email);
    fireEvent.click(button(name));
    await waitFor(() => expect(busy(name)).toBe(true));
    fireEvent.click(await passkeyButton());
    await settle();
    expect(server.asked.map(({ path }) => path)).toEqual([route]);
    expect(get).not.toHaveBeenCalled();
    expect(busy('Sign in with a passkey')).toBe(false);
  });

  it.each(['NotAllowedError', 'SecurityError'])(
    'says a closed window, a %s, and is free to be tried again',
    async (name) => {
      const { get } = browser();
      get.mockRejectedValueOnce(thrown(name));
      load('/sign-in');
      await title('Sign in to Renuix');
      typeAddress(OLENA.email);
      await withPasskey();
      expect(await said()).toBe(WORDS.signInRefused);
      expect(bodiesOf('/auth/passkey/verify')).toEqual([]);
      expect(email().value).toBe(OLENA.email);
      expect(busy('Sign in with a passkey')).toBe(false);

      fireEvent.click(button('Sign in with a passkey'));
      await title('Supplies');
    },
  );

  describe.each([
    ['the challenge is asked for', '/auth/passkey/start'],
    ['the key is checked', '/auth/passkey/verify'],
  ])('when %s', (_, route) => {
    it.each([
      ['refuses', refused, WORDS.signInRefused],
      ['does not answer', unanswered, WORDS.signInSilent],
      ['is held back by the gateway', throttled, WORDS.throttled],
    ])('and the relay %s, that is said, and the button is free', async (_, outcome, words) => {
      browser();
      relay(route, outcome);
      load('/sign-in');
      await title('Sign in to Renuix');
      typeAddress(OLENA.email);
      await withPasskey();
      expect(await said()).toBe(words);
      expect(email().value).toBe(OLENA.email);
      expect(busy('Sign in with a passkey')).toBe(false);
    });
  });

  it.each(WITHOUT)('is not there in a browser without %s, and the rest is', async (lacks) => {
    browser(lacks);
    load('/sign-in');
    await title('Sign in to Renuix');
    await settle();
    expect(screen.queryByRole('button', { name: 'Sign in with a passkey' })).toBeNull();
    expect(button('Sign in with Google')).toBeTruthy();
    expect(button('Get a code')).toBeTruthy();
    expect(email()).toBeTruthy();
  });
});

describe('the offer of a passkey', () => {
  it('is shown after a code to someone with a home, outside the shell, in its own words', async () => {
    const { app } = await atTheOffer('/history?year=2026');
    expect(app.at()).toBe('/passkey');
    expect(document.querySelector('[data-outside]')).not.toBeNull();
    expect(
      screen.getByText(
        'A passkey is kept on this device or in your password manager. A fingerprint, a face or a PIN is enough to sign in.',
      ),
    ).toBeTruthy();
    expect(button('Add a passkey')).toBeTruthy();
    expect(button('Not now')).toBeTruthy();
    expect(screen.getByText('You can also add one later, in settings.')).toBeTruthy();
  });

  it.each([
    ['Not now', '/sign-in', 'Supplies', '/supplies', notNow],
    ['Not now', '/history?year=2026', 'History', '/history?year=2026', notNow],
    ['Add a passkey', '/sign-in', 'Supplies', '/supplies', add],
    ['Add a passkey', '/history?year=2026', 'History', '/history?year=2026', add],
  ])(
    '"%s" opens the address the person was going to, from %s',
    async (_, from, name, to, press) => {
      const { app } = await atTheOffer(from);
      press();
      await title(name);
      expect(app.at()).toBe(to);
    },
  );

  it('gives the browser the options the relay made, and the relay the key the browser made', async () => {
    const { create } = await atTheOffer();
    add();
    await title('Supplies');
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ publicKey: { parsed: 'creation', options: ADD_OPTIONS } }),
    );
    expect(bodiesOf('/auth/passkey/register/start')).toEqual([{}]);
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([{ credential: MADE }]);
  });

  it('adds a key whose maker cannot say all of it: the relay does without', async () => {
    const { create } = await atTheOffer();
    const key = credential(MADE);
    const response = { ...key.response, getAuthenticatorData: illegal, getTransports: undefined };
    create.mockResolvedValueOnce({ ...key, response } as never);
    add();
    await title('Supplies');
    const { clientDataJSON, attestationObject } = MADE.response;
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([
      { credential: { ...MADE, response: { clientDataJSON, attestationObject } } },
    ]);
  });

  it.each([
    ['answered with "Not now"', answered(notNow)],
    ['answered with "Add a passkey"', answered(add)],
    ['not answered, the tab closed', async () => {}],
  ])('is not shown again in this browser, after a later code, once it was %s', async (_, leave) => {
    await atTheOffer();
    await leave();
    const tab = inAnotherTab('/sign-in');
    await signInWithCode();
    await title('Supplies');
    await settle();
    expect(offered).toBe(false);
    expect(tab.at()).toBe('/supplies');
  });

  it('comes back with a reload of the same tab, until it is answered', async () => {
    await atTheOffer('/history?year=2026');
    const reloaded = load('/passkey');
    await title(OFFER);
    expect(reloaded.at()).toBe('/passkey');
    load('/passkey');
    await title(OFFER);
  });

  it.each([
    ['Not now', notNow],
    ['Add a passkey', add],
  ])('does not come back with a reload after "%s"', async (_, press) => {
    await atTheOffer();
    press();
    await title('Supplies');
    await settle();
    offered = false;
    const reloaded = load('/supplies');
    await title('Supplies');
    await settle();
    expect(offered).toBe(false);
    expect(reloaded.at()).toBe('/supplies');
  });

  it('is not shown after Google, which is one press already', async () => {
    browser();
    const app = load('/sign-in/google?code=olena-1&state=s');
    await title('Supplies');
    await settle();
    expect(offered).toBe(false);
    expect(app.at()).toBe('/supplies');
  });

  it('is not shown after signing in with a passkey', async () => {
    browser();
    const app = load('/sign-in');
    await title('Sign in to Renuix');
    typeAddress(OLENA.email);
    await withPasskey();
    await title('Supplies');
    await settle();
    expect(offered).toBe(false);
    expect(app.at()).toBe('/supplies');
  });

  it('is not shown to someone with no home', async () => {
    browser();
    const app = load('/sign-in');
    await signInWithCode(TARAS.email);
    await title('Your home');
    await settle();
    expect(offered).toBe(false);
    expect(app.at()).toBe('/first-home');
  });

  it('is not shown right after they make their first home', async () => {
    server = fakeServer();
    server.who = null;
    server.now = Date.now();
    browser();
    load('/sign-in');
    await signInWithCode(TARAS.email);
    await title('Your home');
    fireEvent.click(button('Create the home'));
    await title('Supplies');
    await settle();
    expect(offered).toBe(false);
  });

  it.each(WITHOUT)('is not shown in a browser without %s', async (lacks) => {
    browser(lacks);
    const app = load('/sign-in');
    await signInWithCode();
    await title('Supplies');
    await settle();
    expect(offered).toBe(false);
    expect(app.at()).toBe('/supplies');
  });

  it('sends someone who is signed in, and has no offer waiting, to Supplies', async () => {
    browser();
    server.who = OLENA;
    const app = load('/passkey');
    await title('Supplies');
    await settle();
    expect(offered).toBe(false);
    expect(app.at()).toBe('/supplies');
  });
});

describe('adding the key from the offer', () => {
  it.each(['NotAllowedError', 'SecurityError'])(
    'says a closed window, a %s, and the app is not opened',
    async (name) => {
      const { app, create } = await atTheOffer();
      create.mockRejectedValueOnce(thrown(name));
      add();
      expect(await said()).toBe(WORDS.notAdded);
      expect(app.at()).toBe('/passkey');
      expect(bodiesOf('/auth/passkey/register/verify')).toEqual([]);
      expect(busy('Add a passkey')).toBe(false);

      add();
      await title('Supplies');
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
      const { app, create } = await atTheOffer();
      relay(route, outcome);
      add();
      expect(await said()).toBe(words);
      expect(app.at()).toBe('/passkey');
      expect(create).toHaveBeenCalledTimes(keysMade);
      expect(busy('Add a passkey')).toBe(false);

      server.before = () => undefined;
      add();
      await title('Supplies');
    });
  });

  it('opens the app with no word when this device has the key already', async () => {
    const { app, create } = await atTheOffer('/history?year=2026');
    create.mockRejectedValueOnce(thrown('InvalidStateError'));
    add();
    await title('History');
    expect(app.at()).toBe('/history?year=2026');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([]);

    // As if it had been added: this browser is not asked again.
    await settle();
    offered = false;
    load('/supplies');
    await title('Supplies');
    await settle();
    expect(offered).toBe(false);
  });

  it('does one thing at a time: while the key is made, "Not now" and a second press do nothing', async () => {
    const { app, create } = await atTheOffer();
    let finish!: (key: ReturnType<typeof credential>) => void;
    create.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    add();
    await waitFor(() => expect(busy('Add a passkey')).toBe(true));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    notNow();
    add();
    await settle();
    expect(app.at()).toBe('/passkey');
    expect(create).toHaveBeenCalledTimes(1);

    finish(credential(MADE));
    await title('Supplies');
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([{ credential: MADE }]);
  });

  it('adds nothing to the account of someone who signed in from another window meanwhile', async () => {
    const { app, create } = await atTheOffer();
    server.who = TARAS;
    server.owner = TARAS.userId;
    add();
    await title('Supplies');
    expect(app.at()).toBe('/supplies');
    expect(create).not.toHaveBeenCalled();
    expect(bodiesOf('/auth/passkey/register/start')).toEqual([]);
  });

  describe.each(WHEN)('when the session ends %s', (when) => {
    it('says so, with a way in, and the sign-in leads back to the offer', async () => {
      const passkeys = browser();
      const app = load('/sign-in');
      await signInWithCode();
      await title(OFFER);
      happens(when, passkeys, () => {
        server.who = null;
      });
      add();
      expect(await said()).toContain(WORDS.sessionEnded);
      expect(app.at()).toBe('/passkey');

      fireEvent.click(button('Sign in'));
      await signInWithCode();
      await title(OFFER);
      expect(app.at()).toBe('/passkey');
      add();
      await title('Supplies');
      expect(bodiesOf('/auth/passkey/register/verify').at(-1)).toEqual({ credential: MADE });
    });
  });
});

describe('signing in again from the offer', () => {
  const sheet = () => screen.findByRole('dialog', { name: 'Sign in again to add a passkey.' });
  /** The hour has passed, and the press on "Add a passkey" is answered with the sheet. */
  async function atTheSheet(from?: string) {
    const at = await atTheOffer(from);
    server.overAnHour = true;
    add();
    await sheet();
    return at;
  }
  /** The sheet's one button leads to the way in. */
  async function signInAgain() {
    fireEvent.click(within(await sheet()).getByRole('button', { name: 'Sign in' }));
    await title('Sign in to Renuix');
  }

  it.each(WHEN)('opens a sheet with one button and its own Close, %s', async (when) => {
    const offer = await atTheOffer();
    const { app } = offer;
    happens(when, offer, () => {
      server.overAnHour = true;
    });
    add();
    const dialog = await sheet();
    expect(within(dialog).getAllByRole('button')).toHaveLength(2);
    expect(within(dialog).getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(app.at()).toBe('/passkey');
    // The relay refused at the start, or after the key was made.
    expect(offer.create).toHaveBeenCalledTimes(when === WHEN[0] ? 0 : 1);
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

  it('a code leads back to the offer, where adding then works', async () => {
    const { app } = await atTheSheet('/history?year=2026');
    await signInAgain();
    await signInWithCode();
    await title(OFFER);
    expect(app.at()).toBe('/passkey');
    add();
    await title('History');
    expect(app.at()).toBe('/history?year=2026');
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([{ credential: MADE }]);
  });

  it('a passkey leads back to the offer, where adding then works', async () => {
    await atTheSheet();
    await signInAgain();
    await withPasskey();
    await title(OFFER);
    add();
    await title('Supplies');
    expect(bodiesOf('/auth/passkey/start')).toEqual([{ email: OLENA.email }]);
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([{ credential: MADE }]);
  });

  it('Google leads back to the offer over its page trip, and its code is redeemed', async () => {
    server.googleUrl = '#at-google';
    await atTheSheet();
    await signInAgain();
    fireEvent.click(button('Sign in with Google'));
    await waitFor(() => expect(window.location.hash).toBe('#at-google'));

    // The page Google returns to is another one, of the same tab.
    const back = load('/sign-in/google?code=olena-1&state=s');
    await title(OFFER);
    expect(back.at()).toBe('/passkey');
    expect(bodiesOf('/auth/google/verify')).toEqual([{ code: 'olena-1', state: 's' }]);
    expect(server.overAnHour).toBe(false);
    add();
    await title('Supplies');
    expect(bodiesOf('/auth/passkey/register/verify')).toEqual([{ credential: MADE }]);
  });

  it('a refusal from Google is said, though the session from before is still alive', async () => {
    server.googleUrl = '#at-google';
    await atTheSheet();
    await signInAgain();
    fireEvent.click(button('Sign in with Google'));
    await waitFor(() => expect(window.location.hash).toBe('#at-google'));

    const back = load('/sign-in/google?error=access_denied');
    expect(await said()).toBe("Couldn't sign in with Google. Try again or get a code.");
    expect(back.at()).toContain('/sign-in/google');
    await signInWithCode();
    await title(OFFER);
  });

  it('Back from the way in returns to the offer', async () => {
    const { app } = await atTheSheet();
    await signInAgain();
    act(() => app.router.history.back());
    await title(OFFER);
    expect(app.at()).toBe('/passkey');

    notNow();
    await title('Supplies');
  });

  describe('what was begun at the way in, once they have gone Back', () => {
    /** The answer at one route waits until it is let go. */
    function late(route: string) {
      let letGo!: () => void;
      const waits = new Promise<void>((resolve) => (letGo = resolve));
      vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
        const answer = await server.fetch(path, init);
        if (path === route) await waits;
        return answer;
      });
      return letGo;
    }
    /** Back to the offer, past it, and on to another screen. */
    async function leave({ router }: ReturnType<typeof load>) {
      act(() => router.history.back());
      await title(OFFER);
      notNow();
      await title('Supplies');
      await act(() => router.navigate({ to: '/history' }));
      await title('History');
    }

    it('a code that was asked for does not take them off their screen', async () => {
      const { app } = await atTheSheet();
      await signInAgain();
      const letGo = late('/auth/code/start');
      fireEvent.click(button('Get a code'));
      await leave(app);
      letGo();
      await settle();
      expect(app.at()).toBe('/history');
    });

    it('Google does not take the page away', async () => {
      server.googleUrl = '#at-google';
      const { app } = await atTheSheet();
      await signInAgain();
      const letGo = late('/auth/google/start');
      fireEvent.click(button('Sign in with Google'));
      await leave(app);
      letGo();
      await settle();
      expect(window.location.hash).toBe('');
    });

    it.each(['before it opened', 'while it is open'])(
      'the window of the browser is given up, %s',
      async (when) => {
        const { app, get } = await atTheSheet();
        await signInAgain();
        const signals: (AbortSignal | undefined)[] = [];
        get.mockImplementation(((options: CredentialRequestOptions) => {
          signals.push(options.signal);
          return new Promise<never>(() => {});
        }) as never);
        const letGo = late('/auth/passkey/start');
        if (when === 'while it is open') letGo();
        await withPasskey();
        if (when === 'while it is open') await waitFor(() => expect(signals).toHaveLength(1));
        await leave(app);
        letGo();
        await settle();
        expect(signals.every((signal) => signal?.aborted)).toBe(true);
      },
    );
  });

  it('Close leaves the offer as it was', async () => {
    const { app } = await atTheSheet();
    fireEvent.click(within(await sheet()).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await title(OFFER);
    expect(app.at()).toBe('/passkey');
    expect(busy('Add a passkey')).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();

    notNow();
    await title('Supplies');
  });

  it('another person who signs in there with a code is given no offer', async () => {
    const { app } = await atTheSheet();
    await signInAgain();
    // Taras has a home of his own, which is what an offer waiting for Olena must not reach.
    server.owner = TARAS.userId;
    offered = false;
    await signInWithCode(TARAS.email);
    await title('Supplies');
    await settle();
    expect(offered).toBe(false);
    expect(app.at()).toBe('/supplies');
  });
});
