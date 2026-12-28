import { expect, it } from 'vitest';
import { seal, unseal } from './seal';

it('opens under the same secret and for the same purpose alone', () => {
  const sealed = seal('secret', 'one', 'текст');
  expect(unseal('secret', 'one', sealed)).toBe('текст');
  expect(() => unseal('other', 'one', sealed)).toThrow();
  expect(() => unseal('secret', 'two', sealed)).toThrow();
});

// A session that is open keeps the token it has: a change here would make every one of them fail.
it('opens an access token sealed before', () => {
  const stored = 'BwcHBwcHBwcHBwcHy159MgSH1Oz8PF20HghR5L1CiFutPm4LDP9eCoESG7mVQKLk';
  expect(unseal('the-session-id', 'renuix access token', stored)).toBe('cognito-access-token');
});
