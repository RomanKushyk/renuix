import { EanSchema } from '@renuix/core';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { purgeZXingModule } from 'zxing-wasm/reader';
import { prepareZXingModule, writeBarcode } from 'zxing-wasm/writer';
import type { Point } from './reader';

// The real reader on pictures drawn here: the bars of each symbol by its standard, a quiet zone round
// each, as a camera would see them. Only the file's address is the test's: `fetch` serves the bytes.

const nodeRequire = createRequire(import.meta.url);
const READER_WASM = readFileSync(nodeRequire.resolve('zxing-wasm/reader/zxing_reader.wasm'));
const WRITER_WASM = readFileSync(nodeRequire.resolve('zxing-wasm/writer/zxing_writer.wasm'));

// What each digit looks like as modules, 1 black: the odd code, its complement for the right half, and
// that reversed for the even one.
const ODD = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];
const RIGHT = ODD.map((bits) => [...bits].map((bit) => (bit === '1' ? '0' : '1')).join(''));
const EVEN = RIGHT.map((bits) => [...bits].reverse().join(''));
// Which half of the digits are odd and which even, by the first digit of an EAN-13.
const LEAD = [
  'OOOOOO',
  'OOEOEE',
  'OOEEOE',
  'OOEEEO',
  'OEOOEE',
  'OEEOOE',
  'OEEEOO',
  'OEOEOE',
  'OEOEEO',
  'OEEOEO',
];
// The same for the six digits of a UPC-E, by its check digit.
const SHORT = [
  'EEEOOO',
  'EEOEOO',
  'EEOOEO',
  'EEOOOE',
  'EOEEOO',
  'EOOEEO',
  'EOOOEE',
  'EOEOEO',
  'EOEOOE',
  'EOOEOE',
];

const digitsOf = (text: string) => [...text].map(Number);
const odd = (digits: number[]) => digits.map((digit) => ODD[digit]).join('');
const right = (digits: number[]) => digits.map((digit) => RIGHT[digit]).join('');
const byParity = (digits: number[], parity: string) =>
  digits.map((digit, i) => (parity[i] === 'O' ? ODD : EVEN)[digit]).join('');

/** An EAN-13: the guards, the first digit in the parity of the next six, then six of the right. */
function ean13(code: string) {
  const [first = 0, ...rest] = digitsOf(code);
  return `101${byParity(rest.slice(0, 6), LEAD[first]!)}01010${right(rest.slice(6))}101`;
}
const ean8 = (code: string) => {
  const digits = digitsOf(code);
  return `101${odd(digits.slice(0, 4))}01010${right(digits.slice(4))}101`;
};
/** A UPC-A is an EAN-13 with a zero in front. */
const upcA = (code: string) => ean13(`0${code}`);
/** A UPC-E: number system, six digits in the parity its check digit sets, the check digit, and its own
 *  end guard. */
function upcE(code: string) {
  const digits = digitsOf(code);
  return `101${byParity(digits.slice(1, 7), SHORT[digits[7]!]!)}010101`;
}

const SCALE = 3;
const QUIET = 12;
const HEIGHT = 90;
const MARGIN = 20;

/** The bars as the pixels of a picture, and the box they stand in. */
function drawn(modules: string, scale = SCALE) {
  const width = (modules.length + QUIET * 2) * scale;
  const height = HEIGHT + MARGIN * 2;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = MARGIN; y < MARGIN + HEIGHT; y++)
    for (let at = 0; at < modules.length; at++) {
      if (modules[at] !== '1') continue;
      for (let x = (QUIET + at) * scale; x < (QUIET + at + 1) * scale; x++)
        data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  const picture: ImageData = { data, width, height, colorSpace: 'srgb' };
  const bars = {
    left: QUIET * scale,
    right: (QUIET + modules.length) * scale,
    top: MARGIN,
    bottom: MARGIN + HEIGHT,
  };
  return { picture, bars };
}

