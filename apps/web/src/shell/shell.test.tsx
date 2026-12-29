// @vitest-environment jsdom
import type { Op } from '@renuix/core';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { FILTER, HOME, KITCHEN, LOG, PLACE, SHELF, T, furnished } from '../home/fake-server';

let server: ReturnType<typeof furnished>;
const scrollTo = vi.fn();
beforeEach(() => {
  // What is overdue depends on the day alone; the router keeps its real timers.
  vi.useFakeTimers({ now: T, toFake: ['Date'] });
  server = furnished();
  server.writes((base) => ({
    ...base,
    op: 'replacement.log',
    replacement: { id: LOG, consumableId: FILTER, date: '2026-01-01', product: {} },
  }));
  server.writes(
    (base) =>
      ({
        ...base,
        op: 'node.create',
        node: { id: PLACE, kind: 'room', parentId: HOME, name: 'Hallway' },
      }) as Op,
  );
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => server.fetch(path, init));
  vi.stubGlobal('scrollTo', scrollTo);
  // The path over a level measures itself.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  scrollTo.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The app opened at an address, once its title and what it reads are there. */
async function open(address: string) {
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  render(<App {...app} />);
  await screen.findByRole('heading', { level: 1 });
  await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
  return app.router;
}
/** No stylesheet is loaded here, so both stand in the page: the sidebar first, then the tabs. */
const navs = () => {
  const [sidebar, tabs] = screen.getAllByRole('navigation', { name: 'Main navigation' });
  return { sidebar: within(sidebar!), tabs: within(tabs!) };
};
const marked = (nav: { getAllByRole: (role: string) => HTMLElement[] }) =>
  nav
    .getAllByRole('link')
    .filter((link) => link.hasAttribute('aria-current'))
    .map((link) => [link.getAttribute('aria-label') ?? link.textContent, link.ariaCurrent]);
const title = (name: string) => screen.findByRole('heading', { level: 1, name });

describe('what is open is marked', () => {
  it.each([
    ['/supplies', [['Supplies', 'page']], [['Supplies, 1 overdue', 'page']]],
    ['/rooms', [['Rooms', 'page']], [['Rooms', 'page']]],
    [`/rooms/${KITCHEN}`, [['Kitchen, 1 overdue', 'page']], [['Rooms', 'true']]],
    [`/rooms/${SHELF}`, [['Kitchen, 1 overdue', 'true']], [['Rooms', 'true']]],
    ['/rooms/nobody', [['Rooms', 'true']], [['Rooms', 'true']]],
    [`/rooms/${HOME}`, [['Rooms', 'true']], [['Rooms', 'true']]],
    [`/rooms/${FILTER}`, [['Rooms', 'true']], [['Rooms', 'true']]],
    [`/rooms/${KITCHEN}/`, [['Kitchen, 1 overdue', 'page']], [['Rooms', 'true']]],
    ['/home', [['Home', 'page']], [['Home', 'page']]],
    ['/home/coefficients', [['Home', 'true']], [['Home', 'true']]],
    ['/home/settings/data', [['Home', 'true']], [['Home', 'true']]],
  ])('at %s', async (address, sidebar, tabs) => {
    await open(address);
    await waitFor(() => expect(marked(navs().sidebar)).toEqual(sidebar));
    expect(marked(navs().tabs)).toEqual(tabs);
  });
});

describe('the rooms in the sidebar', () => {
  const rooms = () =>
    within(navs().sidebar.getByRole('list', { name: 'Rooms' }))
      .getAllByRole('link')
      .map((link) => link.getAttribute('aria-label') ?? link.textContent);

  it('stand in their own order, each with what is overdue in it', async () => {
    await open('/supplies');
    await waitFor(() => expect(rooms()).toEqual(['Kitchen, 1 overdue', 'Hallway']));
  });

  it.each(['replacements', 'coefficients'])('have no count without the %s', async (part) => {
    server.before = ({ path }) =>
      path.endsWith(part) ? new Response('{"error":"api.notAMember"}', { status: 403 }) : undefined;
    await open('/supplies');
    await waitFor(() => expect(rooms()).toEqual(['Kitchen', 'Hallway']));
    expect(navs().tabs.getByRole('link', { name: 'Supplies' })).toBeTruthy();
  });

  it('are not there when they did not arrive', async () => {
    server.before = ({ path }) =>
      path.endsWith('nodes')
        ? new Response('{"error":"api.notAMember"}', { status: 403 })
        : undefined;
    await open('/supplies');
    expect(navs().sidebar.queryByRole('list', { name: 'Rooms' })).toBeNull();
  });
});

describe('an address', () => {
  it('of nothing opens Supplies', async () => {
    const router = await open('/');
    expect(router.state.location.pathname).toBe('/supplies');
  });

  it.each(['/nowhere', '/rooms/one/two', '/home/settings/nothing'])(
    'the app does not know leads to a page: %s',
    async (address) => {
      const router = await open(address);
      await title('Page not found');
      expect(screen.getByRole('link', { name: 'Go to Supplies' })).toBeTruthy();
      expect(navs().sidebar.getByRole('link', { name: 'History' })).toBeTruthy();
      expect(router.state.location.pathname).toBe(address);
    },
  );

  it.each([
    [`/supplies?show=nonsense&room=${KITCHEN}`, 'Supplies', `/supplies?room=${KITCHEN}`],
    ['/supplies?show=overdue&by=5', 'Supplies', '/supplies?show=overdue'],
    [`/rooms/${KITCHEN}?by=room`, 'Kitchen', `/rooms/${KITCHEN}`],
    ['/history?year=last', 'History', '/history'],
    ['/history?year=2026', 'History', '/history?year=2026'],
  ])('with a wrong filter loses it alone: %s', async (address, name, corrected) => {
    const router = await open(address);
    await title(name);
    await waitFor(() => expect(router.state.location.href).toBe(corrected));
  });
});

describe('a new screen', () => {
  const press = (link: HTMLElement) => {
    link.focus();
    fireEvent.click(link);
  };

  it('puts focus on its title and names the page; the first one leaves focus alone', async () => {
    await open('/supplies');
    expect(document.activeElement).toBe(document.body);
    expect(document.title).toBe('Supplies · Renuix');

    press(navs().sidebar.getByRole('link', { name: 'History' }));
    const history = await title('History');
    await waitFor(() => expect(document.activeElement).toBe(history));
    expect(document.title).toBe('History · Renuix');
  });

  it('left by Back gives focus to the link that was followed', async () => {
    const router = await open('/nowhere');
    press(screen.getByRole('link', { name: 'Go to Supplies' }));
    await title('Supplies');

    act(() => router.history.back());
    await title('Page not found');
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Go to Supplies' })),
    );
  });

  it('left by Back gives focus to the title when the link stands in the sidebar', async () => {
    const router = await open('/supplies');
    press(navs().sidebar.getByRole('link', { name: 'History' }));
    await title('History');

    act(() => router.history.back());
    const supplies = await title('Supplies');
    await waitFor(() => expect(document.activeElement).toBe(supplies));
  });

  it('begins at its top, and Back returns to the same place', async () => {
    const router = await open('/supplies');
    vi.stubGlobal('scrollY', 400);
    fireEvent.scroll(document);
    press(navs().sidebar.getByRole('link', { name: 'History' }));
    await title('History');
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith(objectWithTop(0)));

    vi.stubGlobal('scrollY', 0);
    act(() => router.history.back());
    await title('Supplies');
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith(objectWithTop(400)));
  });

  it('is not what a filter makes: focus stays', async () => {
    const router = await open('/supplies');
    const link = navs().sidebar.getByRole('link', { name: 'History' });
    link.focus();
    await act(() => router.navigate({ to: '/supplies', search: { show: 'overdue' } }));
    expect(router.state.location.search).toEqual({ show: 'overdue' });
    expect(document.activeElement).toBe(link);
  });
});

