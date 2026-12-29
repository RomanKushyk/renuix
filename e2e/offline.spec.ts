import { cardOf, expect, expectAccessible, furnish, test } from './fixtures';

// R-NFR-2.
test('a change made offline is sent once there is a connection', async ({
  page,
  context,
  device,
}) => {
  const { home, filter } = await furnish(device);
  await page.goto(`/supplies?item=${filter}`);
  const card = cardOf(page, 'Water filter');
  const replaced = card.getByRole('button', { name: 'Replaced', exact: true });
  await expect(replaced).toBeVisible();

  await context.setOffline(true);
  await replaced.click();
  await expect(card.getByText('Waiting for a connection')).toBeVisible();
  await expect(page.getByText('No connection.')).toBeAttached();
  await expectAccessible(page);
  expect(await device.read(home, 'replacements')).toEqual([]);

  await context.setOffline(false);
  await expect(card.getByText('Waiting for a connection')).toBeHidden();
  await expect.poll(async () => (await device.read(home, 'replacements')).length).toBe(1);
  await page.reload();
  await expect(card.getByText('Replaced today')).toBeVisible();
});

// Core lets each device make its own move. Only the server, which has both, can refuse the second
// [Op model and merge].
test('a change the server refuses is undone, and says why', async ({ page, context, device }) => {
  const { home, kitchen, shelf, box } = await furnish(device);
  await page.goto(`/rooms/${shelf}`);
  await expect(page.getByRole('heading', { name: 'Shelf' })).toBeVisible();

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Edit' }).click();
  const form = page.getByRole('dialog', { name: 'Change the place' });
  await form.getByRole('button', { name: 'Where' }).click();
  await form.getByRole('option', { name: 'Box' }).click();
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('main').getByText('Waiting for a connection')).toBeVisible();
  await expectAccessible(page);
  await device.write(home, { op: 'node.move', nodeId: box, parentId: shelf });

  await context.setOffline(false);
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    "The move was undone. Something can't go inside itself or inside what it holds.",
  );
  await expectAccessible(page);
  const nodes = await device.read(home, 'nodes');
  expect(nodes.find(({ id }) => id === shelf)).toMatchObject({ parentId: kitchen });
});
