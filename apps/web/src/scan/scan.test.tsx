// @vitest-environment jsdom
import type { Consumable, Op } from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { createBrowserHistory } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, createApp } from '../app';
import { HOME, T, fakeServer } from '../home/fake-server';
import { forgetHomes } from '../home/use-home';
import type { Reader, Seen } from './reader';

// Reading a barcode with the camera [Forms and organising, Reading a barcode with the camera]: the
// whole app on the made-up server, with a camera and a reader that this file holds in its hand. The
// reader itself is tried on pictures in reader.test.ts.
const { loadReader } = vi.hoisted(() => ({ loadReader: vi.fn<() => Promise<Reader>>() }));
vi.mock('./reader', () => ({ loadReader }));

// A test walks several controls by the keys, and waits for a camera, a reader and a refusal.
vi.setConfig({ testTimeout: 30_000 });

type Server = ReturnType<typeof fakeServer>;
type Page = ReturnType<typeof createApp>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BEDROOM = id(10);
const KITCHEN = id(11);
const CLOSET = id(20);
const PANTRY = id(21);
const FILTER = id(30);
const TOWEL = id(31);
const HEAT = id(50);

// Codes with a right check digit: an EAN-13, an EAN-8, another EAN-13, and a UPC-A as core keeps it.
const A = '4006381333931';
const B = '96385074';
const C = '5901234123457';
const UPC = '0036000291452';
/** A code's digits as a screen reader is given them. */
const spelt = (code: string) => [...code].join(' ');

const write = (server: Server, body: object) =>
  server.writes((base) => ({ ...base, ...body }) as Op);
const make = (server: Server, kind: string, nodeId: string, parentId: string, name: string) =>
  write(server, { op: 'node.create', node: { id: nodeId, kind, parentId, name } });
const item = (server: Server, nodeId: string, parentId: string, name: string, extra: object = {}) =>
  write(server, {
    op: 'node.create',
    node: {
      id: nodeId,
      kind: 'consumable',
      parentId,
      name,
      interval: { value: 100, unit: 'days' },
      ...extra,
    },
  });

// Bedroom > Closet > Filter    Acme, with the barcode A
// Kitchen > Pantry > Towel     nothing to fit
// The home's coefficient: Hot weather × 0.6, for single items.
function world(): Server {
  const server = fakeServer();
  write(server, { op: 'home.create', home: { id: HOME, name: 'Home', currency: 'UAH' } });
  make(server, 'room', BEDROOM, HOME, 'Bedroom');
  make(server, 'room', KITCHEN, HOME, 'Kitchen');
  make(server, 'place', CLOSET, BEDROOM, 'Closet');
  make(server, 'place', PANTRY, KITCHEN, 'Pantry');
  write(server, {
    op: 'coefficient.create',
    coefficient: { id: HEAT, name: 'Hot weather', factor: 0.6, scope: 'item' },
  });
  item(server, FILTER, CLOSET, 'Filter', { brand: 'Acme', ean: A });
  item(server, TOWEL, PANTRY, 'Towel');
  return server;
}

let server: Server;
const requests: { path: string; body?: unknown }[] = [];
const pages: Page[] = [];
const view = { width: 1440 };
const matches = (query: string) => {
  const found = /([\d.]+)(rem|px)/.exec(query);
  return found ? view.width >= Number(found[1]) * (found[2] === 'rem' ? 16 : 1) : false;
};

// What the camera is: a stream with one video track, which stops when it is told to and can end by
// itself. Its events are real.
class Track extends EventTarget {
  readonly kind = 'video';
  readyState = 'live';
  readonly settings: MediaTrackSettings;
  stop = vi.fn(() => {
    this.readyState = 'ended';
  });
  constructor(settings: MediaTrackSettings) {
    super();
    this.settings = settings;
  }
  getSettings = () => this.settings;
  /** The camera is taken away, or pulled out. */
  end() {
    this.readyState = 'ended';
    this.dispatchEvent(new Event('ended'));
  }
}
function makeCamera(facing: string) {
  const track = new Track({ facingMode: facing, width: 1280, height: 720 });
  const stream = Object.assign(new EventTarget(), {
    id: 'stream',
    active: true,
    getTracks: () => [track],
    getVideoTracks: () => [track],
    getAudioTracks: () => [],
  }) as unknown as MediaStream;
  return { stream, track };
}

/** Every camera that was given, in the order it was. */
const cameras: ReturnType<typeof makeCamera>[] = [];
const lastCamera = () => cameras.at(-1)!;
const getUserMedia = vi.fn<(constraints?: MediaStreamConstraints) => Promise<MediaStream>>();
const askPermission = vi.fn<(descriptor: PermissionDescriptor) => Promise<PermissionStatus>>();
let permission: PermissionState = 'granted';

/** The camera is given at once. */
function gives(facing = 'environment') {
  getUserMedia.mockImplementation(async () => {
    const camera = makeCamera(facing);
    cameras.push(camera);
    return camera.stream;
  });
}
/** The browser says no, or that there is none, by the name its error has. */
const answers = (name: string) =>
  getUserMedia.mockImplementation(() => Promise.reject(new DOMException('', name)));
const hangs = () => getUserMedia.mockImplementation(() => new Promise<MediaStream>(() => {}));
/** The next question is left unanswered until `grant` is called. */
function waits() {
  let grant = () => {};
  getUserMedia.mockImplementationOnce(
    () =>
      new Promise<MediaStream>((resolve) => {
        grant = () => {
          const camera = makeCamera('environment');
          cameras.push(camera);
          resolve(camera.stream);
        };
      }),
  );
  return { grant: () => grant() };
}

// What the reader sees, once per picture: `sights` one after another, then `sight` for as long as it
// is wanted. A read takes a little time, as a real one does.
const CORNERS = [
  { x: 100, y: 90 },
  { x: 540, y: 90 },
  { x: 540, y: 390 },
  { x: 100, y: 390 },
];
const seen = (code: string): Seen => ({ code, corners: CORNERS });
/** A QR code, or a parcel's label: seen, and not a product's. */
const NOT_A_PRODUCT: Seen = {};
let sight: Seen | undefined;
const sights: (Seen | undefined)[] = [];
const readVideo = vi.fn<Reader['readVideo']>(async () => {
  await new Promise((resolve) => setTimeout(resolve, 10));
  return sights.length > 0 ? sights.shift() : sight;
});
const reader: Reader = { readFrame: vi.fn<Reader['readFrame']>(async () => undefined), readVideo };

/** The page is out of sight, or back. */
function hide(isHidden: boolean) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (isHidden ? 'hidden' : 'visible'),
  });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => isHidden });
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
}

