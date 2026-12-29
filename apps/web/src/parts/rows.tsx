import type { ReactNode } from 'react';

/** The card a list stands on, and the line between its rows from edge to edge. */
export const Rows = ({ children }: { children: ReactNode }) => (
  <ul className="divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-card">
    {children}
  </ul>
);

/** A row of wear takes 4% at most: past that the OK bar falls under 3:1 in dark [Shared parts]. */
export const ROW =
  'relative p-16 transition-colors duration-press-in ease-fade hover:bg-ink/4 active:bg-ink/4';

/** The outline of a row runs inside it, 3 from the edge. */
const OUTLINE =
  'outline-none after:absolute after:inset-0 after:rounded-[11px] after:-outline-offset-5 after:outline-accent focus-visible:after:outline-2';
/** What a row is read by. */
export const ROW_LEAD = 'flex-[1_1_12rem] text-left text-row wrap-anywhere text-ink';

/** The one control of a row, its area the whole row. */
export const ROW_CONTROL = `${ROW_LEAD} ${OUTLINE}`;

/** A row that opens nothing, and can still be given focus. */
export const ROW_STILL = `relative p-16 ${OUTLINE} after:pointer-events-none`;

/** What is at the right drops under what is at the left once the text leaves it no room. */
export const LINE = 'flex flex-wrap items-baseline justify-between gap-x-12';
