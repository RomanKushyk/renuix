import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

// Vite serves the icon from public/, so it is a copy of the signed drawing [Brand].
it('the favicon is the signed one', () => {
  expect(read('../public/favicon.svg')).toBe(read('../../../docs/specs/brand/favicon.svg'));
});