type WithStream = HTMLMediaElement & { held?: MediaStream | null };
beforeEach(() => {
  vi.useFakeTimers({ now: T, shouldAdvanceTime: true });
  server = world();
  // The page keeps the time of the fake clock, which the server's own must not fall behind.
  server.now = Date.now();
  requests.length = 0;
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    requests.push({ path, body: init?.body });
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
  // Radix asks the pointer questions jsdom has no answer for, and scrolls the chosen row in.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);

  // jsdom has no camera, no permissions and no playing: a picture is on once it is given a stream.
  cameras.length = 0;
  permission = 'granted';
  getUserMedia.mockReset();
  gives();
  askPermission.mockReset();
  askPermission.mockImplementation(
    async () =>
      Object.assign(new EventTarget(), { state: permission, name: 'camera' }) as PermissionStatus,
  );
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  Object.defineProperty(navigator, 'permissions', {
    configurable: true,
    value: { query: askPermission },
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
    configurable: true,
    get(this: WithStream) {
      return this.held ?? null;
    },
    set(this: WithStream, stream: MediaStream | null) {
      this.held = stream;
      if (!stream) return;
      void Promise.resolve().then(() => {
        for (const name of ['loadedmetadata', 'loadeddata', 'canplay', 'playing'])
          this.dispatchEvent(new Event(name));
      });
    },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(1280);
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(720);

  sight = undefined;
  sights.length = 0;
  readVideo.mockClear();
  loadReader.mockReset();
  loadReader.mockImplementation(async () => reader);
});
afterEach(() => {
  cleanup();
  // A closed page takes its unsent changes with it, or the next test's server would get them.
  for (const { queryClient, router } of pages.splice(0)) {
    forgetHomes(queryClient);
    router.history.destroy();
  }
  onlineManager.setOnline(true);
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'mediaDevices');
  Reflect.deleteProperty(navigator, 'permissions');
  Reflect.deleteProperty(HTMLMediaElement.prototype, 'srcObject');
  Reflect.deleteProperty(document, 'visibilityState');
  Reflect.deleteProperty(document, 'hidden');
});

/** What waits for the server to answer, or for the page to read again. */
const LEAVES = { timeout: 3000 };
const GROUPING = /^(By status|By place|No groups|За станом|За місцями|Без груп)$/;
const IN_CLOSET = `/rooms/${CLOSET}`;

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Until `ms` after `since`, which was read off the clock. */
const passTo = (since: number, ms: number) => pass(Math.max(0, since + ms - Date.now()));

const title = (name: string) => screen.findByRole('heading', { level: 1, name, hidden: true });
/** On the browser's own history, for a form holds Back on no other. */
function appAt(address: string) {
  window.history.replaceState(null, '', address);
  return createApp(createBrowserHistory());
}
const goBack = () => act(async () => window.history.back());
/** The app at an address, once its title and its list are there. */
async function open(address: string, name: string, width = 1440, isStrict = false) {
  view.width = width;
  const app = appAt(address);
  pages.push(app);
  render(<App {...app} />, { wrapper: isStrict ? StrictMode : undefined });
  await title(name);
  await screen.findByRole('button', { name: GROUPING, hidden: true }, { timeout: 2000 });
  return app;
}
/** The card of an item at its own address: a panel from 1200, a sheet below. */
async function openCard(itemId: string, name: string, width = 1440, heading = 'Supplies') {
  view.width = width;
  const app = appAt(`/supplies?item=${itemId}`);
  pages.push(app);
  render(<App {...app} />);
  await title(heading);
  const card = await screen.findByRole(width >= 1200 ? 'region' : 'dialog', { name }, LEAVES);
  return { app, card };
}

const main = () => screen.getByRole('main', { hidden: true });
const inMain = (name: string) => within(main()).getByRole('button', { name, hidden: true });
const words = (text: string | null) => (text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Whitespace left out, so what stands in one element and what stands in two read alike; and the
 *  apostrophe the one it is written with. */
const squash = (text: string | null) => (text ?? '').replace(/['’]/g, '’').replace(/\s+/g, '');

type User = ReturnType<typeof userEvent.setup>;
// Radix sets pointer-events: none on the body while a form is open, and the check, which looks up
// the tree, would refuse a click inside the form.
const person = (): User =>
  userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms), pointerEventsCheck: 0 });
const press = (target: HTMLElement) => {
  act(() => target.focus());
  fireEvent.click(target);
};
async function typeInto(user: User, input: HTMLElement, text: string) {
  await user.clear(input);
  if (text) await user.type(input, text);
}

const formOf = (name: string) => screen.findByRole('dialog', { name }, LEAVES);
const formGone = () =>
  waitFor(() => expect(screen.queryAllByRole('dialog', { hidden: true })).toHaveLength(0), LEAVES);
const box = (form: HTMLElement, label: string) =>
  within(form).getByRole<HTMLInputElement>('textbox', { name: label });
const whereBox = (form: HTMLElement) => within(form).getByRole('button', { name: /^Where/ });
const submit = (user: User, form: HTMLElement, name = 'Add') =>
  user.click(within(form).getByRole('button', { name }));
async function openMore(user: User, form: HTMLElement) {
  const button = within(form).getByRole('button', { name: 'More' });
  if (button.getAttribute('aria-expanded') !== 'true') await user.click(button);
  await within(form).findByRole('textbox', { name: 'Barcode' });
}

// What the server holds and was sent.
const stored = (name: string) =>
  Object.values(server.state.nodes).find(({ value }) => value.name === name)?.value as
    Consumable | undefined;
const sentOf = <Kind extends Op['op']>(kind: Kind) =>
  server.batches.flat().filter((op): op is Extract<Op, { op: Kind }> => op.op === kind);

// ---- The forms, the button and the step ----

const SCAN = 'Scan the barcode';
const scanIn = (form: HTMLElement) => within(form).getByRole('button', { name: SCAN });
const scanNow = () => screen.getByRole('button', { name: SCAN });
const stepOf = (name = SCAN) => screen.findByRole('dialog', { name }, LEAVES);
const stepGone = (name = SCAN) =>
  waitFor(
    () => expect(screen.queryAllByRole('dialog', { name, hidden: true })).toHaveLength(0),
    LEAVES,
  );
const picture = (step: HTMLElement) => within(step).queryByLabelText('What the camera sees');
const buttonOf = (step: HTMLElement, name: string) => within(step).getByRole('button', { name });
const titleOf = (step: HTMLElement, name = SCAN) => within(step).getByRole('heading', { name });

interface Opened {
  app: Page;
  form: HTMLElement;
}
type Begin = (user: User, width?: number) => Promise<Opened>;

/** The form of a new item in the closet, as a person fills it before the barcode, with More open. */
const newItem: Begin = async (user, width = 1440) => {
  const app = await open(IN_CLOSET, 'Closet', width);
  press(inMain('Add'));
  const form = await formOf('New item');
  await user.type(box(form, 'Name'), 'Hammock');
  await typeInto(user, box(form, 'Interval, days'), '60');
  await openMore(user, form);
  return { app, form };
};
/** The form of an item that exists: the towel has no barcode, the filter has. */
async function changeOf(itemId: string, name: string, width = 1440): Promise<Opened> {
  const { app, card } = await openCard(itemId, name, width);
  press(within(card).getByRole('button', { name: 'Edit' }));
  return { app, form: await formOf('Change the item') };
}
const changeItem: Begin = (_, width) => changeOf(TOWEL, 'Towel', width);
const changeFilter: Begin = (_, width) => changeOf(FILTER, 'Filter', width);
const FORMS: [name: string, begin: Begin][] = [
  ['New item', newItem],
  ['Change the item', changeItem],
];

/** The press that opens the camera, and the step it opens. */
async function scanning(form: HTMLElement, name = SCAN) {
  press(within(form).getByRole('button', { name }));
  return stepOf(name);
}
/** Until the digits of `code` stand in the step; the moment they were seen, on the clock. */
async function untilShown(step: HTMLElement, code: string) {
  for (let spent = 0; spent < 4000 && !step.textContent?.includes(code); spent += 50)
    await pass(50);
  expect(step.textContent).toContain(code);
  return Date.now();
}
/** The code is seen for as long as it is wanted, and read. The form is not waited for. */
async function reads(step: HTMLElement, code: string) {
  sight = seen(code);
  return untilShown(step, code);
}
/** The same, and the form that comes back by itself. */
async function readInto(step: HTMLElement, code: string, name: string) {
  await reads(step, code);
  await pass(1000);
  return formOf(name);
}
const onScanButton = () => waitFor(() => expect(document.activeElement).toBe(scanNow()), LEAVES);

/** The innermost thing under `root` whose words hold `said`; null when none does. */
function sayer(root: ParentNode, said: string) {
  const holds = [...root.querySelectorAll<HTMLElement>('*')].filter((one) =>
    squash(one.textContent).includes(squash(said)),
  );
  return holds.find((one) => !holds.some((other) => other !== one && one.contains(other))) ?? null;
}
const says = (root: ParentNode, said: string) => sayer(root, said) !== null;
const LIVE = '[aria-live], [role="status"], [role="alert"]';
/** How an element is said to a screen reader: by an alert, or by a polite region; or not at all. */
function liveOf(element: Element) {
  const region = element.closest(LIVE);
  if (!region || region.getAttribute('aria-live') === 'off') return undefined;
  return region.getAttribute('role') === 'alert' || region.getAttribute('aria-live') === 'assertive'
    ? 'alert'
    : 'polite';
}
/** Each place in the document that says `said`, and how it is said. */
function spokenAs(said: string) {
  const holds = [...document.body.querySelectorAll<HTMLElement>('*')].filter((one) =>
    squash(one.textContent).includes(squash(said)),
  );
  return holds
    .filter((one) => !holds.some((other) => other !== one && one.contains(other)))
    .map(liveOf);
}

/** What is put into a live region from now on, and whether the step was still open as it was. */
function listen() {
  const heard: { text: string; stepIsOpen: boolean }[] = [];
  const add = (region: Element | null) => {
    const text = region?.textContent ?? '';
    if (text.trim())
      heard.push({ text, stepIsOpen: screen.queryByRole('dialog', { name: SCAN }) !== null });
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') add(record.target.parentElement?.closest(LIVE) ?? null);
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) add(node.parentElement?.closest(LIVE) ?? null);
        else {
          add(node.closest(LIVE));
          node.querySelectorAll(LIVE).forEach(add);
        }
      }
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  return {
    heard,
    /** Everything said, as words. */
    all: () => words(heard.map(({ text }) => text).join(' ')),
    /** What was said that holds `said`. */
    saying: (said: string) => heard.filter(({ text }) => words(text).includes(words(said))),
    stop: () => observer.disconnect(),
  };
}

