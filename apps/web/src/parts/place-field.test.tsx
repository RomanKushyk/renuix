// @vitest-environment jsdom
import { type HomeState, type Op, apply, emptyHome, send, startClock } from '@renuix/core';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Place, PlaceField, type Places, placesOf } from './place-field';
import { Sheet } from './sheet';

const HOME = '00000000-0000-4000-8000-000000000001';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [KITCHEN, SINK, SHELF, HALLWAY, CLOSET, FILTER] = [10, 11, 12, 13, 14, 15].map(id) as [
  string,
  string,
  string,
  string,
  string,
  string,
];

/** The home built by core's own ops, as a device would build it. */
let clock = startClock('00000000000000FF');
const state = [
  { id: KITCHEN, kind: 'room', parentId: HOME, name: 'Kitchen' },
  { id: SINK, kind: 'place', parentId: KITCHEN, name: 'Sink cupboard' },
  { id: SHELF, kind: 'place', parentId: SINK, name: 'Shelf' },
  { id: HALLWAY, kind: 'room', parentId: HOME, name: 'Hallway' },
  { id: CLOSET, kind: 'place', parentId: HALLWAY, name: 'Closet' },
  {
    id: FILTER,
    kind: 'consumable',
    parentId: SINK,
    name: 'Filter',
    interval: { value: 30, unit: 'days' },
  },
].reduce<HomeState>((so, node, i) => {
  const sent = send(clock, Date.parse('2026-12-23T10:00:00.000Z') + i);
  clock = sent.clock;
  const result = apply(so, { id: id(100 + i), stamp: sent.stamp, op: 'node.create', node } as Op);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}, emptyHome(HOME));

describe('the places a thing can be put in', () => {
  const place = (at: string, name: string, way: string[]) => ({ id: at, name, way });

  it('are every room and place in the home’s order, each with the names of the levels above it', () => {
    expect(placesOf(state, { kind: 'consumable' })).toEqual([
      place(KITCHEN, 'Kitchen', []),
      place(SINK, 'Sink cupboard', ['Kitchen']),
      place(SHELF, 'Shelf', ['Kitchen', 'Sink cupboard']),
      place(HALLWAY, 'Hallway', []),
      place(CLOSET, 'Closet', ['Hallway']),
    ]);
  });

  it('never include the thing itself or what is inside it, nor an item', () => {
    expect(placesOf(state, { kind: 'place', id: SINK })).toEqual([
      place(KITCHEN, 'Kitchen', []),
      place(HALLWAY, 'Hallway', []),
      place(CLOSET, 'Closet', ['Hallway']),
    ]);
  });

  it('are none for a room, which stands in the home alone', () => {
    expect(placesOf(state, { kind: 'room' })).toEqual([]);
  });
});

const PLACES: Place[] = [
  { id: 'kitchen', name: 'Kitchen', way: [] },
  { id: 'sink', name: 'Sink cupboard', way: ['Kitchen'] },
  { id: 'shelf', name: 'Shelf', way: ['Kitchen', 'Sink cupboard'] },
  { id: 'hallway', name: 'Hallway', way: [] },
  { id: 'closet', name: 'Closet', way: ['Hallway'] },
];
const NAMES = PLACES.map(({ name }) => name);
const placeNamed = (name: string | undefined) => PLACES.find((one) => one.name === name)!;
const wholeWay = ({ way, name }: Place) => [...way, name].join(' › ');

function Host({
  start = '',
  places = PLACES,
  error,
  onChange,
}: {
  start?: string;
  places?: Places;
  error?: string;
  onChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(start);
  return (
    <>
      <PlaceField
        label="Where"
        value={value}
        places={places}
        error={error}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
      <button>after</button>
    </>
  );
}

const closed = () => screen.getByRole('button', { name: /^Where/ });
const combobox = () => screen.getByRole('combobox', { name: 'Where' });
const rows = () => screen.queryAllByRole('option');
/** The names of the rows that are there, in their order. A row holds its name first, its way after. */
const shown = () => rows().map((row) => NAMES.find((name) => row.textContent?.startsWith(name)));
/** The row the keys are on. */
const activeName = () => {
  const row = document.getElementById(combobox().getAttribute('aria-activedescendant') ?? '');
  return NAMES.find((name) => row?.textContent?.startsWith(name));
};
/** Whether the field gave a value other than `was`: saying the old one again chooses nothing. */
const choseAnother = (onChange: Mock<(value: string) => void>, was: string) =>
  onChange.mock.calls.some(([value]) => value !== was);
const press = () => userEvent.setup({ pointerEventsCheck: 0 });
const opened = async (user: ReturnType<typeof press>) => {
  await user.click(closed());
  await waitFor(() => expect(document.activeElement).toBe(combobox()));
};
/** Tab until the part is the one with focus, as a person would: the keys alone. */
const tabTo = async (user: ReturnType<typeof press>, target: HTMLElement) => {
  for (let tabs = 0; tabs < 8 && document.activeElement !== target; tabs++) await user.tab();
  expect(document.activeElement).toBe(target);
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
  // Sheet asks about 768 and 1200: neither is met.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a place field, closed', () => {
  it('is a button named by its label and its value, showing the whole way and then the name', () => {
    render(<Host start="shelf" />);
    expect(closed().textContent).toBe('Kitchen › Sink cupboard › Shelf');
    expect(screen.getByRole('button', { name: /^Where.*Shelf$/ })).toBe(closed());
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('shows a room as its name alone', () => {
    render(<Host start="hallway" />);
    expect(closed().textContent).toBe('Hallway');
  });

  it('is a stop for Tab, and keeps what it shows when nothing is chosen', async () => {
    const user = press();
    render(<Host start="sink" />);
    await user.tab();
    expect(document.activeElement).toBe(closed());
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'after' }));
    expect(closed().textContent).toBe('Kitchen › Sink cupboard');
  });

  it('is described by what to do, when something is wrong', () => {
    render(<Host error="Choose where it is." />);
    expect(screen.getByRole('button', { name: /^Where/, description: 'Choose where it is.' })).toBe(
      closed(),
    );
  });
});

