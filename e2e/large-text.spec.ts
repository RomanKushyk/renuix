import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { uk } from '../apps/web/src/i18n/messages';
import { cardOf, expect, test, type Device } from './fixtures';

test.use({ locale: 'uk-UA' });

/** The browser's own text size at 200%, as a person sets it: a style on the page would not be that. */
async function enlargeText(page: Page) {
  const browser = await page.context().newCDPSession(page);
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
}

/** What a person cannot read at this text size: the page scrolls sideways, a text is cut by what holds
 *  it, or a text lies outside the window. It runs in the page. */
function lostText() {
  const found: string[] = [];
  const { innerWidth } = window;
  const { scrollWidth } = document.scrollingElement!;
  if (scrollWidth > innerWidth)
    found.push(`the page scrolls sideways: ${scrollWidth} wide in ${innerWidth}`);

  const cuts = ['hidden', 'clip'];
  const scrolls = ['auto', 'scroll'];
  const nameOf = (element: Element) =>
    `<${element.tagName.toLowerCase()} class="${element.getAttribute('class')?.slice(0, 60) ?? ''}">`;
  const range = document.createRange();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const words = node.textContent?.trim();
    const holder = node.parentElement!;
    if (!words || holder.closest('svg')) continue;
    if (getComputedStyle(holder).visibility === 'hidden') continue;
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].filter(
      ({ width, height }) => width > 0 && height > 0,
    );
    const said = `"${words.slice(0, 40)}" in ${nameOf(holder)}`;

    // A vertical scroller lets what is below its edge be reached, so it cuts nothing downwards.
    let scrollsDown = false;
    let isHiddenOnPurpose = false;
    const lost: string[] = [];
    for (let up: Element | null = holder; up; up = up.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(up);
      const box = up.getBoundingClientRect();
      // What is kept out of sight for a screen reader alone is a box of one pixel.
      if (
        box.width <= 1 &&
        box.height <= 1 &&
        (overflowX !== 'visible' || overflowY !== 'visible')
      ) {
        isHiddenOnPurpose = true;
        break;
      }
      if (overflowX === 'visible' && overflowY === 'visible') continue;
      const [left, top] = [box.left + up.clientLeft, box.top + up.clientTop];
      const [right, bottom] = [left + up.clientWidth, top + up.clientHeight];
      for (const line of lines) {
        if (
          (cuts.includes(overflowX) || scrolls.includes(overflowX)) &&
          (line.left < left - 1 || line.right > right + 1)
        )
          lost.push(`${said} is cut at the side by ${nameOf(up)}`);
        // A line is taller than its glyphs, so a little of it may stand out of a box that fits them.
        const slack = line.height / 4;
        if (
          cuts.includes(overflowY) &&
          !scrollsDown &&
          (line.top < top - slack || line.bottom > bottom + slack)
        )
          lost.push(`${said} is cut at the top or the bottom by ${nameOf(up)}`);
      }
      if (scrolls.includes(overflowY)) scrollsDown = true;
    }
    if (isHiddenOnPurpose) continue;
    // Sideways only: a page is there to be scrolled down.
    for (const line of lines)
      if (line.left < -1 || line.right > innerWidth + 1)
        lost.push(
          `${said} lies outside the window, from ${Math.round(line.left)} to ${Math.round(line.right)}`,
        );
    found.push(...lost);
  }
  return [...new Set(found)];
}

/** Nothing is lost on the page as it stands, once what moves has come to rest. */
const expectNothingLost = (page: Page, where: string, timeout = 5_000) =>
  expect
    .poll(() => page.evaluate(lostText), { message: `${where} at 200% text`, timeout })
    .toEqual([]);

