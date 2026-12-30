// The home as one file for the person to keep or take elsewhere (R-PLAT-6). It has no stamps, so what
// only they can tell is written out: the spares on hand, and what to fit.
import type { Coefficient, Home, Replacement, TreeNode } from './entities';
import type { HomeState } from './ops';
import { homeHistory, spares, toFit } from './replacements';
import { children, isLive, isRemovedFromSpending } from './tree';
import { liveCoefficients } from './wear';

type Unordered<Node> = Node extends TreeNode
  ? Omit<Node, 'sortKey' | 'removedFromSpending'>
  : never;

/** A deleted one is here only for its replacements, which outlive it, or for what is in it. */
export type FileNode = Unordered<TreeNode> & {
  deleted?: true;
  /** The prices of what is in it are in no sum. */
  removedFromSpending?: true;
};

export interface HomeFile {
  readonly app: 'Renuix';
  /** Raised when a reader of the one before could no longer read it. */
  readonly formatVersion: 1;
  /** ISO time. */
  readonly exportedAt: string;
  readonly home: Home;
  /** In the app's order, each after what it is in; the deleted ones after the rest. */
  readonly nodes: readonly FileNode[];
  readonly replacements: readonly Replacement[];
  readonly coefficients: readonly Coefficient[];
}

/** Null while there is no home to write. */
export function homeFile(state: HomeState, exportedAt: string): HomeFile | null {
  if (!state.home) return null;
  const replacements = homeHistory(state).map(({ replacement }) => replacement);
  const inside = (parentId: string): string[] =>
    children(state, parentId).flatMap(({ id }) => [id, ...inside(id)]);

  // A set keeps the order things were added in, and each once.
  const ids = new Set(inside(state.homeId));
  for (const { consumableId } of replacements) {
    const way: string[] = [];
    // Up to the home, or to where a stored link is missing or loops.
    for (let id = consumableId; Object.hasOwn(state.nodes, id) && !way.includes(id);) {
      way.unshift(id);
      id = state.nodes[id]!.value.parentId;
    }
    way.forEach((id) => ids.add(id));
  }

  return {
    app: 'Renuix',
    formatVersion: 1,
    exportedAt,
    home: state.home.value,
    nodes: [...ids].map((id) => written(state, id)),
    replacements,
    coefficients: liveCoefficients(state),
  };
}

function written(state: HomeState, id: string): FileNode {
  const { sortKey: _, removedFromSpending: __, ...node } = state.nodes[id]!.value;
  const fate = {
    ...(!isLive(state, id) && { deleted: true as const }),
    ...(isRemovedFromSpending(state, id) && { removedFromSpending: true as const }),
  };
  if (node.kind !== 'consumable') return { ...node, ...fate };
  const { brand: _b, productName: _p, partNumber: _n, ean: _e, spareStock: _s, ...item } = node;
  const { coefficientIds } = item;
  const onHand = spares(state, id);
  return {
    ...item,
    ...toFit(state, id),
    ...(coefficientIds && {
      coefficientIds: coefficientIds.filter((one) => state.coefficients[one]?.deleted === false),
    }),
    ...(onHand !== undefined && { spareStock: onHand }),
    ...fate,
  };
}
