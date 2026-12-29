// Wear, status and due date for day intervals, derived on every read and never stored
// (Derived, not stored). The PRD's Wear calculation is the formula and the status table.
import { INTERVAL_DAYS, type Coefficient, type Consumable } from './entities';
import type { HomeState } from './ops';
import { isLive } from './tree';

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
  /** The edge `days` is held at because the product went past it. Absent when it did not. */
  readonly edge?: 'min' | 'max';
  /** `days` is under 25% or over 200% of the base, most often a typing mistake. Absent otherwise. */
  readonly unusual?: 'short' | 'long';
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
const UNUSUAL_UNDER = 0.25;
const UNUSUAL_OVER = 2;
const DAY_MS = 86_400_000;

/** The home's coefficients that are not deleted, by id, so every replica lists the same order. */
export function liveCoefficients(state: HomeState): Coefficient[] {
  return Object.values(state.coefficients)
    .filter((entry) => !entry.deleted)
    .map((entry) => entry.value)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The same by name, as a list is read: in the order of `language`, the reader's own (Language). */
export function coefficientsByName(state: HomeState, language: string): Coefficient[] {
  const { compare } = new Intl.Collator(language, { numeric: true });
  // The sort is stable, so equal names stay by id.
  return liveCoefficients(state).sort((a, b) => compare(a.name, b.name));
}

/**
 * Every home-wide coefficient, then the item ones the consumable lists. `coefficients` are the
 * consumable's own home's: a home-wide one from another home would apply here too.
 */
export function effectiveInterval(
  consumable: Pick<Consumable, 'interval' | 'coefficientIds'>,
  coefficients: readonly Coefficient[],
): EffectiveInterval {
  const own = consumable.coefficientIds ?? [];
  const applied = [
    ...coefficients.filter((c) => c.scope === 'home'),
    ...own.flatMap((id) => coefficients.find((c) => c.scope === 'item' && c.id === id) ?? []),
  ];
  const factors = applied.map((c) => ({ coefficientId: c.id, name: c.name, factor: c.factor }));
  const base = consumable.interval.value;
  const product = factors.reduce((days, f) => days * f.factor, base);
  // Binary floats miss decimal products (100 × 1.1 = 110.00000000000001), which would shift
  // the due day and the 100% boundary; six places keeps every meaningful digit.
  const rounded = Math.round(product * 1e6) / 1e6;
  // At 0 days, wear on day 0 would be 0 / 0; past year 9999 the due date is no ISO date.
  const days = Math.min(INTERVAL_DAYS.max, Math.max(INTERVAL_DAYS.min, rounded));
  return {
    base,
    factors,
    days,
    ...(rounded < INTERVAL_DAYS.min && { edge: 'min' }),
    ...(rounded > INTERVAL_DAYS.max && { edge: 'max' }),
    ...(days < base * UNUSUAL_UNDER && { unusual: 'short' }),
    ...(days > base * UNUSUAL_OVER && { unusual: 'long' }),
  };
}

/** How many live items a coefficient applies to: all for a home-wide one, none for a deleted one. */
export function appliesTo(state: HomeState, coefficientId: string): number {
  const coefficients = liveCoefficients(state);
  return Object.values(state.nodes).filter(
    ({ value }) =>
      value.kind === 'consumable' &&
      isLive(state, value.id) &&
      effectiveInterval(value, coefficients).factors.some((f) => f.coefficientId === coefficientId),
  ).length;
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

/** Home's "In 30 days": due from today to the thirtieth day, both included, and not yet overdue. */
export function isDueIn30Days({ status, dueOn }: Wear, today: string): boolean {
  return status !== 'overdue' && dueOn !== undefined && dueOn <= isoDate(epochDay(today) + 30);
}
