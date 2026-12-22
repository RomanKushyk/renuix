// Reads of the tree. A delete marks its root only; everything under it is dead by derivation, so
// a move out of a deleted subtree keeps its children (Op model and merge).
import type { TreeNode } from './entities';
import type { Entry, HomeState } from './ops';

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

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// Sort keys compare by code unit, as fractional indexes are generated; equal keys fall back to
// the id so every replica lists the same order, and a node with no key goes last.
function siblingOrder(a: TreeNode, b: TreeNode): number {
  if (a.sortKey === b.sortKey) return compare(a.id, b.id);
  if (a.sortKey === undefined) return 1;
  if (b.sortKey === undefined) return -1;
  return compare(a.sortKey, b.sortKey);
}

/** The live children of a node or of the home, in sibling order. */
export function children(state: HomeState, parentId: string): TreeNode[] {
  if (parentId !== state.homeId && !isLive(state, parentId)) return [];
  return Object.values(state.nodes)
    .filter((entry) => !entry.deleted && entry.value.parentId === parentId)
    .map((entry) => entry.value)
    .sort(siblingOrder);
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
