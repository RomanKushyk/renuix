import type * as z from 'zod';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Dict, en, uk } from './i18n/messages';
import {
  optional,
  typedCount,
  typedDate,
  typedDateOr,
  typedDays,
  typedEan,
  typedFactor,
  typedLink,
  typedName,
  typedPrice,
  wordsOf,
} from './typed';

/** What a schema made of a typed text: the value, or the keys it refused with. */
const read = (schema: z.ZodType, text: string) => {
  const result = schema.safeParse(text);
  return result.success
    ? { value: result.data }
    : { refused: result.error.issues.map((issue) => issue.message) };
};
const refused = (key: string) => ({ refused: [key] });

const zone = process.env.TZ;
afterEach(() => {
  vi.useRealTimers();
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});
/** The clock at `instant`, in the person's `timeZone`. */
const clockAt = (instant: string, timeZone: string) => {
  process.env.TZ = timeZone;
  vi.useFakeTimers();
  vi.setSystemTime(new Date(instant));
};

describe('a typed name', () => {
  it.each([
    ['Pitcher cartridge', 'Pitcher cartridge'],
    ['  Pitcher  ', 'Pitcher'],
  ])('%j is read as %j', (text, name) => {
    expect(read(typedName, text)).toEqual({ value: name });
  });

  it.each([[''], ['   ']])('%j is refused as no name', (text) => {
    expect(read(typedName, text)).toEqual(refused('name'));
  });
});

describe('a typed date', () => {
  // Noon in UTC on 29.12.2026: the same day nearly everywhere.
  const settle = () => clockAt('2026-12-29T12:00:00Z', 'UTC');

  it.each([
    ['22.12.2026', '2026-12-22'],
    ['01.02.2026', '2026-02-01'],
    // Zeros are optional, as GOV.UK asks of a date a person types.
    ['1.2.2026', '2026-02-01'],
    ['9.12.2026', '2026-12-09'],
    ['29.02.2024', '2024-02-29'],
  ])('%s is read as %s', (text, iso) => {
    settle();
    expect(read(typedDate, text)).toEqual({ value: iso });
  });

  it.each([
    ['slashes', '22/12/2026'],
    ['dashes', '22-12-2026'],
    ['an ISO date', '2026-12-22'],
    ['a two-digit year', '22.12.26'],
    ['no year', '22.12.'],
    ['words', 'yesterday'],
    ['nothing', ''],
  ])('%s is refused as not a date as typed', (_, text) => {
    settle();
    expect(read(typedDate, text)).toEqual(refused('date'));
  });

  // A day that is well formed but has never been: its words are core's `date.yearZero`.
  it.each([['31.02.2026'], ['31.04.2026'], ['29.02.2027'], ['32.01.2026'], ['01.01.0000']])(
    '%s is refused as no such date, and in no other words',
    (text) => {
      settle();
      expect(read(typedDate, text)).toEqual(refused('date.yearZero'));
    },
  );

  it('takes today, and refuses a day to come in its own words', () => {
    settle();
    expect(read(typedDate, '29.12.2026')).toEqual({ value: '2026-12-29' });
    expect(read(typedDate, '30.12.2026')).toEqual(refused('date.inFuture'));
    expect(read(typedDate, '1.1.2027')).toEqual(refused('date.inFuture'));
  });

  describe("by the person's own day", () => {
    it('is still yesterday for someone west of UTC when UTC has gone on to tomorrow', () => {
      // 02:00 on 30.12 in UTC is 18:00 on 29.12 in Los Angeles.
      clockAt('2026-12-30T02:00:00Z', 'America/Los_Angeles');
      expect(read(typedDate, '29.12.2026')).toEqual({ value: '2026-12-29' });
      expect(read(typedDate, '30.12.2026')).toEqual(refused('date.inFuture'));
    });

    it('is already tomorrow for someone east of UTC when UTC has not got there', () => {
      // 23:30 on 29.12 in UTC is 13:30 on 30.12 on Kiritimati, UTC+14.
      clockAt('2026-12-29T23:30:00Z', 'Pacific/Kiritimati');
      expect(read(typedDate, '30.12.2026')).toEqual({ value: '2026-12-30' });
      expect(read(typedDate, '31.12.2026')).toEqual(refused('date.inFuture'));
    });

    it('comes at the person’s midnight, not UTC’s', () => {
      clockAt('2026-12-29T21:59:59Z', 'Europe/Kyiv');
      expect(read(typedDate, '30.12.2026')).toEqual(refused('date.inFuture'));
      vi.setSystemTime(new Date('2026-12-29T22:00:00Z'));
      expect(read(typedDate, '30.12.2026')).toEqual({ value: '2026-12-30' });
    });
  });
});

