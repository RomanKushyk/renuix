import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as theme from '../packages/theme/src/index.ts';

// The signed specs are the source; packages/theme is their copy in code [Brand]. What the package
// exports is compared whole with the tables below and the sentences that hold a value for it. A new
// row in a table fails too, until it is read here.
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const spec = (name: string) =>
  readFileSync(join(REPO, 'docs/specs', name, 'README.md'), 'utf8').replaceAll('\r\n', '\n');
const brand = spec('brand');
const foundations = spec('foundations');

/** The rows under a table's header line, their cells without backticks; `size` of them, if given. */
function table(md: string, header: string, size?: number): string[][] {
  const lines = md.split('\n');
  const at = lines.indexOf(header);
  if (at < 0) throw new Error(`no table "${header}"`);
  const end = lines.findIndex((line, i) => i > at && !line.startsWith('|'));
  const rows = lines.slice(at + 2, end).map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.replaceAll('`', '').trim()),
  );
  const names = new Set(rows.map(([first]) => first));
  if (names.size !== rows.length || rows.length !== (size ?? rows.length))
    throw new Error(`a row added, removed or repeated: "${header}"`);
  return rows;
}

/** The row whose first cell starts with `name`. */
function row(rows: string[][], name: string) {
  const found = rows.find(([first]) => first.startsWith(name));
  if (!found) throw new Error(`no row "${name}"`);
  return found;
}

/** What the pattern's groups hold in a sentence of the spec. */
function words(text: string, pattern: RegExp) {
  const found = pattern.exec(text);
  if (!found) throw new Error(`no text ${pattern}`);
  return found.slice(1);
}
const numbers = (text: string, pattern: RegExp) => words(text, pattern).map(Number);

/** "OK bar" is `okBar`. */
const camel = (name: string) =>
  name.toLowerCase().replace(/ (.)/g, (_, letter: string) => letter.toUpperCase());

function colours() {
  const rows = [
    ...table(brand, '| Token | Light | Dark | Use |'),
    ...table(foundations, '| Token | Light | Dark | Use |'),
  ];
  const side = (at: number) => Object.fromEntries(rows.map((r) => [camel(r[0]), r[at]]));
  return { light: side(1), dark: side(2) };
}

function text() {
  const set = (cell: string) => {
    const [size, line] = numbers(cell, /^(\d+) \/ (\d+)$/);
    return { size, line };
  };
  const rows = table(foundations, '| Role | Below 768 | 768 and wider | Weight | Use |');
  return Object.fromEntries(
    rows.map(([role, narrow, wide, weights]) => {
      const tracking = /tracking (-?[\d.]+)em/.exec(weights);
      const [weight, ...others] = [...weights.matchAll(/(?:^|; )(\d+)/g)].map((m) => Number(m[1]));
      const strong = others.pop();
      const medium = others.pop();
      return [
        role,
        {
          weight,
          ...(medium && { medium }),
          ...(strong && { strong }),
          ...(tracking && { tracking: Number(tracking[1]) }),
          narrow: set(narrow),
          wide: set(wide),
        },
      ];
    }),
  );
}

function shapes() {
  const radii = table(foundations, '| Thing | Radius |', 5);
  const [object] = numbers(row(radii, 'an object')[1], /side × ([\d.]+)\)/);
  const [bar, barInPanel] = numbers(
    row(radii, 'a wear bar')[0],
    /(\d+) tall in a list and (\d+) in the item panel/,
  );
  const [control, navRow, target] = numbers(
    foundations,
    /Buttons and fields are (\d+) tall, rows of navigation (\d+), and every target is at least (\d+) ×/,
  );
  return {
    radius: {
      objectRatio: object,
      card: Number(row(radii, 'a card')[1]),
      sheet: parseInt(row(radii, 'a sheet')[1]),
      wearBar: Number(row(radii, 'a wear bar')[1]),
    },
    height: { control, navRow, target, wearBar: bar, wearBarInPanel: barInPanel },
  };
}

function icons() {
  const rows = table(foundations, '| Size | Where |', 5);
  const size = (where: string) => {
    const found = rows.find((r) => r[1].startsWith(where));
    if (!found) throw new Error(`no icon size "${where}"`);
    return Number(found[0]);
  };
  const [stroke] = numbers(foundations, /The line is ([\d.]+) wide at every size/);
  return {
    stroke,
    path: size('between the steps of a path'),
    inText: size('in a line of small text'),
    fieldError: size("beside a field's error"),
    control: size('in a button'),
    alone: size('alone'),
  };
}