/** Whether the barcode has just come in. */
const isMarked = (form: HTMLElement) => box(form, 'Barcode').closest('.mark-field') !== null;
const markEnds = (form: HTMLElement) =>
  fireEvent(box(form, 'Barcode'), new Event('webkitAnimationEnd', { bubbles: true }));

/** The line under a field that says what its barcode was, "It was …", with Undo. */
const wasLine = (form: HTMLElement, code: string) => sayer(form, `It was ${code}.`);
const undoIn = (form: HTMLElement) => within(form).queryByRole('button', { name: 'Undo' });

// ---- The button ----

describe('the button', () => {
  it.each([360, 768, 1440])(
    'is in the barcode field of a new item at %i, whether the field is empty or filled',
    async (width) => {
      const user = person();
      const { form } = await newItem(user, width);
      const field = box(form, 'Barcode');
      expect(field.parentElement!.contains(scanIn(form))).toBe(true);
      await user.type(field, A);
      expect(field.parentElement!.contains(scanIn(form))).toBe(true);
    },
  );

  it.each([
    [360, changeItem, ''],
    [768, changeFilter, A],
    [1440, changeItem, ''],
    [1440, changeFilter, A],
  ])(
    'is in the barcode field of the form of an item that exists, at %i, empty or filled',
    async (width, begin, value) => {
      const { form } = await begin(person(), width);
      const field = box(form, 'Barcode');
      expect(field.value).toBe(value);
      expect(field.parentElement!.contains(scanIn(form))).toBe(true);
    },
  );

  it.each(FORMS)(
    'asks for no camera and loads no reader when %s opens or its barcode is focused, and does both when pressed',
    async (_, begin) => {
      const user = person();
      const { form } = await begin(user);
      await user.click(box(form, 'Barcode'));
      act(() => box(form, 'Barcode').focus());
      await pass(1500);
      expect(getUserMedia).not.toHaveBeenCalled();
      expect(loadReader).not.toHaveBeenCalled();

      await scanning(form);
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      expect(loadReader).toHaveBeenCalledTimes(1);
    },
  );

  it('asks for the camera that faces away, if there is one, and for no sound', async () => {
    const { form } = await newItem(person());
    await scanning(form);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    const [constraints] = getUserMedia.mock.calls[0]!;
    expect(constraints?.video).toMatchObject({ facingMode: { ideal: 'environment' } });
    expect(constraints?.audio ?? false).toBe(false);
  });

  it('opens the camera in the form’s place, with the focus on its title', async () => {
    const { form } = await newItem(person());
    const step = await scanning(form);
    await waitFor(() => expect(document.activeElement).toBe(titleOf(step)), LEAVES);
    expect(screen.queryByRole('dialog', { name: 'New item' })).toBeNull();
    await waitFor(() => expect(picture(step)).not.toBeNull(), LEAVES);
    const video = picture(step) as HTMLVideoElement;
    expect(video.tagName).toBe('VIDEO');
    expect(video.srcObject).toBe(lastCamera().stream);
  });

  it('sends nothing of what the camera sees anywhere, and nothing at all before Save', async () => {
    const { form } = await newItem(person());
    await pass(2000);
    requests.length = 0;
    const step = await scanning(form);
    await readInto(step, A, 'New item');
    await pass(2000);
    // The page reads the home again by itself; nothing goes with it.
    expect(requests.filter(({ path, body }) => body || path.includes(A))).toEqual([]);
    expect(server.batches).toEqual([]);
  });
});

// ---- A read ----

