// @vitest-environment jsdom
import type { Op } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, T, fakeServer } from '../home/fake-server';
import { forgetHomes } from '../home/use-home';

vi.setConfig({ testTimeout: 20_000 });

type Page = ReturnType<typeof createApp>;

const NAME = 'Flat in Podil';
const LIST = '/home/settings';
const PAGES = [
  ['Home', '/home/settings/home'],
  ['Appearance', '/home/settings/appearance'],
  ['Account', '/home/settings/account'],
  ['Data', '/home/settings/data'],
] as const;

let server: ReturnType<typeof fakeServer>;
const pages: Page[] = [];
const view = { width: 1440 };
const changes = new Set<() => void>();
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
      ({ ...base, op: 'home.create', home: { id: HOME, name: NAME, currency: 'UAH' } }) as Op,
  );
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => server.fetch(path, init));
  vi.stubGlobal('scrollTo', () => {});
  // A window that is made wider or narrower tells the page.
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return matches(query);
    },
    addEventListener: (_: string, changed: () => void) => changes.add(changed),
    removeEventListener: (_: string, changed: () => void) => changes.delete(changed),
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  pages.splice(0).forEach(({ queryClient }) => forgetHomes(queryClient));
  changes.clear();
  onlineManager.setOnline(true);
  sessionStorage.clear();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What waits for the server to answer, or for the page to read again. */
const LEAVES = { timeout: 3000 };
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const press = (target: HTMLElement) => {
  act(() => target.focus());
  fireEvent.click(target);
};
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
const plain = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();
const resize = (width: number) =>
  act(() => {
    view.width = width;
    changes.forEach((changed) => changed());
  });

/** The app at an address, with nothing waited for. */
function show(address: string, width: number) {
  view.width = width;
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  pages.push(app);
  render(<App {...app} />);
  return app;
}
const where = (app: Page) => app.router.state.location.pathname;
// A form or the shell may make the page inaccessible to a screen reader, so it is asked for `hidden`.
const main = () => screen.getByRole('main', { hidden: true });
const h1 = () => screen.getByRole('heading', { level: 1, hidden: true });
const title = (name: string) =>
  screen.findByRole('heading', { level: 1, name, hidden: true }, LEAVES);
const tabs = (name = 'Settings') => screen.queryByRole('navigation', { name, hidden: true });
const tab = (name: string) => within(tabs()!).getByRole('link', { name, hidden: true });
const links = (name: string) => within(main()).queryAllByRole('link', { name, hidden: true });
/** The link over the title that leads one level up. */
const wayUp = (name: string) => {
  const [link] = links(name);
  expect(link, `a link ${name} over the title`).toBeDefined();
  return link!;
};

/** The list, once its rows are there. */
async function list(width = 360) {
  const app = show(LIST, width);
  await title('Settings');
  await waitFor(() => expect(rows()).toHaveLength(4), LEAVES);
  return app;
}
const rows = () => within(main()).queryAllByRole('link', { hidden: true }).filter(inList);
/** The four of the list: they lead to the pages. */
const inList = (link: HTMLElement) =>
  PAGES.some(([, address]) => link.getAttribute('href') === address) && !!link.closest('li');

