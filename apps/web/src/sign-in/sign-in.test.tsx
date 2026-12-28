// @vitest-environment jsdom
import { StrictMode } from 'react';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { CODE, OLENA, furnished } from '../home/fake-server';
import { language } from '../preferences';

let server: ReturnType<typeof furnished>;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server = furnished();
  server.who = null;
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => server.fetch(path, init));
  vi.stubGlobal('scrollTo', () => {});
  // input-otp looks for a password manager's badge over the field; jsdom has no layout to ask.
  document.elementFromPoint = () => null;
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  window.location.hash = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function load(address: string) {
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  // As the page itself is: an effect that ran twice would spend a code twice.
  render(
    <StrictMode>
      <App {...app} />
    </StrictMode>,
  );
  return app.router;
}
const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const button = (name: string) => screen.getByRole('button', { name });
const busy = (name: string) => button(name).getAttribute('aria-busy') === 'true';
const said = async () => (await screen.findByRole('alert')).textContent;
const askedFor = (path: string) => server.asked.filter((step) => step.path === path);
const refuse = (route: string, status: number, body: object | string) => {
  server.before = ({ path }) =>
    path === route
      ? new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
      : undefined;
};

const email = () => screen.getByLabelText<HTMLInputElement>('Email');
const askCode = (address = OLENA.email) => {
  fireEvent.change(email(), { target: { value: address } });
  fireEvent.click(button('Get a code'));
};
const LABEL = 'Code from the email, 8 digits';
const field = () => screen.findByLabelText<HTMLInputElement>(LABEL);
const type = async (value: string) => fireEvent.change(await field(), { target: { value } });
const paste = async (text: string) =>
  fireEvent.paste(await field(), { clipboardData: { getData: () => text } });

async function openCode() {
  const router = load('/sign-in');
  await title('Sign in to Renuix');
  askCode();
  await title('Enter the code');
  return router;
}

