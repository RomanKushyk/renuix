import { describe, expect, it } from 'vitest';

import {
  StampSchema,
  isTooFarAhead,
  receive,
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