const NAMES = {
  home: 'Наша велика квартира на Липовій алеї, будинок чотирнадцять',
  address: 'вулиця Липова алея, будинок 14, квартира 68, місто Київ, Україна, 01001',
  kitchen: 'Кухня з великим вікном, що виходить на південну сторону двору',
  bathroom: 'Ванна кімната з душовою кабіною та пральною машиною',
  cupboard: 'Нижня шафа під мийкою біля вікна',
  shelf: 'Висувна полиця з органайзером для дрібниць',
  device: 'Система зворотного осмосу з мінералізатором',
  part: 'Колба попередньої механічної очистки води',
  cartridge: 'Змінний вугільний картридж для системи зворотного осмосу',
  bag: 'Мішок для пилососа з двома фільтрами тонкого очищення',
  nozzle: 'Насадка для електричної зубної щітки з м’якою щетиною',
  water: 'Дуже жорстка вода у всьому будинку, де фільтри засмічуються швидше',
  family: 'Інтенсивне щоденне користування для великої родини',
  note: 'Старий картридж був майже чорний, а новий довелося шукати у двох магазинах',
};

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

const PRODUCT = {
  brand: 'Аквафор',
  productName: 'Вугільний картридж «Преміум» зі зниженим вмістом хлору',
  partNumber: 'AQ-ПР-0123456789-XXL',
};

/** A home whose every name is long, with levels inside levels, two coefficients and replacements that
 *  have a price and a note. */
async function furnishLong(device: Device) {
  const ids = {
    home: randomUUID(),
    kitchen: randomUUID(),
    bathroom: randomUUID(),
    cupboard: randomUUID(),
    shelf: randomUUID(),
    device: randomUUID(),
    part: randomUUID(),
    cartridge: randomUUID(),
    bag: randomUUID(),
    nozzle: randomUUID(),
    water: randomUUID(),
    family: randomUUID(),
  };
  const node = (id: string, parent: string, kind: string, name: string, more: object = {}) => ({
    op: 'node.create',
    node: { id, kind, parentId: parent, name, ...more },
  });
  const interval = (value: number) => ({ interval: { value, unit: 'days' } });
  const replacement = (consumableId: string, days: number, amountMinor: number) => ({
    op: 'replacement.log',
    replacement: {
      id: randomUUID(),
      consumableId,
      date: daysAgo(days),
      product: PRODUCT,
      price: { amountMinor, currency: 'UAH' },
      note: NAMES.note,
    },
  });
  await device.write(
    ids.home,
    {
      op: 'home.create',
      home: { id: ids.home, name: NAMES.home, addressLabel: NAMES.address, currency: 'UAH' },
    },
    node(ids.kitchen, ids.home, 'room', NAMES.kitchen),
    node(ids.bathroom, ids.home, 'room', NAMES.bathroom),
    node(ids.cupboard, ids.kitchen, 'place', NAMES.cupboard),
    node(ids.shelf, ids.cupboard, 'place', NAMES.shelf),
    node(ids.device, ids.shelf, 'device', NAMES.device),
    node(ids.part, ids.device, 'part', NAMES.part),
    {
      op: 'coefficient.create',
      coefficient: { id: ids.water, name: NAMES.water, factor: 0.8, scope: 'home' },
    },
    {
      op: 'coefficient.create',
      coefficient: { id: ids.family, name: NAMES.family, factor: 0.9, scope: 'item' },
    },
    node(ids.cartridge, ids.part, 'consumable', NAMES.cartridge, {
      ...interval(180),
      ...PRODUCT,
      buyLink:
        'https://www.rozetka.com.ua/ua/aquaphor-premium-carbon-cartridge-for-reverse-osmosis/',
      coefficientIds: [ids.family],
      spareStock: 2,
    }),
    node(ids.bag, ids.kitchen, 'consumable', NAMES.bag, { ...interval(90), spareStock: 0 }),
    node(ids.nozzle, ids.bathroom, 'consumable', NAMES.nozzle, interval(60)),
    ...[20, 200, 380, 560, 740].map((days, i) =>
      replacement(ids.cartridge, days, 128_900 + i * 1_000),
    ),
    replacement(ids.bag, 400, 45_000),
  );
  return ids;
}

