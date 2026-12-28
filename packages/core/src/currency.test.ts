import { describe, expect, it } from 'vitest';

import { currencyDigits } from './currency';

describe('currencyDigits', () => {
  it.each(['UAH', 'USD', 'EUR', 'HUF', 'RSD'])('is 2 for %s', (code) => {
    expect(currencyDigits(code)).toBe(2);
  });

  it.each(['JPY', 'ISK'])('is 0 for %s', (code) => {
    expect(currencyDigits(code)).toBe(0);
  });

  it.each(['KWD', 'IQD'])('is 3 for %s', (code) => {
    expect(currencyDigits(code)).toBe(3);
  });

  it('is 2 for a code it does not know', () => {
    expect(currencyDigits('ZZZ')).toBe(2);
  });
});
