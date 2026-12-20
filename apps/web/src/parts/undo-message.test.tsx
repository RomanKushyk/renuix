// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Undoable, UndoMessage } from './undo-message';

const undo = vi.fn();
const replaced: Undoable = { kind: 'replaced', name: 'Cartridge', undo };
const deleted: Undoable = { kind: 'deleted', name: 'Bag', undo };

/** A host that holds the last change, as a screen does. */
function Host({ first }: { first: Undoable }) {
  const [message, setMessage] = useState<Undoable | undefined>(first);
  return (
    <>
      <button onClick={() => setMessage({ kind: 'deleted', name: 'Filter', undo: () => {} })}>
        next change
      </button>
      <UndoMessage message={message} onClose={() => setMessage(undefined)} />
    </>
  );
}

const bar = () => screen.getByRole('status').firstElementChild as HTMLElement;
const words = () => screen.getByRole('status').textContent;
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** Whether it has gone. jsdom plays no animation, so the end of one is told, by the name React listens
 *  for where there is no AnimationEvent. */
const left = () => {
  const shown = bar();
  if (!shown) return true;
  if (shown.dataset.state === 'open') return false;
  fireEvent(shown, new Event('webkitAnimationEnd', { bubbles: true }));
  return bar() === null;
};
const hide = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  fireEvent(document, new Event('visibilitychange'));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  undo.mockClear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the undo message after Replaced', () => {
  it('stays 5 seconds', () => {
    render(<Host first={replaced} />);
    expect(words()).toContain('Cartridge replaced');
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    wait(4999);
    expect(left()).toBe(false);
    wait(1);
    expect(left()).toBe(true);
    expect(undo).not.toHaveBeenCalled();
  });

  it.each([
    ['hovered', () => fireEvent.pointerEnter(bar()), () => fireEvent.pointerLeave(bar())],
    [
      'focused',
      () => act(() => screen.getByRole('button', { name: 'Undo' }).focus()),
      () => act(() => screen.getByRole('button', { name: 'next change' }).focus()),
    ],
    ['in a hidden tab', () => hide(true), () => hide(false)],
  ])('waits while it is %s, then for the time that was left', (_, hold, release) => {
    render(<Host first={replaced} />);
    wait(3000);
    hold();
    wait(60_000);
    expect(left()).toBe(false);
    release();
    wait(1999);
    expect(left()).toBe(false);
    wait(1);
    expect(left()).toBe(true);
  });
});

describe('the undo message after a delete', () => {
  it('has no time limit, and goes when it is closed', () => {
    render(<Host first={deleted} />);
    expect(words()).toContain('Bag deleted');
    wait(24 * 60 * 60 * 1000);
    expect(left()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(left()).toBe(true);
    expect(undo).not.toHaveBeenCalled();
  });

  it('gives its place to the next change', () => {
    render(<Host first={deleted} />);
    fireEvent.click(screen.getByRole('button', { name: 'next change' }));
    expect(words()).toContain('Filter deleted');
    expect(words()).not.toContain('Bag');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(undo).not.toHaveBeenCalled();
  });
});

describe.each([replaced, deleted])('undo of $kind', (message) => {
  it('is called once, however often it is pressed', () => {
    render(<Host first={message} />);
    const button = screen.getByRole('button', { name: 'Undo' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(left()).toBe(true);
  });
});

it('takes focus on Alt + T, and gives it back when it goes', () => {
  render(<Host first={deleted} />);
  const before = screen.getByRole('button', { name: 'next change' });
  before.focus();
  // On a Mac, Option + T types a sign of its own, so the key is known by its place.
  fireEvent.keyDown(document.body, { altKey: true, code: 'KeyT', key: '†' });
  expect(document.activeElement).toBe(bar());
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(left()).toBe(true);
  expect(document.activeElement).toBe(before);
});

it('puts a typed name after a colon in Ukrainian', () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
  render(<Host first={replaced} />);
  expect(words()).toContain('Замінено: Cartridge');
});
