// @vitest-environment jsdom
import { homeFile, type Op } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, T, fakeServer } from '../home/fake-server';
import { forgetHomes } from '../home/use-home';

vi.setConfig({ testTimeout: 20_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;
type Plain = Record<string, unknown>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KITCHEN = id(10);
const FILTER = id(20);
const NEW_ITEM = id(21);
const HARD = id(50);
const NEW_COEFFICIENT = id(51);
const NAME = 'Flat in Podil';
/** The day of the fake clock, which the name of the file ends with. */
const DAY = '2026-12-23';

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const item = (server: Server, nodeId: string, name: string) =>
  write(server, {
    op: 'node.create',
    node: {
      id: nodeId,
      kind: 'consumable',
      parentId: KITCHEN,
      name,
      interval: { value: 180, unit: 'days' },
    },
  });
const logged = (server: Server, logId: string, consumableId: string) =>
  write(server, {
    op: 'replacement.log',
    replacement: {
      id: logId,
      consumableId,
      date: '2026-12-01',
      product: {},
      price: { amountMinor: 45_000, currency: 'UAH' },
    },
  });

/** A home with a room, an item that has a replacement with a price, and a coefficient. */
function world(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: NAME, currency: 'UAH' } });
  write(server, {
    op: 'coefficient.create',
    coefficient: { id: HARD, name: 'Hard water', factor: 0.8, scope: 'home' },
  });
  write(server, {
    op: 'node.create',
    node: { id: KITCHEN, kind: 'room', parentId: HOME, name: 'Kitchen' },
  });
  item(server, FILTER, 'Filter');
  logged(server, id(30), FILTER);
  return server;
}

let server: Server;
const serve = (next: Server) => {
  server = next;
  // The page keeps the time of the fake clock, which the server's own must not fall behind.
  server.now = Date.now();
};
const pages: Page[] = [];
const view = { width: 360 };
const matches = (query: string) => {
  const found = /([\d.]+)(rem|px)/.exec(query);
  return found ? view.width >= Number(found[1]) * (found[2] === 'rem' ? 16 : 1) : false;
};
/** What the page asked of the server, by path. */
const asked: string[] = [];
/** What was made into a file, and what was told to download one. */
const blobs: Blob[] = [];
const downloads: { name: string; href: string }[] = [];
const urls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

beforeEach(() => {
  vi.useFakeTimers({ now: T, shouldAdvanceTime: true });
  serve(world());
  asked.length = 0;
  blobs.length = 0;
  downloads.length = 0;
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    asked.push(path);
    return server.fetch(path, init);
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
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
  // jsdom saves nothing and has no URL for a Blob: what a download would do is caught here.
  URL.createObjectURL = (blob) => {
    blobs.push(blob as Blob);
    return `blob:https://renuix.test/file-${blobs.length}`;
  };
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ name: this.download, href: this.href });
  });
});
afterEach(() => {
  cleanup();
  // A closed page takes its unsent changes with it, or the next test's server would get them.
  pages.splice(0).forEach(({ queryClient }) => forgetHomes(queryClient));
  onlineManager.setOnline(true);
  sessionStorage.clear();
  localStorage.clear();
  URL.createObjectURL = urls.create;
  URL.revokeObjectURL = urls.revoke;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What waits for the server to answer, or for the page to read again. */
const LEAVES = { timeout: 3000 };
/** Longer than a read that does not answer is asked again in silence. */
const SILENCE = 10_000;
const DOWNLOAD = 'Download your data';
const HOLDS = 'Rooms, items and the history of replacements in one JSON file.';
const NOT_MADE = 'The file was not made.';

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
const press = (target: HTMLElement) => {
  act(() => target.focus());
  fireEvent.click(target);
};

/** The app at an address, with nothing waited for. */
function show(address: string, width = 360) {
  view.width = width;
  const app = createApp(createMemoryHistory({ initialEntries: [address] }));
  pages.push(app);
  render(<App {...app} />);
  return app;
}
const button = (name = DOWNLOAD) => screen.getByRole('button', { name });
/** The page, once the app has read the home: what it asks of the server from here on is the press's. */
async function open(address = '/home/settings/data', width = 360, name = DOWNLOAD) {
  const app = show(address, width);
  await screen.findByRole('button', { name }, LEAVES);
  await waitFor(() => expect(asked).toContain(`/homes/${HOME}/coefficients`), LEAVES);
  await pass(200);
  asked.length = 0;
  return app;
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

/** What the Blob that was saved holds. */
async function made(): Promise<Plain> {
  const blob = blobs.at(-1)!;
  const text =
    typeof blob.text === 'function'
      ? await blob.text()
      : await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.readAsText(blob);
        });
  return JSON.parse(text) as Plain;
}
const namesIn = (file: Plain) => (file.nodes as Plain[]).map(({ name }) => name);

describe('the page', () => {
  it.each([360, 768, 1440])(
    'says what the file holds, with the button under it, at %i',
    async (width) => {
      await open('/home/settings/data', width);
      expect(follows(screen.getByText(HOLDS), button())).toBe(true);
    },
  );

  it('says it in Ukrainian', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    await open('/home/settings/data', 360, 'Завантажити дані');
    expect(screen.getByText('Кімнати, речі та історія замін одним файлом JSON.')).toBeTruthy();
  });
});

