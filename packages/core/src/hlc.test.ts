import { describe, expect, it } from 'vitest';

import {
  StampSchema,
  isTooFarAhead,
  receive,
  restamp,
  send,
  startClock,
  type Clock,
  type Stamp,
} from './hlc';

const T = Date.parse('2026-12-16T10:00:00.000Z');
const PHONE = '00000000000000A1';
const TABLET = '00000000000000B2';

describe('hlc', () => {
  it('stamps ISO millis, a hex counter and the node', () => {
    const { stamp } = send(startClock(PHONE), T);
    expect(stamp).toBe('2026-12-16T10:00:00.000Z-0000-00000000000000A1');
    expect(StampSchema.safeParse(stamp).success).toBe(true);
  });

  it('keeps moving forward when the wall clock steps back', () => {
    let clock = startClock(PHONE);
    const stamps = [T, T, T - 60_000, T + 1].map((now) => {
      const next = send(clock, now);
      clock = next.clock;
      return next.stamp;
    });
    expect([...stamps].sort()).toEqual(stamps);
    expect(new Set(stamps).size).toBe(stamps.length);
  });

  it('sorts an edit after a stamp it has seen from a clock that runs ahead', () => {
    const fast = send(startClock(TABLET), T + 10 * 60_000).stamp;
    const seen = receive(startClock(PHONE), fast, T);
    expect(send(seen, T + 1000).stamp > fast).toBe(true);
  });

  it('orders as a string by millis, then counter, then node', () => {
    const ordered = [
      '2026-12-16T10:00:00.000Z-0000-00000000000000B2',
      '2026-12-16T10:00:00.000Z-0001-00000000000000A1',
      '2026-12-16T10:00:00.000Z-0001-00000000000000B2',
      '2026-12-16T10:00:00.001Z-0000-00000000000000A1',
    ];
    expect([...ordered].reverse().sort()).toEqual(ordered);
  });

  it('refuses a counter past four hex digits', () => {
    const clock = { millis: T, counter: 0xffff, node: PHONE };
    expect(() => send(clock, T)).toThrow(RangeError);
  });

  it('rejects a stamp whose time does not exist', () => {
    expect(StampSchema.safeParse('2026-13-45T99:99:99.999Z-0000-00000000000000A1').success).toBe(
      false,
    );
  });

  it('refuses a node that is not 16 hex digits', () => {
    expect(() => startClock('phone')).toThrow(RangeError);
  });

  // Actual Budget's bound, towards the future alone: an offline edit is as old as it is.
  it.each([
    ['five minutes ahead', 5 * 60_000, false],
    ['a millisecond more', 5 * 60_000 + 1, true],
    ['a year old', -365 * 86_400_000, false],
  ])('takes a stamp %s as too far ahead: %s, %s', (_, offset, tooFar) => {
    const { stamp } = send(startClock(PHONE), T + offset);
    expect(isTooFarAhead(stamp, T)).toBe(tooFar);
  });
});

// The server's clock reads T throughout; `isTooFarAhead` at T is its refusal.
describe('a device whose clock ran fast', () => {
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const refused = (ops: { stamp: Stamp }[]) => ops.map(({ stamp }) => isTooFarAhead(stamp, T));

  /** Three ops in the queue's order, their ids in another, and the clock that wrote them. */
  function write(from: Clock, now: number) {
    let clock = from;
    const ops = ['c', 'a', 'b'].map((id) => {
      const sent = send(clock, now);
      clock = sent.clock;
      return { id, op: `edit ${id}`, stamp: sent.stamp };
    });
    return { clock, ops };
  }
  const stampsOf = (ops: { stamp: Stamp }[]) => ops.map(({ stamp }) => stamp);
  const contentOf = (ops: { stamp: Stamp }[]) => ops.map(({ stamp: _, ...rest }) => rest);

  it('is heard again once its time is corrected, and so is what it writes next', () => {
    const fast = write(startClock(PHONE), T + HOUR);
    expect(refused(fast.ops)).toEqual([true, true, true]);

    const again = restamp(fast.clock, null, fast.ops, T);
    expect(refused(again.ops)).toEqual([false, false, false]);
    const { stamp } = send(again.clock, T);
    expect(isTooFarAhead(stamp, T)).toBe(false);
    expect(stamp > again.ops[2].stamp).toBe(true);
  });

  it('keeps the order of a queue only the end of which was refused', () => {
    const near = write(startClock(PHONE), T + 4 * MINUTE);
    const ops = [...near.ops, ...write(near.clock, T + HOUR).ops];
    const again = restamp(near.clock, null, ops, T);
    const stamps = stampsOf(again.ops);
    expect([...stamps].sort()).toEqual(stamps);
    expect(stamps.every((stamp) => stamp.endsWith(PHONE))).toBe(true);
  });

  it('keeps the order and the ids of its ops, and repeats no stamp the server has stored', () => {
    const stored = write(startClock(PHONE), T + 4 * MINUTE);
    expect(refused(stored.ops)).toEqual([false, false, false]);
    const fast = write(stored.clock, T + HOUR);

    // The very millisecond the stored stamps took.
    const again = restamp(fast.clock, stored.ops[2].stamp, fast.ops, T + 4 * MINUTE);
    expect(contentOf(again.ops)).toEqual(contentOf(fast.ops));
    const stamps = [...stampsOf(stored.ops), ...stampsOf(again.ops)];
    expect([...stamps].sort()).toEqual(stamps);
    expect(new Set(stamps).size).toBe(stamps.length);
  });

  it('writes after the latest stamp it has seen from another device', () => {
    const seen = send(startClock(TABLET), T + 4 * MINUTE).stamp;
    const fast = write(startClock(PHONE), T + HOUR);
    const again = restamp(fast.clock, seen, fast.ops, T);
    expect(again.ops.every(({ stamp }) => stamp > seen)).toBe(true);
    expect(refused(again.ops)).toEqual([false, false, false]);
  });

  it('is refused again while its clock is still fast, and loses no op', () => {
    const fast = write(startClock(PHONE), T + HOUR);
    const still = restamp(fast.clock, null, fast.ops, T + HOUR);
    expect(refused(still.ops)).toEqual([true, true, true]);
    expect(contentOf(still.ops)).toEqual(contentOf(fast.ops));

    const again = restamp(still.clock, null, still.ops, T);
    expect(refused(again.ops)).toEqual([false, false, false]);
    expect(contentOf(again.ops)).toEqual(contentOf(fast.ops));
  });
});