describe('the list, below 768', () => {
  it.each([360, 767])(
    'has the title, the way up to Home over it, and four links, at %i',
    async (width) => {
      await list(width);
      expect(h1().textContent).toBe('Settings');
      const up = wayUp('Home');
      expect(up.getAttribute('href')).toBe('/home');
      expect(follows(up, h1())).toBe(true);
      expect(tabs()).toBeNull();

      expect(rows().map((link) => link.getAttribute('href'))).toEqual(
        PAGES.map(([, address]) => address),
      );
      const [home, appearance, account, data] = rows().map((link) => plain(link.textContent));
      expect([home, appearance, account, data]).toEqual([
        expect.stringContaining('Home'),
        expect.stringContaining('Appearance'),
        'Account',
        'Data',
      ]);
      expect(home).toContain(NAME);
      expect(appearance).toContain('English, system');
    },
  );

  it('says it in Ukrainian: the home’s name, and both values of the look', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    show(LIST, 360);
    await title('Налаштування');
    await waitFor(() => expect(rows()).toHaveLength(4), LEAVES);
    const [home, appearance, account, data] = rows().map((link) => plain(link.textContent));
    expect(home).toMatch(/^Дім/);
    expect(home).toContain(NAME);
    expect(appearance).toMatch(/^Вигляд/);
    expect(appearance).toContain('Українська, системна');
    expect([account, data]).toEqual(['Акаунт', 'Дані']);
    expect(
      within(main()).getByRole('link', { name: 'Дім', hidden: true }).getAttribute('href'),
    ).toBe('/home');
  });

  it('opens a page with a press on its row, which has its own address', async () => {
    const app = await list();
    press(rows()[1]!);
    await title('Appearance');
    expect(where(app)).toBe('/home/settings/appearance');
  });
});

describe('a page, below 768', () => {
  it.each(
    PAGES.flatMap(([name, address]) => [360, 767].map((width) => [name, address, width] as const)),
  )(
    'is %s: its name is the title, with Settings over it and no tabs, at %s %i',
    async (name, address, width) => {
      const app = show(address, width);
      await title(name);
      expect(where(app)).toBe(address);
      const up = wayUp('Settings');
      expect(up.getAttribute('href')).toBe(LIST);
      expect(follows(up, h1())).toBe(true);
      expect(tabs()).toBeNull();
    },
  );

  it('leads back to the list with a press on Settings', async () => {
    const app = show('/home/settings/data', 360);
    await title('Data');
    press(wayUp('Settings'));
    await title('Settings');
    expect(where(app)).toBe(LIST);
    await waitFor(() => expect(rows()).toHaveLength(4), LEAVES);
  });

  it('says Settings over the title in Ukrainian', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    show('/home/settings/data', 360);
    await title('Дані');
    expect(wayUp('Налаштування').getAttribute('href')).toBe(LIST);
  });
});

describe('the tabs, from 768', () => {
  it.each(
    PAGES.flatMap(([name, address]) => [768, 1440].map((width) => [name, address, width] as const)),
  )(
    'are four links under the title Settings, and %s is the open one, at %s %i',
    async (name, address, width) => {
      const app = show(address, width);
      await title('Settings');
      await waitFor(() => expect(tabs()).not.toBeNull());
      expect(where(app)).toBe(address);
      const all = within(tabs()!).getAllByRole('link', { hidden: true });
      expect(all.map((link) => plain(link.textContent))).toEqual(PAGES.map(([one]) => one));
      expect(all.map((link) => link.getAttribute('href'))).toEqual(PAGES.map(([, href]) => href));
      expect(all.filter((link) => link.getAttribute('aria-current') === 'page')).toEqual([
        tab(name),
      ]);
      expect(links('Settings')).toEqual([]);
    },
  );

  it.each([768, 1440])(
    'open the home’s page on /home/settings, which keeps its address, at %i',
    async (width) => {
      const app = show(LIST, width);
      await title('Settings');
      await screen.findByRole('button', { name: 'Change the home', hidden: true }, LEAVES);
      await pass(500);
      expect(where(app)).toBe(LIST);
      expect(tab('Home').getAttribute('aria-current')).toBe('page');
      expect(tab('Appearance').getAttribute('aria-current')).toBeNull();
    },
  );

  it('say Налаштування over the pages in Ukrainian, and name the tabs in its words', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    show('/home/settings/appearance', 1440);
    await title('Налаштування');
    await waitFor(() => expect(tabs('Налаштування')).not.toBeNull());
    expect(
      within(tabs('Налаштування')!)
        .getAllByRole('link', { hidden: true })
        .map((link) => plain(link.textContent)),
    ).toEqual(['Дім', 'Вигляд', 'Акаунт', 'Дані']);
  });

  it('leave the focus on the tab that was pressed, and Back shows the page before', async () => {
    const app = show('/home/settings/home', 1440);
    await title('Settings');
    await screen.findByRole('button', { name: 'Change the home', hidden: true }, LEAVES);

    press(tab('Appearance'));
    await screen.findByRole('radiogroup', { name: 'Language', hidden: true }, LEAVES);
    await pass(500);
    expect(where(app)).toBe('/home/settings/appearance');
    expect(document.activeElement).toBe(tab('Appearance'));
    expect(tab('Appearance').getAttribute('aria-current')).toBe('page');

    press(tab('Data'));
    await screen.findByRole('button', { name: 'Download your data', hidden: true }, LEAVES);
    await pass(500);
    expect(document.activeElement).toBe(tab('Data'));

    act(() => app.router.history.back());
    await screen.findByRole('radiogroup', { name: 'Language', hidden: true }, LEAVES);
    expect(where(app)).toBe('/home/settings/appearance');
    expect(tab('Appearance').getAttribute('aria-current')).toBe('page');
  });

  it('become the list when the window is made narrower, at the same address, and back', async () => {
    const app = show(LIST, 1440);
    await title('Settings');
    await screen.findByRole('button', { name: 'Change the home', hidden: true }, LEAVES);

    resize(360);
    await waitFor(() => expect(rows()).toHaveLength(4), LEAVES);
    expect(tabs()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change the home', hidden: true })).toBeNull();
    expect(where(app)).toBe(LIST);

    resize(1440);
    await screen.findByRole('button', { name: 'Change the home', hidden: true }, LEAVES);
    expect(tabs()).not.toBeNull();
    expect(where(app)).toBe(LIST);
  });
});

