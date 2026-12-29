import type { Op } from '@renuix/core';
import { describe, expect, it } from 'vitest';
import { FILTER, furnished } from './fake-server';
import { madeNow } from './outbox';

describe('changes of the coefficients of an item, made again', () => {
  const [A, B, C, D] = ['a', 'b', 'c', 'd'].map(
    (letter) => `00000000-0000-4000-8000-00000000000${letter}`,
  ) as [string, string, string, string];
  const ticks = (coefficientIds: string[]) => ({
    op: 'node.update' as const,
    nodeId: FILTER,
    fields: { coefficientIds },
  });
  const made = (had: string[], coefficientIds: string[]) => ({
    op: { ...ticks(coefficientIds), id: A, stamp: '' } as Op,
    had,
  });
  const home = (coefficientIds: string[]) => {
    const server = furnished();
    server.writes((base) => ({ ...base, ...ticks(coefficientIds) }));
    return server.state;
  };
  const idsOf = (op: Op | undefined) =>
    op?.op === 'node.update' ? op.fields.coefficientIds : undefined;

  it('do what each of them did, one after another, to those the item has now', () => {
    const two = [made([A], [A, B]), made([A, B], [B, C])];
    expect(madeNow(home([A, D]), two).map(idsOf)).toEqual([
      [A, D, B],
      [D, B, C],
    ]);
  });

  it('do nothing twice', () => {
    expect(madeNow(home([A, B]), [made([A], [A, B])]).map(idsOf)).toEqual([[A, B]]);
  });
});
