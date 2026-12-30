import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { send, startClock } from '@renuix/core';
import { randomUUID } from 'node:crypto';
import { ORIGIN, serve } from './server';

export { expect };

/** Fails the test for a request to anywhere but the run's own server. */
export function watch(context: BrowserContext) {
  const strays: string[] = [];
  context.on('request', (request) => {
    const { origin, protocol } = new URL(request.url());
    if (protocol.startsWith('http') && origin !== ORIGIN) strays.push(request.url());
  });
  return () => expect(strays, 'requests that left the machine').toEqual([]);
}

/** Another device of the same person, which talks to the API with no page. */
async function deviceOf(userId: string) {
  const entered = await fetch(`${ORIGIN}/enter/${userId}`);
  const cookie = entered.headers.getSetCookie()[0]!.split(';')[0]!;
  const ask = async (path: string, body?: object) => {
    const response = await fetch(`${ORIGIN}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { cookie, 'renuix-person': userId, 'x-csrf': '1' },
      body: body && JSON.stringify(body),
    });
    expect(response.status, path).toBe(200);
    return response.json();
  };
  let clock = startClock('00000000000000FF');
  return {
    async write(homeId: string, ...bodies: object[]) {
      const ops = bodies.map((body) => {
        const sent = send(clock, Date.now());
        clock = sent.clock;
        return { id: randomUUID(), stamp: sent.stamp, ...body };
      });
      const { results } = await ask('/mutations', { homeId, ops });
      expect(results).toEqual(ops.map(({ id }) => ({ id })));
    },
    /** The ids of the person's homes. */
    homes: async () => Object.keys((await ask('/homes')).homes),
    /** The records of a home that are not deleted, as the server holds them. */
    async read(homeId: string, part: 'nodes' | 'replacements') {
      const records: { value: Record<string, unknown>; deleted: boolean }[] = Object.values(
        (await ask(`/homes/${homeId}/${part}`))[part],
      );
      return records.filter(({ deleted }) => !deleted).map(({ value }) => value);
    },
  };
}
export type Device = Awaited<ReturnType<typeof deviceOf>>;

/** A kitchen with a filter, a shelf and a box in it. */
export async function furnish(device: Device) {
  const ids = {
    home: randomUUID(),
    kitchen: randomUUID(),
    filter: randomUUID(),
    shelf: randomUUID(),
    box: randomUUID(),
  };
  const add = (node: object) => ({ op: 'node.create', node });
  await device.write(
    ids.home,
    { op: 'home.create', home: { id: ids.home, name: 'Home', currency: 'UAH' } },
    add({ id: ids.kitchen, kind: 'room', parentId: ids.home, name: 'Kitchen' }),
    add({
      id: ids.filter,
      kind: 'consumable',
      parentId: ids.kitchen,
      name: 'Water filter',
      interval: { value: 180, unit: 'days' },
    }),
    add({ id: ids.shelf, kind: 'place', parentId: ids.kitchen, name: 'Shelf' }),
    add({ id: ids.box, kind: 'place', parentId: ids.kitchen, name: 'Box' }),
  );
  return ids;
}

/** Each test has a person of its own, signed in, so no test meets another's data. */
export const test = base.extend<{ userId: string; device: Device }, { server: void }>({
  server: [
    async ({}, use) => {
      const close = await serve();
      await use();
      await close();
    },
    { scope: 'worker', auto: true },
  ],
  userId: async ({}, use) => use(randomUUID()),
  device: async ({ userId }, use) => use(await deviceOf(userId)),
  context: async ({ context }, use) => {
    const isAllHere = watch(context);
    await use(context);
    isAllHere();
  },
  page: async ({ page, userId }, use) => {
    await page.goto(`/enter/${userId}`);
    await use(page);
  },
});

/** A name is what axe files a rule under, so 2.2 AA is every level and version up to it. */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Waits until nothing on the page is on its way somewhere, and tells later whether it moved since. */
const settle = (page: Page) =>
  page.evaluateHandle(async () => {
    // One that keeps its end stays in the list when it is over, and one without an end is no wait.
    const moving = () =>
      document
        .getAnimations()
        .filter(
          ({ effect, playState }) =>
            playState === 'running' && effect?.getComputedTiming().endTime !== Infinity,
        );
    for (let now = moving(); now.length > 0; now = moving())
      await Promise.allSettled(now.map(({ finished }) => finished));

    let begun = false;
    const watch = new AbortController();
    for (const type of ['animationstart', 'transitionrun'])
      document.addEventListener(type, () => (begun = true), { signal: watch.signal });
    return {
      hasMoved() {
        watch.abort();
        return begun || moving().length > 0;
      },
    };
  });

/** What is on the page now breaks no rule axe can check, in light and in dark (R-NFR-7). `within` is the
 *  part to check alone: axe knows a page hidden behind a dialog, and not one behind a menu, which holds
 *  the focus as well. */
export async function expectAccessible(page: Page, within = 'html') {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    // Half faded, a text has less contrast than it will have, so a reading of a page that moved is
    // taken again. A clock held still would not do: axe itself waits on timers.
    let violations, moved;
    do {
      const settled = await settle(page);
      ({ violations } = await new AxeBuilder({ page })
        .include(within)
        .withTags(WCAG_22_AA)
        .analyze());
      moved = await settled.evaluate((it) => it.hasMoved());
    } while (moved);
    const found = violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, failureSummary }) => `${id} at ${target}: ${failureSummary}`),
    );
    expect(found, `axe, ${colorScheme}, ${page.url()}`).toEqual([]);
  }
}

/** The card of an item: docked it is a region, and over the page a dialog. */
export const cardOf = (page: Page, name: string) =>
  page.getByRole('region', { name }).or(page.getByRole('dialog', { name }));
