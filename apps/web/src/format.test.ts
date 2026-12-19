import { describe, expect, it } from 'vitest';
import { date, percent, price } from './format';

/** `Intl` parts its groups and signs with no-break spaces. */
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('percent', () => {
  it('prints the true figure, with no space before the sign', () => {
    expect([percent('uk', 3.4), percent('en', 3.4)]).toEqual(['340%', '340%']);
    expect([plain(percent('uk', 12.35)), percent('en', 12.35)]).toEqual(['1 235%', '1,235%']);
  });

  it('is never below zero', () => {
    expect(percent('en', -0.002)).toBe('0%');
  });
});

it('date reads dd.MM.yyyy', () => {
  expect(date('2027-03-14')).toBe('14.03.2027');
});

describe('price', () => {
  it('reads the smallest unit of its currency', () => {
    const paid = { amountMinor: 18900, currency: 'UAH' } as const;
    expect([plain(price('uk', paid)), price('en', paid)]).toEqual(['189,00 ₴', '₴189.00']);
  });
});
