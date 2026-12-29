import type { Price } from '@renuix/core';
import { describe, expect, it } from 'vitest';
import {
  date,
  decimal,
  factor,
  percent,
  price,
  shopName,
  sums,
  amount,
  currencySign,
  month,
} from './format';
import { typedPrice } from './typed';
import type { Language } from './i18n/messages';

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

  it('writes the decimals core names, not the engine’s own number [R-REPL-4]', () => {
    // The test only means something where this engine disagrees with ISO 4217 (HUF has 2).
    const own = new Intl.NumberFormat('en', { style: 'currency', currency: 'HUF' });
    expect(own.resolvedOptions().maximumFractionDigits).not.toBe(2);
    const paid = { amountMinor: 150000, currency: 'HUF' } as const;
    expect([plain(price('uk', paid)), plain(price('en', paid))]).toEqual([
      '1 500,00 Ft',
      'Ft 1,500.00',
    ]);
  });
});

describe('a price in a field', () => {
  it.each([
    ['uk', { amountMinor: 114900, currency: 'UAH' }, '1149,00'],
    ['en', { amountMinor: 114900, currency: 'UAH' }, '1149.00'],
    ['en', { amountMinor: 5, currency: 'EUR' }, '0.05'],
    ['uk', { amountMinor: 189, currency: 'JPY' }, '189'],
    ['en', { amountMinor: 1234567, currency: 'KWD' }, '1234.567'],
  ] as const)('is written in %s as it is typed, and read back the same', (language, paid, text) => {
    expect(amount(language, paid)).toBe(text);
    expect(typedPrice(paid.currency).parse(text)).toEqual(paid);
  });
});

describe('currencySign', () => {
  it('is the short sign of a currency', () => {
    expect(currencySign('uk', 'UAH')).toBe('₴');
    expect(currencySign('en', 'EUR')).toBe('€');
  });
});

