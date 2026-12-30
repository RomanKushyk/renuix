// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Message, type Showable, type Undoable, UndoMessage, follows } from './undo-message';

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
  // R-NFR-7: a screen reader says the message whole, its button included.
  it('has its words end before its button begins, for who hears it', () => {
    render(<Host first={replaced} />);
    expect(words()).toMatch(/^Cartridge replaced\.\sUndo$/);
  });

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

// What the forms add: a change shown after it was made, and the text of a form offered back.
const show = vi.fn();
const added: Showable = { kind: 'added', name: 'Pitcher', show };
const moved: Showable = { kind: 'moved', name: 'Pitcher', show };
const unsaved: Undoable = { kind: 'unsaved', name: 'Pitcher', undo };

beforeEach(() => show.mockClear());

/** A host for a message of any kind, which takes the next one as `follows` says. */
function Stage({ first, then }: { first: Message; then?: Message }) {
  const [message, setMessage] = useState<Message | undefined>(first);
  return (
    <>
      {then && <button onClick={() => setMessage((was) => follows(was, then))}>next change</button>}
      <UndoMessage message={message} onClose={() => setMessage(undefined)} />
    </>
  );
}

describe.each([
  ['added', added, 'Pitcher added', 'Додано: Pitcher'],
  ['moved', moved, 'Pitcher moved', 'Переміщено: Pitcher'],
])('the message after something is %s', (_, message, english, ukrainian) => {
  it('says what happened and offers Show, with no sign and no Close button', () => {
    render(<Stage first={message} />);
    expect(words()).toContain(english);
    expect(screen.getByRole('button', { name: 'Show' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(bar().querySelector('svg')).toBeNull();
  });

  it('puts a typed name after a colon in Ukrainian', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    render(<Stage first={message} />);
    expect(words()).toContain(ukrainian);
    expect(screen.getByRole('button', { name: 'Показати' })).toBeTruthy();
  });

  it('shows once and goes, however often Show is pressed', () => {
    render(<Stage first={message} />);
    const button = screen.getByRole('button', { name: 'Show' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(show).toHaveBeenCalledTimes(1);
    expect(left()).toBe(true);
  });

  it('stays 5 seconds, and goes without showing anything', () => {
    render(<Stage first={message} />);
    wait(4999);
    expect(left()).toBe(false);
    wait(1);
    expect(left()).toBe(true);
    expect(show).not.toHaveBeenCalled();
  });

  it.each([
    ['hovered', () => fireEvent.pointerEnter(bar()), () => fireEvent.pointerLeave(bar())],
    [
      'focused',
      () => act(() => screen.getByRole('button', { name: 'Show' }).focus()),
      () => act(() => screen.getByRole('button', { name: 'next change' }).focus()),
    ],
    ['in a hidden tab', () => hide(true), () => hide(false)],
  ])('waits while it is %s, then for the time that was left', (_, hold, release) => {
    render(<Stage first={message} then={deleted} />);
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

describe('the message after a form is closed with text in it', () => {
  it('says it was not saved, and offers Undo and a Close button', () => {
    render(<Stage first={unsaved} />);
    expect(words()).toContain('Pitcher not saved');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show' })).toBeNull();
  });

  it('has no time limit, and goes when it is closed', () => {
    render(<Stage first={unsaved} />);
    wait(24 * 60 * 60 * 1000);
    expect(left()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(left()).toBe(true);
    expect(undo).not.toHaveBeenCalled();
  });

  it('is undone once, however often Undo is pressed', () => {
    render(<Stage first={unsaved} />);
    const button = screen.getByRole('button', { name: 'Undo' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(left()).toBe(true);
  });

  it('puts a typed name after a colon in Ukrainian', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    render(<Stage first={unsaved} />);
    expect(words()).toContain('Не збережено: Pitcher');
    expect(screen.getByRole('button', { name: 'Повернути' })).toBeTruthy();
  });
});

describe('which message stands', () => {
  const lateUnsaved: Undoable = { kind: 'unsaved', name: 'Filter', undo: () => {} };
  const lateDeleted: Undoable = { kind: 'deleted', name: 'Filter', undo: () => {} };

  // A change takes the place of the one before it, a delete's too. Closing a form is no change.
  it.each<[string, Message | undefined, Message, 'was' | 'next']>([
    ['nothing stands', undefined, unsaved, 'next'],
    ['a replacement stands', replaced, unsaved, 'next'],
    ['text not saved stands', unsaved, lateUnsaved, 'next'],
    ['something added stands', added, unsaved, 'next'],
    ['a delete stands and another comes', deleted, lateDeleted, 'next'],
    ['a delete stands and a replacement comes', deleted, replaced, 'next'],
    ['a delete stands and something is added', deleted, added, 'next'],
    ['a delete stands and something is moved', deleted, moved, 'next'],
    ['a delete stands and a form is closed with text', deleted, unsaved, 'was'],
  ])('when %s', (_, was, next, stands) => {
    expect(follows(was, next)).toBe(stands === 'was' ? was : next);
  });

  it('keeps a delete on the screen, with its Undo, when a form is closed with text', () => {
    render(<Stage first={deleted} then={unsaved} />);
    fireEvent.click(screen.getByRole('button', { name: 'next change' }));
    expect(words()).toContain('Bag deleted');
    expect(words()).not.toContain('not saved');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('shows text not saved when nothing is to be undone', () => {
    render(<Stage first={replaced} then={unsaved} />);
    fireEvent.click(screen.getByRole('button', { name: 'next change' }));
    expect(words()).toContain('Pitcher not saved');
    expect(words()).not.toContain('Cartridge');
  });
});