describe('a press', () => {
  it('reads the four parts of the home afresh', async () => {
    await open();
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    for (const path of [
      '/homes',
      ...['replacements', 'nodes', 'coefficients'].map((part) => `/homes/${HOME}/${part}`),
    ])
      expect(asked).toContain(path);
  });

  it('is busy while the file is made, and saves it once it is', async () => {
    await open();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    server.late = async ({ path }) => {
      if (path.endsWith('/replacements')) await held;
    };
    press(button());
    await waitFor(() => expect(button().getAttribute('aria-busy')).toBe('true'), LEAVES);
    await pass(1000);
    expect(downloads).toEqual([]);
    expect(button().getAttribute('aria-busy')).toBe('true');

    release();
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    expect(button().getAttribute('aria-busy')).toBeNull();
  });

  it('saves a Blob under a link that downloads it, named by the home and the day', async () => {
    await open();
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    expect(blobs).toHaveLength(1);
    expect(downloads).toEqual([
      { name: `Renuix ${NAME} ${DAY}.json`, href: 'blob:https://renuix.test/file-1' },
    ]);
  });

  it('puts into it what homeFile makes of the home: its parts and the version of its format', async () => {
    await open();
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    const file = await made();
    expect(file).toMatchObject({ app: 'Renuix', formatVersion: 1 });
    expect(file.home).toMatchObject({ id: HOME, name: NAME, currency: 'UAH' });
    expect(namesIn(file)).toEqual(['Kitchen', 'Filter']);
    expect(file.replacements).toHaveLength(1);
    expect(file.coefficients).toHaveLength(1);
    expect(Math.abs(Date.parse(file.exportedAt as string) - T)).toBeLessThan(60_000);
    expect(file).toStrictEqual(homeFile(server.state, file.exportedAt as string));
  });

  it('holds the home alone when there is nothing else', async () => {
    serve(fakeServer());
    write(server, { op: 'home.create', home: { id: HOME, name: NAME, currency: 'UAH' } });
    await open();
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    const file = await made();
    expect(file).toMatchObject({ nodes: [], replacements: [], coefficients: [] });
    expect(file.home).toMatchObject({ name: NAME });
  });

  it('holds what another device wrote since the page was opened', async () => {
    await open();
    item(server, NEW_ITEM, 'Towel');
    logged(server, id(31), NEW_ITEM);
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    const file = await made();
    expect(namesIn(file)).toContain('Towel');
    expect(file.replacements).toHaveLength(2);
    expect(file).toStrictEqual(homeFile(server.state, file.exportedAt as string));
  });

  it('holds it too when the clock of this device was set back since', async () => {
    await open();
    item(server, NEW_ITEM, 'Towel');
    vi.setSystemTime(T - 600_000);
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    expect(namesIn(await made())).toContain('Towel');
  });

  it('holds a change made here that is not sent yet', async () => {
    const user = userEvent.setup({
      advanceTimers: (ms) => vi.advanceTimersByTime(ms),
      pointerEventsCheck: 0,
    });
    await open('/home/settings/home', 1440, 'Change the home');
    server.before = ({ path }) => (path === '/mutations' ? 'silent' : undefined);
    press(screen.getByRole('button', { name: 'Change the home' }));
    const form = await screen.findByRole('dialog', { name: 'Change the home' }, LEAVES);
    const name = within(form).getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Renamed');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(
      () => expect(screen.queryAllByRole('dialog', { hidden: true })).toHaveLength(0),
      LEAVES,
    );
    expect(server.state.home?.value.name).toBe(NAME);

    const tabs = screen.getByRole('navigation', { name: 'Settings' });
    press(within(tabs).getByRole('link', { name: 'Data' }));
    press(await screen.findByRole('button', { name: DOWNLOAD }, LEAVES));
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    expect((await made()).home).toMatchObject({ name: 'Renamed' });
    expect(downloads[0]!.name).toBe(`Renuix Renamed ${DAY}.json`);
  });

  it('releases the address of the Blob once it is saved', async () => {
    await open();
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    await pass(60_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:https://renuix.test/file-1');
  });
});

