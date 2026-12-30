import { expect, expectAccessible, test } from './fixtures';

// R-NFR-7.
test('a message is checked over and over from its coming to its leaving, and never found short of contrast', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create the home' }).click();
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Add a room' }).click();
  const form = page.getByRole('dialog', { name: 'New room' });
  await form.getByLabel('Name').fill('Kitchen');
  await form.getByRole('button', { name: 'Add' }).click();

  // Supplies has no row for a room, so the message shows the way to it.
  const message = page.getByText('Kitchen added');
  await expect(message).toBeVisible();
  while (await message.isVisible()) await expectAccessible(page);
  await expectAccessible(page);
});

// R-NFR-7.
test('a text that fades while axe reads is judged as it stands once the fade is over', async ({
  page,
}) => {
  await page.goto('/');
  const lead = page.getByText('You can change the name and the currency later in settings.');
  await expect(lead).toBeVisible();
  await page.addStyleTag({ content: '@keyframes pale { from, to { opacity: 0.3 } }' });
  // Begun as axe arrives on the page: after the wait for what was moving, and before any rule runs.
  await lead.evaluate((text) => {
    let axe: unknown;
    Object.defineProperty(window, 'axe', {
      get: () => axe,
      set(arrived) {
        axe = arrived;
        text.style.animation = 'pale 1s';
      },
    });
  });

  await expectAccessible(page);
  await expect(lead).toHaveCSS('animation-name', 'pale');
});

// R-NFR-7.
test('a text too pale for its ground fails the accessibility check on color-contrast', async ({
  page,
}) => {
  await page.goto('/');
  const lead = page.getByText('You can change the name and the currency later in settings.');
  await expect(lead).toBeVisible();
  await expectAccessible(page);

  await lead.evaluate(({ style }) => {
    style.color = '#999';
    style.backgroundColor = '#bbb';
  });
  await expect(expectAccessible(page)).rejects.toThrow('color-contrast');
});
