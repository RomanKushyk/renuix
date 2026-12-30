import { useSyncExternalStore } from 'react';
import { currencyDigits, type Price } from '@renuix/core';
import type { Language } from './i18n/messages';

// Made once: a list writes one in every row, and making it takes longer than using it.
const percents: Partial<Record<Language, Intl.NumberFormat>> = {};
/** A share as the language writes it, 3.4 as 340%. A part installed on a day to come reads 0%. */
export const percent = (language: Language, share: number) =>
  (percents[language] ??= new Intl.NumberFormat(language, { style: 'percent' })).format(
    Math.max(0, share),
  );

/** What a coefficient multiplies the interval by, 0.7 as × 0,7: every decimal the person gave it. */
export const factor = (language: Language, by: number) => `×\u00a0${decimal(language, by)}`;
/** The number alone, as it is typed into a field. */
export const decimal = (language: Language, by: number) =>
  new Intl.NumberFormat(language, { maximumFractionDigits: 20 }).format(by);

/** A shop by its address without `www.`. The browser spells a Cyrillic one in Latin, xn--…, so that
 *  is read from the link as it was typed. */
export function shopName(link: string): string {
  const { hostname } = new URL(link);
  const typed = /^https?:\/\/(?:[^/?#]*@)?([^/?#:%]+)/i.exec(link)?.[1]?.toLowerCase();
  const isSame =
    typed !== undefined &&
    hostname.includes('xn--') &&
    URL.canParse(`https://${typed}`) &&
    new URL(`https://${typed}`).hostname === hostname;
  return (isSame ? typed : hostname).replace(/^www\./, '');
}

/** The day of a moment where the person is, as an ISO date, which is how Swedish writes one. */
export const dayOf = (moment: Date) => moment.toLocaleDateString('sv');
/** The day it is there now. */
export const today = () => dayOf(new Date());
function watchDay(changed: () => void) {
  const timer = setInterval(changed, 60_000);
  document.addEventListener('visibilitychange', changed);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', changed);
  };
}
/** The same, kept right in a page left open over midnight. */
export const useToday = () => useSyncExternalStore(watchDay, today);

/** An ISO date as dd.MM.yyyy, in both languages [Language]. */
export const date = (iso: string) => iso.split('-').reverse().join('.');

type Sign = 'symbol' | 'narrowSymbol';
const money = (language: Language, currency: string, digits: number, currencyDisplay: Sign) =>
  new Intl.NumberFormat(language, {
    style: 'currency',
    currency,
    currencyDisplay,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

/** A price kept in its currency's smallest unit, 18900 UAH as 189,00 ₴, by core's count [Prices]. */
export function price(language: Language, { amountMinor, currency }: Price) {
  const digits = currencyDigits(currency);
  return money(language, currency, digits, 'narrowSymbol').format(amountMinor / 10 ** digits);
}

/** The same as it is typed into a field: no sign, and no groups, which English parts with a comma. */
export function amount(language: Language, { amountMinor, currency }: Price) {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat(language, {
    useGrouping: false,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / 10 ** digits);
}

/** The month a day is in, 2026-08-29 as "August 2026". Ukrainian's own format for the two adds "р." */
export function month(language: Language, iso: string) {
  const name = new Intl.DateTimeFormat(language, { month: 'long', timeZone: 'UTC' }).format(
    new Date(iso.slice(0, 7)),
  );
  return `${name[0]!.toLocaleUpperCase(language)}${name.slice(1)} ${iso.slice(0, 4)}`;
}

/** What a price's currency is written by, as ₴. */
export const currencySign = (language: Language, currency: string) =>
  money(language, currency, 0, 'narrowSymbol')
    .formatToParts(0)
    .find(({ type }) => type === 'currency')!.value;

/** What was paid in each currency, in whole units, or `exact`. One that would round to 0 keeps its
 *  decimals, and two with one sign, as $ is, are told apart [Navigation and Home]. */
export function sums(language: Language, paid: readonly Price[], exact = false): string[] {
  const signs = paid.map(({ currency }) => currencySign(language, currency));
  return paid.map(({ amountMinor, currency }, i) => {
    const digits = currencyDigits(currency);
    const units = amountMinor / 10 ** digits;
    const isShared = signs.some((sign, other) => other !== i && sign === signs[i]);
    const written = money(
      language,
      currency,
      exact || (units > 0 && units < 0.5) ? digits : 0,
      isShared ? 'symbol' : 'narrowSymbol',
    ).formatToParts(units);
    // A long sum breaks before its sign, where `Intl` puts a space that would not let it.
    return written.map(({ type, value }) => (type === 'literal' ? ' ' : value)).join('');
  });
}
