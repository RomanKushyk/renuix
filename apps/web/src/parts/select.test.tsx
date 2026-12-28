// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Select } from './select';
import { Sheet } from './sheet';

const ROOMS = [
  { value: 'all', label: 'All rooms' },
  { value: 'kitchen', label: 'Kitchen' },
  { value: 'bedroom', label: 'Bedroom' },
];

function Host({ start = 'all', onChange }: { start?: string; onChange?: (value: string) => void }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <Select
        label="Room"
        value={value}
        options={ROOMS}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
      <button>after</button>
    </>
  );
}

const combobox = () => screen.getByRole('combobox', { name: 'Room' });
const option = (name: string) => screen.getByRole('option', { name });
const optionNames = () => screen.getAllByRole('option').map((one) => one.textContent);
const opened = () => screen.findByRole('listbox');
/** Tab until the part is the one with focus, as a person would: the keys alone. */
const tabTo = async (user: ReturnType<typeof userEvent.setup>, target: HTMLElement) => {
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
  // Radix Select asks the pointer questions jsdom has no answer for, and scrolls the chosen row in.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
  // Sheet asks about 768 and 1200: neither is met.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a select, closed', () => {
  it('is a combobox named by its label, showing the chosen option', () => {
    render(<Host start="kitchen" />);
    expect(combobox().textContent).toContain('Kitchen');
    expect(combobox().textContent).not.toContain('All rooms');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('is a stop for Tab', async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.tab();
    expect(document.activeElement).toBe(combobox());
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'after' }));
  });
});

describe('a select, opened by the keyboard', () => {
  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
    ['the down arrow', '{ArrowDown}'],
    ['the up arrow', '{ArrowUp}'],
  ])('with %s, shows a listbox of options named by their labels', async (_, key) => {
    const user = userEvent.setup();
    render(<Host />);
    await user.tab();
    await user.keyboard(key);
    const list = await opened();
    expect(within(list).getAllByRole('option')).toHaveLength(3);
    expect(optionNames()).toEqual(['All rooms', 'Kitchen', 'Bedroom']);
  });

  it('marks the chosen option, and puts focus on it', async () => {
    const user = userEvent.setup();
    render(<Host start="kitchen" />);
    await user.tab();
    await user.keyboard('{Enter}');
    await opened();
    expect(option('Kitchen').getAttribute('aria-selected')).toBe('true');
    expect(option('Bedroom').getAttribute('aria-selected')).toBe('false');
    await waitFor(() => expect(document.activeElement).toBe(option('Kitchen')));
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])(
    'moves with an arrow, and %s chooses: the list closes and focus is back on the button',
    async (_, choose) => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(<Host onChange={onChange} />);
      await user.tab();
      await user.keyboard('{Enter}');
      await opened();
      await waitFor(() => expect(document.activeElement).toBe(option('All rooms')));
      await user.keyboard('{ArrowDown}');
      await waitFor(() => expect(document.activeElement).toBe(option('Kitchen')));
      expect(onChange).not.toHaveBeenCalled();
      await user.keyboard(choose);
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('kitchen');
      expect(combobox().textContent).toContain('Kitchen');
      await waitFor(() => expect(document.activeElement).toBe(combobox()));
    },
  );

  it('closes on Escape with nothing chosen, and focus is back on the button', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Host onChange={onChange} />);
    await user.tab();
    await user.keyboard('{Enter}');
    await opened();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
    expect(combobox().textContent).toContain('All rooms');
    await waitFor(() => expect(document.activeElement).toBe(combobox()));
  });

  it('can be opened again after a choice', async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.tab();
    await user.keyboard('{Enter}');
    await opened();
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(combobox()));
    await user.keyboard('{Enter}');
    await opened();
    expect(option('Bedroom').getAttribute('aria-selected')).toBe('true');
  });
});

describe('a select in a form over the page', () => {
  function Form({ onClose }: { onClose: () => void }) {
    return (
      <Sheet holds="form" open title="Filters" onClose={onClose}>
        <Host />
      </Sheet>
    );
  }

  it('closes its list on Escape and leaves the form, which a second Escape closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    const dialog = await screen.findByRole('dialog', { name: 'Filters' });
    await tabTo(user, within(dialog).getByRole('combobox', { name: 'Room' }));
    await user.keyboard('{Enter}');
    await opened();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(combobox()));
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('chooses in the form, which stays open with the choice made and focus on the button', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    const dialog = await screen.findByRole('dialog', { name: 'Filters' });
    await tabTo(user, within(dialog).getByRole('combobox', { name: 'Room' }));
    await user.keyboard('{Enter}');
    await opened();
    await user.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(combobox().textContent).toContain('Kitchen');
    await waitFor(() => expect(document.activeElement).toBe(combobox()));
  });

  // jsdom has no CSS, so the sheet's surface looks shut to a press here.
  const presser = () => userEvent.setup({ pointerEventsCheck: 0 });
  describe.each([
    ['a mouse', '[MouseLeft]'],
    ['a finger', '[TouchA]'],
  ])('pressed with %s', (_, keys) => {
    const page = (onClose: () => void, onSave: () => void) => (
      <Sheet holds="form" open title="Filters" onClose={onClose}>
        <Host />
        <button onClick={onSave}>save</button>
      </Sheet>
    );

    it('beside its open list closes the list alone, and the next press is a press again', async () => {
      const user = presser();
      const onClose = vi.fn();
      const onSave = vi.fn();
      render(page(onClose, onSave));
      const save = screen.getByRole('button', { name: 'save' });
      await user.pointer({ keys, target: combobox() });
      await opened();
      await user.pointer({ keys, target: save });
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
      expect(onSave).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      await user.pointer({ keys, target: save });
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    it('again closes its list, and once more opens it', async () => {
      const user = presser();
      render(page(vi.fn(), vi.fn()));
      const field = combobox();
      await user.pointer({ keys, target: field });
      await opened();
      await user.pointer({ keys, target: field });
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
      await user.pointer({ keys, target: field });
      await opened();
    });

    it('beside its list, and then a key: the key still works', async () => {
      const user = presser();
      const onSave = vi.fn();
      render(page(vi.fn(), onSave));
      await user.pointer({ keys, target: combobox() });
      await opened();
      // A press that ends in no click, as when a finger scrolls.
      await user.pointer({ keys: `${keys.slice(0, -1)}>]`, target: document.body });
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
      await tabTo(user, screen.getByRole('button', { name: 'save' }));
      await user.keyboard('{Enter}');
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });
});