describe('a read', () => {
  const CODES = [
    ['an EAN-13', A],
    ['an EAN-8', B],
    ['a UPC-A in its 13 digits', UPC],
  ];
  const MATRIX = FORMS.flatMap(([name, begin]) =>
    CODES.map(([kind, code]): [string, string, string, Begin] => [name, kind!, code!, begin]),
  );

  it.each(MATRIX)(
    'in %s puts %s into the field, and gives the form back as it was',
    async (name, _, code, begin) => {
      const user = person();
      const { form } = await begin(user);
      if (name === 'New item') {
        await typeInto(user, box(form, 'Brand'), 'Acme');
        await user.click(within(form).getByRole('checkbox', { name: /Hot weather/ }));
      }
      const step = await scanning(form);
      await reads(step, code);
      // The picture stops, the digits stand in the place of the words, and the form waits a moment.
      expect(buttonOf(step, 'Type the digits')).toBeTruthy();
      await pass(350);
      expect(screen.queryByRole('dialog', { name })).toBeNull();
      expect(step.textContent).toContain(code);

      await pass(650);
      const back = await formOf(name);
      expect(box(back, 'Barcode').value).toBe(code);
      await onScanButton();
      if (name === 'New item') {
        expect(box(back, 'Name').value).toBe('Hammock');
        expect(box(back, 'Interval, days').value).toBe('60');
        expect(whereBox(back).textContent).toBe('Bedroom › Closet');
        expect(box(back, 'Brand').value).toBe('Acme');
        expect(
          within(back).getByRole<HTMLInputElement>('checkbox', { name: /Hot weather/ }).checked,
        ).toBe(true);
      }
    },
  );

  it('does not take a code seen once', async () => {
    const { form } = await newItem(person());
    const step = await scanning(form);
    sights.push(seen(A));
    await pass(2500);
    expect(step.textContent).not.toContain(A);
    expect(screen.queryByRole('dialog', { name: 'New item' })).toBeNull();
    expect(readVideo.mock.calls.length).toBeGreaterThan(1);
  });

  it('does not take two different codes one after the other', async () => {
    const { form } = await newItem(person());
    const step = await scanning(form);
    sights.push(seen(A), seen(B), seen(A), seen(B));
    await pass(2500);
    expect(step.textContent).not.toContain(A);
    expect(step.textContent).not.toContain(B);
    expect(screen.queryByRole('dialog', { name: 'New item' })).toBeNull();
  });

  it('takes the code that is seen in two pictures running, whatever was seen before it', async () => {
    const { form } = await newItem(person());
    const step = await scanning(form);
    sights.push(seen(A), seen(B), seen(B));
    await untilShown(step, B);
    expect(step.textContent).not.toContain(A);
  });

  it('reads the picture that is on the screen', async () => {
    const { form } = await newItem(person());
    const step = await scanning(form);
    await pass(500);
    expect(readVideo).toHaveBeenCalled();
    expect(readVideo.mock.calls[0]![0]).toBe(picture(step));
  });

  it('turns the camera off as the code is read, and reads no more', async () => {
    const { form } = await newItem(person());
    const step = await scanning(form);
    await pass(300);
    expect(lastCamera().track.stop).not.toHaveBeenCalled();
    await reads(step, A);
    await pass(100);
    expect(lastCamera().track.stop).toHaveBeenCalled();
    await formOf('New item');
    const before = readVideo.mock.calls.length;
    await pass(1500);
    expect(readVideo.mock.calls).toHaveLength(before);
  });

  it.each(FORMS)('saves nothing by itself, and Save of %s keeps the code', async (name, begin) => {
    const user = person();
    const { form } = await begin(user);
    const step = await scanning(form);
    const back = await readInto(step, A, name);
    await pass(1500);
    expect(server.batches).toEqual([]);

    await submit(user, back, name === 'New item' ? 'Add' : 'Save');
    await formGone();
    const saved = name === 'New item' ? 'Hammock' : 'Towel';
    await waitFor(() => expect(stored(saved)?.ean).toBe(A), LEAVES);
    if (name === 'Change the item')
      expect(sentOf('node.update')[0]!.fields).toMatchObject({ ean: A });
  });

  it('gives the form back with the code when it is closed within the 0.6 s, by the close button', async () => {
    const user = person();
    const { form } = await newItem(user);
    const step = await scanning(form);
    await reads(step, A);
    await user.click(buttonOf(step, 'Close'));
    const back = await formOf('New item');
    expect(box(back, 'Barcode').value).toBe(A);
    await onScanButton();
    await pass(1500);
    expect(box(back, 'Barcode').value).toBe(A);
  });

  it('gives the form that Back offers the code, when Back comes within the 0.6 s', async () => {
    const user = person();
    const { form } = await newItem(user);
    const step = await scanning(form);
    await reads(step, A);
    await goBack();
    await formGone();
    expect(await screen.findByText('Hammock not saved')).toBeTruthy();
    press(await screen.findByRole('button', { name: 'Undo' }));
    const back = await formOf('New item');
    expect(box(back, 'Barcode').value).toBe(A);
    expect(screen.queryByRole('dialog', { name: SCAN })).toBeNull();
  });

  it('goes on after a picture that could not be read', async () => {
    const { form } = await newItem(person());
    const step = await scanning(form);
    readVideo.mockRejectedValueOnce(new RangeError('Out of memory'));
    await pass(500);
    await reads(step, A);
  });

  it('marks the field once', async () => {
    const { form } = await newItem(person());
    const first = await readInto(await scanning(form), A, 'New item');
    expect(isMarked(first)).toBe(true);
    markEnds(first);
    expect(isMarked(first)).toBe(false);

    sight = undefined;
    press(buttonOf(await scanning(first), 'Close'));
    expect(isMarked(await formOf('New item'))).toBe(false);
  });

  it('leaves the form where it was scrolled to as the mark goes', async () => {
    const { form } = await newItem(person());
    const back = await readInto(await scanning(form), A, 'New item');
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    markEnds(back);
    expect(scroll).not.toHaveBeenCalled();
  });

  it('is neither marked nor said after a next scan that read nothing', async () => {
    const { form } = await newItem(person());
    const step = await scanning(form);
    await reads(step, A);
    await stepGone();
    const ears = listen();
    sight = undefined;
    press(buttonOf(await scanning(await formOf('New item')), 'Close'));
    const back = await formOf('New item');
    await pass(1500);
    expect(isMarked(back)).toBe(false);
    expect(ears.saying('Barcode read')).toHaveLength(0);
    ears.stop();
  });

  it('mirrors the picture of a camera that faces the person, and no other', async () => {
    // However the page draws it: by a style, or by a class, on the picture or on what holds it.
    const isMirrored = (video: HTMLElement) => {
      for (let one: HTMLElement | null = video; one; one = one.parentElement) {
        if (one.getAttribute('role') === 'dialog') return false;
        const flips = /scaleX\(-1\)|scale\(-1/.test(one.style.transform);
        if (
          flips ||
          one.style.scale.startsWith('-1') ||
          /(^|\s)-scale-x-100(\s|$)/.test(one.className)
        )
          return true;
      }
      return false;
    };
    const user = person();
    gives('user');
    const { form } = await newItem(user);
    const facing = await scanning(form);
    await waitFor(() => expect(picture(facing)).not.toBeNull(), LEAVES);
    expect(isMirrored(picture(facing)!)).toBe(true);
    await user.keyboard('{Escape}');

    gives('environment');
    const away = await scanning(await formOf('New item'));
    await waitFor(() => expect(picture(away)).not.toBeNull(), LEAVES);
    expect(isMirrored(picture(away)!)).toBe(false);
  });
});

// ---- A code over another ----

describe('a code over another one', () => {
  it('is taken, and the form says what it was, with Undo', async () => {
    const { form } = await changeFilter(person());
    expect(box(form, 'Barcode').value).toBe(A);
    const step = await scanning(form);
    const back = await readInto(step, B, 'Change the item');
    expect(box(back, 'Barcode').value).toBe(B);
    expect(wasLine(back, A)).not.toBeNull();
    expect(undoIn(back)).not.toBeNull();
  });

  it('leaves the brand and the rest as they are, and Save keeps them with the new code', async () => {
    const user = person();
    const { form } = await changeFilter(user);
    const back = await readInto(await scanning(form), B, 'Change the item');
    expect(box(back, 'Brand').value).toBe('Acme');
    await submit(user, back, 'Save');
    await formGone();
    await waitFor(() => expect(sentOf('node.update')).toHaveLength(1), LEAVES);
    expect(sentOf('node.update')[0]!.fields).toMatchObject({ ean: B, brand: 'Acme' });
  });

  it('is given back by Undo, with the focus on the scan button and the line gone', async () => {
    const user = person();
    const { form } = await changeFilter(user);
    const back = await readInto(await scanning(form), B, 'Change the item');
    await user.click(undoIn(back)!);
    expect(box(back, 'Barcode').value).toBe(A);
    expect(wasLine(back, A)).toBeNull();
    expect(undoIn(back)).toBeNull();
    await onScanButton();
  });

  it('takes the line away when the field is changed by hand', async () => {
    const user = person();
    const { form } = await changeFilter(user);
    const back = await readInto(await scanning(form), B, 'Change the item');
    expect(wasLine(back, A)).not.toBeNull();
    await user.type(box(back, 'Barcode'), '1');
    expect(wasLine(back, A)).toBeNull();
    expect(undoIn(back)).toBeNull();
  });

  it('takes the line away at the next scan, which says what the last one was', async () => {
    const user = person();
    const { form } = await changeFilter(user);
    const first = await readInto(await scanning(form), B, 'Change the item');
    expect(wasLine(first, A)).not.toBeNull();
    sight = undefined;
    const second = await readInto(await scanning(first), C, 'Change the item');
    expect(box(second, 'Barcode').value).toBe(C);
    expect(wasLine(second, A)).toBeNull();
    expect(wasLine(second, B)).not.toBeNull();
    await user.click(undoIn(second)!);
    expect(box(second, 'Barcode').value).toBe(B);
  });

  it('counts a half-typed code as the one that was', async () => {
    const user = person();
    const { form } = await newItem(user);
    await user.type(box(form, 'Barcode'), '4006');
    const back = await readInto(await scanning(form), A, 'New item');
    expect(box(back, 'Barcode').value).toBe(A);
    expect(wasLine(back, '4006')).not.toBeNull();
    await user.click(undoIn(back)!);
    expect(box(back, 'Barcode').value).toBe('4006');
  });

  it('says nothing of the same code read again, and changes nothing', async () => {
    const { form } = await changeFilter(person());
    const back = await readInto(await scanning(form), A, 'Change the item');
    expect(box(back, 'Barcode').value).toBe(A);
    expect(within(back).queryByText(/It was/)).toBeNull();
    expect(undoIn(back)).toBeNull();
  });

  it('takes a UPC typed in its 12 digits for the same code', async () => {
    const user = person();
    const { form } = await newItem(user);
    await user.type(box(form, 'Barcode'), UPC.slice(1));
    const back = await readInto(await scanning(form), UPC, 'New item');
    expect(box(back, 'Barcode').value).toBe(UPC.slice(1));
    expect(undoIn(back)).toBeNull();
  });

  it('can still be undone after the camera was opened again and closed with nothing read', async () => {
    const user = person();
    const { form } = await changeFilter(user);
    const first = await readInto(await scanning(form), B, 'Change the item');
    sight = undefined;
    const step = await scanning(first);
    await user.click(buttonOf(step, 'Close'));
    const second = await formOf('Change the item');
    expect(wasLine(second, A)).not.toBeNull();
    await user.click(undoIn(second)!);
    expect(box(second, 'Barcode').value).toBe(A);
  });

  it('takes the error of the old code away, and brings it back with Undo', async () => {
    const user = person();
    const { form } = await newItem(user);
    await user.type(box(form, 'Barcode'), '123');
    await submit(user, form);
    const mistake = 'A barcode has 8 or 12 to 14 digits.';
    await within(form).findByText(mistake);

    const back = await readInto(await scanning(form), A, 'New item');
    expect(box(back, 'Barcode').value).toBe(A);
    expect(within(back).queryByText(mistake)).toBeNull();
    await user.click(undoIn(back)!);
    expect(box(back, 'Barcode').value).toBe('123');
    expect(await within(back).findByText(mistake)).toBeTruthy();
  });
});

// ---- Leaving the step ----

describe('leaving the step', () => {
  const WAYS: [string, (user: User, step: HTMLElement) => Promise<void>][] = [
    ['the close button', (user, step) => user.click(buttonOf(step, 'Close'))],
    ['Escape', (user) => user.keyboard('{Escape}')],
  ];

  it.each(WAYS)(
    '%s gives the form back as it was, with the focus on the scan button',
    async (_, leave) => {
      const user = person();
      const { form } = await newItem(user);
      await user.type(box(form, 'Barcode'), '4006');
      const step = await scanning(form);
      await pass(500);
      await leave(user, step);
      const back = await formOf('New item');
      await onScanButton();
      expect(box(back, 'Barcode').value).toBe('4006');
      expect(box(back, 'Name').value).toBe('Hammock');
      expect(box(back, 'Interval, days').value).toBe('60');
      expect(wasLine(back, '4006')).toBeNull();
      await pass(1500);
      expect(server.batches).toEqual([]);
    },
  );

  it.each([
    ['in its usual state', () => {}],
    ['when the camera is refused', () => answers('NotAllowedError')],
    ['when there is no camera', () => answers('NotFoundError')],
    ['when the camera does not start', () => answers('NotReadableError')],
    [
      'when the scanner did not load',
      () => loadReader.mockImplementation(() => Promise.reject(new Error('Failed'))),
    ],
  ])(
    '"Type the digits" gives the form back with the cursor in the field, %s',
    async (_, arrange) => {
      const user = person();
      const { form } = await newItem(user);
      arrange();
      const step = await scanning(form);
      await pass(300);
      await user.click(buttonOf(step, 'Type the digits'));
      const back = await formOf('New item');
      await waitFor(() => expect(document.activeElement).toBe(box(back, 'Barcode')), LEAVES);
      expect(box(back, 'Barcode').value).toBe('');
    },
  );

  it('goes round the close button and "Type the digits" by Tab', async () => {
    const user = person();
    const { form } = await newItem(user);
    const step = await scanning(form);
    await waitFor(() => expect(document.activeElement).toBe(titleOf(step)), LEAVES);
    await user.tab();
    expect(document.activeElement).toBe(buttonOf(step, 'Close'));
    await user.tab();
    expect(document.activeElement).toBe(buttonOf(step, 'Type the digits'));
  });

  it('goes round the close button, "Try again" and "Type the digits" when the camera is refused', async () => {
    const user = person();
    const { form } = await newItem(user);
    answers('NotAllowedError');
    const step = await scanning(form);
    await within(step).findByRole('button', { name: 'Try again' });
    await waitFor(() => expect(document.activeElement).toBe(titleOf(step)), LEAVES);
    await user.tab();
    expect(document.activeElement).toBe(buttonOf(step, 'Close'));
    await user.tab();
    expect(document.activeElement).toBe(buttonOf(step, 'Try again'));
    await user.tab();
    expect(document.activeElement).toBe(buttonOf(step, 'Type the digits'));
  });

  it('leaves the focus on what is behind the form after Back', async () => {
    const { form } = await newItem(person());
    await scanning(form);
    await pass(300);
    await goBack();
    await formGone();
    const behind = await title('Closet');
    await waitFor(() => expect(document.activeElement).toBe(behind), LEAVES);
  });

  it('is offered back by its message after Back, and given back it is the form and not the camera', async () => {
    const user = person();
    const { form } = await newItem(user);
    const step = await scanning(form);
    await pass(300);
    expect(lastCamera().track.stop).not.toHaveBeenCalled();
    await goBack();
    await stepGone();
    await formGone();
    expect(lastCamera().track.stop).toHaveBeenCalled();

    expect(await screen.findByText('Hammock not saved')).toBeTruthy();
    press(await screen.findByRole('button', { name: 'Undo' }));
    const back = await formOf('New item');
    expect(box(back, 'Name').value).toBe('Hammock');
    await pass(1500);
    expect(screen.queryByRole('dialog', { name: SCAN })).toBeNull();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(step.isConnected).toBe(false);
  });
});

// ---- What the step says ----

type Lang = 'en' | 'uk';
const NAMES = {
  en: {
    add: 'Add',
    form: 'New item',
    more: 'More',
    barcode: 'Barcode',
    scan: 'Scan the barcode',
    digits: 'Type the digits',
    again: 'Try again',
    close: 'Close',
    picture: 'What the camera sees',
  },
  uk: {
    add: 'Додати',
    form: 'Нова річ',
    more: 'Більше',
    barcode: 'Штрихкод',
    scan: 'Сканувати штрихкод',
    digits: 'Ввести цифри',
    again: 'Спробувати ще раз',
    close: 'Закрити',
    picture: 'Те, що бачить камера',
  },
};
/** The words of the spec's table. */
const SAYS = {
  asking: { en: 'Allow access to the camera.', uk: 'Дозвольте доступ до камери.' },
  starting: { en: 'The camera is starting…', uk: 'Камера вмикається…' },
  refused: {
    en: "No access to the camera. Allow it in the browser's or the device's settings.",
    uk: 'Немає доступу до камери. Дозвольте його в налаштуваннях браузера або пристрою.',
  },
  none: {
    en: 'No camera found. Type the digits instead.',
    uk: 'Камеру не знайдено. Введіть цифри вручну.',
  },
  fails: {
    en: "The camera won't start. Another app may be using it.",
    uk: 'Камера не вмикається. Можливо, вона зайнята іншою програмою.',
  },
  loading: { en: 'The scanner is loading…', uk: 'Сканер завантажується…' },
  notLoaded: {
    en: "The scanner didn't load. Check the internet connection.",
    uk: 'Сканер не завантажився. Перевірте з’єднання з інтернетом.',
  },
  nothing: {
    en: 'Not read yet. Bring the barcode closer or add some light.',
    uk: 'Поки не читається. Піднесіть штрихкод ближче або додайте світла.',
  },
  notProduct: {
    en: "That is not a product's barcode. Look for bars with 8, 12 or 13 digits.",
    uk: 'Це не штрихкод товару. Шукайте смужки з 8, 12 або 13 цифрами.',
  },
  usual: { en: 'Hold the barcode inside the frame.', uk: 'Тримайте штрихкод у рамці.' },
};
type State = keyof typeof SAYS;

interface Situation {
  name: string;
  /** How the camera and the reader are, before the press. */
  arrange: () => void;
  /** What happens once the step is open, if anything. */
  then?: () => Promise<void>;
  state: State;
  /** By when its words are there, from the press. */
  by: number;
  /** Whether it is a failure, which is said as an alert. */
  alert: boolean;
  /** Whether it has "Try again". */
  again: boolean;
  /** Whether there is a picture; not told where it does not matter. */
  picture?: boolean;
}
const SITUATIONS: Situation[] = [
  {
    name: 'the browser will ask',
    arrange: () => {
      permission = 'prompt';
      hangs();
    },
    state: 'asking',
    by: 600,
    alert: false,
    again: false,
  },
  {
    name: 'a camera that was allowed before is slow to start',
    arrange: hangs,
    state: 'starting',
    by: 1500,
    alert: false,
    again: false,
  },
  {
    name: 'the camera is refused',
    arrange: () => answers('NotAllowedError'),
    state: 'refused',
    by: 600,
    alert: true,
    again: true,
    picture: false,
  },
  {
    name: 'there is no camera',
    arrange: () => answers('NotFoundError'),
    state: 'none',
    by: 600,
    alert: true,
    again: false,
    picture: false,
  },
  {
    name: 'the browser gives the page no camera',
    arrange: () => Reflect.deleteProperty(navigator, 'mediaDevices'),
    state: 'none',
    by: 600,
    alert: true,
    again: false,
    picture: false,
  },
  {
    name: 'another app has the camera',
    arrange: () => answers('NotReadableError'),
    state: 'fails',
    by: 600,
    alert: true,
    again: true,
    picture: false,
  },
  {
    name: 'the camera answers with another error',
    arrange: () => answers('AbortError'),
    state: 'fails',
    by: 600,
    alert: true,
    again: true,
    picture: false,
  },
  {
    name: 'the picture ends by itself',
    arrange: () => {},
    then: async () => {
      await pass(300);
      act(() => lastCamera().track.end());
    },
    state: 'fails',
    by: 1500,
    alert: true,
    again: true,
    picture: false,
  },
  {
    name: 'the scanner is slow to load',
    arrange: () => loadReader.mockImplementation(() => new Promise(() => {})),
    state: 'loading',
    by: 1500,
    alert: false,
    again: false,
    picture: true,
  },
  {
    name: 'the scanner did not load',
    arrange: () => loadReader.mockImplementation(() => Promise.reject(new TypeError('Failed'))),
    state: 'notLoaded',
    by: 800,
    alert: true,
    again: true,
    picture: false,
  },
  {
    name: 'nothing is read for 5 s',
    arrange: () => {},
    state: 'nothing',
    by: 5800,
    alert: false,
    again: false,
    picture: true,
  },
  {
    name: 'a code that is not a product’s is seen',
    arrange: () => {
      sight = NOT_A_PRODUCT;
    },
    state: 'notProduct',
    by: 1500,
    alert: false,
    again: false,
    picture: true,
  },
];

/** The form of a new item with More open, in either language. */
async function newItemIn(lang: Lang) {
  const w = NAMES[lang];
  await open(IN_CLOSET, 'Closet');
  press(inMain(w.add));
  const form = await formOf(w.form);
  press(within(form).getByRole('button', { name: w.more }));
  await within(form).findByRole('textbox', { name: w.barcode });
  return form;
}

describe.each(['en', 'uk'] as const)('the step, in %s', (lang) => {
  const w = NAMES[lang];
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([lang]);
  });

  it.each(SITUATIONS)(
    'says it in its words when $name, with its buttons, and says it as it should be heard',
    async ({ arrange, then, state, by, alert, again, picture: hasPicture }) => {
      const form = await newItemIn(lang);
      arrange();
      const began = Date.now();
      const step = await scanning(form, w.scan);
      await then?.();
      await passTo(began, by);

      expect(says(step, SAYS[state][lang])).toBe(true);
      expect(spokenAs(SAYS[state][lang])).toContain(alert ? 'alert' : 'polite');
      expect(buttonOf(step, w.digits)).toBeTruthy();
      expect(buttonOf(step, w.close)).toBeTruthy();
      expect(within(step).queryByRole('button', { name: w.again }) !== null).toBe(again);
      if (hasPicture !== undefined)
        expect(within(step).queryByLabelText(w.picture) !== null).toBe(hasPicture);
    },
  );

  it('has the usual words and nothing wrong to say while the picture is on', async () => {
    const form = await newItemIn(lang);
    const began = Date.now();
    const step = await scanning(form, w.scan);
    await passTo(began, 2000);
    expect(says(step, SAYS.usual[lang])).toBe(true);
    expect(spokenAs(SAYS.usual[lang])).toContain('polite');
    for (const state of [
      'asking',
      'starting',
      'refused',
      'loading',
      'nothing',
      'notProduct',
    ] as const)
      expect(says(step, SAYS[state][lang])).toBe(false);
    // An alert may stand ready, with nothing in it.
    for (const alert of within(step).queryAllByRole('alert'))
      expect(alert.textContent?.trim()).toBe('');
    expect(within(step).queryByLabelText(w.picture)).not.toBeNull();
  });
});