describe('a typed date that may be left as it was', () => {
  it('is taken though it has not come here yet, when it is the one that was there', () => {
    clockAt('2026-12-22T10:00:00Z', 'UTC');
    expect(read(typedDateOr('2026-12-23'), '23.12.2026')).toEqual({ value: '2026-12-23' });
    expect(read(typedDateOr('2026-12-23'), '24.12.2026')).toEqual(refused('date.inFuture'));
    expect(read(typedDateOr('2026-12-23'), '')).toEqual(refused('date'));
    expect(read(typedDateOr('2026-12-23'), '1.12.2026')).toEqual({ value: '2026-12-01' });
  });
});

describe('a typed price', () => {
  const price = (currency: string, text: string) => read(typedPrice(currency), text);
  const of = (amountMinor: number, currency: string) => ({ value: { amountMinor, currency } });

  it('reads 189,00 and 189.00 as the same price', () => {
    expect(price('UAH', '189,00')).toEqual(of(18900, 'UAH'));
    expect(price('UAH', '189.00')).toEqual(price('UAH', '189,00'));
  });

  it.each([
    ['189', 18900],
    ['189,9', 18990],
    ['189.9', 18990],
    ['0,50', 50],
    ['1500', 150000],
    ['1 500,00', 150000],
    ['1\u00a0500,00', 150000],
    ['1\u202f500,00', 150000],
  ])('reads %j in hryvnias as %i kopiykas', (text, minor) => {
    expect(price('UAH', text)).toEqual(of(minor, 'UAH'));
  });

  it.each([
    ['1.005', 'a third decimal where a hryvnia has two'],
    ['18о', 'a Cyrillic letter that looks like a zero'],
    ['-5', 'a minus'],
    ['1,500.00', 'a comma and a point'],
    ['abc', 'no number'],
    ['', 'nothing'],
  ])('refuses %j in hryvnias: %s', (text) => {
    expect(price('UAH', text)).toEqual(refused('price'));
  });

  it('counts the decimals the currency has, not two', () => {
    expect(price('KWD', '1.500')).toEqual(of(1500, 'KWD'));
    expect(price('KWD', '1.5000')).toEqual(refused('price'));
    expect(price('JPY', '189')).toEqual(of(189, 'JPY'));
  });

  it('takes a ,00 in a currency with no decimals, and no other decimals there', () => {
    expect(price('JPY', '189,00')).toEqual(of(189, 'JPY'));
    expect(price('JPY', '189,50')).toEqual(refused('price'));
    expect(price('JPY', '189.5')).toEqual(refused('price'));
  });

  it('never reads a dong with a point in it as 189', () => {
    expect(price('VND', '189.000')).toEqual(refused('price'));
    expect(price('VND', '189')).toEqual(of(189, 'VND'));
  });
});

describe('a typed factor', () => {
  it.each([
    ['0,7', 0.7],
    ['0.7', 0.7],
    ['0,1', 0.1],
    ['10', 10],
    ['1,25', 1.25],
  ])('reads %j as %d', (text, factor) => {
    expect(read(typedFactor, text)).toEqual({ value: factor });
  });

  it.each([['0,05'], ['11'], ['abc'], ['1e1'], ['']])('refuses %j', (text) => {
    expect(read(typedFactor, text)).toEqual(refused('factor'));
  });
});

describe('a typed count', () => {
  it.each([
    ['0', 0],
    ['12', 12],
  ])('reads %j as %i', (text, count) => {
    expect(read(typedCount, text)).toEqual({ value: count });
  });

  it.each([['1,5'], ['-1'], ['abc']])('refuses %j', (text) => {
    expect(read(typedCount, text)).toEqual(refused('count'));
  });
});

describe('a typed interval', () => {
  it.each([
    ['1', 1],
    ['60', 60],
    ['36500', 36_500],
    ['  60 ', 60],
  ])('reads %j as %i days', (text, days) => {
    expect(read(typedDays, text)).toEqual({ value: days });
  });

  it.each([['36 500'], ['36 500']])('reads %j, as the limit is written', (text) => {
    expect(read(typedDays, text)).toEqual({ value: 36_500 });
  });

  it.each([[''], ['0'], ['36501'], ['1.5'], ['1,5'], ['-1'], ['abc'], ['6 0']])(
    'refuses %j',
    (text) => {
      expect(read(typedDays, text)).toEqual(refused('interval'));
    },
  );
});

describe('a typed barcode', () => {
  it.each([
    ['an EAN-13', '4006381333931', '4006381333931'],
    ['an EAN-8', '96385074', '96385074'],
    ['a UPC of twelve digits', '036000291452', '0036000291452'],
    ['a UPC with a zero before it', '00036000291452', '0036000291452'],
    ['a GTIN-14', '14006381333938', '14006381333938'],
    ['one with spaces round it', ' 4006381333931 ', '4006381333931'],
    ['one with the spaces printed under it', '4 006381 333931', '4006381333931'],
  ])('reads %s in its one form', (_, text, one) => {
    expect(read(typedEan, text)).toEqual({ value: one });
  });

  it.each([
    ['nothing', ''],
    ['too few digits', '123'],
    ['letters', 'abc'],
    ['nine digits', '123456789'],
    ['eleven digits', '12345678901'],
    ['fifteen digits', '123456789012345'],
    ['a letter among the digits', '400638133393x'],
  ])('refuses %s as no barcode', (_, text) => {
    expect(read(typedEan, text)).toEqual(refused('barcode'));
  });

  it.each([['4006381333932'], ['96385075'], ['036000291453']])(
    'refuses %s for its check digit, in core’s own key',
    (text) => {
      expect(read(typedEan, text)).toEqual(refused('ean.invalidCheckDigit'));
    },
  );
});