it.each([HOME, FILTER, 'nobody'])('/rooms/%s is no place, and says so', async (nodeId) => {
  await open(`/rooms/${nodeId}`);
  await title('Place');
});

it('a slash at the end of an address is read as none, and capitals make another one', async () => {
  const router = await open('/supplies/?show=overdue');
  expect(router.state.location.href).toBe('/supplies?show=overdue');
  cleanup();
  await open('/Supplies');
  await title('Page not found');
});

it('a level that is not here yet leaves the page the name of the app', async () => {
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  render(<App {...createApp(createMemoryHistory({ initialEntries: [`/rooms/${KITCHEN}`] }))} />);
  await waitFor(() => expect(document.title).toBe('Renuix'));
});

it('a page left open counts what became overdue at midnight', async () => {
  vi.setSystemTime(new Date('2026-01-02T12:00:00'));
  await open('/supplies');
  await navs().sidebar.findByRole('link', { name: 'Kitchen' });
  vi.setSystemTime(T);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await navs().sidebar.findByRole('link', { name: 'Kitchen, 1 overdue' });
});

it('Back leaves the rooms where they were scrolled to', async () => {
  const router = await open('/supplies');
  const list = await navs().sidebar.findByRole('list', { name: 'Rooms' });
  list.scrollTop = 200;
  fireEvent.scroll(list);
  fireEvent.click(navs().sidebar.getByRole('link', { name: 'History' }));
  await title('History');
  list.scrollTop = 40;
  act(() => router.history.back());
  await title('Supplies');
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Supplies'));
  expect(list.scrollTop).toBe(40);
});

it('Back from a filter or an opened item leaves the rooms where they were scrolled to', async () => {
  const router = await open('/supplies');
  const list = await navs().sidebar.findByRole('list', { name: 'Rooms' });
  for (const search of [{ show: 'overdue' }, { item: FILTER }] as const) {
    list.scrollTop = 200;
    fireEvent.scroll(list);
    await act(() => router.navigate({ to: '/supplies', search }));
    list.scrollTop = 40;
    act(() => router.history.back());
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    await act(() => new Promise((next) => setTimeout(next, 20)));
    expect(list.scrollTop).toBe(40);
  }
});

it('a browser that cannot tell one change from another shows them at once', async () => {
  const start = vi.fn((update: () => Promise<void>) => ({ updateCallbackDone: update() }));
  Object.assign(document, { startViewTransition: start });
  vi.stubGlobal('CSS', { supports: () => false });
  const router = await open('/supplies');
  await act(() => router.navigate({ to: '/supplies', search: { show: 'overdue' } }));
  expect(start).not.toHaveBeenCalled();
  Reflect.deleteProperty(document, 'startViewTransition');
});

const objectWithTop = (top: number) => expect.objectContaining({ top });