describe('the time of each state', () => {
  it('says the browser will ask at once, and goes on saying it however long the browser takes', async () => {
    const form = await newItemIn('en');
    permission = 'prompt';
    hangs();
    const began = Date.now();
    const step = await scanning(form);
    await passTo(began, 600);
    expect(says(step, SAYS.asking.en)).toBe(true);
    await passTo(began, 4000);
    expect(says(step, SAYS.asking.en)).toBe(true);
    expect(says(step, SAYS.starting.en)).toBe(false);
  });

  it('says a camera that was allowed before is starting only when it has not started after a second', async () => {
    const form = await newItemIn('en');
    hangs();
    const began = Date.now();
    const step = await scanning(form);
    await passTo(began, 700);
    expect(says(step, SAYS.starting.en)).toBe(false);
    expect(says(step, SAYS.asking.en)).toBe(false);
    await passTo(began, 1500);
    expect(says(step, SAYS.starting.en)).toBe(true);
    expect(says(step, SAYS.asking.en)).toBe(false);
  });

  it('takes the words away and shows the picture once the browser has answered', async () => {
    const form = await newItemIn('en');
    permission = 'prompt';
    const camera = waits();
    const step = await scanning(form);
    await pass(300);
    expect(says(step, SAYS.asking.en)).toBe(true);
    camera.grant();
    await pass(300);
    expect(says(step, SAYS.asking.en)).toBe(false);
    expect(picture(step)).not.toBeNull();
  });

  it('says the scanner is loading only when it is not here after a second, and goes on saying it', async () => {
    const form = await newItemIn('en');
    loadReader.mockImplementation(() => new Promise(() => {}));
    const began = Date.now();
    const step = await scanning(form);
    await passTo(began, 700);
    expect(says(step, SAYS.loading.en)).toBe(false);
    await passTo(began, 1500);
    expect(says(step, SAYS.loading.en)).toBe(true);
    // Slow is not failed, and the camera is not closed by a timer.
    await passTo(began, 60_000);
    expect(says(step, SAYS.loading.en)).toBe(true);
    expect(says(step, SAYS.notLoaded.en)).toBe(false);
    expect(lastCamera().track.stop).not.toHaveBeenCalled();
    expect(picture(step)).not.toBeNull();
  });

  it('turns the camera off when the scanner did not load, and asks for both again by Try again', async () => {
    const user = person();
    const { form } = await newItem(user);
    loadReader.mockImplementationOnce(() => Promise.reject(new TypeError('Failed')));
    const step = await scanning(form);
    await within(step).findByRole('button', { name: 'Try again' });
    await pass(200);
    expect(lastCamera().track.stop).toHaveBeenCalled();
    expect(picture(step)).toBeNull();

    await user.click(buttonOf(step, 'Try again'));
    await waitFor(() => expect(picture(step)).not.toBeNull(), LEAVES);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(loadReader).toHaveBeenCalledTimes(2);
    expect(says(step, SAYS.notLoaded.en)).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(titleOf(step)), LEAVES);
  });

  it('asks for the camera anew by Try again, and puts the focus on the title', async () => {
    const user = person();
    const { form } = await newItem(user);
    answers('NotAllowedError');
    const step = await scanning(form);
    await within(step).findByRole('button', { name: 'Try again' });
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    gives();
    await user.click(buttonOf(step, 'Try again'));
    await waitFor(() => expect(picture(step)).not.toBeNull(), LEAVES);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(within(step).queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(says(step, SAYS.refused.en)).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(titleOf(step)), LEAVES);
  });

  it('says "Not read yet" after 5 s of nothing, and not before', async () => {
    const form = await newItemIn('en');
    const began = Date.now();
    const step = await scanning(form);
    await passTo(began, 4300);
    expect(says(step, SAYS.nothing.en)).toBe(false);
    expect(says(step, SAYS.usual.en)).toBe(true);
    await passTo(began, 5800);
    expect(says(step, SAYS.nothing.en)).toBe(true);
    // It stays, and the camera stays on, until a code is seen.
    await passTo(began, 30_000);
    expect(says(step, SAYS.nothing.en)).toBe(true);
    expect(lastCamera().track.stop).not.toHaveBeenCalled();
  });

  it('says a code that is not a product’s is not, fills nothing, and takes the words back 2 s after it is out of sight', async () => {
    const form = await newItemIn('en');
    const step = await scanning(form);
    sight = NOT_A_PRODUCT;
    await pass(1500);
    expect(says(step, SAYS.notProduct.en)).toBe(true);
    expect(says(step, SAYS.usual.en)).toBe(false);
    // Over 5 s, and not a word of not being read.
    await pass(5500);
    expect(says(step, SAYS.notProduct.en)).toBe(true);
    expect(says(step, SAYS.nothing.en)).toBe(false);
    expect(screen.queryByRole('dialog', { name: 'New item' })).toBeNull();

    sight = undefined;
    const gone = Date.now();
    await passTo(gone, 1300);
    expect(says(step, SAYS.notProduct.en)).toBe(true);
    await passTo(gone, 2800);
    expect(says(step, SAYS.notProduct.en)).toBe(false);
    expect(says(step, SAYS.usual.en)).toBe(true);
    // The five seconds begin again.
    expect(says(step, SAYS.nothing.en)).toBe(false);
    await passTo(gone, 2000 + 5000 + 1500);
    expect(says(step, SAYS.nothing.en)).toBe(true);
  });
});

