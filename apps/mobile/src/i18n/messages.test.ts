import { describe, expect, it } from 'vitest';
import { en, languageOf, uk } from './messages';

/** Every text of a dictionary, as `a.b` and its words. */
const texts = (node: object, at = ''): [string, string][] =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'string' ? [[at + key, value]] : texts(value, `${at}${key}.`),
  );

/** Texts both languages write the same way. */
const SHARED = ['name'];

describe('the dictionaries', () => {
  // The compiler sees a missing key, though not a shorter list, nor a text left in English.
  it('hold the same texts', () => {
    expect(texts(uk).map(([key]) => key)).toEqual(texts(en).map(([key]) => key));
  });

  it('say nothing in English twice', () => {
    const english = new Map(texts(en));
    const same = texts(uk).filter(([key, text]) => english.get(key) === text);
    expect(same.map(([key]) => key)).toEqual(SHARED);
  });
});

describe('languageOf', () => {
  it.each([
    [['uk'], 'uk'],
    [['en', 'uk'], 'en'],
    [['pl', 'uk', 'en'], 'uk'],
    [['de', null], 'en'],
    [[], 'en'],
  ])('reads %j as %s', (codes, language) => {
    expect(languageOf(codes.map((languageCode) => ({ languageCode })))).toBe(language);
  });
});
