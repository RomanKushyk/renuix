// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckRow } from './check-row';
import { Choices } from './choices';
import { DateField } from './date-field';
import { Field } from './field';
import { Stepper } from './stepper';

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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const box = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const button = (name: string) => screen.getByRole('button', { name });

describe('a field with a hint', () => {
  it('is described by its hint, and in error by what to do first', () => {
    const { rerender } = render(<Field label="Factor" hint="Under 1: sooner." />);
    expect(screen.getByRole('textbox', { description: 'Under 1: sooner.' })).toBe(box('Factor'));
    rerender(<Field label="Factor" hint="Under 1: sooner." error="Enter a number." />);
    expect(screen.getByRole('textbox', { description: 'Enter a number. Under 1: sooner.' })).toBe(
      box('Factor'),
    );
  });
});

describe('the number of spares', () => {
  function Host({ start }: { start: string }) {
    const [value, setValue] = useState(start);
    return <Stepper label="Spares" value={value} onChange={setValue} />;
  }
  const FEWER = 'One fewer';
  const MORE = 'One more';

  it.each([
    ['2', MORE, '3'],
    ['2', FEWER, '1'],
    ['1', FEWER, '0'],
    ['0', FEWER, '0'],
    // Empty is not counted, which is not the same as none.
    ['', MORE, '1'],
    ['', FEWER, ''],
    ['two', MORE, 'two'],
    ['two', FEWER, 'two'],
  ])('at %j, %s makes it %j', async (start, name, then) => {
    render(<Host start={start} />);
    await userEvent.click(button(name));
    expect(box('Spares').value).toBe(then);
  });

  it('says the new number, since the focus is on the button', async () => {
    render(<Host start="2" />);
    expect(screen.getByRole('status').textContent).toBe('');
    await userEvent.click(button(MORE));
    expect(screen.getByRole('status').textContent).toBe('3');
  });
});

describe('a date field', () => {
  const proto = HTMLInputElement.prototype as { showPicker?: () => void };
  const own = Object.getOwnPropertyDescriptor(proto, 'showPicker');
  const open = vi.fn();
  /** A browser that can open its calendar from a button, or an iPhone's, which only says it can. */
  const browser = (is: 'able' | 'iPhone' | 'old') => {
    vi.stubGlobal('CSS', { supports: () => is === 'iPhone' });
    if (is === 'old') delete proto.showPicker;
    else proto.showPicker = open;
  };
  afterEach(() => {
    open.mockClear();
    delete proto.showPicker;
    if (own) Object.defineProperty(proto, 'showPicker', own);
  });
  function Host({ start = '' }: { start?: string }) {
    const [value, setValue] = useState(start);
    return <DateField label="Date" value={value} onChange={setValue} />;
  }
  const native = () => document.querySelector<HTMLInputElement>('input[type="date"]')!;
  const CALENDAR = 'Open the calendar';

  it('takes a date as it is typed, and changes nothing in it', async () => {
    browser('able');
    render(<Host />);
    await userEvent.type(box('Date'), '1.2.2026');
    expect(box('Date').value).toBe('1.2.2026');
  });

  it('opens the calendar at the date that is typed, with no day to come', async () => {
    browser('able');
    vi.useFakeTimers({ now: new Date(2026, 11, 29, 12), toFake: ['Date'] });
    render(<Host start="22.12.2026" />);
    await userEvent.click(button(CALENDAR));
    expect(open).toHaveBeenCalledTimes(1);
    expect([native().value, native().max]).toEqual(['2026-12-22', '2026-12-29']);
  });

  it('writes the day chosen there as it would be typed', () => {
    browser('able');
    render(<Host />);
    fireEvent.change(native(), { target: { value: '2026-02-01' } });
    expect(box('Date').value).toBe('01.02.2026');
    // The calendar has a button that clears it.
    fireEvent.change(native(), { target: { value: '' } });
    expect(box('Date').value).toBe('');
  });

  it.each(['iPhone', 'old'] as const)('has no button where none opens: %s', (is) => {
    browser(is);
    render(<Host />);
    expect(box('Date')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('a row with a checkbox', () => {
  it('is named by its words and what stands after them, and is pressed anywhere', async () => {
    render(<CheckRow label="Hard water" after="× 0.7" />);
    const check = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Hard water × 0.7' });
    await userEvent.click(screen.getByText('× 0.7'));
    expect(check.checked).toBe(true);
    await userEvent.keyboard(' ');
    expect(check.checked).toBe(false);
  });
});

describe('the switch of a form', () => {
  it('is named, and described by what the choice is', () => {
    render(
      <Choices
        form
        name="What to add"
        hint="Such as a shelf"
        value="place"
        options={[
          { value: 'item', label: 'Item' },
          { value: 'place', label: 'Place' },
        ]}
        onChange={() => {}}
      />,
    );
    const group = screen.getByRole('radiogroup', {
      name: 'What to add',
      description: 'Such as a shelf',
    });
    expect(group).toBeTruthy();
  });
});