/** What the writer of the package draws, as pixels: its svg is rectangles on white. */
async function written(format: 'QRCode' | 'Code128', text: string, scale = 4): Promise<ImageData> {
  prepareZXingModule({
    overrides: {
      wasmBinary: WRITER_WASM.buffer.slice(
        WRITER_WASM.byteOffset,
        WRITER_WASM.byteOffset + WRITER_WASM.byteLength,
      ) as ArrayBuffer,
    },
    fireImmediately: true,
  });
  const { svg, error } = await writeBarcode(text, { format });
  expect(error).toBe('');
  const [, wide, tall] = /<svg width="(\d+)" height="(\d+)"/.exec(svg)!.map(Number);
  const width = wide! * scale;
  const height = tall! * scale;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  // Each black rectangle of it is "M x y h w v h h -w Z".
  for (const found of svg.matchAll(/M(\d+) (\d+)h(\d+)v(\d+)h-\d+Z/g)) {
    const [x, y, w, h] = found.slice(1).map(Number) as [number, number, number, number];
    for (let row = y * scale; row < (y + h) * scale; row++)
      for (let column = x * scale; column < (x + w) * scale; column++)
        data.fill(0, (row * width + column) * 4, (row * width + column) * 4 + 3);
  }
  return { data, width, height, colorSpace: 'srgb' };
}

/** Pictures side by side on white, each centred. */
function beside(...parts: ImageData[]): ImageData {
  const gap = 40;
  const width = parts.reduce((sum, part) => sum + part.width + gap, gap);
  const height = Math.max(...parts.map((part) => part.height)) + gap * 2;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  let left = gap;
  for (const part of parts) {
    const top = Math.floor((height - part.height) / 2);
    for (let y = 0; y < part.height; y++)
      data.set(
        part.data.subarray(y * part.width * 4, (y + 1) * part.width * 4),
        ((top + y) * width + left) * 4,
      );
    left += part.width + gap;
  }
  return { data, width, height, colorSpace: 'srgb' };
}

const EAN = '4006381333931';
const SHORT_EAN = '96385074';
const SHOP = '2012345678903';

// What the page asks for, and what it is answered with.
const asked: string[] = [];
const file = () =>
  new Response(new Uint8Array(READER_WASM), { headers: { 'content-type': 'application/wasm' } });

