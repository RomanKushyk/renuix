// @vitest-environment jsdom
import { StrictMode } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { forgetHomes } from '../home/use-home';
import { CODE, OLENA, PLACE, TARAS, fakeServer, furnished } from '../home/fake-server';

let server: ReturnType<typeof fakeServer>;
const serve = (next: ReturnType<typeof fakeServer>) => {
  server = next;
  // The page keeps the real time, and one ahead of the server's has its changes held.
  server.now = Date.now();
};
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  serve(fakeServer());
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => server.fetch(path, init));
  vi.stubGlobal('scrollTo', () => {});
  // input-otp looks for a password manager's badge over the field; jsdom has no layout to ask.
  document.elementFromPoint = () => null;
  Element.prototype.scrollIntoView = () => {};
});
const pages: ReturnType<typeof createApp>[] = [];
afterEach(() => {
  cleanup();
  // A closed page takes its unsent changes with it, or the next test's server would get them.
  pages.splice(0).forEach(({ queryClient }) => forgetHomes(queryClient));
  onlineManager.setOnline(true);
  sessionStorage.clear();
  localStorage.clear();
  window.location.hash = '';
  Reflect.deleteProperty(document, 'startViewTransition');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function load(address: string) {
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  pages.push(app);
  render(
    <StrictMode>
      <App {...app} />
    </StrictMode>,
  );
  return { ...app, at: () => app.router.state.location.href };
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Longer than a server that does not answer is asked again in silence. */
const SILENCE = 10_000;
const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const said = async () => (await screen.findByRole('alert')).textContent;
const name = () => screen.getByLabelText<HTMLInputElement>('Name');
const rename = (value: string) => fireEvent.change(name(), { target: { value } });
const create = () => fireEvent.click(button('Create the home'));
const isBusy = () => button('Create the home').getAttribute('aria-busy') === 'true';
const currency = () => button(/^Currency for prices/);

/** A browser that takes this long to begin to change a screen; jsdom has none of it. */
function changeScreensIn(ms: number) {
  vi.stubGlobal('CSS', { supports: () => true });
  Object.assign(document, {
    startViewTransition: ({ update }: { update: () => Promise<void> }) => {
      const done = new Promise((resolve) => setTimeout(resolve, ms)).then(update);
      return { updateCallbackDone: done, ready: done, finished: done, skipTransition() {} };
    },
  });
}

/** Every title the page shows. */
function watched() {
  const seen: string[] = [];
  const watch = new MutationObserver(() => {
    const heading = document.querySelector('h1')?.textContent;
    if (heading && seen.at(-1) !== heading) seen.push(heading);
  });
  watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  return seen;
}

async function signIn({ email } = OLENA) {
  await title('Sign in to Renuix');
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.click(button('Get a code'));
  fireEvent.change(await screen.findByLabelText('Code from the email, 8 digits'), {
    target: { value: CODE },
  });
}

/** The homes the page asked for, by their ids: a second one would be a second home. */
const homesMade = () =>
  new Set(server.batches.flat().flatMap((op) => (op.op === 'home.create' ? [op.home.id] : [])))
    .size;

/** What was sent to make the home and to change it, each op once. */
const sent = () => {
  const ops = new Map(server.batches.flat().map((op) => [op.id, op]));
  return [...ops.values()].map((op) =>
    op.op === 'home.create'
      ? [op.op, op.home.name, op.home.currency]
      : [op.op, 'fields' in op && op.fields],
  );
};

describe('a person with no home', () => {
  it('makes one with one press, and Supplies says what to do first', async () => {
    const app = load('/supplies');
    await title('Your home');
    expect(app.at()).toBe('/first-home');
    expect(document.title).toBe('Your home · Renuix');
    expect(name().value).toBe('Home');
    expect(currency().textContent).toBe('US Dollar, $');

    create();
    await title('Supplies');
    expect(app.at()).toBe('/supplies');
    await screen.findByText('Add a room first, then the items in it.');
    expect(server.state.home?.value).toMatchObject({ name: 'Home', currency: 'USD' });
    expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
  });

  it('opens the app on Supplies, whatever address brought them', async () => {
    const app = load('/history?year=2026');
    await title('Your home');
    create();
    await title('Supplies');
    expect(app.at()).toBe('/supplies');
  });

  it('is led there from the code', async () => {
    server.who = null;
    const seen = watched();
    load('/rooms');
    await signIn();
    await title('Your home');
    expect(seen).toEqual(['Sign in to Renuix', 'Enter the code', 'Your home']);
  });

  it('is told that a home needs a name, and nothing is sent', async () => {
    load('/first-home');
    await title('Your home');
    rename('  ');
    create();
    expect(screen.getByText('Enter a name.')).toBeTruthy();
    expect(document.activeElement).toBe(name());
    expect(server.batches).toEqual([]);

    rename('Lypova');
    create();
    await title('Supplies');
    expect(server.state.home?.value.name).toBe('Lypova');
  });

  it('sees the name follow the language until it is typed', async () => {
    load('/first-home');
    await title('Your home');
    fireEvent.click(button('Українська'));
    await title('Ваш дім');
    expect(screen.getByLabelText<HTMLInputElement>('Назва').value).toBe('Дім');
    expect(button(/^Валюта цін/).textContent).toBe('Долар США, $');
    fireEvent.change(screen.getByLabelText('Назва'), { target: { value: 'Дача' } });
    fireEvent.click(button('English'));
    await title('Your home');
    expect(name().value).toBe('Дача');
  });
});

describe('someone who has a home', () => {
  it('is not asked for another at that address', async () => {
    serve(furnished());
    const seen = watched();
    const app = load('/first-home');
    await title('Supplies');
    expect(app.at()).toBe('/supplies');
    expect(seen).toEqual(['Supplies']);
    expect(screen.queryByText('Add a room first, then the items in it.')).toBeNull();
  });
});

describe('"no home yet" is only ever the server’s answer', () => {
  const failing = (path: string) => {
    server.before = (request) => (request.path === path ? 'down' : undefined);
  };

  it('in the app, a list that did not arrive leaves the screen as it is', async () => {
    failing('/homes');
    const seen = watched();
    const app = load('/supplies');
    await title('Supplies');
    await pass(SILENCE);
    expect(app.at()).toBe('/supplies');
    expect(seen).toEqual(['Supplies']);
    expect(screen.queryByText('Add a room first, then the items in it.')).toBeNull();
  });

  it('after signing in, it stands in the place of the screen, and can be asked for again', async () => {
    server.who = null;
    failing('/homes');
    const seen = watched();
    load('/supplies');
    await signIn();
    await pass(SILENCE);
    expect(await said()).toBe("Not loaded. The server isn't responding.Try again");
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();

    fireEvent.click(button('Try again'));
    await pass(100);
    // Until there is an answer the words stay.
    expect(await said()).toContain('Not loaded.');
    server.before = () => undefined;
    fireEvent.click(button('Try again'));
    await pass(SILENCE);
    await title('Your home');
    expect(seen).toEqual(['Sign in to Renuix', 'Enter the code', 'Your home']);
  });

  it('while it is on its way the screen of the code stays, busy', async () => {
    server.who = null;
    let answer = () => {};
    server.late = ({ path }) =>
      path === '/homes' ? new Promise((resolve) => (answer = resolve)) : Promise.resolve();
    load('/supplies');
    await signIn();
    await pass(500);
    await title('Enter the code');
    expect(screen.getByText('Signing in')).toBeTruthy();
    await act(async () => answer());
    await title('Your home');
  });

  it('with no connection after signing in, nothing is guessed', async () => {
    server.who = null;
    load('/supplies');
    server.late = async ({ path }) => {
      if (path === '/auth/code/verify') onlineManager.setOnline(false);
    };
    await signIn();
    expect(await said()).toContain('Not loaded.');
    act(() => onlineManager.setOnline(true));
    await title('Your home');
  });

  it('opened at its own address, it draws nothing before the answer', async () => {
    let answer = () => {};
    server.late = ({ path }) =>
      path === '/homes' ? new Promise((resolve) => (answer = resolve)) : Promise.resolve();
    load('/first-home');
    await pass(200);
    expect(document.body.textContent).toBe('');
    await act(async () => answer());
    await title('Your home');
  });

  it('a session that has ended by then leads to signing in', async () => {
    server.before = ({ path }) =>
      path === '/homes'
        ? new Response('{"error":"auth.sessionExpired"}', { status: 401 })
        : undefined;
    load('/first-home');
    expect(await said()).toContain('Your session has ended. Sign in again.');
    server.who = null;
    server.before = () => undefined;
    fireEvent.click(button('Sign in'));
    await signIn();
    await title('Your home');
  });

  it('a session that is there again is not ended by the link to signing in', async () => {
    serve(furnished());
    changeScreensIn(100);
    server.before = ({ path }) =>
      path === '/homes'
        ? new Response('{"error":"auth.sessionExpired"}', { status: 401 })
        : undefined;
    load('/first-home');
    await said();
    // They signed in in another tab, and this one asks as they come back to it.
    server.before = () => undefined;
    server.late = ({ path }) =>
      new Promise((resolve) => setTimeout(resolve, path === '/auth/session' ? 10 : 0));
    act(() => window.dispatchEvent(new Event('visibilitychange')));
    fireEvent.click(button('Sign in'));
    await pass(1000);
    await title('Supplies');
  });

  it('a session that ended right after Google leads to a way in that works', async () => {
    server.before = ({ path }) =>
      path === '/homes'
        ? new Response('{"error":"auth.sessionExpired"}', { status: 401 })
        : undefined;
    load('/sign-in/google?code=olena-1&state=s');
    expect(await said()).toContain('Your session has ended. Sign in again.');
    server.who = null;
    server.before = () => undefined;
    fireEvent.click(button('Sign in'));
    await signIn();
    await title('Your home');
  });
});

describe('a home that was not created', () => {
  const mutations = (answer: 'down' | 'lost' | Response) => {
    server.before = ({ path }) => (path === '/mutations' ? answer : undefined);
  };
  const back = () => {
    server.before = () => undefined;
  };
  const NOT_CREATED = "The home was not created. The server isn't responding. Try again.";

  it('says so over the fields, which keep what they hold', async () => {
    mutations('down');
    load('/first-home');
    await title('Your home');
    rename('Lypova');
    create();
    expect(isBusy()).toBe(true);
    await pass(SILENCE);
    expect(await said()).toBe(NOT_CREATED);
    expect(isBusy()).toBe(false);
    expect(name().value).toBe('Lypova');

    back();
    create();
    await title('Supplies');
    expect(sent()).toEqual([['home.create', 'Lypova', 'USD']]);
  });

  it('says it at once with no connection, and is made when there is one', async () => {
    load('/first-home');
    await title('Your home');
    act(() => onlineManager.setOnline(false));
    create();
    expect(await said()).toBe(NOT_CREATED);
    act(() => onlineManager.setOnline(true));
    await title('Supplies');
    expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
  });

  it.each(['down', 'lost'] as const)(
    'and is pressed again with another name is one home, under the new one: %s',
    async (how) => {
      mutations(how);
      load('/first-home');
      await title('Your home');
      create();
      await pass(SILENCE);
      expect(await said()).toBe(NOT_CREATED);
      rename('Lypova');
      create();
      await pass(100);
      // Stored though its answer was lost, the home is in the list, which was read again.
      if (how === 'lost') await title('Supplies');
      else expect(isBusy()).toBe(true);
      back();
      await pass(SILENCE);
      await title('Supplies');
      await waitFor(() => expect(server.state.home?.value.name).toBe('Lypova'));
      expect(sent()).toEqual([
        ['home.create', 'Home', 'USD'],
        ['home.update', { name: 'Lypova' }],
      ]);
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('whose new name is refused has the first one, and the person is told', async () => {
    mutations('lost');
    load('/first-home');
    await title('Your home');
    create();
    await pass(SILENCE);
    rename('Lypova');
    create();
    server.before = ({ path }) => {
      const batch = server.batches.at(-1);
      return path === '/mutations' && batch?.some(({ op }) => op === 'home.update')
        ? new Response(
            JSON.stringify({
              results: batch.map(({ op, id }) =>
                op === 'home.update' ? { id, error: 'op.invalidEntity' } : { id },
              ),
            }),
            { status: 200 },
          )
        : undefined;
    };
    await pass(SILENCE);
    await title('Supplies');
    expect(await said()).toBe(
      'The change was undone. Something went wrong in the app. Update it and try again.Try again',
    );
    expect(screen.getByText('Lypova')).toBeTruthy();
    expect(server.state.home?.value.name).toBe('Home');

    server.before = () => undefined;
    fireEvent.click(button('Try again'));
    await waitFor(() => expect(server.state.home?.value.name).toBe('Lypova'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('for a fast clock says so, and is made once the clock is right', async () => {
    const now = server.now;
    server.now = now - 60 * 60_000;
    load('/first-home');
    await title('Your home');
    create();
    expect(await said()).toBe(
      "The home was not created. This device's clock is fast. Correct it and try again.",
    );
    expect(name().value).toBe('Home');
    server.now = now + SILENCE;
    rename('Lypova');
    create();
    await title('Supplies');
    await waitFor(() => expect(server.state.home?.value.name).toBe('Lypova'));
    expect(
      new Set(
        server.batches
          .flat()
          .filter(({ op }) => op === 'home.create')
          .map(({ id }) => id),
      ).size,
    ).toBe(1);
  });

  it('for a session that ended is still one home once the person is back', async () => {
    load('/first-home');
    await title('Your home');
    rename('Lypova');
    server.who = null;
    create();
    expect(await said()).toBe(
      'The home was not created. Your session has ended. Sign in again.Sign in',
    );
    fireEvent.click(button('Sign in'));
    mutations('down');
    await signIn();
    await title('Your home');
    expect(name().value).toBe('Lypova');
    // It is being sent again by itself.
    expect(isBusy()).toBe(true);
    back();
    await pass(SILENCE);
    await title('Supplies');
    expect(sent()).toEqual([['home.create', 'Lypova', 'USD']]);
  });

  it.each([5, 15, 25, 60])(
    'opens the app when it is stored while the screen is still changing: %i ms',
    async (ms) => {
      changeScreensIn(40);
      load('/first-home');
      await title('Your home');
      server.who = null;
      create();
      await said();
      fireEvent.click(button('Sign in'));
      server.late = ({ path }) =>
        new Promise((resolve) => setTimeout(resolve, path === '/mutations' ? ms : 0));
      await signIn();
      await pass(SILENCE);
      await title('Supplies');
      expect(homesMade()).toBe(1);
    },
  );

  it('is not made again when an older list, with no home, arrives after it was stored', async () => {
    server.googleUrl = '#at-google';
    load('/first-home');
    await title('Your home');
    rename('Lypova');
    server.who = null;
    create();
    await said();
    fireEvent.click(button('Sign in'));
    await title('Sign in to Renuix');
    fireEvent.click(button('Sign in with Google'));
    await waitFor(() => expect(window.location.hash).toBe('#at-google'));
    cleanup();

    let reads = 0;
    server.before = ({ path }) =>
      path === '/homes' && ++reads === 1 ? new Response('{"homes":{}}') : undefined;
    const wait: Record<string, number> = { '/homes': 200, '/mutations': 50 };
    server.late = ({ path }) => new Promise((resolve) => setTimeout(resolve, wait[path] ?? 0));
    const seen = watched();
    load('/sign-in/google?code=olena-1&state=s');
    await title('Supplies');
    await pass(SILENCE);
    expect(seen).toEqual(['Sign in to Renuix', 'Supplies']);
    expect(server.state.home?.value.name).toBe('Lypova');
    expect(homesMade()).toBe(1);
  });

  it('whose new name goes on failing has the person told on Supplies', async () => {
    mutations('lost');
    load('/first-home');
    await title('Your home');
    create();
    await pass(SILENCE);
    mutations('down');
    rename('Lypova');
    create();
    await title('Supplies');
    await pass(SILENCE);
    expect(await said()).toContain("The server isn't responding.");
    expect(screen.getByText('Lypova')).toBeTruthy();

    back();
    fireEvent.click(button('Try again'));
    await waitFor(() => expect(server.state.home?.value.name).toBe('Lypova'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('cannot be made by another person before their own homes are known', async () => {
    serve(furnished());
    server.who = TARAS;
    load('/first-home');
    await title('Your home');
    server.who = OLENA;
    let answer = () => {};
    server.late = ({ path }) =>
      path === '/homes' ? new Promise((resolve) => (answer = resolve)) : Promise.resolve();
    act(() => window.dispatchEvent(new Event('visibilitychange')));
    await pass(500);
    expect(screen.queryByRole('button', { name: 'Create the home' })).toBeNull();
    await act(async () => answer());
    await title('Supplies');
    expect(server.batches).toEqual([]);
  });

  describe('while someone signs in at another tab', () => {
    /** Olena's page with a name typed in it, and every alert it shows from now on. */
    async function open() {
      load('/first-home');
      await title('Your home');
      rename('Lypova');
      const alerts: (string | null)[] = [];
      new MutationObserver(() => {
        const alert = document.querySelector('[role="alert"]');
        if (alert) alerts.push(alert.textContent);
      }).observe(document.body, { childList: true, subtree: true });
      return alerts;
    }
    const isTurned = () => waitFor(() => expect(name().value).toBe('Home'));

    it('is not stored under them by its own retry, and the page turns to them', async () => {
      const alerts = await open();
      mutations('down');
      create();
      await pass(100);
      expect(server.batches).toHaveLength(1);
      server.who = TARAS;
      back();
      await isTurned();
      await pass(SILENCE);
      expect(server.state.home).toBeNull();
      expect(alerts).toEqual([]);
      expect(isBusy()).toBe(false);
    });

    it('nor by a press', async () => {
      const alerts = await open();
      server.who = TARAS;
      create();
      await isTurned();
      await pass(SILENCE);
      expect(server.state.home).toBeNull();
      expect(alerts).toEqual([]);

      rename('Sadova');
      create();
      await title('Supplies');
      expect(server.state.home?.value.name).toBe('Sadova');
    });

    it('goes on when it is the same person', async () => {
      const alerts = await open();
      mutations('down');
      create();
      await pass(100);
      server.who = TARAS;
      // She is back at the other tab by the time this page asks who is there.
      server.before = ({ path }) => {
        if (path === '/auth/session') server.who = OLENA;
        return undefined;
      };
      await pass(SILENCE);
      await title('Supplies');
      expect(server.state.home?.value.name).toBe('Lypova');
      expect(homesMade()).toBe(1);
      expect(server.who).toEqual(OLENA);
      expect(alerts).toEqual([]);
    });
  });

  it('leaves nothing of itself to another person', async () => {
    mutations('down');
    load('/first-home');
    await title('Your home');
    rename('Lypova');
    create();
    await pass(SILENCE);
    const first = server.batches.at(-1);
    server.batches.length = 0;
    server.who = TARAS;
    act(() => window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(name().value).toBe('Home'));

    create();
    await pass(100);
    const [mine, theirs] = [first, server.batches.at(-1)].map((batch) => {
      const op = batch?.[0];
      return op?.op === 'home.create' ? op.home : undefined;
    });
    expect(theirs?.name).toBe('Home');
    expect(theirs?.id).not.toBe(mine?.id);
  });

  it('is there once it is stored, though the list was not read again', async () => {
    load('/first-home');
    await title('Your home');
    server.before = ({ path }) => (path === '/homes' ? 'down' : undefined);
    create();
    await title('Supplies');
    await screen.findByText('Add a room first, then the items in it.');
  });

  describe('and is stored by itself after a field was changed', () => {
    const CREATED = 'The home was created. Your changes here are not saved yet.';
    const change = {
      name: () => rename('Lypova'),
      currency: () => {
        fireEvent.click(currency());
        fireEvent.click(screen.getByRole('option', { name: /Euro/ }));
      },
    };
    const choose = (option: RegExp) => {
      fireEvent.click(currency());
      fireEvent.click(screen.getByRole('option', { name: option }));
    };
    /** Each field as it was sent. */
    const putBack = { name: () => rename('Home'), currency: () => choose(/US Dollar/) };
    /** With no connection: the error, then what is done to the fields, then the first try arrives. */
    async function stored(edit: () => void) {
      const app = load('/first-home');
      await title('Your home');
      act(() => onlineManager.setOnline(false));
      create();
      expect(await said()).toBe(NOT_CREATED);
      edit();
      act(() => onlineManager.setOnline(true));
      await waitFor(() => expect(server.state.home?.value.name).toBe('Home'));
      return app;
    }
    const stays = async (app: ReturnType<typeof load>) => {
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(CREATED));
      await pass(SILENCE);
      expect(app.at()).toBe('/first-home');
      await title('Your home');
      expect(screen.queryByRole('alert')).toBeNull();
    };
    /** The first try is stored and its answer is held on its way until `arrive`. */
    async function onItsWay(edit: () => void) {
      const answers: (() => void)[] = [];
      const app = await stored(() => {
        edit();
        server.late = () => new Promise((resolve) => answers.push(resolve));
      });
      const arrive = async () => {
        server.late = async () => {};
        await act(async () => answers.forEach((release) => release()));
      };
      return { app, arrive };
    }

    it('keeps the screen, the text and the focus, and says what is not saved', async () => {
      const app = await stored(() => {
        // The region is there before its words, or a screen reader may miss them.
        expect(screen.getByRole('status').textContent).toBe('');
        name().focus();
        change.name();
      });
      await stays(app);
      expect(name().value).toBe('Lypova');
      expect(name().readOnly).toBe(false);
      expect(document.activeElement).toBe(name());
      expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
    });

    it('does the same when a server that was down answers again', async () => {
      mutations('down');
      const app = load('/first-home');
      await title('Your home');
      create();
      await pass(SILENCE);
      expect(await said()).toBe(NOT_CREATED);
      change.name();
      back();
      await pass(60_000);
      await stays(app);
      expect(name().value).toBe('Lypova');
    });

    it('takes what is typed while the try is on its way', async () => {
      const answers: (() => void)[] = [];
      const app = await stored(() => {
        change.name();
        // On its return the connection brings the list as well, which has the home by then.
        server.late = () => new Promise((resolve) => answers.push(resolve));
      });
      expect(name().readOnly).toBe(false);
      expect(isBusy()).toBe(false);
      rename('Lypova 5');
      server.late = async () => {};
      await act(async () => answers.forEach((arrive) => arrive()));
      await stays(app);
      expect(name().value).toBe('Lypova 5');
    });

    it('takes more text when the name is typed back to the one that was sent', async () => {
      const { app, arrive } = await onItsWay(change.name);
      putBack.name();
      expect(name().readOnly).toBe(false);
      expect(isBusy()).toBe(false);
      rename('Home 2');
      expect(name().value).toBe('Home 2');
      putBack.name();
      await arrive();
      await stays(app);
      expect(name().value).toBe('Home');
      expect(name().readOnly).toBe(false);
    });

    it('takes another currency when the one that was sent is chosen back', async () => {
      const { app, arrive } = await onItsWay(change.currency);
      putBack.currency();
      expect(isBusy()).toBe(false);
      choose(/Euro/);
      expect(currency().textContent).toBe('Euro, €');
      putBack.currency();
      await arrive();
      await stays(app);
      expect(currency().textContent).toBe('US Dollar, $');
      expect(button('Save').getAttribute('aria-busy')).not.toBe('true');
    });

    it.each(['name', 'currency'] as const)(
      'opens the app on a press, sending nothing, when the %s was put back on its way',
      async (field) => {
        const { app, arrive } = await onItsWay(change[field]);
        putBack[field]();
        await arrive();
        await stays(app);
        fireEvent.click(button('Save'));
        await title('Supplies');
        expect(app.at()).toBe('/supplies');
        await pass(SILENCE);
        expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
      },
    );

    it.each([
      ['name', { name: 'Lypova' }],
      ['currency', { currency: 'EUR' }],
    ] as const)('sends the %s alone on Save, and the app opens', async (field, fields) => {
      const app = await stored(change[field]);
      await stays(app);
      fireEvent.click(button('Save'));
      await title('Supplies');
      expect(app.at()).toBe('/supplies');
      await waitFor(() => expect(server.state.home?.value).toMatchObject(fields));
      expect(sent()).toEqual([
        ['home.create', 'Home', 'USD'],
        ['home.update', fields],
      ]);
      expect(homesMade()).toBe(1);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('opens the app on a press alone, though the field was put back; nothing is sent', async () => {
      const app = await stored(change.name);
      await stays(app);
      rename('Home');
      await stays(app);
      fireEvent.click(button('Save'));
      await title('Supplies');
      await pass(SILENCE);
      expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
    });

    it('still asks for a name', async () => {
      const app = await stored(() => rename(''));
      await stays(app);
      fireEvent.click(button('Save'));
      expect(screen.getByText('Enter a name.')).toBeTruthy();
      await stays(app);
    });

    it.each([
      ['with no connection', () => act(() => onlineManager.setOnline(false))],
      ['with a session that has ended', () => void (server.who = null)],
    ])('never says that a stored home was not created: saved %s', async (_, lose) => {
      changeScreensIn(300);
      const app = await stored(change.name);
      await stays(app);
      lose();
      fireEvent.click(button('Save'));
      await pass(200);
      await title('Your home');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(button('Save').getAttribute('aria-busy')).toBe('true');
      await title('Supplies');
    });

    it('says why a name cannot be saved', async () => {
      const app = await stored(change.name);
      await stays(app);
      rename('Lypova\0');
      fireEvent.click(button('Save'));
      expect(await said()).toBe(
        "Not saved. The text has a character that can't be saved. Type it again.",
      );
      expect(app.at()).toBe('/first-home');
      change.name();
      fireEvent.click(button('Save'));
      await title('Supplies');
      await waitFor(() => expect(server.state.home?.value.name).toBe('Lypova'));
    });

    it('leaves a field alone that was changed elsewhere and not here', async () => {
      const app = await stored(change.currency);
      await stays(app);
      // The other device writes after the home was made, so its change is the later one.
      server.now = Date.now();
      server.writes((base) => ({ ...base, op: 'home.update', fields: { name: 'Lypova' } }));
      act(() => window.dispatchEvent(new Event('visibilitychange')));
      await pass(1000);
      fireEvent.click(button('Save'));
      await title('Supplies');
      await waitFor(() =>
        expect(server.state.home?.value).toMatchObject({ name: 'Lypova', currency: 'EUR' }),
      );
    });

    /** "Second" is pressed after the error and refused once it arrives, with the currency too. */
    async function refused(edit: () => void) {
      server.before = ({ path }) => {
        const batch = server.batches.at(-1);
        return path === '/mutations' && batch?.some(({ op }) => op === 'home.update')
          ? new Response(
              JSON.stringify({
                results: batch.map(({ op, id }) =>
                  op === 'home.update' ? { id, error: 'op.invalidEntity' } : { id },
                ),
              }),
            )
          : undefined;
      };
      load('/first-home');
      await title('Your home');
      server.late = ({ path }) =>
        path === '/mutations'
          ? new Promise((resolve) => setTimeout(resolve, 50))
          : Promise.resolve();
      create();
      act(() => onlineManager.setOnline(false));
      await said();
      rename('Second');
      change.currency();
      create();
      edit();
      act(() => onlineManager.setOnline(true));
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(CREATED));
      await pass(SILENCE);
      server.before = () => undefined;
    }

    it('sends again what was refused before', async () => {
      await refused(() => rename('Third'));
      fireEvent.click(button('Save'));
      await title('Supplies');
      await waitFor(() =>
        expect(server.state.home?.value).toMatchObject({ name: 'Third', currency: 'EUR' }),
      );
    });

    it('says nothing on Supplies of a refused name that was given up', async () => {
      await refused(() => rename('Third'));
      rename('Home');
      fireEvent.click(currency());
      fireEvent.click(screen.getByRole('option', { name: /US Dollar/ }));
      fireEvent.click(button('Save'));
      await title('Supplies');
      await pass(1000);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('stays when the field was put back before it was stored', async () => {
      const app = await stored(() => {
        change.name();
        putBack.name();
      });
      await stays(app);
      expect(name().readOnly).toBe(false);
    });

    it.each([
      ['choosing the same one', () => choose(/US Dollar/)],
      [
        'Escape',
        () => {
          fireEvent.click(currency());
          fireEvent.keyDown(screen.getByRole('combobox', { name: 'Find a currency' }), {
            key: 'Escape',
          });
        },
      ],
    ])('opens by itself when the currencies were closed with %s', async (_, close) => {
      await stored(() => {
        close();
        expect(screen.queryByRole('combobox')).toBeNull();
      });
      await title('Supplies');
      await pass(SILENCE);
      expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
    });

    it('opens by itself when nothing was changed after the second press', async () => {
      load('/first-home');
      await title('Your home');
      act(() => onlineManager.setOnline(false));
      create();
      expect(await said()).toBe(NOT_CREATED);
      change.name();
      create();
      act(() => onlineManager.setOnline(true));
      await title('Supplies');
      await pass(SILENCE);
      expect(sent()).toEqual([
        ['home.create', 'Home', 'USD'],
        ['home.update', { name: 'Lypova' }],
      ]);
    });

    it('does not take another language for another name', async () => {
      await stored(() => {
        fireEvent.click(button('Українська'));
        expect(screen.getByLabelText<HTMLInputElement>('Назва').value).toBe('Home');
      });
      await title('Запаси');
      expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
    });

    /** Another device made a home of the person's meanwhile; once this one arrives, both are theirs. */
    function anotherHome(isThisDown: boolean) {
      const other = fakeServer();
      other.writes((base) => ({
        ...base,
        op: 'home.create',
        home: { id: PLACE, name: 'Other', currency: 'UAH' },
      }));
      const answer = (body: object) => new Response(JSON.stringify(body));
      server.before = ({ path }) =>
        path === '/mutations' && isThisDown
          ? 'down'
          : path === '/homes'
            ? answer({
                homes: {
                  [PLACE]: other.state.home,
                  ...(server.state.home && { [server.state.homeId]: server.state.home }),
                },
              })
            : path.startsWith(`/homes/${PLACE}/`)
              ? answer({ [path.split('/').at(-1)!]: {} })
              : undefined;
    }
    /** This home is stored at last, and the person is left where they are. */
    async function arrives() {
      anotherHome(false);
      await pass(60_000);
      await waitFor(() => expect(server.state.home?.value.name).toBe('Home'));
      await pass(SILENCE);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Supplies');
      expect(JSON.stringify({ ...sessionStorage })).not.toContain('Lypova');
    }

    it('is given up when another home opens the app first, and does not call the person back', async () => {
      load('/first-home');
      await title('Your home');
      mutations('down');
      create();
      await pass(SILENCE);
      expect(await said()).toBe(NOT_CREATED);
      change.name();
      anotherHome(true);
      act(() => window.dispatchEvent(new Event('visibilitychange')));
      await title('Supplies');
      await arrives();
    });

    describe('over signing in again', () => {
      /** The session has ended at the first press, then what is done to the fields, then "Sign in". */
      async function ended(edit: () => void) {
        server.googleUrl = '#at-google';
        const app = load('/first-home');
        await title('Your home');
        server.who = null;
        create();
        expect(await said()).toBe(
          'The home was not created. Your session has ended. Sign in again.Sign in',
        );
        edit();
        fireEvent.click(button('Sign in'));
        await title('Sign in to Renuix');
        return app;
      }
      const ways = {
        code: async (app: ReturnType<typeof load>, person = OLENA) => {
          await signIn(person);
          return app;
        },
        // Google takes the page away: the one that comes back has only what the tab kept.
        Google: async (_: ReturnType<typeof load>, person = OLENA) => {
          fireEvent.click(button('Sign in with Google'));
          await waitFor(() => expect(window.location.hash).toBe('#at-google'));
          cleanup();
          return load(`/sign-in/google?code=${person === TARAS ? 'taras' : 'olena'}-1&state=s`);
        },
      };
      const WAYS = Object.keys(ways) as (keyof typeof ways)[];
      const holds = {
        name: () => expect(name().value).toBe('Lypova'),
        currency: () => expect(currency().textContent).toBe('Euro, €'),
      };

      it.each(
        WAYS.flatMap((way) =>
          (['name', 'currency'] as const).map((field) => [way, field] as const),
        ),
      )(
        'back by %s, the %s typed after the error is still there, over the home stored by itself',
        async (way, field) => {
          const app = await ways[way](await ended(change[field]));
          await stays(app);
          holds[field]();
          expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
        },
      );

      it('is there while the home is still on its way, which then stores it', async () => {
        const app = await ended(change.name);
        mutations('down');
        await signIn();
        await title('Your home');
        holds.name();
        expect(name().readOnly).toBe(false);
        back();
        await pass(SILENCE);
        await stays(app);
        holds.name();
        expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
      });

      it('is there also when the home was stored before the screen was drawn', async () => {
        const app = await ended(change.name);
        server.late = ({ path }) =>
          new Promise((resolve) => setTimeout(resolve, path === '/homes' ? 200 : 0));
        const back = await ways.Google(app);
        await stays(back);
        holds.name();
        expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
      });

      it.each(WAYS)(
        'back by %s, Save sends what differs to the one home, and nothing is kept after',
        async (way) => {
          const app = await ways[way](await ended(change.name));
          await stays(app);
          fireEvent.click(button('Save'));
          await title('Supplies');
          await waitFor(() => expect(server.state.home?.value.name).toBe('Lypova'));
          expect(sent()).toEqual([
            ['home.create', 'Home', 'USD'],
            ['home.update', { name: 'Lypova' }],
          ]);
          expect(homesMade()).toBe(1);
          expect(JSON.stringify({ ...sessionStorage })).not.toContain('Lypova');

          // Signed in again once more, the app opens: nothing of the first home is left to finish.
          server.who = null;
          act(() => window.dispatchEvent(new Event('visibilitychange')));
          fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
          await signIn();
          await title('Supplies');
        },
      );

      it.each(WAYS)('back by %s as another person, nothing typed is theirs', async (way) => {
        const app = await ways[way](await ended(change.name), TARAS);
        await title('Your home');
        await pass(SILENCE);
        expect(name().value).toBe('Home');
        expect(JSON.stringify({ ...sessionStorage })).not.toContain('Lypova');
        expect(app.at()).toBe('/first-home');
      });

      it.each(WAYS)('back by %s with nothing typed, the app opens by itself', async (way) => {
        const app = await ways[way](await ended(() => {}));
        await title('Supplies');
        expect(app.at()).toBe('/supplies');
        expect(sent()).toEqual([['home.create', 'Home', 'USD']]);
      });

      it.each(WAYS)(
        'back by %s to the app, as another home came first, nothing typed calls the person back',
        async (way) => {
          const app = await ended(change.name);
          anotherHome(true);
          await ways[way](app);
          await title('Supplies');
          await arrives();
        },
      );

      it('back by Google at a page read twice, what was typed is still there', async () => {
        await ended(change.name);
        fireEvent.click(button('Sign in with Google'));
        await waitFor(() => expect(window.location.hash).toBe('#at-google'));
        cleanup();
        // The first read signs in and is gone before it draws a screen.
        server.before = ({ path }) => (path === '/homes' ? 'silent' : undefined);
        load('/sign-in/google?code=olena-1&state=s');
        await waitFor(() => expect(server.who).toEqual(OLENA));
        cleanup();
        server.before = () => undefined;
        await stays(load('/sign-in/google?code=olena-1&state=s'));
        holds.name();
      });
    });
  });
});

describe('the currency', () => {
  const search = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Find a currency' });
  const rows = () => screen.getAllByRole('option').map((row) => row.textContent);
  const key = (name: string) => fireEvent.keyDown(search(), { key: name });
  const type = (value: string) => fireEvent.change(search(), { target: { value } });
  async function open() {
    load('/first-home');
    await title('Your home');
    fireEvent.click(currency());
    await waitFor(() => expect(document.activeElement).toBe(search()));
  }

  it('is searched by name and by code, with the one in use marked', async () => {
    await open();
    expect(search().value).toBe('');
    expect(rows().slice(0, 4)).toEqual([
      'Ukrainian Hryvnia, ₴UAH',
      'Euro, €EUR',
      'US Dollar, $USD',
      'Polish Zloty, złPLN',
    ]);
    const used = within(screen.getByRole('listbox')).getByRole('option', { name: /US Dollar/ });
    expect(used.querySelector('svg')).toBeTruthy();

    type('hryv');
    expect(rows()).toEqual(['Ukrainian Hryvnia, ₴UAH']);
    type('uah');
    expect(rows()).toEqual(['Ukrainian Hryvnia, ₴UAH']);
    type('zzz');
    expect(screen.queryAllByRole('option')).toEqual([]);
    expect(screen.getByText('No such currency.')).toBeTruthy();
  });

  it('is chosen with the arrows and Enter, which does not send the form', async () => {
    await open();
    type('pol');
    key('ArrowDown');
    key('Enter');
    await waitFor(() => expect(document.activeElement).toBe(currency()));
    expect(currency().textContent).toBe('Polish Zloty, zł');
    expect(server.batches).toEqual([]);

    create();
    await title('Supplies');
    expect(server.state.home?.value.currency).toBe('PLN');
  });

  it('is chosen with a press', async () => {
    await open();
    fireEvent.click(screen.getByRole('option', { name: /Euro/ }));
    expect(currency().textContent).toBe('Euro, €');
  });

  it.each([
    ['Escape', () => key('Escape')],
    // A blur alone is the window losing focus, which chooses nothing anyway.
    ['leaving the field', () => act(() => name().focus())],
  ])('stays as it was after %s', async (_, leave) => {
    await open();
    type('pol');
    key('ArrowDown');
    leave();
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
    expect(currency().textContent).toBe('US Dollar, $');
  });
});

describe('a home with no rooms', () => {
  it.each([
    ['/supplies', 'Your supplies will be here'],
    ['/rooms', 'Your rooms will be here'],
    ['/home', 'Your supplies will be here'],
  ])('asks for one at %s', async (address, head) => {
    server.writes((base) => ({
      ...base,
      op: 'home.create',
      home: { id: crypto.randomUUID(), name: 'Home', currency: 'UAH' },
    }));
    load(address);
    await screen.findByRole('heading', { level: 2, name: head });
    expect(screen.getByText('Add a room first, then the items in it.')).toBeTruthy();
  });

  it('is not said to have none when they did not arrive', async () => {
    serve(furnished());
    server.before = ({ path }) => (path.endsWith('/nodes') ? 'down' : undefined);
    load('/supplies');
    await title('Supplies');
    await pass(SILENCE);
    expect(screen.queryByText('Add a room first, then the items in it.')).toBeNull();
  });
});
