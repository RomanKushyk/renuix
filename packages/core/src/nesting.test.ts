import { describe, expect, it } from 'vitest';

import { NODE_KINDS, checkNesting, type NestingErrorKey, type ParentKind } from './nesting';

// The PRD's allowed nesting: home → room → any depth of place / device / part → consumable.
const ALLOWED = [
  'home>room',
  'room>place',
  'room>device',
  'room>part',
  'room>consumable',
  'place>place',
  'place>device',
  'place>part',
  'place>consumable',
  'device>place',
  'device>device',
  'device>part',
  'device>consumable',
  'part>place',
  'part>device',
  'part>part',
  'part>consumable',
];

const REJECTED: Record<string, NestingErrorKey> = {
  'home>place': 'nesting.itemNeedsRoom',
  'home>device': 'nesting.itemNeedsRoom',
  'home>part': 'nesting.itemNeedsRoom',
  'home>consumable': 'nesting.itemNeedsRoom',
  'room>room': 'nesting.roomOnlyUnderHome',
  'place>room': 'nesting.roomOnlyUnderHome',
  'device>room': 'nesting.roomOnlyUnderHome',
  'part>room': 'nesting.roomOnlyUnderHome',
  'consumable>room': 'nesting.roomOnlyUnderHome',
  'consumable>place': 'nesting.consumableHasNoChildren',
  'consumable>device': 'nesting.consumableHasNoChildren',
  'consumable>part': 'nesting.consumableHasNoChildren',
  'consumable>consumable': 'nesting.consumableHasNoChildren',
};

describe('checkNesting', () => {
  const parents: ParentKind[] = ['home', ...NODE_KINDS];
  const pairs = parents.flatMap((parent) => NODE_KINDS.map((child) => [parent, child] as const));

  it('covers every parent–child kind pair once', () => {
    expect(pairs).toHaveLength(30);
    expect(ALLOWED.length + Object.keys(REJECTED).length).toBe(30);
  });

  it.each(pairs)('%s > %s', (parent, child) => {
    const pair = `${parent}>${child}`;
    expect(checkNesting(parent, child)).toBe(ALLOWED.includes(pair) ? null : REJECTED[pair]);
  });
});
