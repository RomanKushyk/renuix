// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Choice, Choices } from './choices';

type Show = 'all' | 'overdue' | 'soon' | 'spare';
const SHOW: Choice<Show>[] = [
  { value: 'all', label: 'All', count: 12 },
  { value: 'overdue', label: 'Overdue', count: 3 },
  { value: 'soon', label: 'In 30 days', count: 0 },
  { value: 'spare', label: 'No spare' },
];

function Host({ start = 'all', onChange }: { start?: Show; onChange?: (value: Show) => void }) {
  const [value, setValue] = useState<Show>(start);
  return (
    <>
      <Choices
        name="Show"
        value={value}
        options={SHOW}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
      <button>after</button>
    </>
  );
}

const radio = (name: string) => screen.getByRole('radio', { name });
const isChecked = (name: string) => radio(name).getAttribute('aria-checked') === 'true';
/** Radix chooses the radio an arrow brought focus to only while the key is down, and focus comes a
 *  timer after the press. user-event lifts a key in the same turn it pressed it: so hold it a while. */
const arrow = async (user: ReturnType<typeof userEvent.setup>, key: 'ArrowLeft' | 'ArrowRight') => {
  await user.keyboard(`{${key}>}`);
  await act(() => new Promise((next) => setTimeout(next, 0)));
  await user.keyboard(`{/${key}}`);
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

describe('a row of choices', () => {
  it('is a radio group named by its name, with a radio for each option', () => {
    render(<Host />);
    const group = screen.getByRole('radiogroup', { name: 'Show' });
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(4);
    expect(radios.every((one) => group.contains(one))).toBe(true);
  });

  it('names each radio by its label and its count, a zero too, and by the label alone with none', () => {
    render(<Host />);
    expect(radio('All 12')).toBeTruthy();
    expect(radio('Overdue 3')).toBeTruthy();
    expect(radio('In 30 days 0')).toBeTruthy();
    expect(radio('No spare')).toBeTruthy();
  });

  it('shows a count of 0 as 0', () => {
    render(<Host />);
    expect(radio('In 30 days 0').textContent).toContain('0');
  });

  it('marks the chosen one, and only it', () => {
    render(<Host start="overdue" />);
    expect(isChecked('Overdue 3')).toBe(true);
    expect(
      screen.getAllByRole('radio').filter((one) => one.getAttribute('aria-checked') === 'true'),
    ).toHaveLength(1);
  });
});

describe('a row of choices, by the keyboard alone', () => {
  it('is entered by Tab on the chosen one, and left by the next Tab', async () => {
    const user = userEvent.setup();
    render(<Host start="overdue" />);
    await user.tab();
    expect(document.activeElement).toBe(radio('Overdue 3'));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'after' }));
  });

  it('moves on and chooses at once with the right arrow', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Host onChange={onChange} />);
    await user.tab();
    expect(document.activeElement).toBe(radio('All 12'));
    await arrow(user, 'ArrowRight');
    await waitFor(() => expect(isChecked('Overdue 3')).toBe(true));
    expect(document.activeElement).toBe(radio('Overdue 3'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('overdue');
    expect(isChecked('All 12')).toBe(false);
  });

  it('moves back and chooses at once with the left arrow, onto a zero', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Host start="spare" onChange={onChange} />);
    await user.tab();
    expect(document.activeElement).toBe(radio('No spare'));
    await arrow(user, 'ArrowLeft');
    await waitFor(() => expect(isChecked('In 30 days 0')).toBe(true));
    expect(document.activeElement).toBe(radio('In 30 days 0'));
    expect(onChange).toHaveBeenCalledWith('soon');
    expect(isChecked('No spare')).toBe(false);
  });

  it('is entered on the new one after two arrows, and goes back to it with Shift+Tab', async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.tab();
    await arrow(user, 'ArrowRight');
    await arrow(user, 'ArrowRight');
    await waitFor(() => expect(isChecked('In 30 days 0')).toBe(true));
    expect(document.activeElement).toBe(radio('In 30 days 0'));
    await user.tab();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(radio('In 30 days 0'));
  });
});
