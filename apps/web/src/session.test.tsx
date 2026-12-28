// @vitest-environment jsdom
import type { Op } from '@renuix/core';
import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from './app';
import { CODE, HOME, KITCHEN, OLENA, TARAS, furnished } from './home/fake-server';
import { useHome } from './home/use-home';
import { toFreshSignIn } from './session';

let server: ReturnType<typeof furnished>;
beforeEach(() => {
  server = furnished();
  // The page keeps its real clock, and one ahead of the server's has its changes held.
  server.now = Date.now();
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => server.fetch(path, init));
  vi.stubGlobal('scrollTo', () => {});
  // input-otp looks for a password manager's badge over the field; jsdom has no layout to ask.
  document.elementFromPoint = () => null;
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  sessionStorage.clear();
  window.location.hash = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A page of its own, as a reload makes one: nothing in memory, and what the tab keeps. */
function load(address: string) {
  cleanup();
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  render(<App {...app} />);
  return { ...app, at: () => app.router.state.location.href };
}
const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const button = (name: string) => screen.getByRole('button', { name });
/** The person comes back to the tab. */
const look = () => act(() => window.dispatchEvent(new Event('visibilitychange')));

async function signInWithCode({ email }: { email: string }) {
  await title('Sign in to Renuix');
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.click(button('Get a code'));
  fireEvent.change(await screen.findByLabelText('Code from the email, 8 digits'), {
    target: { value: CODE },
  });
}

/** The session ends while the page is open, and the person takes the link it offers. */
async function endSession() {
  server.who = null;
  look();
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
  await title('Sign in to Renuix');
}

/** What a screen will do once one can: change the home, over the same cache. */
function rename(app: ReturnType<typeof load>, name: string) {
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
  let answer!: ReturnType<typeof change>;
  act(() => {
    answer = change(
      (base) => ({ ...base, op: 'node.update', nodeId: KITCHEN, fields: { name } }) as Op,
    );
  });
  screenOf.unmount();
  return answer;
}
const sentNames = () =>
  server.batches.flat().flatMap((op) => (op.op === 'node.update' ? [op.fields.name] : []));

describe('opening the app', () => {
  it('draws nothing until the session is known', async () => {
    let answer = () => {};
    server.late = ({ path }) =>
      path === '/auth/session' ? new Promise((resolve) => (answer = resolve)) : Promise.resolve();
    load('/supplies');
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(document.body.textContent).toBe('');
    expect(server.batches).toEqual([]);

    act(() => answer());
    await title('Supplies');
  });

  it('never shows the way in to someone who is signed in', async () => {
    const seen: (string | null)[] = [];
    const watch = new MutationObserver(() => seen.push(document.body.textContent));
    watch.observe(document.body, { childList: true, subtree: true });
    const app = load('/sign-in');
    await title('Supplies');
    watch.disconnect();
    expect(app.at()).toBe('/supplies');
    expect(seen.filter((text) => text?.includes('Sign in to Renuix'))).toEqual([]);
  });

  it('says that the server does not answer, and tries again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.before = () => 'down';
    load('/rooms');
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByRole('alert').textContent).toBe(
      "Not loaded. The server isn't responding.Try again",
    );
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(button('English')).toBeTruthy();

    server.before = () => undefined;
    fireEvent.click(button('Try again'));
    await title('Rooms');
  });

  it('says it at once with no connection, and opens when there is one', async () => {
    server.before = () => 'down';
    onlineManager.setOnline(false);
    load('/rooms');
    expect((await screen.findByRole('alert')).textContent).toContain('Not loaded.');

    server.before = () => undefined;
    act(() => onlineManager.setOnline(true));
    await title('Rooms');
  });

  it('leads someone with no session to the way in, and then to where they were going', async () => {
    server.who = null;
    const app = load('/history?year=2026');
    await signInWithCode(OLENA);
    await title('History');
    expect(app.at()).toBe('/history?year=2026');
  });

  it('moves focus to a title that comes only with the home', async () => {
    server.who = null;
    load(`/rooms/${KITCHEN}`);
    await signInWithCode(OLENA);
    const kitchen = await title('Kitchen');
    await waitFor(() => expect(document.activeElement).toBe(kitchen));
  });

  it.each([OLENA, null])('knows no other address under the way in: %j', async (who) => {
    server.who = who;
    const app = load('/sign-in/code/abc');
    await title(who ? 'Supplies' : 'Sign in to Renuix');
    expect(app.at()).toBe(who ? '/supplies' : '/sign-in');
  });

  it('draws no way in when Back leads to one, nor the address left long ago', async () => {
    server.who = null;
    const app = load('/history?year=2026');
    await signInWithCode(OLENA);
    await title('History');
    await act(() => app.router.navigate({ to: '/rooms' }));
    act(() => app.router.history.back());
    await title('History');

    const seen: (string | null)[] = [];
    const watch = new MutationObserver(() => seen.push(document.body.textContent));
    watch.observe(document.body, { childList: true, subtree: true });
    act(() => app.router.history.back());
    await title('Supplies');
    watch.disconnect();
    expect(seen.filter((text) => text?.includes('Sign in to Renuix'))).toEqual([]);
  });
});

