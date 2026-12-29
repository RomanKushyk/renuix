import { cardOf, expect, expectAccessible, test } from './fixtures';

/** As the app writes it: dd.MM.yyyy. */
function daysAgo(days: number) {
  const day = new Date();
  day.setDate(day.getDate() - days);
  return [day.getDate(), day.getMonth() + 1, day.getFullYear()]
    .map((part) => String(part).padStart(2, '0'))
    .join('.');
}

// R-NFR-10.
test('a home, a room, an item, Replaced and its undo are there after a reload', async ({
  page,
  device,
}) => {
  const main = page.getByRole('main');
  const fitted = daysAgo(30);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your home' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Create the home' }).click();

  await expect(page.getByRole('heading', { name: 'Supplies', exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Add a room' })).toBeVisible();
  await expectAccessible(page);
  await main.getByRole('button', { name: 'Add a room' }).click();
  const roomForm = page.getByRole('dialog', { name: 'New room' });
  await roomForm.getByLabel('Name').fill('Kitchen');
  await expectAccessible(page);
  await roomForm.getByRole('button', { name: 'Add' }).click();
  await expect(roomForm).toBeHidden();
  await expectAccessible(page);

  await main.getByRole('button', { name: 'Add an item' }).click();
  const itemForm = page.getByRole('dialog', { name: 'New item' });
  await itemForm.getByLabel('Name', { exact: true }).fill('Water filter');
  await itemForm.getByRole('button', { name: 'Where' }).click();
  await expectAccessible(page);
  await itemForm.getByRole('option', { name: 'Kitchen' }).click();
  await itemForm.getByLabel('Interval, days').fill('180');
  await itemForm.getByRole('button', { name: 'More' }).click();
  await itemForm.getByLabel('Last replacement').fill(fitted);
  await expectAccessible(page);
  await itemForm.getByRole('button', { name: 'Add' }).click();
  await expect(itemForm).toBeHidden();
  await expectAccessible(page);

  await main.getByRole('link', { name: 'Water filter' }).click();
  const card = cardOf(page, 'Water filter');
  const past = card.getByRole('listitem').filter({ hasText: 'Replaced' });
  await expect(past).toHaveCount(1);
  await expectAccessible(page);

  const [home] = await device.homes();
  const stored = async () => (await device.read(home!, 'replacements')).length;
  await card.getByRole('button', { name: 'Replaced', exact: true }).click();
  // While it has the focus, the message stays.
  const undo = page.getByRole('button', { name: 'Undo' });
  await undo.focus();
  await expect(card.getByText('Replaced today')).toBeVisible();
  await expect(past).toHaveCount(2);
  await expectAccessible(page);
  await expect.poll(stored).toBe(2);
  await undo.click();
  await expect(past).toHaveCount(1);
  // What is not sent yet goes with the page.
  await expect.poll(stored).toBe(1);

  await page.reload();
  await expect(card.getByRole('button', { name: 'Replaced', exact: true })).toBeVisible();
  await expect(card.getByText('180 days')).toBeVisible();
  await expect(past).toHaveCount(1);
  await expect(past).toContainText(fitted);

  await page.goto('/rooms');
  await expect(main.getByRole('link', { name: 'Kitchen' })).toBeVisible();
  await expectAccessible(page);
  await main.getByRole('link', { name: 'Kitchen' }).click();
  await expect(page.getByRole('heading', { name: 'Kitchen' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Water filter' })).toBeVisible();
  await expectAccessible(page);
});