describe('a page that is out of sight', () => {
  it('reads nothing, and reads again when it is back, with the five seconds begun again', async () => {
    const form = await newItemIn('en');
    const step = await scanning(form);
    await pass(1000);
    expect(readVideo).toHaveBeenCalled();

    hide(true);
    await pass(300);
    const before = readVideo.mock.calls.length;
    await pass(7000);
    expect(readVideo.mock.calls).toHaveLength(before);

    hide(false);
    const back = Date.now();
    await passTo(back, 500);
    expect(readVideo.mock.calls.length).toBeGreaterThan(before);
    await passTo(back, 4000);
    expect(says(step, SAYS.nothing.en)).toBe(false);
    await passTo(back, 5800);
    expect(says(step, SAYS.nothing.en)).toBe(true);
  });
});

// ---- The camera is off ----

describe('the camera', () => {
  const WAYS: [string, (user: User, step: HTMLElement) => Promise<void>][] = [
    ['the close button is pressed', (user, step) => user.click(buttonOf(step, 'Close'))],
    ['Escape is pressed', (user) => user.keyboard('{Escape}')],
    ['"Type the digits" is pressed', (user, step) => user.click(buttonOf(step, 'Type the digits'))],
    ['Back is pressed', () => goBack()],
  ];

  it.each(WAYS)('is off when %s, and not before', async (_, leave) => {
    const user = person();
    const { form } = await newItem(user);
    const step = await scanning(form);
    await pass(400);
    expect(lastCamera().track.stop).not.toHaveBeenCalled();
    await leave(user, step);
    await pass(300);
    expect(lastCamera().track.stop).toHaveBeenCalled();
  });

  it('is off each time it was asked for, in the strict mode that asks twice', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet', 1440, true);
    press(inMain('Add'));
    const form = await formOf('New item');
    await openMore(user, form);
    const step = await scanning(form);
    await pass(400);
    expect(cameras.filter(({ track }) => track.readyState === 'live')).toHaveLength(1);
    await user.click(buttonOf(step, 'Close'));
    await formOf('New item');
    expect(cameras.map(({ track }) => track.readyState)).toEqual(cameras.map(() => 'ended'));
  });

  it('is off when it is allowed only after the step was closed', async () => {
    const user = person();
    const { form } = await newItem(user);
    permission = 'prompt';
    const camera = waits();
    const step = await scanning(form);
    await user.click(buttonOf(step, 'Close'));
    await formOf('New item');
    expect(cameras).toHaveLength(0);

    camera.grant();
    await pass(300);
    expect(cameras).toHaveLength(1);
    expect(lastCamera().track.stop).toHaveBeenCalled();
  });

  it('is off when it is allowed only after the form was left by Back', async () => {
    const user = person();
    const { form } = await newItem(user);
    permission = 'prompt';
    const camera = waits();
    await scanning(form);
    await goBack();
    await formGone();
    camera.grant();
    await pass(300);
    expect(lastCamera().track.stop).toHaveBeenCalled();
  });
});

