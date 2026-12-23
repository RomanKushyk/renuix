// Reads of the tree. A delete marks its root only; everything under it is dead by derivation, so
// a move out of a deleted subtree keeps its children (Op model and merge).
import type { TreeNode } from './entities';
import type { Stamp } from './hlc';
import { checkNesting, type NodeKind } from './nesting';
import type { Entry, HomeState, Op } from './ops';

/** The node and its ancestors up to the home, or null when a link is missing or loops. */
function chain(state: HomeState, nodeId: string): Entry<TreeNode>[] | null {
  const entries: Entry<TreeNode>[] = [];
  const limit = Object.keys(state.nodes).length;
  for (let id = nodeId; id !== state.homeId;) {
    const entry = Object.hasOwn(state.nodes, id) ? state.nodes[id] : undefined;
    // `apply` never makes a loop, but a stored state it did not build could hold one.
    if (!entry || entries.length >= limit) return null;
    entries.push(entry);
    id = entry.value.parentId;
  }
  return entries;
}

/** True when the node exists and neither it nor any ancestor is missing or deleted. */
export function isLive(state: HomeState, nodeId: string): boolean {
  if (nodeId === state.homeId) return false;
  return chain(state, nodeId)?.every((entry) => !entry.deleted) ?? false;
}

/** True when the node, or one it is under, was deleted with its prices taken out of the spending. */
export function isRemovedFromSpending(state: HomeState, nodeId: string): boolean {
  const removed = (entry: Entry<TreeNode>) => entry.deleted && entry.value.removedFromSpending;
  return chain(state, nodeId)?.some(removed) ?? false;
}

/** True when `nodeId` is `rootId` or sits anywhere under it. */
export function isWithin(state: HomeState, nodeId: string, rootId: string): boolean {
  return chain(state, nodeId)?.some((entry) => entry.value.id === rootId) ?? false;
}

