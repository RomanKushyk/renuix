// Replaced, its undo and the spares it takes: reads of the replacement log and builders of its
// ops. Spares are derived, never decremented in place (Derived, not stored; Op model and merge).
import type { Consumable, Replacement } from './entities';
import type { Stamp } from './hlc';
import type { HomeState, Op } from './ops';
import { isLive } from './tree';

export type ReplacementLog = Extract<Op, { op: 'replacement.log' }>;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Live replacements of a live consumable, newest first: date, then the stamp that logged it. */
export function history(state: HomeState, consumableId: string): Replacement[] {
  if (!isLive(state, consumableId)) return [];
  return Object.values(state.replacements)
    .filter((entry) => !entry.deleted && entry.value.consumableId === consumableId)
    .sort((a, b) => compare(b.value.date, a.value.date) || compare(b.stamps.id, a.stamps.id))
    .map((entry) => entry.value);
}

/** ISO date of the newest live replacement, the `since` that wear() takes; undefined with none. */
export function lastReplacedOn(state: HomeState, consumableId: string): string | undefined {
  return history(state, consumableId)[0]?.date;
}

/** Spares on hand (R-ITEM-6); undefined when the consumable's stock is not tracked or it is deleted. */
export function spares(state: HomeState, consumableId: string): number | undefined {
  if (!isLive(state, consumableId)) return undefined;
  const entry = Object.hasOwn(state.nodes, consumableId) ? state.nodes[consumableId] : undefined;
  if (entry?.value.kind !== 'consumable') return undefined;
  const stock = entry.value.spareStock;
  if (stock === undefined) return undefined;
  // Only changes logged after the last count take a spare off it: a new count starts again.
  const taken = Object.values(state.replacements).filter(
    (r) =>
      !r.deleted &&
      r.value.consumableId === consumableId &&
      r.value.tookSpare === true &&
      r.stamps.id > entry.stamps.spareStock,
  ).length;
  return Math.max(0, stock - taken);
}

/** No spare for the next change: tracked stock at zero (R-ITEM-6); untracked is no warning. */
export function hasNoSpare(state: HomeState, consumableId: string): boolean {
  return spares(state, consumableId) === 0;
}

function productOf({ brand, productName, partNumber }: Consumable): Replacement['product'] {
  return {
    ...(brand !== undefined && { brand }),
    ...(productName !== undefined && { productName }),
    ...(partNumber !== undefined && { partNumber }),
  };
}

/** The Replaced op (R-REPL-1, R-REPL-5): the last product fitted, one spare when there is one. */
export function replaced(
  state: HomeState,
  input: {
    /** The op's id. */
    id: string;
    /** The op's HLC stamp. */
    stamp: Stamp;
    replacementId: string;
    consumableId: string;
    /** The user. */
    doneBy: string;
    /** Today, or a backdated ISO date. */
    date: string;
    /** Default true; false for the setup date, and for a backdate earlier than the last spare count, which already left that spare out. */
    takeSpare?: boolean;
  },
): ReplacementLog {
  const { id, stamp, replacementId, consumableId, doneBy, date, takeSpare = true } = input;
  const entry = Object.hasOwn(state.nodes, consumableId) ? state.nodes[consumableId] : undefined;
  // A missing or non-consumable target gives an empty product; `apply` refuses it.
  const own = entry?.value.kind === 'consumable' ? productOf(entry.value) : {};
  const product = history(state, consumableId)[0]?.product ?? own;
  const tookSpare = takeSpare && (spares(state, consumableId) ?? 0) > 0;
  return {
    id,
    stamp,
    op: 'replacement.log',
    replacement: { id: replacementId, consumableId, date, product, doneBy, tookSpare },
  };
}

/** Undo of Replaced (R-REPL-2): its inverse op, a delete, so the undo survives sync. */
export function undoReplaced(log: ReplacementLog, input: { id: string; stamp: Stamp }): Op {
  return {
    id: input.id,
    stamp: input.stamp,
    op: 'replacement.delete',
    replacementId: log.replacement.id,
  };
}
