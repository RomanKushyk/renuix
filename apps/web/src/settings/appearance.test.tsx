// @vitest-environment jsdom
import type { Op } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, T, fakeServer } from '../home/fake-server';
import { forgetHomes } from '../home/use-home';

vi.setConfig({ testTimeout: 20_000 });

type Page = ReturnType<typeof createApp>;

const ADDRESS = '/home/settings/appearance';

let server: ReturnType<typeof fakeServer>;
const pages: Page[] = [];
const view = { width: 1440 };
const matches = (query: string) => {
  const found = /([\d.]+)(rem|px)/.exec(query);
  return found ? view.width >= Number(found[1]) * (found[2] === 'rem' ? 16 : 1) : false;
};

beforeEach(() => {
  vi.useFakeTimers({ now: T, shouldAdvanceTime: true });
  server = fakeServer();
  server.now = Date.now();
  server.writes(
    (base) =>
      ({
        ...base,
        op: 'home.create',
        home: { id: HOME, name: 'Flat in Podil', currency: 'UAH' },
      }) as Op,
  );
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
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  pages.splice(0).forEach(({ queryClient }) => forgetHomes(queryClient));
  onlineManager.setOnline(true);
  sessionStorage.clear();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The app at an address, with nothing waited for: a page opened anew is a new `createApp`. */
function show(address = ADDRESS, width = 1440) {
  view.width = width;
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  pages.push(app);
  render(<App {...app} />);
  return app;
}
const person = () =>
  userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms), pointerEventsCheck: 0 });
const group = (name: string) => screen.findByRole('radiogroup', { name });
const radio = (name: string) => screen.getByRole('radio', { name });
const isOn = (name: string) => radio(name).getAttribute('aria-checked') === 'true';
const choices = (of: HTMLElement) =>
  within(of)
    .getAllByRole('radio')
    .map((one) => one.textContent?.trim());
const theme = () => document.documentElement.dataset.theme;
const h1 = () => screen.getByRole('heading', { level: 1, hidden: true });

describe('the two switches', () => {
  it.each([360, 768, 1440])(
    'are Language and Theme, each with its choices, at %i',
    async (width) => {
      show(ADDRESS, width);
      expect(choices(await group('Language'))).toEqual(['Українська', 'English']);
      expect(choices(await group('Theme'))).toEqual(['System', 'Light', 'Dark']);
    },
  );

  it('mark each language with its own, so a screen reader speaks it right', async () => {
    show();
    await group('Language');
    expect(radio('Українська').getAttribute('lang')).toBe('uk');
    expect(radio('English').getAttribute('lang')).toBe('en');
  });

  it('are on the browser’s language and the system’s theme until one is pressed', async () => {
    show();
    await group('Language');
    expect([isOn('English'), isOn('Українська')]).toEqual([true, false]);
    expect([isOn('System'), isOn('Light'), isOn('Dark')]).toEqual([true, false, false]);
    expect(theme()).toBeUndefined();
  });

  it('are in Ukrainian for a browser that speaks it', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    show();
    expect(choices(await group('Мова'))).toEqual(['Українська', 'English']);
    expect(choices(await group('Тема'))).toEqual(['Системна', 'Світла', 'Темна']);
    expect(isOn('Українська')).toBe(true);
  });
});

describe('the language', () => {
  it('changes the words of the page at once, with no Save, and back', async () => {
    const user = person();
    show();
    await group('Language');
    await user.click(radio('Українська'));
    expect(await group('Мова')).toBeTruthy();
    expect(choices(screen.getByRole('radiogroup', { name: 'Тема' }))).toEqual([
      'Системна',
      'Світла',
      'Темна',
    ]);
    expect(isOn('Українська')).toBe(true);
    expect(h1().textContent).toBe('Налаштування');
    expect(document.documentElement.lang).toBe('uk');
    expect(screen.queryByRole('button', { name: /Save|Зберегти/ })).toBeNull();
    // The whole app speaks it, not this page alone.
    expect(screen.getAllByRole('link', { name: 'Запаси', hidden: true }).length).toBeGreaterThan(0);

    await user.click(radio('English'));
    await group('Language');
    expect(h1().textContent).toBe('Settings');
    expect(document.documentElement.lang).toBe('en');
  });

  it('names the page in the browser’s title in the language chosen', async () => {
    const user = person();
    show(ADDRESS, 360);
    await group('Language');
    await waitFor(() => expect(document.title).toBe('Appearance · Settings · Renuix'));
    await user.click(radio('Українська'));
    await waitFor(() => expect(document.title).toBe('Вигляд · Налаштування · Renuix'));
  });

  it('is still chosen when the page is opened anew', async () => {
    const user = person();
    show();
    await group('Language');
    await user.click(radio('Українська'));
    await group('Мова');

    cleanup();
    show();
    await group('Мова');
    expect(isOn('Українська')).toBe(true);
    expect(h1().textContent).toBe('Налаштування');
  });

  it('is the one chosen, not the browser’s, once it is pressed', async () => {
    const user = person();
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    show();
    await group('Мова');
    await user.click(radio('English'));
    await group('Language');

    cleanup();
    show();
    await group('Language');
    expect(isOn('English')).toBe(true);
  });
});

describe('the theme', () => {
  it.each([
    ['Dark', 'dark'],
    ['Light', 'light'],
  ])('is changed to %s at once, with no Save', async (name, value) => {
    const user = person();
    show();
    await group('Theme');
    await user.click(radio(name));
    expect(theme()).toBe(value);
    expect(isOn(name)).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('is taken away again by System', async () => {
    const user = person();
    show();
    await group('Theme');
    await user.click(radio('Dark'));
    expect(theme()).toBe('dark');
    await user.click(radio('System'));
    expect(theme()).toBeUndefined();
    expect(isOn('System')).toBe(true);
  });

  it('is still chosen when the page is opened anew, and System stays chosen too', async () => {
    const user = person();
    show();
    await group('Theme');
    await user.click(radio('Dark'));
    expect(theme()).toBe('dark');

    cleanup();
    delete document.documentElement.dataset.theme;
    show();
    await group('Theme');
    expect(theme()).toBe('dark');
    expect(isOn('Dark')).toBe(true);

    await user.click(radio('System'));
    cleanup();
    show();
    await group('Theme');
    expect(theme()).toBeUndefined();
    expect(isOn('System')).toBe(true);
  });

  it('is named in Ukrainian by the language, and pressed there the same', async () => {
    const user = person();
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    show();
    await group('Тема');
    await user.click(radio('Темна'));
    expect(theme()).toBe('dark');
    await user.click(radio('Світла'));
    expect(theme()).toBe('light');
    await user.click(radio('Системна'));
    expect(theme()).toBeUndefined();
  });
});
