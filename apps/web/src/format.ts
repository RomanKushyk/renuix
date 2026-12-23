import { useSyncExternalStore } from 'react';
import type { Replacement } from '@renuix/core';
import type { Language } from './i18n/messages';

/** A share as the language writes it, 3.4 as 340%. A part installed on a day to come reads 0%. */
export const percent = (language: Language, share: number) =>
  new Intl.NumberFormat(language, { style: 'percent' }).format(Math.max(0, share));

/** The day it is where the person is, as an ISO date, which is how Swedish writes one. */
const today = () => new Date().toLocaleDateString('sv');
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