// ---- What is announced ----

describe('what is announced', () => {
  it('says a read once, digit by digit, when the form is back, and not before', async () => {
    const { form } = await newItem(person());
    const ears = listen();
    const step = await scanning(form);
    await reads(step, A);
    await pass(200);
    expect(ears.saying('Barcode read')).toHaveLength(0);

    await pass(1500);
    await formOf('New item');
    await onScanButton();
    await pass(500);
    const once = ears.saying(`Barcode read ${spelt(A)}`);
    expect(once).toHaveLength(1);
    expect(once[0]!.stepIsOpen).toBe(false);
    expect(ears.saying('Barcode read')).toHaveLength(1);
    expect(ears.all()).not.toContain('It was');
    ears.stop();
  });

  it('says it only when the form has settled, or the words of the focus would be over it', async () => {
    const { form } = await newItem(person());
    const ears = listen();
    await reads(await scanning(form), A);
    await stepGone();
    await pass(200);
    expect(ears.saying('Barcode read')).toHaveLength(0);
    await pass(500);
    expect(ears.saying('Barcode read')).toHaveLength(1);
    ears.stop();
  });

  it('says nothing again when the form is back from a scan that read nothing', async () => {
    const { form } = await newItem(person());
    const back = await readInto(await scanning(form), A, 'New item');
    await pass(1000);
    const ears = listen();
    sight = undefined;
    press(buttonOf(await scanning(back), 'Close'));
    await formOf('New item');
    await pass(1500);
    expect(ears.saying('Barcode read')).toHaveLength(0);
    ears.stop();
  });

  it('says nothing again when the form is back from the question of Delete', async () => {
    // Asked only of what has a price.
    const paid = { amountMinor: 45_000, currency: 'UAH' };
    write(server, {
      op: 'replacement.log',
      replacement: {
        id: id(60),
        consumableId: TOWEL,
        date: '2026-01-10',
        product: {},
        price: paid,
      },
    });
    const { form } = await changeItem(person());
    const back = await readInto(await scanning(form), A, 'Change the item');
    await pass(1000);
    const ears = listen();
    press(within(back).getByRole('button', { name: 'Delete' }));
    press(await screen.findByRole('button', { name: 'Keep it' }, LEAVES));
    await formOf('Change the item');
    await pass(1500);
    expect(ears.saying('Barcode read')).toHaveLength(0);
    ears.stop();
  });

  it('says what the code was when there was another, after the read', async () => {
    const { form } = await changeFilter(person());
    const ears = listen();
    await readInto(await scanning(form), B, 'Change the item');
    await pass(500);
    const spoken = ears.all();
    const read = spoken.indexOf(`Barcode read ${spelt(B)}`);
    expect(read).toBeGreaterThanOrEqual(0);
    expect(spoken.indexOf(`It was ${spelt(A)}`)).toBeGreaterThan(read);
    expect(ears.saying('Barcode read')).toHaveLength(1);
    ears.stop();
  });

  it('says what Undo brought back', async () => {
    const user = person();
    const { form } = await changeFilter(user);
    const back = await readInto(await scanning(form), B, 'Change the item');
    await pass(500);
    const ears = listen();
    await user.click(undoIn(back)!);
    await pass(300);
    expect(ears.saying(`The barcode is ${spelt(A)} again`)).not.toHaveLength(0);
    ears.stop();
  });
});

