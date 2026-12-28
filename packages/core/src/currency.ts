// A price is stored in whole minor units, so one table must say how many there are, on every
// device and for good: the browser's number is implementation-defined (Prices).

// ISO 4217 List One: every code whose minor unit is not 2.
const ZERO = new Set(
  'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'.split(' '),
);
const THREE = new Set('BHD IQD JOD KWD LYD OMR TND'.split(' '));
const FOUR = new Set(['CLF', 'UYW']);

/** How many decimals a currency's amount has, by ISO 4217; 2 for a code it does not name. */
export function currencyDigits(code: string): number {
  if (ZERO.has(code)) return 0;
  if (THREE.has(code)) return 3;
  if (FOUR.has(code)) return 4;
  return 2;
}
