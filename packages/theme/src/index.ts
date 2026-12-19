// The signed values every app draws with [Brand, Foundations]. The specs are the source, and
// scripts/theme-spec.test.ts holds this copy to them. Sizes carry no unit: px on the web, dp or pt
// on a phone. Times are in ms, curves are the four numbers of a cubic Bézier.

export const colors = {
  light: {
    page: '#efeae2',
    card: '#f8f5ef',
    panel: '#e7e0d5',
    hairline: '#ddd5c8',
    ink: '#1c1a19',
    muted: '#5e5955',
    accent: '#1c1a19',
    onAccent: '#f8f5ef',
    okBar: '#847e77',
    dueSoon: '#8e5e01',
    overdue: '#7f2828',
    success: '#217766',
    error: '#7f2828',
    edge: '#847e77',
    floating: '#f8f5ef',
    scrim: 'rgba(0,0,0,.5)',
  },
  dark: {
    page: '#111110',
    card: '#19181a',
    panel: '#201f22',
    hairline: '#2a282c',
    ink: '#eceae7',
    muted: '#a3a19e',
    accent: '#eceae7',
    onAccent: '#1c1a19',
    okBar: '#6e6a68',
    dueSoon: '#e5b15b',
    overdue: '#d8796f',
    success: '#87c7ae',
    error: '#d8796f',
    edge: '#6e6a68',
    floating: '#201f22',
    scrim: 'rgba(0,0,0,.64)',
  },
} as const;

/** The share of accent over the card that fills a secondary button and a selected navigation row. */
export const secondaryFill = 0.13;

/** What floats casts it; a card casts none. */
export const shadow = { light: '0 4px 16px rgba(60,40,20,.12)', dark: 'none' } as const;

/**
 * `narrow` is below `layout.wideFrom`, `wide` from there on. Tracking is in em. `strong` is the weight
 * of a status, a link or what is selected, `medium` of a value beside its label.
 */
export const text = {
  title: {
    weight: 600,
    tracking: -0.01,
    narrow: { size: 28, line: 34 },
    wide: { size: 26, line: 32 },
  },
  head: { weight: 600, narrow: { size: 20, line: 26 }, wide: { size: 18, line: 24 } },
  row: { weight: 600, narrow: { size: 17, line: 22 }, wide: { size: 15, line: 20 } },
  body: {
    weight: 400,
    medium: 500,
    strong: 600,
    narrow: { size: 16, line: 22 },
    wide: { size: 14, line: 20 },
  },
  small: { weight: 400, strong: 600, narrow: { size: 14, line: 20 }, wide: { size: 13, line: 18 } },
  label: { weight: 400, strong: 600, narrow: { size: 12, line: 16 }, wide: { size: 12, line: 16 } },
  kpi: { weight: 600, narrow: { size: 24, line: 30 }, wide: { size: 24, line: 30 } },
  big: { weight: 600, narrow: { size: 32, line: 40 }, wide: { size: 32, line: 40 } },
} as const;

export const spacing = [4, 8, 12, 16, 20, 24, 32, 48] as const;

/** An object's radius is its short side × `objectRatio`, rounded. */
export const radius = { objectRatio: 0.26, card: 16, sheet: 24, wearBar: 2 } as const;

/** All but the wear bars are minimums, so text can grow them. */
export const height = {
  control: 48,
  navRow: 44,
  target: 44,
  wearBar: 6,
  wearBarInPanel: 8,
} as const;

/** `stroke` is the line's width at every size, not a share of the icon. */
export const icon = {
  stroke: 1.5,
  path: 12,
  inText: 14,
  fieldError: 16,
  control: 18,
  alone: 22,
} as const;

/**
 * Movement takes `enter` and `leave`; opacity takes `fade`, save on a screen that leaves, which keeps
 * `leave`. With reduced motion everything fades in place in `reduced`.
 */
export const motion = {
  press: { in: 120, out: 120, scale: 0.97, opacity: 0.88 },
  part: { in: 220, out: 120, rise: 16 },
  screen: { in: 220, out: 90, slide: 32 },
  sheet: { in: 260, out: 220 },
  wearBar: 400,
  reduced: 120,
  enter: [0.22, 1, 0.36, 1],
  leave: [0.4, 0, 1, 1],
  fade: [0, 0, 0.58, 1],
} as const;

/** `wideFrom` brings the sidebar, `dockedFrom` docks the item panel, `widest` caps the shell. */
export const layout = {
  margin: 16,
  paneGap: 20,
  cardGap: 12,
  counterGap: 8,
  sidebar: 216,
  itemPanel: 360,
  panelInset: 16,
  wideFrom: 768,
  dockedFrom: 1200,
  widest: 1440,
} as const;

/** The plate beside the wordmark "renuix". */
export const lockup = {
  header: { plate: 28, corner: 7, gap: 10, wordmark: 16 },
  sidebar: { plate: 36, corner: 9, gap: 12, wordmark: 17 },
} as const;