describe('the ways in', () => {
  it.each([
    ['', 'Enter your email.'],
    ['olena@example', 'Enter an address like name@example.com.'],
  ])('ask for an address when there is "%s", and send nothing', async (value, words) => {
    load('/sign-in');
    await title('Sign in to Renuix');
    askCode(value);
    expect(screen.getByText(words)).toBeTruthy();
    expect(email().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(email());
    expect(server.asked).toEqual([]);
  });

  it('do one thing at a time', async () => {
    server.before = ({ path }) => (path === '/auth/code/start' ? 'silent' : undefined);
    load('/sign-in');
    await title('Sign in to Renuix');
    askCode();
    await waitFor(() => expect(busy('Get a code')).toBe(true));
    fireEvent.click(button('Sign in with Google'));
    fireEvent.click(button('Get a code'));
    expect(server.asked).toHaveLength(1);
  });

  it.each([
    [429, '{"message":"Too Many Requests"}', 'Too many attempts. Wait a little and try again.'],
    [429, { error: 'auth.tooManyAttempts' }, 'Too many attempts. Wait a little and try again.'],
    [
      429,
      { error: 'auth.codesUsedUp' },
      'No more codes can be sent today. Sign in with Google or a passkey, or try tomorrow.',
    ],
    [
      500,
      { error: 'auth.unavailable' },
      "Couldn't sign in. The server isn't responding. Try again.",
    ],
    [
      400,
      { error: 'auth.requestInvalid' },
      'Something went wrong in the app. Update it and try again.',
    ],
  ])('say what stopped them: %i %j', async (status, body, words) => {
    refuse('/auth/code/start', status, body);
    load('/sign-in');
    await title('Sign in to Renuix');
    askCode();
    expect(await said()).toBe(words);
    expect(email().value).toBe(OLENA.email);
    expect(busy('Get a code')).toBe(false);
  });

  it('are free again when Back brings the page from Google as it was', async () => {
    server.googleUrl = '#at-google';
    load('/sign-in');
    await title('Sign in to Renuix');
    fireEvent.click(button('Sign in with Google'));
    await waitFor(() => expect(window.location.hash).toBe('#at-google'));
    expect(busy('Sign in with Google')).toBe(true);
    act(() => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    expect(busy('Sign in with Google')).toBe(false);
  });

  it('change their language at once', async () => {
    load('/sign-in');
    await title('Sign in to Renuix');
    fireEvent.click(button('Українська'));
    await title('Увійти в Renuix');
    expect(button('Українська').lang).toBe('uk');
    expect(button('Українська').getAttribute('aria-pressed')).toBe('true');
    expect(language.get()).toBe('uk');
  });
});

describe('the code', () => {
  it('is asked for in a field that has focus, and the address can be changed', async () => {
    const router = await openCode();
    expect(screen.getByText(OLENA.email)).toBeTruthy();
    await waitFor(async () => expect(document.activeElement).toBe(await field()));
    expect((await field()).autocomplete).toBe('one-time-code');

    fireEvent.click(button('Another address'));
    await title('Sign in to Renuix');
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(email().value).toBe(OLENA.email);
  });

  it('typed is sent once, at the last digit', async () => {
    await openCode();
    for (let n = 1; n < CODE.length; n += 1) await type(CODE.slice(0, n));
    expect(askedFor('/auth/code/verify')).toEqual([]);
    await type(CODE);
    await title('Supplies');
    expect(askedFor('/auth/code/verify').map(({ body }) => body)).toEqual([
      { email: OLENA.email, challenge: 'challenge 1', code: CODE },
    ]);
  });

  it.each([
    ['pasted', () => paste(' 4071-82 95 ')],
    ['filled in by the browser', () => type(CODE)],
  ])('%s is sent once', async (_, enter) => {
    await openCode();
    await enter();
    await title('Supplies');
    expect(askedFor('/auth/code/verify').map(({ body }) => body.code)).toEqual([CODE]);
  });

  it('that is wrong stays, all selected, and is sent again once it is full again', async () => {
    await openCode();
    await type('40718259');
    expect(await said()).toBe("That code doesn't match. Check the digits.");
    const input = await field();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.value).toBe('40718259');
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 8]);
    expect(button('Send a new code')).toBeTruthy();

    await type('4071829');
    expect(askedFor('/auth/code/verify')).toHaveLength(1);
    await type(CODE);
    await title('Supplies');
  });

  it('that was not judged is sent again by a link', async () => {
    refuse('/auth/code/verify', 500, { error: 'auth.unavailable' });
    await openCode();
    await type(CODE);
    expect(await said()).toBe("Couldn't sign in. The server isn't responding.Try again");
    expect((await field()).value).toBe(CODE);
    server.before = () => undefined;
    fireEvent.click(button('Try again'));
    await title('Supplies');
  });

  it('that is judged wrong only then takes focus back from the link, which is gone', async () => {
    refuse('/auth/code/verify', 500, { error: 'auth.unavailable' });
    await openCode();
    await type('40718259');
    await said();
    server.before = () => undefined;
    button('Try again').focus();
    fireEvent.click(button('Try again'));
    await screen.findByText("That code doesn't match. Check the digits.");
    expect(document.activeElement).toBe(await field());
  });

  it('that arrives after the person went back changes nothing there', async () => {
    const router = await openCode();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    let answer = () => {};
    server.late = ({ path }) =>
      path === '/auth/code/start'
        ? new Promise((resolve) => (answer = resolve))
        : Promise.resolve();
    fireEvent.click(button('Send a new code'));
    await waitFor(() => expect(askedFor('/auth/code/start')).toHaveLength(2));
    fireEvent.click(button('Another address'));
    await title('Sign in to Renuix');
    await act(async () => answer());
    expect(router.state.location.state.code).toBeUndefined();
    expect(router.state.location.state.email).toBe(OLENA.email);
  });

  it('can be asked for again after 30 seconds, and the new one is the one that is checked', async () => {
    await openCode();
    expect(screen.getByText(/You can get a new code in/).textContent).toMatch(/0:(30|29)$/);
    expect(screen.queryByRole('button', { name: 'Send a new code' })).toBeNull();
    await type('4071');
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    fireEvent.click(button('Send a new code'));
    await screen.findByText('New code sent. The previous one no longer works.');
    expect((await field()).value).toBe('');
    expect(screen.getByText(/You can get a new code in/)).toBeTruthy();

    await type(CODE);
    await title('Supplies');
    expect(askedFor('/auth/code/verify')[0]!.body.challenge).toBe('challenge 2');
  });

  it('that could not be sent anew leaves the first one to be entered', async () => {
    await openCode();
    await type('4071');
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    refuse('/auth/code/start', 500, { error: 'auth.unavailable' });
    fireEvent.click(button('Send a new code'));
    expect(await said()).toBe("The new code was not sent. The server isn't responding.");
    expect((await field()).value).toBe('4071');
    server.before = () => undefined;
    await type(CODE);
    await title('Supplies');
    expect(askedFor('/auth/code/verify')[0]!.body.challenge).toBe('challenge 1');
  });

  it('has no page of its own before one was sent', async () => {
    const router = load('/sign-in/code');
    await title('Sign in to Renuix');
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('is asked for in the same words, whether the address has an account or not', async () => {
    const words = async (address: string) => {
      load('/sign-in');
      await title('Sign in to Renuix');
      askCode(address);
      await title('Enter the code');
      const asking = document.body.textContent;
      await type('40718259');
      await said();
      const refused = document.body.textContent;
      cleanup();
      return [asking, refused].map((text) => text!.replaceAll(address, '…').replace(/0:\d\d/, '…'));
    };
    expect(await words(OLENA.email)).toEqual(await words('nobody@example.com'));
  });
});

describe('back from Google', () => {
  const BACK = '/sign-in/google?code=olena-1&state=s';

  it('waits on the same screen, and hands on what the address held, once', async () => {
    let answer = () => {};
    server.late = ({ path }) =>
      path === '/auth/google/verify'
        ? new Promise((resolve) => (answer = resolve))
        : Promise.resolve();
    load(BACK);
    await title('Sign in to Renuix');
    expect(busy('Sign in with Google')).toBe(true);
    await waitFor(() => expect(server.asked).toHaveLength(1));
    act(() => answer());
    await title('Supplies');
    expect(server.asked).toEqual([
      { path: '/auth/google/verify', body: { code: 'olena-1', state: 's' } },
    ]);
  });

  it('a reload leaves a signed-in person signed in', async () => {
    load(BACK);
    await title('Supplies');
    cleanup();
    load(BACK);
    await title('Supplies');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a page read twice at once signs in both times', async () => {
    // The session is asked before the other page has it, and the code is spent by then.
    server.before = ({ path }) => {
      if (path !== '/auth/google/verify') return undefined;
      server.who = OLENA;
      return new Response('{"error":"auth.googleRefused"}', { status: 401 });
    };
    load(BACK);
    await title('Supplies');
  });

  it.each([
    [
      'error=access_denied',
      'auth.googleRefused',
      "Couldn't sign in with Google. Try again or get a code.",
    ],
    [
      'error=invalid_request&error_description=auth.emailUnverified',
      'auth.emailUnverified',
      "Google hasn't verified this address. Get a code sent to it.",
    ],
  ])('a refusal is said over the ways in: %s', async (query, key, words) => {
    refuse('/auth/google/verify', 401, { error: key });
    load(`/sign-in/google?${query}`);
    expect(await said()).toBe(words);
    expect(busy('Sign in with Google')).toBe(false);
    expect(server.asked[0]!.body).toEqual(Object.fromEntries(new URLSearchParams(query)));
    askCode();
    await title('Enter the code');

    fireEvent.click(button('Another address'));
    await title('Sign in to Renuix');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('an answer that was lost still lets the person in', async () => {
    server.before = ({ path }) => (path === '/auth/google/verify' ? 'lost' : undefined);
    load(BACK);
    await title('Supplies');
  });

  it('an address that brought nothing is the way in', async () => {
    const router = load('/sign-in/google');
    await title('Sign in to Renuix');
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(server.asked).toEqual([]);
  });
});
