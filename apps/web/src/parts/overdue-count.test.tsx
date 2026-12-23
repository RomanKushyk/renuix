// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { OverdueCount } from './overdue-count';

afterEach(cleanup);

it.each([
  [1, '1'],
  [99, '99'],
  [100, '99+'],
  [0, ''],
  [undefined, ''],
])('%s overdue is shown as "%s"', (count, text) => {
  const { container } = render(<OverdueCount count={count} />);
  expect(container.textContent).toBe(text);
  expect(container.childElementCount).toBe(text ? 1 : 0);
});