beforeEach(() => {
  asked.length = 0;
  // The module of the package is kept by the process, and a test begins with none.
  purgeZXingModule();
  vi.resetModules();
  vi.stubGlobal('fetch', async (address: string) => {
    asked.push(address);
    return file();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The module as a page meets it for the first time, and its reader once loaded. */
const fresh = () => import('./reader');
async function loaded() {
  const { loadReader } = await fresh();
  return loadReader();
}

describe('reading a picture', () => {
  it.each([
    ['an EAN-13', ean13(EAN), EAN],
    ['an EAN-8', ean8(SHORT_EAN), SHORT_EAN],
    ['a UPC-A, as the 13 digits core keeps it in', upcA('036000291452'), '0036000291452'],
    ['a UPC-E, as the 13 digits of its UPC-A', upcE('04252614'), '0042100005264'],
    ['a shop’s own code, of prefix 20', ean13(SHOP), SHOP],
  ])('reads %s into core’s one form', async (_, modules, code) => {
    const reader = await loaded();
    const seen = await reader.readFrame(drawn(modules).picture);
    expect(seen?.code).toBe(code);
    expect(EanSchema.parse(seen?.code)).toBe(code);
  });

  it.each([
    ['a QR code of a link', () => written('QRCode', 'https://example.com/parcel/1')],
    ['a QR code of the 13 digits of a real EAN', () => written('QRCode', EAN)],
    ['a Code 128 of a parcel’s number', () => written('Code128', 'PARCEL-0001')],
    ['a Code 128 of the 13 digits of a real EAN', () => written('Code128', EAN)],
  ])('gives a result with no code for %s', async (_, draw) => {
    const reader = await loaded();
    const seen = await reader.readFrame(await draw());
    expect(seen).toBeDefined();
    expect(seen?.code).toBeUndefined();
  });

  it.each([
    ['first', true],
    ['last', false],
  ])('takes a product’s code over a QR code in the same picture, which is %s', async (_, first) => {
    const reader = await loaded();
    const qr = await written('QRCode', 'https://example.com/parcel/1');
    const product = drawn(ean13(EAN)).picture;
    const seen = await reader.readFrame(first ? beside(qr, product) : beside(product, qr));
    expect(seen?.code).toBe(EAN);
  });

  it('gives undefined for a picture with nothing in it', async () => {
    const reader = await loaded();
    const blank: ImageData = {
      data: new Uint8ClampedArray(320 * 240 * 4).fill(255),
      width: 320,
      height: 240,
      colorSpace: 'srgb',
    };
    expect(await reader.readFrame(blank)).toBeUndefined();
  });

  it('puts the corners round the bars, in the pixels of the picture', async () => {
    const reader = await loaded();
    const { picture, bars } = drawn(ean13(EAN), 4);
    const seen = await reader.readFrame(picture);
    expect(seen?.code).toBe(EAN);
    const corners: readonly Point[] = seen && 'corners' in seen ? seen.corners : [];
    expect(corners).toHaveLength(4);
    const xs = corners.map(({ x }) => x);
    const ys = corners.map(({ y }) => y);
    // Within two modules of the box, and none of them outside the picture.
    const near = (found: number, expected: number) => Math.abs(found - expected) <= 8;
    expect(near(Math.min(...xs), bars.left)).toBe(true);
    expect(near(Math.max(...xs), bars.right)).toBe(true);
    expect(near(Math.min(...ys), bars.top)).toBe(true);
    expect(near(Math.max(...ys), bars.bottom)).toBe(true);
    expect(new Set(xs).size).toBeGreaterThan(1);
    expect(new Set(ys).size).toBeGreaterThan(1);
  });
});

describe('loading it', () => {
  it('asks for nothing when the module is only imported', async () => {
    await fresh();
    expect(asked).toEqual([]);
  });

  it('asks for one file, from its own origin, and for no more once it is loaded', async () => {
    const { loadReader } = await fresh();
    const reader = await loadReader();
    const first = [...asked];
    expect(new Set(first).size).toBe(1);
    expect(first[0]).toMatch(/\.wasm$/);
    // No other origin: not a link, and not one that leaves the origin out.
    expect(first[0]).not.toContain('http');
    expect(first[0]).not.toContain('//');

    await loadReader();
    await reader.readFrame(drawn(ean13(EAN)).picture);
    expect(asked).toEqual(first);
  });

  it('asks for the file once for two calls that come together', async () => {
    const { loadReader } = await fresh();
    const [one, other] = await Promise.all([loadReader(), loadReader()]);
    expect(asked).toHaveLength(1);
    expect((await one.readFrame(drawn(ean13(EAN)).picture))?.code).toBe(EAN);
    expect((await other.readFrame(drawn(ean13(EAN)).picture))?.code).toBe(EAN);
  });

  it.each([
    ['cannot be reached', () => undefined],
    ['is not there', () => new Response('', { status: 404 })],
  ])('rejects when the file %s, and tries again when it is asked again', async (_, answer) => {
    // The reader says what it could not do, and the test knows.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { loadReader } = await fresh();
    vi.stubGlobal('fetch', async (address: string) => {
      asked.push(address);
      return answer() ?? Promise.reject(new TypeError('Failed to fetch'));
    });
    let failed = false;
    await loadReader().catch(() => {
      failed = true;
    });
    expect(failed).toBe(true);

    vi.stubGlobal('fetch', async (address: string) => {
      asked.push(address);
      return file();
    });
    const reader = await loadReader();
    expect((await reader.readFrame(drawn(ean13(EAN)).picture))?.code).toBe(EAN);
  });
});
