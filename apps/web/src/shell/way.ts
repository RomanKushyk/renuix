import { type HomeState, breadcrumb, children } from '@renuix/core';

export const DESTINATIONS = ['/supplies', '/rooms', '/history', '/home'] as const;
export type Destination = (typeof DESTINATIONS)[number];

/** The screens outside the shell, in their order. Google returns to the first of them. */
const OUTSIDE = ['/sign-in', '/sign-in/google', '/sign-in/code'];
/** Whatever stands under the first of them, an address that is not known too. */
export const isOutside = (pathname: string) => `${pathname}/`.startsWith(`${OUTSIDE[0]}/`);

/** What stands behind Home's own rows, in their order. */
const BEHIND_HOME = [
  '/home/coefficients',
  '/home/settings',
  '/home/settings/home',
  '/home/settings/appearance',
  '/home/settings/account',
  '/home/settings/data',
];

/** The levels from the room down to the one an address opens; null when it opens none that is there.
 *  The home and an item have ids too, and are not levels. */
export function levelsAt(home: HomeState, pathname: string): string[] | null {
  const nodeId = /^\/rooms\/([^/]+)$/.exec(pathname)?.[1];
  if (!nodeId || home.nodes[nodeId]?.value.kind === 'consumable') return null;
  const levels = breadcrumb(home, nodeId)?.slice(1);
  return levels?.length ? levels : null;
}

/** Where a screen stands: the four in their order, the rooms after them, each before what is in it. */
function placeOf(home: HomeState, pathname: string): number[] | null {
  const destination = DESTINATIONS.findIndex((path) => path === pathname);
  if (destination >= 0) return [destination];
  const behindHome = BEHIND_HOME.indexOf(pathname);
  if (behindHome >= 0) return [DESTINATIONS.indexOf('/home'), behindHome];
  const levels = levelsAt(home, pathname);
  if (!levels) return null;
  const order = [home.homeId, ...levels]
    .slice(0, -1)
    .map((parent, i) => children(home, parent).findIndex(({ id }) => id === levels[i]));
  return [DESTINATIONS.length, ...order];
}

/** Which way the page moves from one address to another; undefined when one of them has no place. */
export function wayOf(home: HomeState, from: string, to: string): 'forward' | 'back' | undefined {
  if (isOutside(from) && isOutside(to))
    return OUTSIDE.indexOf(to) > OUTSIDE.indexOf(from) ? 'forward' : 'back';
  const [a, b] = [placeOf(home, from), placeOf(home, to)];
  if (!a || !b) return undefined;
  const parted = a.findIndex((step, i) => step !== b[i]);
  if (parted < 0) return 'forward';
  return (b[parted] ?? -1) > a[parted]! ? 'forward' : 'back';
}