describe('a session that ends while the page is open', () => {
  it('is said on the screen, which stays, and the person comes back to it', async () => {
    const app = load('/history?year=2026');
    await title('History');
    server.who = null;
    look();
    expect((await screen.findByRole('alert')).textContent).toContain('Your session has ended.');
    expect(app.at()).toBe('/history?year=2026');

    fireEvent.click(button('Sign in'));
    await signInWithCode(OLENA);
    await title('History');
    expect(app.at()).toBe('/history?year=2026');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('goes on after a sign-in, with the ended cookie still in the browser [Auth]', async () => {
    const app = load('/history?year=2026');
    await title('History');
    const ended = server.cookie;
    await endSession();
    look();
    await title('Sign in to Renuix');
    expect(server.cookie).toBe(ended);

    await signInWithCode(OLENA);
    await title('History');
    expect(app.at()).toBe('/history?year=2026');
    expect(server.cookie).not.toBe(ended);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('is no longer said once the person is back, though the home is still being read', async () => {
    load('/history');
    await title('History');
    await endSession();
    server.late = ({ path }) => (path === '/homes' ? new Promise(() => {}) : Promise.resolve());
    await signInWithCode(OLENA);
    await title('History');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  describe('while a code is checked', () => {
    /** Holds every answer that says "expired" until `arrive`, unless it is given up. */
    function holdExpired() {
      const answers: { path: string; arrive: () => void }[] = [];
      vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
        const answer = await server.fetch(path, init);
        if (path.startsWith('/auth/code') || answer.status !== 401) return answer;
        await new Promise<void>((arrive) => answers.push({ path, arrive }));
        if (init.signal?.aborted) throw new Error('aborted');
        return answer;
      });
      return {
        of: (wanted: string) => answers.filter(({ path }) => path === wanted),
        arrive: () => act(async () => answers.forEach(({ arrive }) => arrive())),
      };
    }

    /** The late answers have been taken for nothing: the page says no session has ended. */
    async function stillSignedIn() {
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(screen.queryByText(/Your session has ended/)).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Sign in to Renuix' })).toBeNull();
    }

    it('a late answer to the session does not end the new one', async () => {
      load('/history');
      await title('History');
      await endSession();
      const expired = holdExpired();
      look();
      await waitFor(() => expect(expired.of('/auth/session')).toHaveLength(1));
      await signInWithCode(OLENA);
      await title('History');
      await expired.arrive();
      await stillSignedIn();
    });

    it('neither does one to a change, which is sent again', async () => {
      const app = load(`/rooms/${KITCHEN}`);
      await title('Kitchen');
      await endSession();
      const expired = holdExpired();
      rename(app, 'Pantry');
      await waitFor(() => expect(expired.of('/mutations')).toHaveLength(1));
      await signInWithCode(OLENA);
      await title('Pantry');
      await expired.arrive();
      await stillSignedIn();
      await waitFor(() => expect(server.state.nodes[KITCHEN]?.value.name).toBe('Pantry'), {
        timeout: 3000,
      });
    });

    it('nor one asked for after another check has failed', async () => {
      load('/history');
      await title('History');
      await endSession();
      const checks: (() => void)[] = [];
      server.late = ({ path }) =>
        path === '/auth/code/verify'
          ? new Promise((resolve) => checks.push(resolve))
          : Promise.resolve();
      server.before = ({ path }) =>
        path === '/auth/code/verify' && checks.length === 0
          ? new Response('{"error":"auth.codeWrong"}', { status: 401 })
          : undefined;
      await signInWithCode(OLENA);
      await waitFor(() => expect(checks).toHaveLength(1));
      fireEvent.click(button('Another address'));
      await signInWithCode(OLENA);
      await waitFor(() => expect(checks).toHaveLength(2));
      await act(async () => checks[0]!());

      server.who = null;
      const expired = holdExpired();
      look();
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      server.who = OLENA;
      await act(async () => checks[1]!());
      await title('History');
      await expired.arrive();
      await stillSignedIn();
    });
  });

  it('gives the way in to another person, who sees and sends nothing of the first one', async () => {
    const app = load(`/rooms/${KITCHEN}`);
    await title('Kitchen');
    server.before = ({ path }) => (path === '/mutations' ? 'down' : undefined);
    rename(app, 'Pantry');
    await title('Pantry');
    await endSession();
    server.before = () => undefined;

    await signInWithCode(TARAS);
    await title('Your home');
    expect(app.at()).toBe('/first-home');
    await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
    expect(document.body.textContent).not.toMatch(/Kitchen|Pantry/);
    const held = JSON.stringify(
      app.queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.state),
    );
    expect(held).not.toContain('Kitchen');

    server.batches.length = 0;
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(sentNames()).toEqual([]);
  });

  it('is told from another person signed in at another tab', async () => {
    const app = load(`/rooms/${KITCHEN}`);
    await title('Kitchen');
    server.who = TARAS;
    look();
    await waitFor(() => expect(document.body.textContent).not.toContain('Kitchen'));
    await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
    expect(document.body.textContent).not.toContain('Kitchen');
  });

  it('keeps what was not sent, and sends it after a code', async () => {
    const app = load(`/rooms/${KITCHEN}`);
    await title('Kitchen');
    server.who = null;
    rename(app, 'Pantry');
    await endSession();
    expect(sentNames()).toEqual(['Pantry']);
    await signInWithCode(OLENA);
    await title('Pantry');
    await waitFor(() => expect(server.state.nodes[KITCHEN]?.value.name).toBe('Pantry'));
  });
});

describe('a sign-in the app asks for while the session is alive', () => {
  /** What the account does when Cognito wants a sign-in of the last hour [Auth]. */
  async function askToSignIn(address: string, name: string) {
    const app = load(address);
    await title(name);
    await act(() => toFreshSignIn(app.queryClient, app.router));
    await title('Sign in to Renuix');
    return app;
  }

  it('has the address filled in, and leads back to where the person was', async () => {
    const app = await askToSignIn('/history?year=2026', 'History');
    expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe(OLENA.email);
    look();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(app.at()).toBe('/sign-in');

    await signInWithCode(OLENA);
    await title('History');
    expect(app.at()).toBe('/history?year=2026');
  });

  it('brings no offer of a passkey after it', async () => {
    vi.stubGlobal('PublicKeyCredential', {
      getClientCapabilities: async () => ({ passkeyPlatformAuthenticator: true }),
      parseCreationOptionsFromJSON: () => ({}),
      parseRequestOptionsFromJSON: () => ({}),
    });
    const app = await askToSignIn('/history', 'History');
    await signInWithCode(OLENA);
    await screen.findByRole('heading', { level: 1, name: /History|Sign in without a code/ });
    expect(app.at()).toBe('/history');
  });

  it('is given up by going anywhere else', async () => {
    const app = await askToSignIn('/history', 'History');
    act(() => app.router.history.back());
    await title('History');
    await act(() => app.router.navigate({ to: '/sign-in' }));
    await title('Supplies');
  });
});

describe('changes not sent yet, on the way to Google and back', () => {
  /** Leaves for Google with a change not sent. jsdom goes nowhere but to another hash. */
  async function leave() {
    server.googleUrl = '#at-google';
    const app = load(`/rooms/${KITCHEN}`);
    await title('Kitchen');
    server.who = null;
    rename(app, 'Pantry');
    await endSession();
    fireEvent.click(button('Sign in with Google'));
    await waitFor(() => expect(window.location.hash).toBe('#at-google'));
    server.batches.length = 0;
    return app;
  }

  it('are sent once by the page that comes back', async () => {
    await leave();
    const app = load('/sign-in/google?code=olena-1&state=s');
    await title('Pantry');
    expect(app.at()).toBe(`/rooms/${KITCHEN}`);
    await waitFor(() => expect(server.state.nodes[KITCHEN]?.value.name).toBe('Pantry'));

    load('/supplies');
    await title('Supplies');
    expect(sentNames()).toEqual(['Pantry']);
  });

  it('outlive a trip that was given up, and the next one', async () => {
    await leave();
    window.location.hash = '';
    load('/sign-in/google?error=access_denied');
    await screen.findByRole('alert');
    fireEvent.click(button('Sign in with Google'));
    await waitFor(() => expect(window.location.hash).toBe('#at-google'));

    load('/sign-in/google?code=olena-1&state=s');
    await title('Pantry');
    await waitFor(() => expect(sentNames()).toEqual(['Pantry']));
  });

  it('still wait for the person when a fast clock held them', async () => {
    server.googleUrl = '#at-google';
    const now = server.now;
    const app = load(`/rooms/${KITCHEN}`);
    await title('Kitchen');
    server.now = now - 60 * 60_000;
    rename(app, 'Pantry');
    await waitFor(() => expect(sentNames()).toEqual(['Pantry']));
    await title('Kitchen');
    await endSession();
    fireEvent.click(button('Sign in with Google'));
    await waitFor(() => expect(window.location.hash).toBe('#at-google'));

    server.now = now;
    server.batches.length = 0;
    const back = load('/sign-in/google?code=olena-1&state=s');
    await title('Kitchen');
    await waitFor(() => expect(back.queryClient.isFetching()).toBe(0));
    expect(sentNames()).toEqual([]);
    expect(rename(back, 'Larder')).toEqual({ ok: false, error: 'op.stampAhead' });
  });

  it('are dropped when another person comes back', async () => {
    await leave();
    const app = load('/sign-in/google?code=taras-1&state=s');
    await title('Your home');
    expect(app.at()).toBe('/first-home');
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('Pantry');

    server.who = null;
    load('/supplies');
    await signInWithCode(OLENA);
    await title('Supplies');
    expect(sentNames()).toEqual([]);
  });

  it('are not sent by the page Back brings, once another person has signed in', async () => {
    const page = await leave();
    load('/sign-in/google?code=taras-1&state=s');
    await title('Your home');
    cleanup();
    // The browser kept the page whole: what it holds in memory is still Olena's.
    render(<App {...page} />);
    look();
    await title('Your home');
    await waitFor(() => expect(page.queryClient.isFetching()).toBe(0));
    expect(sentNames()).toEqual([]);
    expect(
      JSON.stringify(
        page.queryClient
          .getQueryCache()
          .getAll()
          .map((q) => q.state),
      ),
    ).not.toContain('Kitchen');
  });

  it('do not stop a sign-in when the browser keeps nothing', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await leave();
    vi.restoreAllMocks();
    load('/sign-in/google?code=olena-1&state=s');
    // Here the module outlives the page, so it still knows where the person was.
    await screen.findByRole('heading', { level: 1, name: /Kitchen|Pantry/ });
  });
});
