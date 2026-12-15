import { describe, expect, it } from 'vitest';

import { formatItemPath } from './index';

describe('formatItemPath', () => {
  it('joins the path outermost first', () => {
    expect(formatItemPath(['Closet', 'Nightstand', 'Filter', 'Cartridge'])).toBe(
      'Closet › Nightstand › Filter › Cartridge',
    );
  });

  it('gives an empty string for an empty path', () => {
    expect(formatItemPath([])).toBe('');
  });
});
