// Urgency lists and room badges, derived on every read (Derived, not stored): the Supplies tab
// (R-FIND-1), the room card's badge (R-TREE-2) and the room screen's flat list (R-TREE-5).
import type { Coefficient, Consumable } from './entities';
import type { HomeState } from './ops';
import { lastReplacedOn } from './replacements';
import { children } from './tree';
import { wear, type Wear, type WearStatus } from './wear';

export interface Supply {
  readonly consumable: Consumable;
  readonly wear: Wear;
  /** Ids of the levels between the list's root and the consumable, outermost first; the consumable is not in it. */
  readonly path: readonly string[];
}

export interface RoomBadge {
  readonly overdue: number;
  readonly dueSoon: number;
}

const RANK: Record<WearStatus, number> = { overdue: 0, dueSoon: 1, ok: 2, noData: 3 };

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// Status first, then the larger share (how far past 100% for overdue), then the id so every
// replica lists the same order. No data has no share and goes last, as an undated task does.
function byUrgency(a: Supply, b: Supply): number {
  return (
    RANK[a.wear.status] - RANK[b.wear.status] ||
    (b.wear.share ?? 0) - (a.wear.share ?? 0) ||
    compare(a.consumable.id, b.consumable.id)
  );
}

/** Every live consumable under `rootId` (the home, or a room), most urgent first. */
export function supplies(
  state: HomeState,
  rootId: string,
  coefficients: readonly Coefficient[],
  today: string,
): Supply[] {
  const found: Supply[] = [];
  const walk = (parentId: string, path: readonly string[]) => {
    for (const node of children(state, parentId)) {
      if (node.kind === 'consumable') {
        const since = lastReplacedOn(state, node.id);
        found.push({ consumable: node, wear: wear(node, coefficients, since, today), path });
      } else {
        walk(node.id, [...path, node.id]);
      }
    }
  };
  walk(rootId, []);
  return found.sort(byUrgency);
}

/** Overdue and due-soon counts over every live consumable under the room, at any depth. */
export function roomBadge(
  state: HomeState,
  roomId: string,
  coefficients: readonly Coefficient[],
  today: string,
): RoomBadge {
  const all = supplies(state, roomId, coefficients, today);
  return {
    overdue: all.filter((s) => s.wear.status === 'overdue').length,
    dueSoon: all.filter((s) => s.wear.status === 'dueSoon').length,
  };
}
