import type { Locator, Page } from '@playwright/test';
import { cardOf, expect, test } from './fixtures';

/** Why what has the focus cannot be seen, or null when it can: its box is in the window, nothing lies
 *  over it, and an outline is drawn on it. It runs in the page. */
function whyNotSeen() {
  const target = document.activeElement;
  // Tab off the end of the page passes through the body, which is no control.
  if (!target || target === document.body) return null;

  const nameOf = (element: Element) => {
    const words =
      element.getAttribute('aria-label') ??
      (element as HTMLInputElement).labels?.[0]?.textContent ??
      element.textContent;
    return `<${element.tagName.toLowerCase()}> "${words?.trim().slice(0, 40)}"`;
  };
  const named = nameOf(target);

  const box = target.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return `${named} has no box`;
  const { innerWidth, innerHeight } = window;
  if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth)
    return `${named} is not in the window: its box is ${Math.round(box.top)} to ${Math.round(box.bottom)} down and ${Math.round(box.left)} to ${Math.round(box.right)} across, in a window ${innerWidth} wide and ${innerHeight} high`;

  const hits = [
    [0.5, 0.5],
    [0.1, 0.1],
    [0.9, 0.1],
    [0.1, 0.9],
    [0.9, 0.9],
  ].map(([across, down]) =>
    document.elementFromPoint(box.left + box.width * across!, box.top + box.height * down!),
  );
  if (!hits.some((hit) => hit && target.contains(hit)))
    return `${named} is covered: its points lie over ${[...new Set(hits.map((hit) => (hit ? nameOf(hit) : 'nothing')))].join(', ')}`;

  // A row draws its outline on its ::after, and a control on itself.
  const isOutlined = (style: CSSStyleDeclaration) =>
    style.outlineStyle !== 'none' &&
    style.outlineStyle !== 'hidden' &&
    parseFloat(style.outlineWidth) > 0;
  if (
    ![undefined, '::after', '::before'].some((part) => isOutlined(getComputedStyle(target, part)))
  )
    return `${named} has no outline`;
  return null;
}

