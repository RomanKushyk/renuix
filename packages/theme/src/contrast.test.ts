import { describe, expect, it } from 'vitest';

import { colors, secondaryFill } from './index';

// Brand's contrast and separation rules, held by the values themselves in both themes.

type Triple = [number, number, number];

const srgb = (hex: string) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as Triple;
const linear = (hex: string) =>
  srgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as Triple;

/** WCAG 2.2, relative luminance and contrast ratio. */
function contrast(a: string, b: string) {
  const [x, y] = [a, b].map((hex) => {
    const [r, g, b] = linear(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  });
  return Math.max(x, y) / Math.min(x, y);
}

/** `share` of one colour over another, mixed as CSS and alpha blending mix: in sRGB. */
function over(top: string, ground: string, share: number) {
  const below = srgb(ground);
  const mixed = srgb(top).map((c, i) => Math.round((c * share + below[i] * (1 - share)) * 255));
  return `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

// Machado et al. 2009 at full severity, from the authors' table. They work on linear RGB: on
// gamma-encoded values, as culori applies them, signed pairs fail.
const VISION = {
  normal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopia: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039,
  ],
};

/** A linear colour in OKLab (Ottosson). */
function oklab([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function seen(hex: string, matrix: number[]) {
  const c = linear(hex);
  const row = (at: number) =>
    Math.min(1, Math.max(0, matrix[at] * c[0] + matrix[at + 1] * c[1] + matrix[at + 2] * c[2]));
  return oklab([row(0), row(3), row(6)]);
}

/** OKLab distance × 100, the smallest across normal vision and the three dichromacies. */
const separation = (a: string, b: string) =>
  Math.min(
    ...Object.values(VISION).map((matrix) => {
      const [x, y] = [seen(a, matrix), seen(b, matrix)];
      return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
    }),
  );

describe.each(['light', 'dark'] as const)('the %s colours', (theme) => {
  const c = colors[theme];

  it.each([
    ...(['ink', 'muted'] as const).flatMap((text) =>
      (['page', 'card', 'panel', 'floating'] as const).map((ground) => [text, ground] as const),
    ),
    ...(['accent', 'dueSoon', 'overdue', 'error', 'success'] as const).flatMap((text) =>
      (['page', 'card', 'floating'] as const).map((ground) => [text, ground] as const),
    ),
    ['onAccent', 'accent'] as const,
    ['onAccent', 'success'] as const,
  ])('%s reads as text on %s', (text, ground) => {
    expect(contrast(c[text], c[ground])).toBeGreaterThanOrEqual(4.5);
  });

  it('a secondary button’s label reads on its fill', () => {
    expect(contrast(c.ink, over(c.accent, c.card, secondaryFill))).toBeGreaterThanOrEqual(4.5);
  });

  // The wear bars, the focus outline, and the borders of a field.
  it.each(
    (['okBar', 'dueSoon', 'overdue', 'accent', 'edge', 'error'] as const).flatMap((mark) =>
      (['page', 'card', 'floating'] as const).map((ground) => [mark, ground] as const),
    ),
  )('%s stands out as a shape on %s', (mark, ground) => {
    expect(contrast(c[mark], c[ground])).toBeGreaterThanOrEqual(3);
  });

  // Success against the OK bar is not held: in light they are close, so success is never wear.
  it.each([
    ['dueSoon', 'overdue'],
    ['dueSoon', 'accent'],
    ['dueSoon', 'okBar'],
    ['overdue', 'accent'],
    ['overdue', 'okBar'],
    ['accent', 'okBar'],
    ['success', 'dueSoon'],
    ['success', 'overdue'],
    ['error', 'dueSoon'],
    ['error', 'accent'],
    ['error', 'okBar'],
    ['error', 'success'],
  ] as const)('%s and %s stay apart for every eye', (a, b) => {
    expect(separation(c[a], c[b])).toBeGreaterThanOrEqual(10);
  });
});
