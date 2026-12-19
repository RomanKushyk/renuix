import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors } from '../packages/theme/src/index.ts';
import { drawIcon, ICON_FILES, type IconFile, IMAGES } from './app-icons.ts';

const MOBILE = join(IMAGES, '../..');

const hex = (pixels: Uint8Array, at: number) =>
  `#${Buffer.from(pixels.subarray(at, at + 3)).toString('hex')}`;

/** The drawing's corner and edge colours, its lowest alpha, and where its ink lies in pixels. */
function read(file: IconFile) {
  const { pixels, size } = drawIcon(file);
  const centre = size / 2;
  let lowestAlpha = 255;
  let top = size;
  let bottom = 0;
  let farthest = 0;
  for (let i = 0; i < size * size; i++) {
    const alpha = pixels[i * 4 + 3]!;
    lowestAlpha = Math.min(lowestAlpha, alpha);
    if (alpha === 0) continue;
    const x = i % size;
    const y = Math.floor(i / size);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
    // The pixel's far corner, not its centre.
    const dx = Math.max(Math.abs(x - centre), Math.abs(x + 1 - centre));
    const dy = Math.max(Math.abs(y - centre), Math.abs(y + 1 - centre));
    farthest = Math.max(farthest, Math.hypot(dx, dy));
  }
  return {
    size,
    lowestAlpha,
    cornerAlpha: pixels[3]!,
    corner: hex(pixels, 0),
    topEdge: hex(pixels, centre * 4),
    // Inside the stem, at 42 of the 120 box.
    mark: hex(pixels, (centre * size + Math.round(size * 0.35)) * 4),
    height: bottom - top,
    farthest,
  };
}

describe('the app icons', () => {
  // A red run here after a change to docs/specs/brand: `node scripts/app-icons.ts`.
  it.each(ICON_FILES)('%s is what the spec draws', (file) => {
    const committed = readFileSync(join(IMAGES, file));
    expect(committed.equals(drawIcon(file).png)).toBe(true);
  });

  it.each([
    ['icon.png', '#f8f5ef', '#1c1a19'],
    ['icon-dark.png', '#201f22', '#eceae7'],
    ['icon-tinted.png', '#000000', '#ffffff'],
  ] as const)('%s is an opaque 1024 px square, %s under %s', (file, corner, mark) => {
    expect(read(file)).toMatchObject({ size: 1024, lowestAlpha: 255, corner, mark });
  });

  it('favicon.png is a 48 px plate with clear corners', () => {
    expect(read('favicon.png')).toMatchObject({ size: 48, cornerAlpha: 0, topEdge: '#f8f5ef' });
  });

  it.each(['android-icon-foreground.png', 'android-icon-monochrome.png'] as const)(
    '%s holds the mark, 48 dp tall, inside the 66 dp safe zone of a clear canvas',
    (file) => {
      const { size, cornerAlpha, height, farthest } = read(file);
      const dp = size / 108;
      expect(size).toBe(1024);
      expect(cornerAlpha).toBe(0);
      expect(Math.abs(height / dp - 48)).toBeLessThan(0.25);
      expect(farthest / dp).toBeLessThanOrEqual(33);
    },
  );
});

/** The disc of a launch image: its colour, how much of the canvas it spans, and the mark on it. */
function disc(file: IconFile) {
  const { pixels, size } = drawIcon(file);
  const centre = size / 2;
  const ground = hex(pixels, centre * 4);
  const mark = hex(pixels, (centre * size + Math.round(size * 0.33)) * 4);
  const rows = { disc: [] as number[], mark: [] as number[] };
  for (let i = 0; i < size * size; i++) {
    if (pixels[i * 4 + 3]! < 128) continue;
    const y = Math.floor(i / size);
    const colour = hex(pixels, i * 4);
    if (rows.disc.at(-1) !== y) rows.disc.push(y);
    if (colour === mark && rows.mark.at(-1) !== y) rows.mark.push(y);
  }
  return {
    ground,
    mark,
    cornerAlpha: pixels[3]!,
    spans: rows.disc.length / size,
    markHeight: rows.mark.length / size,
    markCentre: (rows.mark[0]! + rows.mark.at(-1)! + 1) / 2 / size,
  };
}

describe('the launch images', () => {
  it.each([
    ['splash-icon.png', '#f8f5ef', '#1c1a19'],
    ['splash-icon-dark.png', '#201f22', '#eceae7'],
  ] as const)('%s is a disc of %s with the mark in %s', (file, ground, mark) => {
    const drawn = disc(file);
    expect(drawn).toMatchObject({ ground, mark, cornerAlpha: 0, spans: 1 });
    expect(drawn.markHeight).toBeCloseTo(2 / 3, 2);
    expect(drawn.markCentre).toBeCloseTo(0.5, 2);
  });

  it('splash-icon-ios.png shows nothing', () => {
    const { pixels } = drawIcon('splash-icon-ios.png');
    expect(pixels.every((channel) => channel === 0)).toBe(true);
  });
});

describe('apps/mobile', () => {
  const { expo } = JSON.parse(readFileSync(join(MOBILE, 'app.json'), 'utf8'));

  it('names the icons, and nothing of the Expo set', () => {
    expect(expo.icon).toBe('./assets/images/icon.png');
    expect(expo.ios.icon).toEqual({
      light: './assets/images/icon.png',
      dark: './assets/images/icon-dark.png',
      tinted: './assets/images/icon-tinted.png',
    });
    expect(expo.android.adaptiveIcon).toEqual({
      backgroundColor: '#f8f5ef',
      foregroundImage: './assets/images/android-icon-foreground.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    });
    expect(expo.web.favicon).toBe('./assets/images/favicon.png');
  });

  it('launches on the page colour, with the disc on Android and nothing on iOS', () => {
    const splash = expo.plugins.find(
      (plugin: unknown) => [plugin].flat()[0] === 'expo-splash-screen',
    );
    expect(splash[1]).toEqual({
      backgroundColor: colors.light.page,
      dark: { backgroundColor: colors.dark.page },
      ios: { image: './assets/images/splash-icon-ios.png' },
      android: {
        image: './assets/images/splash-icon.png',
        // The plugin's canvas is in dp, so this is the disc's own width.
        imageWidth: 160,
        dark: { image: './assets/images/splash-icon-dark.png' },
      },
    });
  });

  it('wears the signed colours alone', () => {
    const signed: string[] = [...Object.values(colors.light), ...Object.values(colors.dark)];
    const worn = JSON.stringify(expo).match(/#[0-9a-f]{3,8}\b/gi) ?? [];
    expect(worn.filter((colour) => !signed.includes(colour))).toEqual([]);
  });

  it('keeps no other file in assets', () => {
    const files = readdirSync(join(MOBILE, 'assets'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
    expect(files.sort()).toEqual([...ICON_FILES].sort());
  });
});
