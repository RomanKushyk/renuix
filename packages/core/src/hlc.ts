// Hybrid logical clock (Op model and merge): wall time plus a counter, so an edit made after
// seeing another sorts after it even when this device's clock runs behind. `now` is passed in.
import * as z from 'zod';

const MAX_COUNTER = 0xffff;
const MAX_DRIFT = 5 * 60_000;
const NODE = /^[0-9A-F]{16}$/;

/** `<ISO millis>-<4 hex counter>-<16 hex node>`: string order is (millis, counter, node) order. */
export const StampSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z-[0-9A-F]{4}-[0-9A-F]{16}$/, { abort: true })
  // The regex admits month 13; a time that does not round-trip would leave the clock at NaN.
  .refine((stamp) => {
    const millis = Date.parse(stamp.slice(0, 24));
    return !Number.isNaN(millis) && new Date(millis).toISOString() === stamp.slice(0, 24);
  }, 'stamp.invalidTime');

export type Stamp = z.infer<typeof StampSchema>;

export interface Clock {
  readonly millis: number;
  readonly counter: number;
  /** This device, 16 uppercase hex digits: two devices never write the same stamp. */
  readonly node: string;
}

export function startClock(node: string): Clock {
  if (!NODE.test(node)) throw new RangeError('a clock node is 16 uppercase hex digits');
  return { millis: 0, counter: 0, node };
}

function tick(clock: Clock, millis: number, counter: number): Clock {
  // A fifth hex digit would break the string order.
  if (counter > MAX_COUNTER) throw new RangeError('clock counter overflow');
  return { ...clock, millis, counter };
}

function format({ millis, counter, node }: Clock): Stamp {
  const hex = counter.toString(16).toUpperCase().padStart(4, '0');
  return `${new Date(millis).toISOString()}-${hex}-${node}`;
}

/** The stamp for an op this device writes, and the clock to keep. */
export function send(clock: Clock, now: number): { clock: Clock; stamp: Stamp } {
  const millis = Math.max(clock.millis, now);
  const next = tick(clock, millis, millis === clock.millis ? clock.counter + 1 : 0);
  return { clock: next, stamp: format(next) };
}

// One stamp from a clock set far ahead would win every later conflict and pull along every clock
// that receives it. One from the past is an offline edit, however old.
/** True when the stamp is further ahead of `now` than an honest clock drifts. */
export function isTooFarAhead(stamp: Stamp, now: number): boolean {
  return Date.parse(stamp.slice(0, 24)) - now > MAX_DRIFT;
}

/** The clock after seeing another device's stamp: what this device writes next sorts after it. */
export function receive(clock: Clock, remote: Stamp, now: number): Clock {
  // Fixed widths: 24 characters of ISO time, a dash, 4 of counter.
  const stamp = StampSchema.parse(remote);
  const theirs = {
    millis: Date.parse(stamp.slice(0, 24)),
    counter: parseInt(stamp.slice(25, 29), 16),
  };
  const millis = Math.max(clock.millis, theirs.millis, now);
  const mine = millis === clock.millis;
  const seen = millis === theirs.millis;
  const counter =
    mine && seen
      ? Math.max(clock.counter, theirs.counter) + 1
      : mine
        ? clock.counter + 1
        : seen
          ? theirs.counter + 1
          : 0;
  return tick(clock, millis, counter);
}

/**
 * After an `op.stampAhead` refusal: the clock started again from `now`, and `ops` stamped anew in
 * their order, each under its own id. `seen` is the latest stamp this device knows the server has
 * stored, its own included. `ops` are those refused or never sent; what the client does before and
 * after this call is in Op model and merge.
 */
export function restamp<T extends { readonly stamp: Stamp }>(
  clock: Clock,
  seen: Stamp | null,
  ops: readonly T[],
  now: number,
): { clock: Clock; ops: T[] } {
  let next = startClock(clock.node);
  if (seen !== null) next = receive(next, seen, now);
  const stamped = ops.map((op) => {
    const sent = send(next, now);
    next = sent.clock;
    return { ...op, stamp: sent.stamp };
  });
  return { clock: next, ops: stamped };
}
