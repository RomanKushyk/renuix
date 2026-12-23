// Replaced, its undo, the spares it takes and what was spent: reads of the replacement log and
// builders of its ops. Spares and sums are derived, never stored (Derived, not stored; Op model and
// merge).
import type { Consumable, Replacement } from './entities';
import type { Stamp } from './hlc';
import type { Entry, HomeState, Op } from './ops';
import { isLive, isRemovedFromSpending, roomOf } from './tree';

export type ReplacementLog = Extract<Op, { op: 'replacement.log' }>;

export type Price = NonNullable<Replacement['price']>;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** By date, then by the stamp that logged it. */
const newestFirst = (a: Entry<Replacement>, b: Entry<Replacement>) =>
  compare(b.value.date, a.value.date) || compare(b.stamps.id, a.stamps.id);

function liveEntries(state: HomeState, consumableId: string): Entry<Replacement>[] {
  if (!isLive(state, consumableId)) return [];
  return Object.values(state.replacements)
    .filter((entry) => !entry.deleted && entry.value.consumableId === consumableId)
    .sort(newestFirst);
}

/** Live replacements of a live consumable, newest first. */
export function history(state: HomeState, consumableId: string): Replacement[] {
  return liveEntries(state, consumableId).map((entry) => entry.value);
}

/** A row of the home's history (R-REPL-4). */
export interface HistoryEntry {
  readonly replacement: Replacement;
  /** The room the item is in now, a deleted one too. */
  readonly roomId: string | undefined;
  /** The item was deleted, or something it is in. */
  readonly gone: boolean;
  /** False once a delete took the item's prices out of the spending. */
  readonly counts: boolean;
}

/** What the History tab is narrowed to; a filter left out lets every row through. */
export interface HistoryFilter {
  readonly year?: number;
  readonly roomId?: string;
  readonly consumableId?: string;
}

/** The home's replacements, newest first, those of deleted items included (Item card). */
export function homeHistory(state: HomeState, filter: HistoryFilter = {}): HistoryEntry[] {
  const { year, roomId, consumableId } = filter;
  return Object.values(state.replacements)
    .filter((entry) => !entry.deleted)
    .sort(newestFirst)
    .map(({ value }) => ({
      replacement: value,
      roomId: roomOf(state, value.consumableId),
      gone: !isLive(state, value.consumableId),
      counts: !isRemovedFromSpending(state, value.consumableId),
    }))
    .filter(
      (row) =>
        (year === undefined || Number(row.replacement.date.slice(0, 4)) === year) &&
        (roomId === undefined || row.roomId === roomId) &&
        (consumableId === undefined || row.replacement.consumableId === consumableId),
    );
}

/** What the rows that count cost: one sum per currency, the home's first; empty with no price. */
export function spent(state: HomeState, rows: readonly HistoryEntry[]): Price[] {
  const sums = new Map<string, number>();
  for (const { counts, replacement } of rows) {
    if (!counts || !replacement.price) continue;
    const { amountMinor, currency } = replacement.price;
    sums.set(currency, (sums.get(currency) ?? 0) + amountMinor);
  }
  const own = state.home?.value.currency;
  return [...sums]
    .map(([currency, amountMinor]) => ({ amountMinor, currency }))
    .sort(
      (a, b) =>
        Number(b.currency === own) - Number(a.currency === own) || compare(a.currency, b.currency),
    );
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

function productOf({ brand, productName, partNumber, ean }: Consumable): Replacement['product'] {
  return {
    ...(brand !== undefined && { brand }),
    ...(productName !== undefined && { productName }),
    ...(partNumber !== undefined && { partNumber }),
    ...(ean !== undefined && { ean }),
  };
}

// A day ends last at UTC-12: a replacement made on the day of a change is never taken for an
// earlier one.
const LAST_ZONE = 12 * 3_600_000;

/**
 * What to fit (R-ITEM-5): the newest replacement's product, or the item's own when that was changed
 * after the replacement was logged, or after its day (Derived, not stored).
 */
export function toFit(state: HomeState, consumableId: string): Replacement['product'] {
  const entry = Object.hasOwn(state.nodes, consumableId) ? state.nodes[consumableId] : undefined;
  if (entry?.value.kind !== 'consumable') return {};
  const own = productOf(entry.value);
  const newest = liveEntries(state, consumableId)[0];
  if (!newest) return own;
  const { id: created, brand, productName, partNumber, ean } = entry.stamps;
  // The product an item was created with is no change: its first date may be long before.
  const changed = [brand, productName, partNumber, ean]
    .filter((stamp) => stamp !== undefined && stamp !== created)
    .sort()
    .at(-1);
  if (changed === undefined) return newest.value.product;
  const day = new Date(Date.parse(changed.slice(0, 24)) - LAST_ZONE).toISOString().slice(0, 10);
  return newest.stamps.id < changed || newest.value.date < day ? own : newest.value.product;
}

/** The Replaced op (R-REPL-1, R-REPL-5): what to fit, one spare when there is one. */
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
  // A missing or non-consumable target gives an empty product; `apply` refuses it.
  const product = toFit(state, consumableId);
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
