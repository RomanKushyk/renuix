import { readFileSync } from 'node:fs';
import { colors, layout, motion, radius, shadow, spacing, text } from '@renuix/theme';
import { parse } from 'postcss';
import { expect, it } from 'vitest';

// theme.css is the web's copy of packages/theme [Brand], compared whole: a value that differs, a
// missing one and an extra one all fail.
const css = readFileSync(new URL('./theme.css', import.meta.url), 'utf8');

/** One way to write a value, whatever Prettier made of it: `rgba(0, 0, 0, 0.5)` is `rgba(0,0,0,.5)`. */
const plain = (value: string) => value.replace(/\s+/g, '').replace(/\b0\./g, '.');

/** Every declaration under the blocks it stands in, so a moved or repeated one differs too. */
function declared(source: string) {
  const found: string[] = [];
  parse(source).walkDecls((decl) => {
    const path = [`${decl.prop}: ${plain(decl.value)}${decl.important ? ' !important' : ''}`];
    for (let at = decl.parent; at && at.type !== 'root'; at = at.parent as typeof at)
      path.unshift(at.type === 'atrule' ? `@${at.name} ${at.params}`.trim() : at.selector);
    found.push(path.join(' > '));
  });
  return found.sort();
}

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const px = (value: number) => `${value}px`;
// What text measures is in rem, so it follows the browser's own text size [Foundations].
const rem = (value: number) => plain(`${value / 16}rem`);
const under = (block: string, entries: [string, string | number][]) =>
  entries.map(([name, value]) => `${block} > --${name}: ${plain(String(value))}`);

type Role = {
  weight: number;
  tracking?: number;
  medium?: number;
  strong?: number;
  narrow: { size: number; line: number };
  wide: { size: number; line: number };
};
const roles = Object.entries<Role>(text);

/** The one weight every role gives a name. */
function weight(name: 'medium' | 'strong') {
  const [value, ...others] = new Set(roles.flatMap(([, role]) => role[name] ?? []));
  if (value === undefined || others.length) throw new Error(`"${name}" is not one weight`);
  return value;
}

const sizes = (density: 'narrow' | 'wide') =>
  roles.flatMap(([name, role]): [string, string][] => [
    [`text-${name}`, rem(role[density].size)],
    [`text-${name}--line-height`, rem(role[density].line)],
  ]);

const { press, part, screen, sheet, wearBar, reduced, ...curves } = motion;
const times = Object.entries({ press, part, screen, sheet }).flatMap(
  ([name, time]): [string, number][] => [
    [`transition-duration-${name}-in`, time.in],
    [`transition-duration-${name}-out`, time.out],
  ],
);

it('theme.css holds the shared values and nothing else', () => {
  const signed = [
    ...under('@theme', [
      ['*', 'initial'],
      ...Object.entries(colors.light).map(([name, light]): [string, string] => [
        `color-${kebab(name)}`,
        `light-dark(${light}, ${colors.dark[name as keyof typeof colors.dark]})`,
      ]),
      ...sizes('narrow'),
      ...roles.flatMap(([name, role]): [string, string | number][] => [
        [`text-${name}--font-weight`, role.weight],
        ...(role.tracking
          ? [[`text-${name}--letter-spacing`, `${role.tracking}em`] as [string, string]]
          : []),
      ]),
      ['font-weight-medium', weight('medium')],
      ['font-weight-strong', weight('strong')],
      ...spacing.map((step): [string, string] => [`spacing-${step}`, px(step)]),
      // What casts none in dark casts a clear one, so the token stays one line.
      ['shadow-floating', shadow.light.replace(/rgba.*/, 'light-dark($&, transparent)')],
      ['radius-card', px(radius.card)],
      ['radius-sheet', px(radius.sheet)],
      ['radius-wear-bar', px(radius.wearBar)],
      ['breakpoint-wide', rem(layout.wideFrom)],
      ['breakpoint-docked', rem(layout.dockedFrom)],
      ['container-widest', rem(layout.widest)],
      ...times.map(([name, ms]): [string, string] => [name, `${ms}ms`]),
      ['transition-duration-wear-bar', `${wearBar}ms`],
      ...Object.entries(curves).map(([name, points]): [string, string] => [
        `ease-${name}`,
        `cubic-bezier(${points.join(',')})`,
      ]),
    ]),
    ...under(
      `:root > @media (width >= ${rem(layout.wideFrom)})`,
      sizes('wide').filter(([name, value]) => new Map(sizes('narrow')).get(name) !== value),
    ),
    ...under(':root > @media (prefers-reduced-motion: reduce)', [
      ...times.map(([name]): [string, string] => [name, `${reduced}ms`]),
      ['transition-duration-wear-bar', '0ms'],
    ]),
  ];
  expect(declared(css)).toEqual(signed.sort());
});