describe('the title of the browser', () => {
  it('is Settings for the list on a phone', async () => {
    await list();
    await waitFor(() => expect(document.title).toBe('Settings · Renuix'));
  });

  it.each(
    PAGES.filter(([name]) => name !== 'Account').flatMap(([name, address]) =>
      [360, 768, 1440].map((width) => [name, address, width] as const),
    ),
  )('names %s, then Settings, at %s %i', async (name, address, width) => {
    show(address, width);
    await title(width < 768 ? name : 'Settings');
    await waitFor(() => expect(document.title).toBe(`${name} · Settings · Renuix`));
  });
});

describe('each page, in every width, language and theme', () => {
  const SHOWN = [
    ['Home', '/home/settings/home', 'button', { en: 'Change the home', uk: 'Змінити дім' }],
    ['Appearance', '/home/settings/appearance', 'radiogroup', { en: 'Language', uk: 'Мова' }],
    ['Data', '/home/settings/data', 'button', { en: 'Download your data', uk: 'Завантажити дані' }],
  ] as const;
  const NAMES = {
    en: { Settings: 'Settings', Home: 'Home', Appearance: 'Appearance', Data: 'Data' },
    uk: { Settings: 'Налаштування', Home: 'Дім', Appearance: 'Вигляд', Data: 'Дані' },
  };
  const cases = SHOWN.flatMap(([name, address, role, control]) =>
    [360, 768, 1440].flatMap((width) =>
      (['en', 'uk'] as const).flatMap((language) =>
        (['light', 'dark'] as const).map(
          (theme) => [name, address, role, control[language], width, language, theme] as const,
        ),
      ),
    ),
  );

  it.each(cases)(
    '%s (%s) shows its %s %j at %i, in %s, %s',
    async (name, address, role, control, width, language, theme) => {
      vi.spyOn(navigator, 'languages', 'get').mockReturnValue([language]);
      localStorage.setItem('renuix.theme', theme);
      const app = show(address, width);
      const words = NAMES[language];
      await title(width < 768 ? words[name] : words.Settings);
      await screen.findByRole(role, { name: control, hidden: true }, LEAVES);
      expect(where(app)).toBe(address);
      expect(document.documentElement.dataset.theme).toBe(theme);
      expect(document.documentElement.lang).toBe(language);
    },
  );
});