function motion() {
  const rows = table(foundations, '| What | In | Out | Movement |', 5);
  const times = (name: string) => {
    const [, into, out] = row(rows, name);
    return { in: Number(into), out: Number(out) };
  };
  const [scale, opacity] = numbers(
    row(rows, 'a press')[3],
    /scale to ([\d.]+), opacity to ([\d.]+)/,
  );
  const [rise] = numbers(row(rows, 'a part')[3], /rises (\d+)/);
  const [slide] = numbers(row(rows, 'a screen')[3], /slides (\d+)/);
  const [enter, leave, fade] = words(
    foundations,
    /enters on `cubic-bezier\((.+?)\)` and leaves on `cubic-bezier\((.+?)\)`; opacity uses `(.+?)`/,
  );
  // CSS Easing Functions Level 1 defines the keyword as this curve.
  const EASE_OUT = [0, 0, 0.58, 1];
  expect(fade).toBe('ease-out');
  const curve = (list: string) => list.split(',').map(Number);
  const [reduced] = numbers(foundations, /fades in place in (\d+) ms/);
  return {
    press: { ...times('a press'), scale, opacity },
    part: { ...times('a part'), rise },
    screen: { ...times('a screen'), slide },
    sheet: times('a sheet'),
    wearBar: times('a wear bar').in,
    reduced,
    enter: curve(enter),
    leave: curve(leave),
    fade: EASE_OUT,
  };
}

function layout() {
  const rows = table(foundations, '| Window | Shell | An open item |', 4);
  const [margin, paneGap, cardGap, counterGap] = numbers(
    foundations,
    /screen's margin is (\d+), the gap between panes (\d+), the gap between cards (\d+), and (\d+) between counters/,
  );
  const middle = row(rows, '768 to');
  const [itemPanel, panelInset] = numbers(middle[2], /(\d+) wide, at the right, (\d+) from/);
  const [widest] = numbers(row(rows, 'wider than')[0], /wider than (\d+)/);
  const [dockedFrom] = numbers(row(rows, '1200')[0], /(\d+) and wider/);
  const [wideFrom] = numbers(row(rows, 'below')[0], /below (\d+)/);
  // The table says these a second time.
  expect(middle[0]).toBe(`${wideFrom} to ${dockedFrom - 1}`);
  expect(row(rows, '1200')[2]).toBe(`docked, ${itemPanel} wide`);
  expect(row(rows, 'wider than')[1]).toContain(`capped at ${widest} `);
  return {
    margin,
    paneGap,
    cardGap,
    counterGap,
    sidebar: numbers(middle[1], /the sidebar, (\d+)/)[0],
    itemPanel,
    panelInset,
    wideFrom,
    dockedFrom,
    widest,
  };
}

function lockup() {
  const rows = table(brand, '| Where | Plate | Corner | Gap | Wordmark |', 2);
  const set = (name: string) => {
    const [plate, corner, gap, wordmark] = row(rows, name).slice(1).map(Number);
    return { plate, corner, gap, wordmark };
  };
  return { header: set('The phone header'), sidebar: set('The desktop sidebar') };
}

describe('packages/theme', () => {
  it('exports the signed values and nothing else', () => {
    const [shadow] = words(
      foundations,
      /In light it casts one shadow, `(.+?)`\. In dark it casts none/,
    );
    const [scale] = words(foundations, /### Spacing\n\n([\d, ]+), and nothing between them/);
    const [fill] = numbers(brand, /a secondary button is filled with (\d+)% accent over the card/);
    expect({ ...theme }).toEqual({
      colors: colours(),
      secondaryFill: fill / 100,
      shadow: { light: shadow, dark: 'none' },
      text: text(),
      spacing: scale.split(', ').map(Number),
      ...shapes(),
      icon: icons(),
      motion: motion(),
      layout: layout(),
      lockup: lockup(),
    });
  });

  // The hoisted node_modules would resolve any package from here, so only a test catches one.
  it('imports nothing', () => {
    const src = join(REPO, 'packages/theme/src');
    const sources = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
      (f) => /\.[cm]?tsx?$/.test(f) && !/\.test\.[cm]?tsx?$/.test(f),
    );
    expect(sources).toContain('index.ts');
    const imports = sources.flatMap((f) =>
      ts
        .preProcessFile(readFileSync(join(src, f), 'utf8'), true, true)
        .importedFiles.map(({ fileName }) => `${f}: ${fileName}`),
    );
    expect(imports).toEqual([]);
  });
});
