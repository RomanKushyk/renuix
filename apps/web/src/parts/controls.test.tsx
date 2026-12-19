// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Check } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, IconButton } from './button';
import { Counter } from './counter';
import { Field } from './field';

afterEach(cleanup);

describe('a busy button', () => {
  it.each([
    ['with an icon', <Button key="a" icon={Check} label="Save" busy />],
    ['with none', <Button key="b" label="Save" busy />],
    ['an icon alone', <IconButton key="c" icon={Check} label="Save" busy />],
  ])('%s keeps its name and is not disabled', (_, button) => {
    render(button);
    const found = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
    expect(found.getAttribute('aria-busy')).toBe('true');
    expect(found.disabled).toBe(false);
  });

  it('does nothing on a second press, nor sends its form', () => {
    const press = vi.fn();
    const send = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    const form = (busy: boolean) => (
      <form onSubmit={send}>
        <Button type="submit" label="Save" busy={busy} onClick={press} />
      </form>
    );
    const { rerender } = render(form(false));
    fireEvent.click(screen.getByRole('button'));
    rerender(form(true));
    fireEvent.click(screen.getByRole('button'));
    expect([press.mock.calls.length, send.mock.calls.length]).toEqual([1, 1]);
  });
});

describe('a counter', () => {
  it.each([
    [2, true, 'text-overdue'],
    [0, true, 'text-ink'],
    [2, false, 'text-ink'],
  ])('of %i, overdue %s, is %s and named by both', (count, overdue, colour) => {
    render(<Counter href="#" count={count} caption="Due" overdue={overdue} />);
    const counter = screen.getByRole('link', { name: `Due, ${count}` });
    expect(counter.firstElementChild!.classList.contains(colour)).toBe(true);
  });
});

describe('a field', () => {
  it('is named by its label', () => {
    render(<Field label="Name" />);
    const field = screen.getByRole('textbox', { name: 'Name' });
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    expect(field.hasAttribute('aria-describedby')).toBe(false);
  });

  it('in error is invalid, and described by what to do', () => {
    render(<Field label="Name" error="Enter a name" />);
    const field = screen.getByRole('textbox', { name: 'Name', description: 'Enter a name' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
  });
});