/** Presses Tab until `target` has the focus, and after each press asks whether what has it is seen. */
async function tabTo(page: Page, target: Locator, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  const LIMIT = 40;
  await expect(target).toBeVisible();
  for (let presses = 1; presses <= LIMIT; presses++) {
    await page.keyboard.press(key);
    // A sheet and a screen are still on their way when the key is pressed.
    await expect
      .poll(() => page.evaluate(whyNotSeen), {
        message: `what has the focus after ${key} ${presses}, on the way to ${target}`,
      })
      .toBeNull();
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error(`${LIMIT} presses of ${key} did not reach ${target}`);
}

// R-NFR-7.
test('the main flow is done by the keyboard alone, and what has the focus is always in sight', async ({
  page,
  device,
}) => {
  const { keyboard } = page;
  const main = page.getByRole('main');
  const title = (name: string) => main.getByRole('heading', { level: 1, name, exact: true });
  const heard = (words: string) => page.getByRole('status').filter({ hasText: words });
  const nav = (name: string) =>
    page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name, exact: true });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your home' })).toBeVisible();
  await tabTo(page, page.getByRole('button', { name: 'Create the home' }));
  await keyboard.press('Enter');
  await expect(title('Supplies')).toBeFocused();

  await tabTo(page, main.getByRole('button', { name: 'Add a room' }));
  await keyboard.press('Enter');
  const roomForm = page.getByRole('dialog', { name: 'New room' });
  await expect(roomForm.getByLabel('Name')).toBeFocused();
  await keyboard.type('Kitchen');
  await keyboard.press('Enter');
  await expect(roomForm).toBeHidden();
  await expect(heard('Kitchen added')).toBeAttached();
  await expect(title('Supplies')).toBeFocused();

  await tabTo(page, main.getByRole('button', { name: 'Add an item' }));
  await keyboard.press('Enter');
  const itemForm = page.getByRole('dialog', { name: 'New item' });
  await expect(itemForm.getByLabel('Name', { exact: true })).toBeFocused();
  await keyboard.type('Water filter');
  const where = itemForm.getByRole('button', { name: 'Where' });
  await tabTo(page, where);
  await keyboard.press('Enter');
  await expect(itemForm.getByRole('combobox', { name: 'Where' })).toBeFocused();
  await keyboard.press('ArrowDown');
  await keyboard.press('Enter');
  await expect(where).toBeFocused();
  await expect(where).toContainText('Kitchen');
  await tabTo(page, itemForm.getByLabel('Interval, days'));
  await keyboard.type('180');
  const more = itemForm.getByRole('button', { name: 'More', exact: true });
  await tabTo(page, more);
  await keyboard.press('Enter');
  await expect(more).toHaveAttribute('aria-expanded', 'true');

  // The form is taller than its sheet, so Close is scrolled out of sight by now. Tab goes round to it
  // and Shift+Tab back, and where each lands is to be seen.
  const add = itemForm.getByRole('button', { name: 'Add' });
  await tabTo(page, add);
  await tabTo(page, itemForm.getByRole('button', { name: 'Close' }));
  await tabTo(page, add, 'Shift+Tab');
  await keyboard.press('Enter');
  await expect(itemForm).toBeHidden();
  await expect(heard('Water filter added')).toBeAttached();
  await expect(title('Supplies')).toBeFocused();

  await tabTo(page, main.getByRole('link', { name: 'Water filter' }));
  await keyboard.press('Enter');
  const card = cardOf(page, 'Water filter');
  await expect(card.getByRole('heading', { name: 'Water filter' })).toBeFocused();

  const [home] = await device.homes();
  const stored = async () => (await device.read(home!, 'replacements')).length;
  const past = card.getByRole('listitem').filter({ hasText: 'Replaced' });
  const replaced = card.getByRole('button', { name: 'Replaced', exact: true });
  await tabTo(page, replaced);
  await keyboard.press('Enter');
  await expect(heard('Water filter replaced')).toBeAttached();
  // Alt+T takes the keys to the message, which waits for as long as they are there.
  await keyboard.press('Alt+T');
  await expect(page.locator('[aria-keyshortcuts="Alt+T"]')).toBeFocused();
  await expect(card.getByText('Replaced today')).toBeVisible();
  await expect(past).toHaveCount(1);
  await expect.poll(stored).toBe(1);

  await tabTo(page, page.getByRole('button', { name: 'Undo' }));
  await keyboard.press('Enter');
  await expect(past).toHaveCount(0);
  await expect.poll(stored).toBe(0);
  await expect(replaced).toBeFocused();

  await keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(main.getByRole('link', { name: 'Water filter' })).toBeFocused();

  await tabTo(page, nav('History'));
  await keyboard.press('Enter');
  await expect(title('History')).toBeFocused();
  await tabTo(page, nav('Rooms'));
  await keyboard.press('Enter');
  await expect(title('Rooms')).toBeFocused();
  await tabTo(page, main.getByRole('link', { name: 'Kitchen' }));
  await keyboard.press('Enter');
  await expect(title('Kitchen')).toBeFocused();
  await expect(main.getByRole('link', { name: 'Water filter' })).toBeVisible();
});

// R-NFR-7.
test('what has the focus is not taken for seen when it has no outline, lies under something or is out of the window', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your home' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await expect.poll(() => page.evaluate(whyNotSeen)).toBeNull();

  const cases = {
    'has no outline': '*:focus-visible { outline: none !important }',
    'is covered': "html::before { content: ''; position: fixed; inset: 0; z-index: 99999 }",
    'is not in the window': '*:focus { translate: 0 -2000px }',
  };
  for (const [why, content] of Object.entries(cases)) {
    const style = await page.addStyleTag({ content });
    expect(await page.evaluate(whyNotSeen), content).toContain(why);
    await style.evaluate((rule) => rule.parentNode?.removeChild(rule));
  }
});
