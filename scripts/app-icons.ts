import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';

// Draws the mobile app's icons from the signed SVG files [Brand]: `node scripts/app-icons.ts`.
// Expo takes PNG alone. The renderer is WASM and its version is pinned, so every machine draws the
// same bytes and the test can compare them.

const HERE = fileURLToPath(import.meta.url);
const SPEC = join(dirname(HERE), '../docs/specs/brand');
export const IMAGES = join(dirname(HERE), '../apps/mobile/assets/images');

await initWasm(readFileSync(createRequire(HERE).resolve('@resvg/resvg-wasm/index_bg.wasm')));

const spec = (file: string) => readFileSync(join(SPEC, file), 'utf8');
const light = spec('icon-light.svg');

const GROUND = /<rect[^>]*>/;
const BOX = 'viewBox="0 0 120 120"';

// Android's canvas is 108 dp and the mark, 68 units tall, stands 48 dp on it: 153 units of canvas
// around the centre of the 120 box.
const androidLayer = light.replace(GROUND, '').replace(BOX, 'viewBox="-16.5 -16.5 153 153"');

// iOS colours the tinted icon by its brightness. The ground is drawn, because Expo paints white
// behind a transparent one.
const tinted = spec('mark.svg')
  .replaceAll('currentColor', '#ffffff')
  .replace('<path', '<rect width="120" height="120" fill="#000000"/><path');

const SOURCES = {
  'icon.png': { svg: light, size: 1024 },
  'icon-dark.png': { svg: spec('icon-dark.svg'), size: 1024 },
  'icon-tinted.png': { svg: tinted, size: 1024 },
  'android-icon-foreground.png': { svg: androidLayer, size: 1024 },
  'android-icon-monochrome.png': { svg: androidLayer, size: 1024 },
  // Expo scales it to 16, 32 and 48; on the 16 grid each of them lands on whole pixels.
  'favicon.png': { svg: spec('favicon.svg'), size: 48 },
};

export type IconFile = keyof typeof SOURCES;
export const ICON_FILES = Object.keys(SOURCES) as IconFile[];

/** The icon as the spec draws it now: the PNG, and its RGBA pixels. */
export function drawIcon(file: IconFile) {
  const { svg, size } = SOURCES[file];
  const image = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render();
  return { png: Buffer.from(image.asPng()), pixels: image.pixels, size: image.width };
}

const script = process.argv[1];
if (script && existsSync(script) && realpathSync(script) === realpathSync(HERE)) {
  for (const file of ICON_FILES) writeFileSync(join(IMAGES, file), drawIcon(file).png);
}