// ---- In Ukrainian ----

describe('in Ukrainian', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  });
  const SCAN_UK = 'Сканувати штрихкод';
  const barcode = (form: HTMLElement) => box(form, 'Штрихкод');

  it('says a read, the code it replaced and Undo in its words', async () => {
    const user = person();
    const { card } = await openCard(FILTER, 'Filter', 1440, 'Запаси');
    press(within(card).getByRole('button', { name: 'Редагувати' }));
    const form = await formOf('Змінити річ');
    expect(barcode(form).value).toBe(A);
    const ears = listen();
    const step = await scanning(form, SCAN_UK);
    const back = await readInto(step, B, 'Змінити річ');
    expect(barcode(back).value).toBe(B);
    expect(sayer(back, `Було ${A}.`)).not.toBeNull();
    await pass(500);
    expect(ears.all()).toContain(`Штрихкод прочитано ${spelt(B)}`);
    expect(ears.all().indexOf(`Було ${spelt(A)}`)).toBeGreaterThan(
      ears.all().indexOf('Штрихкод прочитано'),
    );

    await user.click(within(back).getByRole('button', { name: 'Повернути' }));
    await pass(300);
    expect(barcode(back).value).toBe(A);
    expect(sayer(back, `Було ${A}.`)).toBeNull();
    expect(ears.all()).toContain(`Повернуто штрихкод ${spelt(A)}`);
    ears.stop();
  });

  it('offers the form that Back left, in its words, and gives back the form', async () => {
    const user = person();
    await open(IN_CLOSET, 'Closet');
    press(inMain('Додати'));
    const form = await formOf('Нова річ');
    await user.type(box(form, 'Назва'), 'Гамак');
    press(within(form).getByRole('button', { name: 'Більше' }));
    await within(form).findByRole('textbox', { name: 'Штрихкод' });
    await scanning(form, SCAN_UK);
    await goBack();
    await formGone();
    expect(await screen.findByText('Не збережено: Гамак')).toBeTruthy();
    press(await screen.findByRole('button', { name: 'Повернути' }));
    expect(await formOf('Нова річ')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: SCAN_UK })).toBeNull();
  });
});
