// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Choice } from './choices';
import { Filters } from './filters';
import { Select } from './select';

type Show = 'all' | 'overdue' | 'soon' | 'spare';
const SHOW: Choice<Show>[] = [
  { value: 'all', label: 'All', count: 12 },
  { value: 'overdue', label: 'Overdue', count: 3 },
  { value: 'soon', label: 'In 30 days', count: 0 },
  { value: 'spare', label: 'No spare', count: 2 },
];
const ROOMS = [
  { value: 'all', label: 'All rooms' },
  { value: 'kitchen', label: 'Kitchen' },
  { value: 'bedroom', label: 'Bedroom' },
];
const YEARS = [
  { value: 'all', label: 'All years' },
  { value: '2026', label: '2026' },
  { value: '2025', label: '2025' },
];

/** Tags kept in a state, so that taking one off draws the line without it. */
function Tagged({ start = ['2026', 'Kitchen', 'Water filter'], onClear = () => {} }) {
  const [left, setLeft] = useState(start);
  return (
    <Filters
      tags={left.map((label) => ({
        key: label,
        label,
        onRemove: () => setLeft((now) => now.filter((one) => one !== label)),
      }))}
      onClear={() => {
        setLeft([]);
        onClear();
      }}
      grouping={<button>By status</button>}
    >
      <Select label="Year" value="all" options={YEARS} onChange={() => {}} />
      <Select label="Room" value="all" options={ROOMS} onChange={() => {}} />
    </Filters>
  );
}

/** The four and a room, as Supplies has them. What is on is written under the line. */
function Four({ show: first = 'all', room: where = 'all' }: { show?: Show; room?: string }) {
  const [show, setShow] = useState<Show>(first);
  const [room, setRoom] = useState(where);
  const name = ROOMS.find((one) => one.value === room)!.label;
  return (
    <>
      <Filters
        choices={{
          name: 'Show',
          label: 'What to show',
          value: show,
          all: 'all',
          options: SHOW,
          onChange: setShow,
        }}
        tags={room === 'all' ? [] : [{ key: 'room', label: name, onRemove: () => setRoom('all') }]}
        onClear={() => {
          setShow('all');
          setRoom('all');
        }}
      >
        <Select label="Room" value={room} options={ROOMS} onChange={setRoom} />
      </Filters>
      <p>{`show=${show} room=${room}`}</p>
    </>
  );
}

/** jsdom has no window: the width, which `matchMedia` answers by for each query it is asked. */
const view = { width: 360 };
const matches = (query: string) => {
  const [, size, unit] = /([\d.]+)(rem|px)/.exec(query)!;
  return view.width >= Number(size) * (unit === 'rem' ? 16 : 1);
};

type User = ReturnType<typeof userEvent.setup>;
/** Tab until the part has focus, as a person would: the keys alone. */
const tabTo = async (user: User, target: HTMLElement) => {
  for (let tabs = 0; tabs < 12 && document.activeElement !== target; tabs++) await user.tab();
  expect(document.activeElement).toBe(target);
};
/** Radix gives focus back a few timers late, each set by the one before. */
const settle = async () => {
  for (let turn = 0; turn < 5; turn++) await act(() => new Promise((next) => setTimeout(next, 0)));
};
/** Radix chooses the radio an arrow brought focus to only while the key is down, and focus comes a
 *  timer after the press. user-event lifts a key in the same turn it pressed it: so hold it a while. */
const arrowRight = async (user: User) => {
  await user.keyboard('{ArrowRight>}');
  await settle();
  await user.keyboard('{/ArrowRight}');
};
/** Focus is there, and stays there once every timer has run. */
const focusIs = async (target: () => HTMLElement) => {
  await waitFor(() => expect(document.activeElement).toBe(target()));
  await settle();
  expect(document.activeElement).toBe(target());
};

const button = (name: string) => screen.getByRole('button', { name });
const tag = (label: string) => button(`Remove: ${label}`);
/** The labels of the tags in sight, in order, each a button named "Remove: <label>". */
const tags = () =>
  screen.queryAllByRole('button', { name: /^Remove: / }).map((one) => one.textContent);
const dialog = () => screen.getByRole('dialog', { name: 'Filters' });
const inForm = (name: string, role: 'button' | 'combobox') =>
  within(dialog()).getByRole(role, { name });
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const follows = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

/** The form, opened from the line by the keys. */
const openForm = async (user: User) => {
  await tabTo(user, button('Filters'));
  await user.keyboard('{Enter}');
  await screen.findByRole('dialog', { name: 'Filters' });
};

