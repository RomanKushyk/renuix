import type { Page } from '@playwright/test';
import { cardOf, expect, expectAccessible, furnish, test } from './fixtures';

const CODE = '4006381333931';
// The bars of that code by the standard of EAN-13, 1 black: the guards, six digits, six more.
const BARS = [
  '101',
  '0001101',
  '0100111',
  '0101111',
  '0111101',
  '0001001',
  '0110011',
  '01010',
  '1000010',
  '1000010',
  '1000010',
  '1110100',
  '1000010',
  '1100110',
  '101',
].join('');

declare global {
  interface Window {
    /** Every track the page was given. */
    tracks: MediaStreamTrack[];
    /** Puts a pack before the camera. */
    showCode: () => void;
  }
}

/** A camera that films a canvas: this machine may have none, and nobody to hold a pack to it. */
const withCamera = (page: Page) =>
  page.addInitScript((bars) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
    const context = canvas.getContext('2d')!;
    let isShown = false;
    // A stream has a new picture only when something is drawn.
    setInterval(() => {
      context.fillStyle = 'white';
      context.fillRect(0, 0, 1280, 720);
      context.fillStyle = 'black';
      if (isShown)
        [...bars].forEach((bar, i) => bar === '1' && context.fillRect(450 + i * 4, 260, 4, 200));
    }, 50);
    window.tracks = [];
    window.showCode = () => (isShown = true);
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream();
      window.tracks.push(...stream.getTracks());
      return stream;
    };
  }, BARS);

test('closed as soon as it is opened, the camera gives the cursor to the field', async ({
  page,
  device,
}) => {
  await furnish(device);
  await withCamera(page);
  await page.goto('/supplies');
  await page.getByRole('main').getByRole('link', { name: 'Water filter' }).click();
  await cardOf(page, 'Water filter').getByRole('button', { name: 'Edit' }).click();
  const form = page.getByRole('dialog', { name: 'Change the item' });
  await form.getByRole('button', { name: 'Scan the barcode' }).focus();
  // In one go, while the form is still on its way out and so is not drawn anew.
  await page.evaluate(async () => {
    const button = (name: string) =>
      [...document.querySelectorAll('button')].findLast(
        (one) => (one.ariaLabel ?? one.textContent) === name,
      );
    button('Scan the barcode')!.click();
    while (!button('Type the digits')) await new Promise(requestAnimationFrame);
    button('Type the digits')!.click();
  });
  await expect(form.getByLabel('Barcode', { exact: true })).toBeFocused();
});

// R-QR-9, and the camera and its reader are asked for by the press alone.
test('a barcode is read into the form with the camera, and is stored by Save alone', async ({
  page,
  device,
}) => {
  const { home, filter } = await furnish(device);
  const readers: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('.wasm')) readers.push(request.url());
  });
  const cameras = () => page.evaluate(() => window.tracks.map((track) => track.readyState));
  const stored = async () =>
    (await device.read(home, 'nodes')).find((node) => node.id === filter)?.ean;

  await withCamera(page);
  await page.goto('/supplies');
  await page.getByRole('main').getByRole('link', { name: 'Water filter' }).click();
  await cardOf(page, 'Water filter').getByRole('button', { name: 'Edit' }).click();
  const form = page.getByRole('dialog', { name: 'Change the item' });
  await form.getByLabel('Barcode', { exact: true }).click();
  expect(await cameras()).toEqual([]);
  expect(readers).toEqual([]);

  await form.getByRole('button', { name: 'Scan the barcode' }).click();
  const step = page.getByRole('dialog', { name: 'Scan the barcode' });
  await expect(step.getByLabel('What the camera sees')).toBeVisible();
  await expectAccessible(page);
  expect(await cameras()).toEqual(['live']);
  expect(readers).toHaveLength(1);

  await page.evaluate(() => window.showCode());
  await expect(step).toBeHidden();
  await expect(form.getByLabel('Barcode', { exact: true })).toHaveValue(CODE);
  await expect(form.getByLabel('Barcode', { exact: true })).toBeInViewport();
  await expect(form.getByRole('button', { name: 'Scan the barcode' })).toBeFocused();
  expect(await cameras()).toEqual(['ended']);
  await expectAccessible(page);
  expect(await stored()).toBeUndefined();

  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();
  await expect.poll(stored).toBe(CODE);
});