describe('a place field, opened', () => {
  it.each([
    ['a press', async (user: ReturnType<typeof press>) => user.click(closed())],
    [
      'Enter',
      async (user: ReturnType<typeof press>) => {
        await user.tab();
        await user.keyboard('{Enter}');
      },
    ],
  ])(
    'by %s becomes a combobox named by the label, with the list open and focus in it',
    async (_, by) => {
      const user = press();
      render(<Host />);
      await by(user);
      await waitFor(() => expect(document.activeElement).toBe(combobox()));
      expect(screen.getByRole('listbox')).toBeTruthy();
      expect(shown()).toEqual(NAMES);
    },
  );

  it('has a row for each place, with its name and under it its way from the room', async () => {
    const user = press();
    render(<Host />);
    await opened(user);
    const row = (name: string) => rows().find((one) => one.textContent?.startsWith(name))!;
    expect(row('Shelf').textContent).toContain('Kitchen › Sink cupboard');
    expect(row('Sink cupboard').textContent).toContain('Kitchen');
    expect(row('Kitchen').textContent).toBe('Kitchen');
  });

  it('marks the place it has now as selected', async () => {
    const user = press();
    render(<Host start="sink" />);
    await opened(user);
    const row = (name: string) => rows().find((one) => one.textContent?.startsWith(name))!;
    expect(row('Sink cupboard').getAttribute('aria-selected')).toBe('true');
    expect(row('Kitchen').getAttribute('aria-selected')).toBe('false');
    expect(row('Shelf').getAttribute('aria-selected')).toBe('false');
  });

  // The name is what is searched. A place's way holds the names above it, and that would
  // bring a whole room back for its name.
  it.each([
    ['sink', ['Sink cupboard']],
    ['SINK', ['Sink cupboard']],
    ['kitchen', ['Kitchen']],
    ['o', ['Sink cupboard', 'Closet']],
  ])('typed %j, keeps the rows whose name has it, in any case', async (typed, names) => {
    const user = press();
    render(<Host />);
    await opened(user);
    await user.keyboard(typed);
    expect(shown()).toEqual(names);
  });

  it('says so in the list when no row is left', async () => {
    const user = press();
    render(<Host />);
    await opened(user);
    await user.keyboard('zzz');
    expect(rows()).toEqual([]);
    expect(screen.getByText('No such place.')).toBeTruthy();
    // Back to a name that is there, and the words go.
    await user.clear(combobox());
    await user.keyboard('shelf');
    expect(shown()).toEqual(['Shelf']);
    expect(screen.queryByText('No such place.')).toBeNull();
  });

  it('says so in Ukrainian', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    const user = press();
    render(<Host />);
    await user.click(screen.getByRole('button', { name: /^Where/ }));
    await user.keyboard('zzz');
    expect(screen.getByText('Такого місця немає.')).toBeTruthy();
  });
});

