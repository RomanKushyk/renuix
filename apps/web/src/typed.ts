import {
  CoefficientSchema,
  EanSchema,
  HomeSchema,
  IntervalSchema,
  NodeSchema,
  ReplacementSchema,
  currencyDigits,
} from '@renuix/core';
import * as z from 'zod';
import { date, today } from './format';
import type { Dict } from './i18n/messages';
import { refusalOf } from './parts/refusals';

// What a person types into a form, read into what core stores [Web stack]. A refusal's message is a
// key: core's own where it has one, else one of `Dict['mistake']`.

const DAY = ReplacementSchema.shape.date;
const PRICE = ReplacementSchema.shape.price.unwrap();
const FACTOR = CoefficientSchema.shape.factor;
const DAYS = IntervalSchema.shape.value;
const LINK = NodeSchema.options[1].shape.buyLink.unwrap();

const typed = <Value>(read: (text: string) => { value: Value } | string) =>
  z.string().transform((text, ctx): Value => {
    const result = read(text.trim());
    if (typeof result !== 'string') return result.value;
    ctx.addIssue({ code: 'custom', message: result });
    return z.NEVER;
  });

const held = <Value>(schema: z.ZodType<Value>, value: unknown, otherwise: string) => {
  const result = schema.safeParse(value);
  return result.success ? { value: result.data } : otherwise;
};

/** What another of these makes of the same text. */
const readBy = <Value>(schema: z.ZodType<Value, string>, text: string) => {
  const result = schema.safeParse(text);
  return result.success ? { value: result.data } : result.error.issues[0]!.message;
};

export const typedName = typed((text) => held(HomeSchema.shape.name, text, 'name'));

/** With dots alone: 01/02/2026 is one day in Kyiv and another in New York. Core takes any day that has
 *  come somewhere on Earth, so the person's own tomorrow is refused here. */
export const typedDate = typed((text) => {
  const [, day, month, year] = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text) ?? [];
  if (!day || !month || !year) return 'date';
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const result = held(DAY, iso, 'date.yearZero');
  return typeof result !== 'string' && iso > today() ? 'date.inFuture' : result;
});

/** The same, and the day that was there is taken as it is: logged in an earlier time zone, it may be
 *  the person's own tomorrow. */
export const typedDateOr = (kept: string) =>
  typed((text) => (text === date(kept) ? { value: kept } : readBy(typedDate, text)));

/** A comma or a point is the decimal sign, a space parts the thousands. The digits are joined as text,
 *  so no sum passes through a fraction. */
export const typedPrice = (currency: string) =>
  typed((text) => {
    const [, whole, decimals = ''] = /^(\d{1,3}(?:\s\d{3})+|\d+)(?:[.,](\d+))?$/.exec(text) ?? [];
    const digits = currencyDigits(currency);
    // A yen has no decimals, yet 189,00 is how a price is written.
    const kept = digits === 0 && decimals === '00' ? '' : decimals;
    if (!whole || kept.length > digits) return 'price';
    const amountMinor = Number(whole.replace(/\s/g, '') + kept.padEnd(digits, '0'));
    return held(PRICE, { amountMinor, currency }, 'price');
  });

export const typedFactor = typed((text) =>
  /^\d+([.,]\d+)?$/.test(text) ? held(FACTOR, Number(text.replace(',', '.')), 'factor') : 'factor',
);

export const typedCount = typed((text) =>
  /^\d+$/.test(text) ? held(z.int(), Number(text), 'count') : 'count',
);

/** A space parts the thousands, as in the words of its limit. */
export const typedDays = typed((text) =>
  /^(\d{1,3}(?:\s\d{3})+|\d+)$/.test(text)
    ? held(DAYS, Number(text.replace(/\s/g, '')), 'interval')
    : 'interval',
);

/** In its one form, whichever way it was typed, with the spaces printed under it too
 *  [Barcode lookup]. */
export const typedEan = typed((text) => {
  const result = EanSchema.safeParse(text.replace(/\s/g, ''));
  if (result.success) return { value: result.data };
  const { code, message } = result.error.issues[0]!;
  return code === 'custom' ? message : 'barcode';
});

export const typedLink = typed((text) => held(LINK, text, 'link'));

/** A field that may be left empty. */
export const optional = <Value>(schema: z.ZodType<Value, string>) =>
  typed<Value | undefined>((text) => (text ? readBy(schema, text) : { value: undefined }));

const isMistake = (t: Dict, key: string): key is keyof Dict['mistake'] =>
  Object.hasOwn(t.mistake, key);
/** What a field says: a key the server knows too keeps the words of its refusal. */
export const wordsOf = (t: Dict, key: string): string =>
  isMistake(t, key) ? t.mistake[key] : t.refusal.why[refusalOf(key).why];