describe('sums', () => {
  const paid = (amountMinor: number, currency: string): Price => ({ amountMinor, currency });
  const written = (language: Language, ...prices: Price[]) => sums(language, prices).map(plain);

  it('writes one text for each price, in the order given, in whole units', () => {
    const prices = [paid(3500, 'EUR'), paid(1_284_049, 'UAH')];
    expect(written('en', ...prices)).toEqual(['€35', '₴12,840']);
    expect(written('uk', ...prices)).toEqual(['35 €', '12 840 ₴']);
    expect(sums('en', [])).toEqual([]);
  });

  it.each([
    ['UAH', 1_284_000, '₴12,840', '12 840 ₴'],
    // The engine's own count for HUF is not core's 2, so a divisor taken from it is caught here.
    ['HUF', 150_000, 'Ft 1,500', '1 500 Ft'],
    ['JPY', 500, '¥500', '500 ¥'],
    ['KWD', 12_000, 'KWD 12', '12 KWD'],
  ])('counts the units of %s by the decimals core names [R-REPL-4]', (code, minor, en, uk) => {
    expect(written('en', paid(minor, code))).toEqual([en]);
    expect(written('uk', paid(minor, code))).toEqual([uk]);
  });

  it.each([
    ['UAH', 40, '₴0.40', '0,40 ₴'],
    ['UAH', 49, '₴0.49', '0,49 ₴'],
    ['HUF', 40, 'Ft 0.40', '0,40 Ft'],
    ['KWD', 400, 'KWD 0.400', '0,400 KWD'],
  ])(
    'keeps all the decimals of %s that is not zero but would round to 0',
    (code, minor, en, uk) => {
      expect(written('en', paid(minor, code))).toEqual([en]);
      expect(written('uk', paid(minor, code))).toEqual([uk]);
    },
  );

  it.each([
    ['UAH', '₴0', '0 ₴'],
    ['KWD', 'KWD 0', '0 KWD'],
  ])('writes a true 0 of %s with no decimals', (code, en, uk) => {
    expect(written('en', paid(0, code))).toEqual([en]);
    expect(written('uk', paid(0, code))).toEqual([uk]);
  });

  it('decides the decimals of each price by itself', () => {
    expect(written('en', paid(1_284_000, 'UAH'), paid(40, 'EUR'))).toEqual(['₴12,840', '€0.40']);
  });

  it('writes each of two currencies that share a sign by its own symbol', () => {
    const prices = [paid(12_000, 'USD'), paid(3500, 'CAD')];
    expect(written('en', ...prices)).toEqual(['$120', 'CA$35']);
    expect(written('uk', ...prices)).toEqual(['120 USD', '35 CAD']);
  });

  it('leaves a currency that no other shares its sign with that sign', () => {
    const prices = [paid(100, 'UAH'), paid(12_000, 'USD'), paid(3500, 'CAD')];
    expect(written('en', ...prices)).toEqual(['₴1', '$120', 'CA$35']);
    expect(written('uk', ...prices)).toEqual(['1 ₴', '120 USD', '35 CAD']);
    const apart = [paid(12_000, 'USD'), paid(3500, 'EUR')];
    expect(written('en', ...apart)).toEqual(['$120', '€35']);
    expect(written('uk', ...apart)).toEqual(['120 $', '35 €']);
  });

  it('lets a line break between the number and the sign, not at the groups', () => {
    expect(sums('uk', [paid(123_456_700, 'UAH')])).toEqual(['1\u00a0234\u00a0567 ₴']);
    expect(sums('en', [paid(123_456_700, 'HUF')])).toEqual(['Ft 1,234,567']);
  });

  it('writes a currency alone by its short sign', () => {
    expect(written('en', paid(12_000, 'USD'))).toEqual(['$120']);
    expect(written('uk', paid(12_000, 'USD'))).toEqual(['120 $']);
  });

  // The History tab says what a group cost to the minor unit, so its sum can be checked against the
  // prices in the rows under it [Item card, The History tab].
  describe('exact', () => {
    const exactly = (language: Language, ...prices: Price[]) =>
      sums(language, prices, true).map(plain);

    it.each([
      ['UAH', 209_800, '₴2,098.00', '2 098,00 ₴'],
      ['UAH', 49, '₴0.49', '0,49 ₴'],
      ['UAH', 0, '₴0.00', '0,00 ₴'],
      // The engine's own count for HUF is not core's 2, so a divisor taken from it is caught here.
      ['HUF', 150_000, 'Ft 1,500.00', '1 500,00 Ft'],
      ['JPY', 500, '¥500', '500 ¥'],
      ['KWD', 12_000, 'KWD 12.000', '12,000 KWD'],
    ])(
      'writes %s of %i minor units by the decimals core names, a zero too [R-REPL-4]',
      (code, minor, en, uk) => {
        expect(exactly('en', paid(minor, code))).toEqual([en]);
        expect(exactly('uk', paid(minor, code))).toEqual([uk]);
      },
    );

    it('still tells two currencies that share a sign apart', () => {
      const prices = [paid(12_000, 'USD'), paid(3500, 'CAD')];
      expect(exactly('en', ...prices)).toEqual(['$120.00', 'CA$35.00']);
      expect(exactly('uk', ...prices)).toEqual(['120,00 USD', '35,00 CAD']);
      expect(exactly('en', paid(100, 'UAH'), ...prices)).toEqual(['₴1.00', '$120.00', 'CA$35.00']);
    });

    it('lets a long sum break before its sign, not at the groups', () => {
      expect(sums('uk', [paid(123_456_789, 'UAH')], true)).toEqual(['1\u00a0234\u00a0567,89 ₴']);
    });

    it('is the whole sum, in the order given, and with no price is nothing', () => {
      const prices = [paid(3500, 'EUR'), paid(1_284_049, 'UAH')];
      expect(exactly('en', ...prices)).toEqual(['€35.00', '₴12,840.49']);
      expect(sums('en', [], true)).toEqual([]);
    });

    it('is left as it was with no say, or with a false one', () => {
      const prices = [paid(1_284_049, 'UAH')];
      expect(sums('en', prices, false)).toEqual(sums('en', prices));
      expect(written('en', ...prices)).toEqual(['₴12,840']);
    });
  });
});

