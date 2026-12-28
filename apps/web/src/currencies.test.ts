import { currencyDigits } from '@renuix/core';
import { describe, expect, it } from 'vitest';
import { currencies, guessCurrency } from './currencies';

describe('the currency', () => {
  it.each([
    ['uk', 'UAH'],
    ['uk-UA', 'UAH'],
    ['uk-PL', 'PLN'],
    ['pl', 'PLN'],
    ['en', 'USD'],
    ['en-GB', 'GBP'],
    ['bg-BG', 'EUR'],
    ['hr', 'EUR'],
  ])('is guessed from the region of the browser’s language: %s', (language, currency) => {
    expect(guessCurrency(language)).toBe(currency);
  });

  it.each(['en-001', 'eo', 'en-US@posix'])(
    'is the euro for a region that is not known: "%s"',
    (language) => {
      expect(guessCurrency(language)).toBe('EUR');
    },
  );
});

describe('the currencies', () => {
  const codes = (language: 'en' | 'uk') => currencies(language).map(({ code }) => code);

  it.each(['en', 'uk'] as const)('begin with four, and the rest go by name: %s', (language) => {
    expect(codes(language).slice(0, 4)).toEqual(['UAH', 'EUR', 'USD', 'PLN']);
    const names = currencies(language)
      .slice(4)
      .map(({ name }) => name);
    expect(names).toEqual([...names].sort(new Intl.Collator(language).compare));
    expect(new Set(codes(language)).size).toBe(codes(language).length);
  });

  it('are those in use today', () => {
    expect(codes('en')).toEqual(expect.arrayContaining(['GBP', 'CHF', 'JPY', 'GEL']));
    for (const gone of ['HRK', 'BGN', 'CUC', 'ANG', 'XAU']) expect(codes('en')).not.toContain(gone);
  });

  it('have the decimals ISO 4217 names for them', () => {
    const none = 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF'.split(' ');
    const three = 'BHD IQD JOD KWD LYD OMR TND'.split(' ');
    for (const code of codes('en')) {
      const expected = none.includes(code) ? 0 : three.includes(code) ? 3 : 2;
      expect([code, currencyDigits(code)]).toEqual([code, expected]);
    }
  });

  it('have a name in the page’s language, and a sign where there is one', () => {
    const looks = (language: 'en' | 'uk') =>
      Object.fromEntries(currencies(language).map(({ code, label }) => [code, label]));
    expect(looks('uk')).toMatchObject({
      UAH: 'Українська гривня, ₴',
      EUR: 'Євро, €',
      USD: 'Долар США, $',
      PLN: 'Польський злотий, zł',
      AED: 'Дирхам ОАЕ',
      AUD: 'Австралійський долар, A$',
    });
    expect(looks('en')).toMatchObject({ UAH: 'Ukrainian Hryvnia, ₴', EUR: 'Euro, €' });
  });
});
