import countryToCurrency from 'country-to-currency';
import type { Language } from './i18n/messages';

// The table still has the Netherlands Antilles, which are gone, and their guilder with them.
const BY_REGION: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(countryToCurrency).filter(([region]) => region !== 'AN'),
);
const FIRST: readonly string[] = ['UAH', 'EUR', 'USD', 'PLN'];

/** The currency of a language's region, or of the likely one when it names none [Web stack]. */
export function guessCurrency(tag: string): string {
  try {
    return BY_REGION[new Intl.Locale(tag).maximize().region ?? ''] ?? 'EUR';
  } catch {
    // Some browsers name a language that is no tag, such as `en-US@posix`.
    return 'EUR';
  }
}

export interface Currency {
  readonly code: string;
  readonly name: string;
  /** The name with its sign, when it has one. */
  readonly label: string;
}

const signOf = (code: string, currencyDisplay: 'symbol' | 'narrowSymbol') =>
  new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay })
    .formatToParts(0)
    .find(({ type }) => type === 'currency')!.value;

export function currencyIn(language: Language, code: string): Currency {
  const plain = new Intl.DisplayNames(language, { type: 'currency' }).of(code)!;
  const name = plain[0]!.toLocaleUpperCase(language) + plain.slice(1);
  // English tells one dollar from another, A$ from $, and writes the code where it has no sign.
  const sign = [signOf(code, 'symbol'), signOf(code, 'narrowSymbol')].find(
    (written) => written !== code,
  );
  return { code, name, label: sign ? `${name}, ${sign}` : name };
}

/** Every currency in use, the likely four first. */
export function currencies(language: Language): Currency[] {
  const { compare } = new Intl.Collator(language);
  const rest = [...new Set(Object.values(BY_REGION))]
    .filter((code) => !FIRST.includes(code))
    .map((code) => currencyIn(language, code))
    .sort((a, b) => compare(a.name, b.name));
  return [...FIRST.map((code) => currencyIn(language, code)), ...rest];
}