/** The room a node is in, or is itself, deleted or not; undefined when a link is missing. */
export function roomOf(state: HomeState, nodeId: string): string | undefined {
  return chain(state, nodeId)?.at(-1)?.value.id;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// Siblings compare by this string, by code unit. A node with no key stands where the stamp that
// placed it says, so the last one placed is last; the id parts equal keys.
const position = ({ value, stamps }: Entry<TreeNode>) =>
  `${value.sortKey ?? `~${stamps.parentId}`} ${value.id}`;

function siblings(state: HomeState, parentId: string): Entry<TreeNode>[] {
  if (parentId !== state.homeId && !isLive(state, parentId)) return [];
  return Object.values(state.nodes)
    .filter((entry) => !entry.deleted && entry.value.parentId === parentId)
    .sort((a, b) => compare(position(a), position(b)));
}

/** The live children of a node or of the home, in sibling order. */
export function children(state: HomeState, parentId: string): TreeNode[] {
  return siblings(state, parentId).map((entry) => entry.value);
}

// A key's digits are printable ASCII, from the space that ends a key in a position to the tilde.
const FIRST_DIGIT = 0x20;
const PAST_LAST_DIGIT = 0x7f;
// A tilde and a whole stamp, whose width is fixed.
const ANCHOR = 1 + 46;

/**
 * A key after position `a` and before `b`, and never the start of `b`: its id comes after it. After
 * a thing placed by its stamp, the key begins with all of that stamp, so `rekey` can follow it.
 */
function keyBetween(a: string, b: string): string {
  let key = a.startsWith('~') ? a.slice(0, ANCHOR) : '';
  let isBelow = !b.startsWith(key);
  for (let i = key.length; ; i++) {
    const low = i < a.length ? a.charCodeAt(i) : FIRST_DIGIT;
    const high: number = isBelow ? PAST_LAST_DIGIT : b.charCodeAt(i);
    if (high - low > 1) return key + String.fromCharCode((low + high) >> 1);
    key += String.fromCharCode(low);
    isBelow ||= low < high;
  }
}

/** The key after the same thing, when `restamp` gave that thing a new stamp. */
export function rekey(key: string, renewed: ReadonlyMap<Stamp, Stamp>): string {
  const stamp = key.startsWith('~') && renewed.get(key.slice(1, ANCHOR));
  return stamp ? `~${stamp}${key.slice(ANCHOR)}` : key;
}

/** A `node.move` before the device gives it an id and a stamp. */
export type Reorder = Omit<Extract<Op, { op: 'node.move' }>, 'id' | 'stamp'>;

const isItem = ({ value }: Entry<TreeNode>) => value.kind === 'consumable';

/** Those a node is ordered among, itself included: items are listed apart from places. */
function peers(state: HomeState, nodeId: string): Entry<TreeNode>[] {
  if (!isLive(state, nodeId)) return [];
  const node = state.nodes[nodeId]!;
  return siblings(state, node.value.parentId).filter((entry) => isItem(entry) === isItem(node));
}

/** Where a node stands among its peers, from 1: "2 of 6". Null when it is not live. */
export function positionOf(
  state: HomeState,
  nodeId: string,
): { position: number; of: number } | null {
  const all = peers(state, nodeId);
  const index = all.findIndex((entry) => entry.value.id === nodeId);
  return index < 0 ? null : { position: index + 1, of: all.length };
}

/** The move that makes a node the `index`th of its peers; null when it is, or cannot be. */
export function moveToIndex(state: HomeState, nodeId: string, index: number): Reorder | null {
  const all = peers(state, nodeId);
  if (!(index in all) || all[index]!.value.id === nodeId) return null;
  const { parentId } = all[index]!.value;
  const others = all.filter((entry) => entry.value.id !== nodeId);
  const [before, after] = [others[index - 1], others[index]];
  const body = { op: 'node.move', nodeId, parentId } as const;
  // The end takes no key: one made up could sort after what is added next.
  if (!after) return body;
  return { ...body, sortKey: keyBetween(before ? position(before) : '', position(after)) };
}

/** The same by the words of the menu; null is what the menu leaves out. */
export function reorder(
  state: HomeState,
  nodeId: string,
  to: 'top' | 'up' | 'down' | 'bottom',
): Reorder | null {
  const all = peers(state, nodeId);
  const index = all.findIndex((entry) => entry.value.id === nodeId);
  const target = { top: 0, up: index - 1, down: index + 1, bottom: all.length - 1 };
  return moveToIndex(state, nodeId, target[to]);
}

export interface PlaceOption {
  readonly place: TreeNode;
  /** Ids of the levels above the place, its room first; empty for a room. */
  readonly path: readonly string[];
}

/**
 * The rooms and places a thing may be put in, each followed by what is inside it. A thing that
 * exists brings its id: itself and all inside it are left out. None for a room.
 */
export function placesFor(state: HomeState, thing: { kind: NodeKind; id?: string }): PlaceOption[] {
  const inside = (parentId: string, path: readonly string[]): PlaceOption[] =>
    children(state, parentId)
      .filter((node) => node.id !== thing.id && !checkNesting(node.kind, thing.kind))
      .flatMap((place) => [{ place, path }, ...inside(place.id, [...path, place.id])]);
  return inside(state.homeId, []);
}

/** Level ids from the home down to the node, home first; null when the node is not live. */
export function breadcrumb(state: HomeState, nodeId: string): string[] | null {
  if (nodeId === state.homeId) return [state.homeId];
  const entries = chain(state, nodeId);
  if (!entries || entries.some((entry) => entry.deleted)) return null;
  return [state.homeId, ...entries.map((entry) => entry.value.id).reverse()];
}

// Where a tap lands: past each place, device or part with one live child, never a room (R-TREE-4).
// A crumb opens its level as it is, or a skipped level could never get a second child.
export function drillDown(
  state: HomeState,
  nodeId: string,
): { levelId: string; skipped: string[] } | null {
  const isHome = nodeId === state.homeId;
  if (!isHome && !isLive(state, nodeId)) return null;
  if (isHome || state.nodes[nodeId]!.value.kind === 'room') return { levelId: nodeId, skipped: [] };
  const skipped: string[] = [];
  let levelId = nodeId;
  // `checkNesting` gives a consumable no children, so the walk always stops on it.
  for (let next = children(state, levelId); next.length === 1; next = children(state, levelId)) {
    skipped.push(levelId);
    levelId = next[0]!.id;
  }
  return { levelId, skipped };
}