describe('a typed link', () => {
  it.each([
    ['https://shop.example/af-100', 'https://shop.example/af-100'],
    ['http://shop.example/a', 'http://shop.example/a'],
    ['  https://shop.example/a  ', 'https://shop.example/a'],
  ])('%j is read as %j', (text, link) => {
    expect(read(typedLink, text)).toEqual({ value: link });
  });

  it.each([
    ['no scheme', 'shop.example/a'],
    ['www with no scheme', 'www.shop.example'],
    ['ftp', 'ftp://shop.example/a'],
    ['a script', 'javascript:alert(1)'],
    ['a mail address', 'mailto:a@shop.example'],
    ['a scheme alone', 'https://'],
    ['nothing', ''],
  ])('refuses %s as no link', (_, text) => {
    expect(read(typedLink, text)).toEqual(refused('link'));
  });
});

describe('an optional field', () => {
  it.each([[''], ['  ']])('left as %j is no value at all', (text) => {
    expect(read(optional(typedCount), text)).toEqual({ value: undefined });
    expect(read(optional(typedPrice('UAH')), text)).toEqual({ value: undefined });
    expect(read(optional(typedDate), text)).toEqual({ value: undefined });
  });

  it('is read as its schema reads it when something is typed', () => {
    expect(read(optional(typedCount), '3')).toEqual({ value: 3 });
    expect(read(optional(typedPrice('UAH')), '189,00')).toEqual({
      value: { amountMinor: 18900, currency: 'UAH' },
    });
  });

  it('refuses what its schema refuses, in its schema’s key', () => {
    expect(read(optional(typedCount), 'x')).toEqual(refused('count'));
    expect(read(optional(typedFactor), '11')).toEqual(refused('factor'));
  });
});

describe('the words of a refusal', () => {
  const WORDS: [key: string, english: string, ukrainian: string][] = [
    ['name', 'Enter a name.', 'Вкажіть назву.'],
    ['place', 'Choose where it is.', 'Оберіть, де це.'],
    ['date', 'Enter the date like this: 22.12.2026.', 'Вкажіть дату так: 22.12.2026.'],
    [
      'date.yearZero',
      'There is no such date. Enter another one.',
      'Такої дати не буває. Вкажіть іншу.',
    ],
    [
      'date.inFuture',
      "That day hasn't come yet. Enter today or an earlier one.",
      'Ця дата ще не настала. Вкажіть сьогоднішню або ранішу.',
    ],
    ['price', 'Enter a number such as 189.00', 'Вкажіть число, як-от 189,00'],
    [
      'factor',
      'Enter a number from 0.1 to 10, such as 0.8.',
      'Вкажіть число від 0,1 до 10, як-от 0,8.',
    ],
    ['count', 'Enter a whole number, 0 or more.', 'Вкажіть ціле число, від 0.'],
    [
      'interval',
      'Enter a whole number of days, 1 to 36,500.',
      'Вкажіть ціле число днів, від 1 до 36 500.',
    ],
    ['barcode', 'A barcode has 8 or 12 to 14 digits.', 'Штрихкод має 8 або 12–14 цифр.'],
    [
      'ean.invalidCheckDigit',
      'The barcode has a mistake. Check its digits.',
      'У штрихкоді є помилка. Перевірте цифри.',
    ],
    [
      'link',
      'A link starts with https:// or http://.',
      'Посилання має починатися з https:// або http://.',
    ],
  ];

  it.each(WORDS)('of %s are given in English and in Ukrainian', (key, english, ukrainian) => {
    expect(wordsOf(en, key)).toBe(english);
    expect(wordsOf(uk, key)).toBe(ukrainian);
  });

  it('are kept for every key a typed text can be refused with', () => {
    const keys = [
      read(typedName, ''),
      read(typedDate, 'x'),
      read(typedFactor, 'x'),
      read(typedCount, 'x'),
      read(typedPrice('UAH'), 'x'),
      read(typedDays, 'x'),
      read(typedEan, 'x'),
      read(typedEan, '4006381333932'),
      read(typedLink, 'x'),
    ].flatMap((result) => result.refused ?? []);
    const dictionaries: Dict[] = [en, uk];
    for (const key of keys)
      for (const dictionary of dictionaries) expect(wordsOf(dictionary, key)).not.toBe(key);
  });
});
