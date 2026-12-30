import { expect, it } from 'vitest';
import { boxIn } from './box';

const corners = (left: number, top: number, right: number, bottom: number) => [
  { x: left, y: top },
  { x: right, y: top },
  { x: right, y: bottom },
  { x: left, y: bottom },
];
const middle = ({ left, width }: ReturnType<typeof boxIn>) => left + width / 2;

it('holds the bars and the digits round them', () => {
  const box = boxIn({ width: 400, height: 300 }, corners(100, 100, 300, 200), false);
  expect(box.left).toBeLessThan(25);
  expect(box.left + box.width).toBeGreaterThan(75);
  expect(box.top).toBeLessThan(100 / 3);
  // The digits are under the bars, so there is more room there.
  expect(box.top + box.height - 200 / 3).toBeGreaterThan(100 / 3 - box.top);
});

// The picture covers 4 by 3: a wide one is cut at its sides, a tall one over and under.
it.each([
  ['wide', { width: 1600, height: 900 }, corners(600, 400, 1000, 500)],
  ['tall', { width: 900, height: 1600 }, corners(350, 750, 550, 850)],
])('finds what is in the middle of a %s picture in the middle', (_, size, code) => {
  const box = boxIn(size, code, false);
  expect(Math.abs(middle(box) - 50)).toBeLessThan(5);
  expect(Math.abs(box.top + box.height / 2 - 50)).toBeLessThan(5);
});

it('counts what is cut', () => {
  // The left edge of what is seen of 1600 by 900 is at 200.
  const seen = boxIn({ width: 1600, height: 900 }, corners(200, 400, 201, 401), false);
  expect(seen.left).toBeCloseTo(0, 0);
});

it('turns over with a mirrored picture', () => {
  const code = corners(20, 100, 120, 160);
  const [plain, mirrored] = [false, true].map((is) => boxIn({ width: 400, height: 300 }, code, is));
  expect(mirrored!.left).toBeCloseTo(100 - plain!.left - plain!.width);
  expect(mirrored!.top).toBe(plain!.top);
});
