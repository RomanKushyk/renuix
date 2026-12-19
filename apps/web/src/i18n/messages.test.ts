import { describe, expect, it } from 'vitest';
import { en, languageOf, uk } from './messages';

/** Every text of a dictionary, as `a.b` and its words; one with a number in it is given twos. */
const texts = (node: object, at = ''): [string, string][] =>
  Object.entries(node).flatMap(([key, value]): [string, string][] => {
    if (typeof value === 'string') return [[at + key, value]];
    if (typeof value === 'function') return [[at + key, value(2, 2)]];
    return texts(value, `${at}${key}.`);
  });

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

describe('a number and its noun', () => {
  it.each([
    [1, '1 рівень', '1 level'],
    [2, '2 рівні', '2 levels'],
    [5, '5 рівнів', '5 levels'],
    [11, '11 рівнів', '11 levels'],
    [22, '22 рівні', '22 levels'],
  ])('agree for %i', (n, levelsUk, levelsEn) => {
    expect([uk.path.all(n), en.path.all(n)]).toEqual([`Усі ${levelsUk}`, `All ${levelsEn}`]);
  });
});

describe('languageOf', () => {
  it.each([
    [['uk'], 'uk'],
    [['uk-UA', 'en-US'], 'uk'],
    [['en-GB', 'uk'], 'en'],
    [['pl-PL', 'uk-UA', 'en'], 'uk'],
    [['de'], 'en'],
    [[], 'en'],
  ])('reads %j as %s', (tags, language) => {
    expect(languageOf(tags)).toBe(language);
  });
});
