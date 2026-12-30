import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expect, expectAccessible, furnish, test } from './fixtures';

const isWide = (page: Page) => page.viewportSize()!.width >= 768;
/** From the list on a phone, by a tab from 768. */
async function openPage(page: Page, name: string) {
  const main = page.getByRole('main');
  if (!isWide(page)) await main.getByRole('link', { name: 'Settings' }).click();
  await main.getByRole('link', { name }).last().click();
  await expect(page).toHaveTitle(`${name} · Settings · Renuix`);
}

// R-PLAT-3, R-PLAT-4, R-PLAT-6.
test('the look outlives a reload, the home is changed, and the whole of it is saved as one file', async ({
  page,
  device,
}) => {
  const { filter } = await furnish(device);
  const main = page.getByRole('main');
  await page.goto('/home/settings');
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Settings');
  await expectAccessible(page);

  await page.goto('/home/settings/appearance');
  await main.getByRole('radio', { name: 'Dark' }).click();
  await main.getByRole('radio', { name: 'Українська' }).click();
  await page.reload();
  await expect(main.getByRole('radio', { name: 'Темна', exact: true })).toBeChecked();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await main.getByRole('radio', { name: 'Системна' }).click();
  await main.getByRole('radio', { name: 'English' }).click();
  await expectAccessible(page);

  await openPage(page, 'Home');
  await main.getByRole('button', { name: 'Change the home' }).click();
  const form = page.getByRole('dialog', { name: 'Change the home' });
  await form.getByLabel('Name').fill('Flat/Lypova');
  await form.getByLabel('Address (optional)').fill('Lypova 4');
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();
  await expect(main.getByText('Lypova 4')).toBeVisible();
  await expectAccessible(page);

  await openPage(page, 'Data');
  await expectAccessible(page);
  const saving = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Download your data' }).click();
  const saved = await saving;
  // The browser puts something of its own for what a file's name cannot hold.
  expect(saved.suggestedFilename()).toMatch(/^Renuix Flat.Lypova \d{4}-\d\d-\d\d\.json$/);
  const file = JSON.parse(await readFile(await saved.path(), 'utf8'));
  expect(file).toMatchObject({
    formatVersion: 1,
    home: { name: 'Flat/Lypova', addressLabel: 'Lypova 4', currency: 'UAH' },
    replacements: [],
    coefficients: [],
  });
  expect(file.nodes).toHaveLength(4);
  expect(file.nodes).toContainEqual(expect.objectContaining({ id: filter, name: 'Water filter' }));
});

// R-AUTH-2. Playwright turns off the memory a browser keeps whole pages in, so a page that comes back
// whole is tested in apps/web alone.
test('signing out ends the session, and Back shows nothing of the home', async ({
  page,
  device,
  userId,
}) => {
  await furnish(device);
  const main = page.getByRole('main');
  await page.goto('/rooms');
  await expect(main.getByText('Kitchen')).toBeVisible();
  await page.goto('/home/settings/appearance');
  await openPage(page, 'Account');
  await expect(main.getByText(`${userId}@example.com`)).toBeVisible();
  await expect(main.getByText('No passkeys yet.', { exact: false })).toBeVisible();
  await expectAccessible(page);

  await main.getByRole('button', { name: 'Sign out' }).click();
  const wayIn = main.getByRole('heading', { level: 1, name: 'Sign in to Renuix' });
  await expect(wayIn).toBeVisible();
  // Through settings, which a phone has one page more of, and into the page before, which held Rooms.
  for (let back = isWide(page) ? 2 : 3; back > 0; back--) {
    await page.goBack();
    await expect(wayIn).toBeVisible();
    await expect(page.getByText('Kitchen')).toHaveCount(0);
  }
  expect((await page.request.get('/auth/session')).status()).toBe(401);
});