// R-NFR-7.
test('at 200% text nothing on any screen is cut, lies outside the window or scrolls sideways', async ({
  page,
  device,
}) => {
  const ids = await furnishLong(device);
  const main = page.getByRole('main');
  const link = (name: string) => main.getByRole('link', { name });
  await enlargeText(page);

  /** Opens a screen, waits for what it shows, and looks. */
  async function look(where: string, address: string, ready: Locator) {
    await page.goto(address);
    await expect(ready).toBeVisible();
    await expectNothingLost(page, where);
  }

  await look('Supplies', '/supplies', link(NAMES.cartridge));
  await expect(page.locator('html')).toHaveCSS('font-size', '32px');

  await main.getByRole('button', { name: uk.filters.name }).click();
  const filters = page.getByRole('dialog', { name: uk.filters.name });
  await expect(filters).toBeVisible();
  await expectNothingLost(page, 'the filters');

  await look(
    'the card of an item',
    `/supplies?item=${ids.cartridge}`,
    cardOf(page, NAMES.cartridge),
  );
  const card = cardOf(page, NAMES.cartridge);
  const closed = card.getByRole('button', { expanded: false });
  for (let left = await closed.count(); left > 0; left--) await closed.first().click();
  await card.getByRole('button', { name: uk.history.all(5) }).click();
  await expectNothingLost(page, 'the card of an item with all that it folds open');

  await card.getByRole('button', { name: uk.item.edit }).click();
  const form = page.getByRole('dialog', { name: uk.thing.kinds.consumable.change });
  await expect(form).toBeVisible();
  await expectNothingLost(page, 'the form of an item');

  await look('Supplies again', '/supplies', link(NAMES.cartridge));
  await main.getByRole('button', { name: uk.empty.nothingYet.action }).click();
  const newItem = page.getByRole('dialog', { name: uk.thing.kinds.consumable.title });
  await newItem.getByRole('button', { name: uk.more, exact: true }).click();
  await newItem.getByRole('button', { name: new RegExp(`^${uk.thing.where}`) }).click();
  await expect(newItem.getByRole('option').first()).toBeVisible();
  await expectNothingLost(page, 'the form of a new item, with More and the places open');

  await look('Rooms', '/rooms', link(NAMES.kitchen));
  await look('a room', `/rooms/${ids.kitchen}`, link(NAMES.bag));
  await look('a level', `/rooms/${ids.shelf}`, link(NAMES.cartridge));
  await look('History', '/history', main.getByText(NAMES.note).first());
  await look('Home', '/home', main.getByText(NAMES.home));
  await look('the coefficients', '/home/coefficients', main.getByText(NAMES.water));

  const { settings } = uk;
  await look('Settings', '/home/settings', main.getByText(NAMES.home).first());
  await look('settings, the home', '/home/settings/home', main.getByText(NAMES.address));
  await look('settings, the look', '/home/settings/appearance', main.getByText(settings.theme));
  await look('settings, the account', '/home/settings/account', main.getByText('@example.com'));
  await look('settings, the data', '/home/settings/data', main.getByText(settings.download));
});

// R-NFR-7.
test('a text cut by what holds it fails the check', async ({ page, device }) => {
  await furnishLong(device);
  const name = page.getByRole('main').getByRole('link', { name: NAMES.cartridge });
  await enlargeText(page);
  await page.goto('/supplies');
  await expect(name).toBeVisible();
  await expectNothingLost(page, 'Supplies');
  await name.evaluate(({ style }) => {
    style.whiteSpace = 'nowrap';
    style.overflow = 'hidden';
    style.display = 'block';
    style.maxWidth = '8rem';
  });
  await expect(expectNothingLost(page, 'Supplies', 1_000)).rejects.toThrow('is cut');
});
