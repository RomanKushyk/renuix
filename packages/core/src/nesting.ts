// Allowed nesting: home → room → any depth of place / device / part → consumable.
// The API reuses this check: the database has no foreign keys to enforce it.

export const NODE_KINDS = ['room', 'place', 'device', 'part', 'consumable'] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

/** A node's parent is the home itself or another node. */
export type ParentKind = 'home' | NodeKind;

export type NestingErrorKey =
  'nesting.itemNeedsRoom' | 'nesting.roomOnlyUnderHome' | 'nesting.consumableHasNoChildren';

/** Null when `child` may sit under `parent`, otherwise the key that says why not. */
export function checkNesting(parent: ParentKind, child: NodeKind): NestingErrorKey | null {
  if (child === 'room') return parent === 'home' ? null : 'nesting.roomOnlyUnderHome';
  if (parent === 'home') return 'nesting.itemNeedsRoom';
  if (parent === 'consumable') return 'nesting.consumableHasNoChildren';
  return null;
}
