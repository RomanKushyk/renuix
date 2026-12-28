import { describe, expect, it } from 'vitest';
import { allowListOf } from './allow-list';

const EMAIL = 'olena@example.com';

describe('the list of who may sign in', () => {
  // Production has none.
  it('admits any address when there is no list', () => {
    const allowed = allowListOf(undefined);
    for (const email of [EMAIL, 'OLENA@EXAMPLE.COM', 'stranger@example.net']) {
      expect(allowed(email), email).toBe(true);
    }
  });

  // Dev with a list it was never given lets nobody in.
  it.each([[''], [' '], [','], [' , ,'], [',,,']])('admits nobody when it is %j', (list) => {
    const allowed = allowListOf(list);
    for (const email of [EMAIL, '']) expect(allowed(email), email).toBe(false);
  });

  it('admits the addresses on it, whatever the spaces and the letter case', () => {
    const allowed = allowListOf(' Olena@Example.com ,OTHER@example.com,  ,');
    for (const email of [EMAIL, 'OLENA@EXAMPLE.COM', ` ${EMAIL} `, 'other@example.com']) {
      expect(allowed(email), email).toBe(true);
    }
    expect(allowed('third@example.com')).toBe(false);
  });

  // Each address is listed as it is typed: a wider reading would let in what nobody listed.
  it.each([
    ['olena+test01@example.com', EMAIL],
    [EMAIL, 'olena+test01@example.com'],
    ['o.lena@example.com', EMAIL],
    [EMAIL, 'o.lena@example.com'],
    [`x${EMAIL}`, EMAIL],
    [EMAIL, `x${EMAIL}`],
    [EMAIL, `${EMAIL}.test`],
    ['olena@exampleXcom', EMAIL],
    ['olena@example.org', EMAIL],
  ])('does not admit %s on a list of %s', (email, listed) => {
    expect(allowListOf(listed)(email)).toBe(false);
  });

  it.each([['*'], ['*@example.com'], ['@example.com'], ['example.com'], ['.*']])(
    'does not read %s as a pattern',
    (listed) => {
      expect(allowListOf(listed)(EMAIL)).toBe(false);
    },
  );
});