describe('month', () => {
  it.each([
    ['en', '2026-08', 'August 2026'],
    ['en', '2026-08-29', 'August 2026'],
    ['uk', '2026-08', 'Серпень 2026'],
    ['uk', '2026-08-29', 'Серпень 2026'],
    ['uk', '2026-03', 'Березень 2026'],
    ['uk', '2025-12-01', 'Грудень 2025'],
  ] as const)('writes %s %s as %s, capitalised and with no "р."', (language, iso, written) => {
    expect(month(language, iso)).toBe(written);
  });

  it.each(['Pacific/Pago_Pago', 'Pacific/Kiritimati'])(
    'names the month of the day it is given, not of the day before or after it, in %s',
    (zone) => {
      // One west of the date line and one far east of it: a day read as midnight UTC, or formatted
      // in UTC after being made at local midnight, falls into the next or the last month in one.
      const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
      process.env.TZ = zone;
      try {
        for (const iso of ['2026-08', '2026-08-01', '2026-08-31']) {
          expect([month('en', iso), month('uk', iso)]).toEqual(['August 2026', 'Серпень 2026']);
        }
      } finally {
        process.env.TZ = here;
      }
    },
  );
});

describe('factor', () => {
  it('writes a coefficient after the sign ×, with the language’s own decimal mark', () => {
    expect(plain(factor('en', 0.7))).toBe('× 0.7');
    expect(plain(factor('uk', 0.7))).toBe('× 0,7');
  });

  it('keeps every decimal it was given', () => {
    expect(plain(factor('uk', 0.8333))).toBe('× 0,8333');
    expect(plain(factor('en', 0.8333))).toBe('× 0.8333');
    expect(plain(factor('en', 1.25))).toBe('× 1.25');
  });

  it('writes a whole factor with no decimals', () => {
    expect(plain(factor('en', 2))).toBe('× 2');
    expect(plain(factor('uk', 2))).toBe('× 2');
    expect(plain(factor('en', 10))).toBe('× 10');
  });
});

describe('decimal', () => {
  it('writes a number with the language’s own decimal mark, as a field holds it', () => {
    expect(decimal('uk', 0.7)).toBe('0,7');
    expect(decimal('en', 0.7)).toBe('0.7');
    expect(decimal('uk', 0.125)).toBe('0,125');
  });

  it('writes a whole number with no decimals', () => {
    expect(decimal('en', 10)).toBe('10');
    expect(decimal('uk', 10)).toBe('10');
  });

  it('keeps every decimal it was given, as factor does', () => {
    expect(decimal('uk', 0.8333)).toBe('0,8333');
    expect(decimal('en', 0.8333)).toBe('0.8333');
  });

  it('has no sign and no space, so that what it writes is typed back as it stands', () => {
    expect(decimal('en', 0.7)).toBe(factor('en', 0.7).replace(/^×\s/, ''));
    expect(decimal('uk', 1.25)).toBe(factor('uk', 1.25).replace(/^×\s/, ''));
  });
});

describe('shopName', () => {
  it.each([
    ['https://www.aquafilter.example/shop?id=1', 'aquafilter.example'],
    ['HTTP://Shop.Example:8080/', 'shop.example'],
    ['https://me@www.shop.example', 'shop.example'],
    // The browser alone would name them xn--…
    ['https://www.розетка.укр/item', 'розетка.укр'],
    ['https://Розетка.укр', 'розетка.укр'],
    // What does not read back as the same address is named as the browser has it.
    ['https://%D1%83%D0%BA%D1%80.укр', 'xn--j1amh.xn--j1amh'],
  ])('names %s as %s', (link, name) => {
    expect(shopName(link)).toBe(name);
  });
});
