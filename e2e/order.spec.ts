import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { expect, expectAccessible, test, type Device } from './fixtures';

const ROOMS = ['Kitchen', 'Bathroom', 'Bedroom', 'Hallway', 'Pantry'];

/** Five rooms in this order, which is the order they were made in. */
async function furnishRooms(device: Device) {
  const home = randomUUID();
  const ids = Object.fromEntries(ROOMS.map((name) => [name, randomUUID()]));
  await device.write(
    home,
    { op: 'home.create', home: { id: home, name: 'Home', currency: 'UAH' } },
    ...ROOMS.map((name) => ({
      op: 'node.create',
      node: { id: ids[name], kind: 'room', parentId: home, name },
    })),
  );
  return { home };
}

const widthOf = (page: Page) => page.viewportSize()!.width;
const card = (page: Page, name: string) =>
  page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name, exact: true }) });
const gripOf = (page: Page, name: string) =>
  card(page, name).getByRole('button', { name: `Move: ${name}`, exact: true });

/** The cards and, from 768, where the sidebar shows, the rooms in this order. */
async function expectOrder(page: Page, names: string[]) {
  await expect(page.getByRole('main').getByRole('link')).toHaveText(names);
  if (widthOf(page) >= 768)
    await expect(page.locator('[data-rooms]').getByRole('link')).toHaveText(names);
}

/** Just before a card: in its upper part when the cards stand in one column, else in its left. */
async function justBefore(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  return widthOf(page) < 768
    ? { x: box.x + box.width / 2, y: box.y + box.height * 0.2 }
    : { x: box.x + box.width * 0.2, y: box.y + box.height / 2 };
}

/** A drag with the real mouse, so that the browser's own drag events happen: begun by a move from
 *  the grip, taken in steps to the point, and held there by a last move over it. */
async function pickUp(page: Page, grip: Locator, to: { x: number; y: number }) {
  await grip.scrollIntoViewIfNeeded();
  const box = (await grip.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 8, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 20 });
  await page.mouse.move(to.x + 1, to.y + 1);
}

/** The sort keys the server holds, by room; a room that was never reordered has none. */
const keysOf = async (device: Device, home: string) =>
  Object.fromEntries(
    (await device.read(home, 'nodes')).map((node) => [String(node.name), node.sortKey]),
  );

// R-TREE-1.
test('a room is dragged by its grip to a new place, and the cards, the sidebar and the server have it', async ({
  page,
  device,
}) => {
  const { home } = await furnishRooms(device);
  await page.goto('/rooms');
  await expectOrder(page, ROOMS);

  const grip = gripOf(page, 'Pantry');
  await pickUp(page, grip, await justBefore(page, card(page, 'Bathroom')));
  await page.mouse.up();

  const moved = ['Kitchen', 'Pantry', 'Bathroom', 'Bedroom', 'Hallway'];
  await expectOrder(page, moved);
  await expect(grip).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Pantry: 2 of 5' })).toBeAttached();

  // Placed between two, it has a key of its own, and the order is what a new page reads.
  await expect.poll(async () => (await keysOf(device, home)).Pantry).toEqual(expect.any(String));
  await page.reload();
  await expectOrder(page, moved);
});

// R-TREE-1.
test('a drag that Escape ends leaves the order as it was, and sends nothing', async ({
  page,
  device,
}) => {
  const { home } = await furnishRooms(device);
  await page.goto('/rooms');
  await expectOrder(page, ROOMS);
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/mutations'))
      sent.push(request.url());
  });

  await pickUp(page, gripOf(page, 'Pantry'), await justBefore(page, card(page, 'Bathroom')));
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await expectOrder(page, ROOMS);
  // A change is sent the moment it is made, so this is long enough to see none.
  await page.waitForTimeout(500);
  expect(sent).toEqual([]);
  expect(
    Object.values(await keysOf(device, home)).filter((key) => typeof key === 'string'),
  ).toEqual([]);
  await page.reload();
  await expectOrder(page, ROOMS);
});

// R-NFR-7.
test('the menu of a grip breaks no accessibility rule, and takes a move by the keyboard', async ({
  page,
  device,
}) => {
  const { home } = await furnishRooms(device);
  await page.goto('/rooms');
  const grip = gripOf(page, 'Hallway');
  const menu = page.getByRole('menu');

  await expectOrder(page, ROOMS);
  await expectAccessible(page);
  await grip.click();
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Move to the top',
    'Move up',
    'Move down',
    'Move to the bottom',
  ]);
  await expectAccessible(page, '[role="menu"]');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(grip).toBeFocused();
  await expectOrder(page, ROOMS);

  await page.keyboard.press('Enter');
  await expect(menu).toBeVisible();
  const up = menu.getByRole('menuitem', { name: 'Move up' });
  for (
    let steps = 0;
    steps < 4 && !(await up.evaluate((row) => row === document.activeElement));
    steps++
  )
    await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');

  const moved = ['Kitchen', 'Bathroom', 'Hallway', 'Bedroom', 'Pantry'];
  await expectOrder(page, moved);
  await expect(menu).toBeHidden();
  await expect(grip).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Hallway: 3 of 5' })).toBeAttached();
  await expect.poll(async () => (await keysOf(device, home)).Hallway).toEqual(expect.any(String));
  await page.reload();
  await expectOrder(page, moved);
});
