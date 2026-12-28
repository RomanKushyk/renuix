// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Grouping } from './grouping';

const WAYS = [
  { value: 'status', label: 'By status' },
  { value: 'room', label: 'By room' },
  { value: 'none', label: 'No groups' },
];

function Host({
  start = 'status',
  onChange,
}: {
  start?: string;
  onChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(start);
  return (
    <>
      <Grouping
        value={value}
        options={WAYS}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
      <button>after</button>
    </>
  );
}

const trigger = (name: string) => screen.getByRole('button', { name });
const row = (name: string) => screen.getByRole('menuitemradio', { name });
const opened = () => screen.findByRole('menu');
const isChecked = (name: string) => row(name).getAttribute('aria-checked') === 'true';
/** Arrow down until the row has focus, wherever the menu began. */
const walkTo = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  for (let steps = 0; steps < 5 && document.activeElement !== row(name); steps++)
    await user.keyboard('{ArrowDown}');
  expect(document.activeElement).toBe(row(name));
};

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a grouping, closed', () => {
  it('is a button named by the option in use', () => {
    render(<Host start="room" />);
    expect(trigger('By room')).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('is a stop for Tab', async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.tab();
    expect(document.activeElement).toBe(trigger('By status'));
    await user.tab();
    expect(document.activeElement).toBe(trigger('after'));
  });
});

describe('a grouping, opened by the keyboard', () => {
  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
    ['the down arrow', '{ArrowDown}'],
  ])('with %s, shows a menu of rows, the one in use checked', async (_, key) => {
    const user = userEvent.setup();
    render(<Host start="room" />);
    await user.tab();
    await user.keyboard(key);
    const menu = await opened();
    expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .map((one) => one.textContent),
    ).toEqual(['By status', 'By room', 'No groups']);
    expect(isChecked('By room')).toBe(true);
    expect(isChecked('By status')).toBe(false);
    expect(isChecked('No groups')).toBe(false);
    await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])(
    'moves with an arrow, and %s chooses: it closes and focus is back on the button',
    async (_, choose) => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(<Host onChange={onChange} />);
      await user.tab();
      await user.keyboard('{Enter}');
      const menu = await opened();
      await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
      await walkTo(user, 'By room');
      expect(onChange).not.toHaveBeenCalled();
      await user.keyboard(choose);
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('room');
      await waitFor(() => expect(document.activeElement).toBe(trigger('By room')));
    },
  );

  it('checks the new one when opened again', async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.tab();
    await user.keyboard('{Enter}');
    await opened();
    await walkTo(user, 'No groups');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(trigger('No groups')));
    await user.keyboard('{Enter}');
    await opened();
    expect(isChecked('No groups')).toBe(true);
    expect(isChecked('By status')).toBe(false);
  });

  it('closes on Escape with nothing chosen, and focus is back on the button', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Host onChange={onChange} />);
    await user.tab();
    await user.keyboard('{Enter}');
    await opened();
    await walkTo(user, 'By room');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(trigger('By status')));
  });
});