describe('a file that names no record it lacks', () => {
  // Another device writes just after the first of two parts is answered. What the first part lacks
  // may be named by the second only if the second is read first.
  it('has every replacement\u2019s item among the nodes, whatever is written between the reads', async () => {
    await open();
    let isWritten = false;
    server.late = async ({ path }) => {
      if (isWritten || !/\/(nodes|replacements)$/.test(path)) return;
      isWritten = true;
      item(server, NEW_ITEM, 'Towel');
      logged(server, id(31), NEW_ITEM);
    };
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    const file = await made();
    const known = (file.nodes as Plain[]).map((one) => one.id);
    for (const { consumableId } of file.replacements as Plain[])
      expect(known).toContain(consumableId);
  });

  it('has it when a part is read again, for the page itself, while the file is made', async () => {
    const { queryClient } = await open();
    let isWritten = false;
    server.late = async ({ path }) => {
      if (isWritten || !path.endsWith('/coefficients')) return;
      isWritten = true;
      item(server, NEW_ITEM, 'Towel');
      logged(server, id(31), NEW_ITEM);
      await queryClient.invalidateQueries({ queryKey: ['homes', HOME, 'replacements'] });
    };
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    const file = await made();
    expect(file.replacements).toHaveLength(2);
    expect(namesIn(file)).toContain('Towel');
  });

  it('has every coefficient of an item among the coefficients, whatever is written between the reads', async () => {
    await open();
    let isWritten = false;
    server.late = async ({ path }) => {
      if (isWritten || !/\/(nodes|coefficients)$/.test(path)) return;
      isWritten = true;
      write(server, {
        op: 'coefficient.create',
        coefficient: { id: NEW_COEFFICIENT, name: 'Family', factor: 1.25, scope: 'item' },
      });
      write(server, {
        op: 'node.update',
        nodeId: FILTER,
        fields: { coefficientIds: [NEW_COEFFICIENT] },
      });
    };
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    const file = await made();
    const known = (file.coefficients as Plain[]).map((one) => one.id);
    for (const { coefficientIds = [] } of file.nodes as { coefficientIds?: string[] }[])
      for (const one of coefficientIds) expect(known).toContain(one);
  });
});

describe('a file is never made from a part of the data', () => {
  const PARTS = ['homes', 'replacements', 'nodes', 'coefficients'] as const;
  const isPart = (path: string, part: string) =>
    part === 'homes' ? path === '/homes' : path.endsWith(`/${part}`);
  const HOWS = ['is refused', 'finds the server down'] as const;
  const breaking = (part: string, how: (typeof HOWS)[number]) => {
    server.before = ({ path }) => {
      if (!isPart(path, part)) return undefined;
      return how === 'is refused'
        ? new Response('{"error":"api.unavailable"}', { status: 503 })
        : 'down';
    };
  };

  it.each(PARTS.flatMap((part) => HOWS.map((how) => [part, how] as const)))(
    'when the %s read %s: nothing is saved, and the alert under the button says why, until a press that works',
    async (part, how) => {
      await open();
      breaking(part, how);
      press(button());
      await pass(SILENCE);

      const alert = await alertSaying(NOT_MADE);
      expect(alert.textContent).toContain(`${NOT_MADE} The server isn't responding.`);
      expect(follows(button(), alert)).toBe(true);
      expect(downloads).toEqual([]);
      expect(blobs).toEqual([]);

      server.before = () => undefined;
      press(button());
      await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
      expect(screen.queryByText(new RegExp(NOT_MADE))).toBeNull();
      expect((await made()).formatVersion).toBe(1);
    },
  );

  it.each(PARTS)(
    'when the session ended at the %s read: nothing is saved, and Sign in is offered',
    async (part) => {
      await open();
      server.before = ({ path }) =>
        isPart(path, part)
          ? new Response('{"error":"auth.sessionExpired"}', { status: 401 })
          : undefined;
      press(button());
      await pass(SILENCE);

      const alert = await alertSaying(NOT_MADE);
      expect(alert.textContent).toContain(`${NOT_MADE} Your session has ended. Sign in again.`);
      expect(within(alert).getByRole('button', { name: 'Sign in' })).toBeTruthy();
      expect(downloads).toEqual([]);
      expect(blobs).toEqual([]);
    },
  );

  it('with no connection is said at once, with nothing asked, and a press once it is back saves', async () => {
    await open();
    act(() => onlineManager.setOnline(false));
    press(button());
    const alert = await alertSaying(NOT_MADE);
    expect(alert.textContent).toContain(`${NOT_MADE} The server isn't responding.`);
    expect(asked).toEqual([]);
    expect(downloads).toEqual([]);

    act(() => onlineManager.setOnline(true));
    press(button());
    await waitFor(() => expect(downloads).toHaveLength(1), LEAVES);
    expect(screen.queryByText(new RegExp(NOT_MADE))).toBeNull();
  });

  it('is said at once when the connection goes while the file is made', async () => {
    await open();
    server.before = ({ path }) => (isPart(path, 'nodes') ? 'silent' : undefined);
    press(button());
    await waitFor(() => expect(asked).toContain(`/homes/${HOME}/nodes`), LEAVES);
    act(() => onlineManager.setOnline(false));
    await alertSaying(NOT_MADE);
    expect(button().getAttribute('aria-busy')).toBeNull();
    expect(downloads).toEqual([]);
  });

  it('says it in Ukrainian', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    await open('/home/settings/data', 360, 'Завантажити дані');
    server.before = ({ path }) => (isPart(path, 'nodes') ? 'down' : undefined);
    press(button('Завантажити дані'));
    await pass(SILENCE);
    const alert = await alertSaying('Файл не створено.');
    expect(alert.textContent).toContain('Файл не створено. Сервер не відповідає.');
    expect(downloads).toEqual([]);
  });
});