beforeEach(() => {
  view.width = 360;
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return matches(query);
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // Radix Select asks the pointer questions jsdom has no answer for, and scrolls the chosen row in.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the line of filters', () => {
  it('is the button "Filters", with no number, then the grouping, then what is on', () => {
    render(<Tagged />);
    expect(follows(button('Filters'), button('By status'))).toBe(true);
    expect(follows(button('By status'), tag('2026'))).toBe(true);
  });

  it('shows each tag as a button with its label, named "Remove: <label>", and "Clear" after them', () => {
    render(<Tagged />);
    expect(tags()).toEqual(['2026', 'Kitchen', 'Water filter']);
    expect(follows(tag('Water filter'), button('Clear'))).toBe(true);
  });

  it('shows no "Clear" with no tags', () => {
    render(<Tagged start={[]} />);
    expect(tags()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });
});

describe('the form of filters', () => {
  it('opens on Enter as a dialog titled "Filters", its first select in focus, and a "Show" button', async () => {
    const user = userEvent.setup();
    render(<Tagged start={[]} />);
    await openForm(user);
    expect(within(dialog()).getAllByRole('combobox')).toHaveLength(2);
    await focusIs(() => inForm('Year', 'combobox'));
    expect(inForm('Show', 'button')).toBeTruthy();
  });

  it.each([
    [
      'Show',
      async (user: User) => {
        await tabTo(user, inForm('Show', 'button'));
        await user.keyboard('{Enter}');
      },
    ],
    [
      'Show, with Space',
      async (user: User) => {
        await tabTo(user, inForm('Show', 'button'));
        await user.keyboard(' ');
      },
    ],
    ['Escape', (user: User) => user.keyboard('{Escape}')],
    [
      'Close',
      async (user: User) => {
        await tabTo(user, inForm('Close', 'button'));
        await user.keyboard('{Enter}');
      },
    ],
  ])('closed by %s, gives focus back to "Filters"', async (_, close) => {
    const user = userEvent.setup();
    render(<Tagged start={[]} />);
    const filters = button('Filters');
    await openForm(user);
    await close(user);
    await gone();
    await focusIs(() => filters);
  });

  it('has an open list closed by the first Escape, and itself by the second', async () => {
    const user = userEvent.setup();
    render(<Tagged start={[]} />);
    const filters = button('Filters');
    await openForm(user);
    const year = inForm('Year', 'combobox');
    await focusIs(() => year);
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(dialog()).toBeTruthy();
    await focusIs(() => year);
    await user.keyboard('{Escape}');
    await gone();
    await focusIs(() => filters);
  });
});

describe('the four, from 768', () => {
  it.each([768, 1440])('are a row named "Show" on the page, at %i', (width) => {
    view.width = width;
    render(<Four />);
    const row = screen.getByRole('radiogroup', { name: 'Show' });
    expect(within(row).getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radio', { name: 'Overdue 3' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'In 30 days 0' })).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('are chosen by the arrows, and the one that is on is no tag, nor is there a "Clear"', async () => {
    view.width = 768;
    const user = userEvent.setup();
    render(<Four />);
    await tabTo(user, screen.getByRole('radio', { name: 'All 12' }));
    await arrowRight(user);
    await waitFor(() => expect(screen.getByText('show=overdue room=all')).toBeTruthy());
    expect(screen.getByRole('radio', { name: 'Overdue 3' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(tags()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('leave the form the room alone, in focus', async () => {
    view.width = 768;
    const user = userEvent.setup();
    render(<Four />);
    await openForm(user);
    expect(within(dialog()).getAllByRole('combobox')).toHaveLength(1);
    await focusIs(() => inForm('Room', 'combobox'));
  });

  it('go back to All, with the room, on "Clear", and focus is on "Filters"', async () => {
    view.width = 768;
    const user = userEvent.setup();
    render(<Four show="overdue" room="kitchen" />);
    const filters = button('Filters');
    expect(tags()).toEqual(['Kitchen']);
    await tabTo(user, button('Clear'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByText('show=all room=all')).toBeTruthy());
    expect(screen.getByRole('radio', { name: 'All 12' }).getAttribute('aria-checked')).toBe('true');
    expect(tags()).toEqual([]);
    await focusIs(() => filters);
  });
});

describe('the four, below 768', () => {
  it('are no row: the form has the select "What to show" first, in focus when it opens', async () => {
    const user = userEvent.setup();
    render(<Four />);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    await openForm(user);
    const [first, second] = within(dialog()).getAllByRole('combobox');
    expect(first).toBe(inForm('What to show', 'combobox'));
    expect(second).toBe(inForm('Room', 'combobox'));
    await focusIs(() => first!);
  });

  it('are written "Overdue · 3" in that select', async () => {
    const user = userEvent.setup();
    render(<Four />);
    await openForm(user);
    await focusIs(() => inForm('What to show', 'combobox'));
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    expect(screen.getAllByRole('option').map((one) => one.textContent)).toEqual([
      'All · 12',
      'Overdue · 3',
      'In 30 days · 0',
      'No spare · 2',
    ]);
  });

  it('are no tag while All is on, and so there is no "Clear"', () => {
    render(<Four />);
    expect(tags()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('put the one that is on first among the tags, with its label alone', () => {
    render(<Four show="overdue" room="kitchen" />);
    expect(tags()).toEqual(['Overdue', 'Kitchen']);
  });

  it('go back to All when that tag is taken off, and focus is on the tag that took its place', async () => {
    const user = userEvent.setup();
    render(<Four show="overdue" room="kitchen" />);
    await tabTo(user, tag('Overdue'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByText('show=all room=kitchen')).toBeTruthy());
    expect(tags()).toEqual(['Kitchen']);
    await focusIs(() => tag('Kitchen'));
  });

  it('leave focus on "Filters" when that tag was the only one', async () => {
    const user = userEvent.setup();
    render(<Four show="spare" />);
    const filters = button('Filters');
    await tabTo(user, tag('No spare'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByText('show=all room=all')).toBeTruthy());
    expect(tags()).toEqual([]);
    await focusIs(() => filters);
  });

  it('are chosen in the form, and are a tag once the form is shown', async () => {
    const user = userEvent.setup();
    render(<Four />);
    const filters = button('Filters');
    await openForm(user);
    await focusIs(() => inForm('What to show', 'combobox'));
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    await user.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(screen.getByText('show=overdue room=all')).toBeTruthy();
    await tabTo(user, inForm('Show', 'button'));
    await user.keyboard('{Enter}');
    await gone();
    expect(tags()).toEqual(['Overdue']);
    await focusIs(() => filters);
  });

  it('go back to All, with the room, on "Clear", and focus is on "Filters"', async () => {
    const user = userEvent.setup();
    render(<Four show="overdue" room="kitchen" />);
    const filters = button('Filters');
    await tabTo(user, button('Clear'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByText('show=all room=all')).toBeTruthy());
    expect(tags()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    await focusIs(() => filters);
  });
});

describe('a tag taken off by the keyboard', () => {
  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])('from the start, with %s, leaves focus on the one that took its place', async (_, key) => {
    const user = userEvent.setup();
    render(<Tagged />);
    await tabTo(user, tag('2026'));
    await user.keyboard(key);
    await waitFor(() => expect(tags()).toEqual(['Kitchen', 'Water filter']));
    await focusIs(() => tag('Kitchen'));
  });

  it('from the middle leaves focus on the one that took its place', async () => {
    const user = userEvent.setup();
    render(<Tagged />);
    await tabTo(user, tag('Kitchen'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(tags()).toEqual(['2026', 'Water filter']));
    await focusIs(() => tag('Water filter'));
  });

  it('from the end leaves focus on the last one left', async () => {
    const user = userEvent.setup();
    render(<Tagged />);
    await tabTo(user, tag('Water filter'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(tags()).toEqual(['2026', 'Kitchen']));
    await focusIs(() => tag('Kitchen'));
  });

  it('one after another goes on from where the last left focus', async () => {
    const user = userEvent.setup();
    render(<Tagged />);
    await tabTo(user, tag('Kitchen'));
    await user.keyboard('{Enter}');
    await focusIs(() => tag('Water filter'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(tags()).toEqual(['2026']));
    await focusIs(() => tag('2026'));
  });

  it('the only one leaves focus on "Filters", and no "Clear" is left', async () => {
    const user = userEvent.setup();
    render(<Tagged start={['2026']} />);
    const filters = button('Filters');
    await tabTo(user, tag('2026'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(tags()).toEqual([]));
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    await focusIs(() => filters);
  });
});

describe('"Clear"', () => {
  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])('pressed with %s takes every tag off, and focus is on "Filters"', async (_, key) => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    render(<Tagged onClear={onClear} />);
    const filters = button('Filters');
    await tabTo(user, button('Clear'));
    await user.keyboard(key);
    await waitFor(() => expect(tags()).toEqual([]));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    await focusIs(() => filters);
  });
});
