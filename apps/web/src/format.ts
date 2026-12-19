import type { Replacement } from '@renuix/core';
import type { Language } from './i18n/messages';

/** A share as the language writes it, 3.4 as 340%. A part installed on a day to come reads 0%. */
export const percent = (language: Language, share: number) =>
  new Intl.NumberFormat(language, { style: 'percent' }).format(Math.max(0, share));

/** An ISO date as dd.MM.yyyy, in both languages [Language]. */
export const date = (iso: string) => iso.split('-').reverse().join('.');

/** A price kept in the currency's smallest unit: 18900 UAH as 189,00 ₴. */
export function price(
  language: Language,
  { amountMinor, currency }: NonNullable<Replacement['price']>,
) {
  const format = new Intl.NumberFormat(language, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  });
  return format.format(amountMinor / 10 ** format.resolvedOptions().maximumFractionDigits!);
}