describe('a place field, by the keyboard', () => {
  it('moves with the arrows, and Enter chooses: the list closes and focus is on the button', async () => {
    const user = press();
    const onChange = vi.fn();
    render(<Host onChange={onChange} />);
    await opened(user);

    await user.keyboard('{ArrowDown}');
    const first = activeName();
    expect(first).toBeDefined();
    await user.keyboard('{ArrowDown}');
    const second = NAMES[NAMES.indexOf(first!) + 1]!;
    expect(activeName()).toBe(second);
    await user.keyboard('{ArrowUp}');
    expect(activeName()).toBe(first);
    await user.keyboard('{ArrowDown}');
    expect(onChange).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(placeNamed(second).id);
    expect(closed().textContent).toBe(wholeWay(placeNamed(second)));
    await waitFor(() => expect(document.activeElement).toBe(closed()));
  });

  it('chooses the row a typed text left, with Enter', async () => {
    const user = press();
    const onChange = vi.fn();
    render(<Host onChange={onChange} />);
    await opened(user);
    await user.keyboard('close{ArrowDown}{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(closed()));
    expect(onChange).toHaveBeenCalledWith('closet');
    expect(closed().textContent).toBe('Hallway › Closet');
  });

  it('closes on Escape and keeps the old place, with focus back on the button', async () => {
    const user = press();
    const onChange = vi.fn();
    render(<Host start="sink" onChange={onChange} />);
    await opened(user);
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(choseAnother(onChange, 'sink')).toBe(false);
    expect(closed().textContent).toBe('Kitchen › Sink cupboard');
    await waitFor(() => expect(document.activeElement).toBe(closed()));
  });

  it('can be opened again after a choice', async () => {
    const user = press();
    render(<Host />);
    await opened(user);
    await user.keyboard('shelf{ArrowDown}{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(closed()));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(combobox()));
    const selected = rows().find((row) => row.getAttribute('aria-selected') === 'true');
    expect(selected?.textContent).toContain('Shelf');
  });

  it('has no stop for Tab in its rows, which a browser makes of whatever scrolls', async () => {
    const user = press();
    render(<Host />);
    await opened(user);
    expect(screen.getByRole('listbox').getAttribute('tabindex')).toBe('-1');
  });

  it('is left by Tab, which chooses nothing though a row is marked', async () => {
    const user = press();
    const onChange = vi.fn();
    render(<Host start="sink" onChange={onChange} />);
    await opened(user);
    await user.keyboard('{ArrowDown}');
    await user.tab();
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(choseAnother(onChange, 'sink')).toBe(false);
    expect(closed().textContent).toBe('Kitchen › Sink cupboard');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'after' }));
  });
});

describe('a place field while the places are not there', () => {
  it('has no row and no words about what is not found while they load', async () => {
    const user = press();
    render(<Host places="loading" />);
    await opened(user);
    expect(rows()).toEqual([]);
    expect(screen.queryByText('No such place.')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says in the list that they did not arrive, and Try again is one Tab away', async () => {
    const user = press();
    const onAgain = vi.fn();
    render(<Host places={{ error: 'api.unavailable', onAgain }} />);
    await opened(user);
    expect(screen.getByRole('alert').textContent).toContain('Not loaded.');
    expect(rows()).toEqual([]);

    await user.tab();
    const again = screen.getByRole('button', { name: 'Try again' });
    expect(document.activeElement).toBe(again);
    await user.keyboard('{Enter}');
    expect(onAgain).toHaveBeenCalledTimes(1);
    // Asked again, the list is still open for what comes.
    expect(combobox()).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Not loaded.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('is told in Ukrainian', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    const user = press();
    render(<Host places={{ error: 'api.unavailable', onAgain: () => {} }} />);
    await user.click(screen.getByRole('button', { name: /^Where/ }));
    expect(screen.getByRole('alert').textContent).toContain('Не завантажено.');
    expect(screen.getByRole('button', { name: 'Спробувати ще раз' })).toBeTruthy();
  });
});

describe('a place field in a form over the page', () => {
  function Form({ onClose }: { onClose: () => void }) {
    return (
      <Sheet holds="form" open title="Add an item" onClose={onClose}>
        <Host />
      </Sheet>
    );
  }

  it('closes its list on Escape and leaves the form, which a second Escape closes', async () => {
    const user = press();
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    const dialog = await screen.findByRole('dialog', { name: 'Add an item' });
    await tabTo(user, within(dialog).getByRole('button', { name: /^Where/ }));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(combobox()));

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Add an item' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(closed()));

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape after a press on the words, which are no row', async () => {
    const user = press();
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    await opened(user);
    await user.keyboard('zzz');
    await user.click(screen.getByText('No such place.'));
    expect(document.activeElement).toBe(combobox());

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('chooses in the form, which stays open with the choice made', async () => {
    const user = press();
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    const dialog = await screen.findByRole('dialog', { name: 'Add an item' });
    await tabTo(user, within(dialog).getByRole('button', { name: /^Where/ }));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(combobox()));
    await user.keyboard('hall{ArrowDown}{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(closed()));
    expect(onClose).not.toHaveBeenCalled();
    expect(closed().textContent).toBe('Hallway');
  });

  it('shows Try again inside the form, and the form stays while the list is asked again', async () => {
    const user = press();
    const onClose = vi.fn();
    const onAgain = vi.fn();
    render(
      <Sheet holds="form" open title="Add an item" onClose={onClose}>
        <Host places={{ error: 'api.unavailable', onAgain }} />
      </Sheet>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Add an item' });
    await tabTo(user, within(dialog).getByRole('button', { name: /^Where/ }));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(combobox()));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Try again' }));
    await user.keyboard('{Enter}');
    expect(onAgain).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Not loaded.');
  });
});
