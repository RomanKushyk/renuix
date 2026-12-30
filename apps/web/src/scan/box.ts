import type { Point } from './reader';

/** Where something stands over the picture, in % of what is seen of it. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Where a code is on the screen: the picture covers a box of 4 by 3, and what does not fit is cut. */
export function boxIn(
  size: { width: number; height: number },
  corners: readonly Point[],
  isMirrored: boolean,
): Box {
  const scale = Math.max(4 / size.width, 3 / size.height);
  const xs = corners.map(({ x }) => (((x - size.width / 2) * scale) / 4 + 0.5) * 100);
  const ys = corners.map(({ y }) => (((y - size.height / 2) * scale) / 3 + 0.5) * 100);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  // The digits are printed under the bars, and the first of them at their left.
  const bars = right - left;
  const around = { left: left - bars * 0.18, width: bars * 1.32 };
  return {
    left: isMirrored ? 100 - around.left - around.width : around.left,
    width: around.width,
    top: top - bars * 0.12,
    height: bottom - top + bars * 0.35,
  };
}
