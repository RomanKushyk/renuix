// Wear, status and due date for day intervals, derived on every read and never stored
// (Derived, not stored). The PRD's Wear calculation is the formula and the status table.
import type { Coefficient, Consumable } from './entities';
import type { HomeState } from './ops';

export const WEAR_STATUSES = ['ok', 'dueSoon', 'overdue', 'noData'] as const;
export type WearStatus = (typeof WEAR_STATUSES)[number];

export interface AppliedFactor {
  readonly coefficientId: string;
  readonly name: string;
  readonly factor: number;
}

/** The interval wear is measured against, and how it was derived from the base. */
export interface EffectiveInterval {
  readonly base: number;
  readonly factors: readonly AppliedFactor[];
  readonly days: number;
}

export interface Wear {
  readonly interval: EffectiveInterval;
  readonly status: WearStatus;
  /** Days used over the effective interval: 1 is 100%. Absent with no data. */
  readonly share?: number;
  /** ISO date of the first day wear reaches 100%. Absent with no data. */
  readonly dueOn?: string;
  /** ISO date of the first day the status reads overdue (wear above 100%). Absent with no data. */
  readonly overdueOn?: string;
  /** Days overdue, `overdueOn` included, so the first is 1. Absent until then. */
  readonly overdueBy?: number;
}

const DUE_SOON_FROM = 0.8;
const DAY_MS = 86_400_000;

/** The home's coefficients that are not deleted, by id, so every replica lists the same order. */
export function liveCoefficients(state: HomeState): Coefficient[] {
  return Object.values(state.coefficients)
    .filter((entry) => !entry.deleted)
    .map((entry) => entry.value)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Every home-wide coefficient, then the item ones the consumable lists. `coefficients` are the
 * consumable's own home's: a home-wide one from another home would apply here too.
 */
export function effectiveInterval(
  consumable: Consumable,
  coefficients: readonly Coefficient[],
): EffectiveInterval {
  const own = consumable.coefficientIds ?? [];
  const applied = [
    ...coefficients.filter((c) => c.scope === 'home'),
    ...own.flatMap((id) => coefficients.find((c) => c.scope === 'item' && c.id === id) ?? []),
  ];
  const factors = applied.map((c) => ({ coefficientId: c.id, name: c.name, factor: c.factor }));
  const product = factors.reduce((days, f) => days * f.factor, consumable.interval.value);
  // Binary floats miss decimal products (100 × 1.1 = 110.00000000000001), which would shift
  // the due day and the 100% boundary; six places keeps every meaningful digit.
  const days = Math.round(product * 1e6) / 1e6;
  return { base: consumable.interval.value, factors, days };
}

// ISO date-only strings parse as UTC midnight, so day counts carry no zone or DST shift.
const epochDay = (isoDate: string): number => Date.parse(isoDate) / DAY_MS;
const isoDate = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/**
 * Wear of a consumable last replaced (or installed) on `since`, read on `today`.
 * Both are ISO dates; `since` undefined means never replaced and no install date.
 */
export function wear(
  consumable: Consumable,
  coefficients: readonly Coefficient[],
  since: string | undefined,
  today: string,
): Wear {
  const interval = effectiveInterval(consumable, coefficients);
  if (since === undefined) return { interval, status: 'noData' };
  const start = epochDay(since);
  // A replacement logged in an earlier time zone may be dated the reader's tomorrow: day 0.
  const share = Math.max(0, epochDay(today) - start) / interval.days;
  const status = share > 1 ? 'overdue' : share >= DUE_SOON_FROM ? 'dueSoon' : 'ok';
  // Elapsed days are whole, so the first one above `interval.days` is the next whole day.
  const overdueFrom = start + Math.floor(interval.days) + 1;
  return {
    interval,
    status,
    share,
    dueOn: isoDate(start + Math.ceil(interval.days)),
    overdueOn: isoDate(overdueFrom),
    ...(status === 'overdue' && { overdueBy: epochDay(today) - overdueFrom + 1 }),
  };
}
