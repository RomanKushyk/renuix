// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChangeError, Empty, Loading, NotLoaded, Offline, Waiting } from './states';

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a connection that is gone', () => {
  it('is said once for the app, as a status', () => {
    const { rerender } = render(<Offline offline={false} />);
    expect(screen.getByRole('status').textContent).toBe('');
    rerender(<Offline offline />);
    expect(screen.getByRole('status').textContent).toBe(
      "No connection. We'll send your changes as soon as it's back.",
    );
  });

  it('leaves a change waiting on its item', () => {
    render(<Waiting />);
    expect(screen.getByRole('status').textContent).toBe('Waiting for a connection');
  });
});

describe('a change that was not saved', () => {
  it.each([
    ['op.stampAhead', 'The replacement was undone. This device', 'Try again'],
    [
      'op.parentNotFound',
      "The replacement was undone. The server couldn't",
      'Choose another place',
    ],
    ['api.unavailable', "Not saved. The server isn't responding.", 'Try again'],
    ['auth.sessionExpired', 'Not saved. Your session has ended. Sign in again.', 'Sign in'],
    ['op.fromNewerServer', 'The replacement was undone. Something went wrong', 'Try again'],
    ['toString', 'The replacement was undone. Something went wrong', 'Try again'],
  ])('%s says what was undone, why, and what to do', (error, words, step) => {
    const onStep = vi.fn();
    render(<ChangeError change="replaced" error={error} onStep={onStep} />);
    expect(screen.getByRole('alert').textContent).toContain(words);
    fireEvent.click(screen.getByRole('button', { name: step }));
    expect(onStep).toHaveBeenCalledTimes(1);
  });
});

describe('a read that failed', () => {
  it.each([
    ['api.unavailable', false, "Not loaded. The server isn't responding.", 'Try again'],
    ['api.unavailable', true, "Not updated. The server isn't responding.", 'Try again'],
    ['auth.sessionExpired', false, 'Not loaded. Your session has ended. Sign in again.', 'Sign in'],
    ['auth.sessionExpired', true, 'Not updated. Your session has ended. Sign in again.', 'Sign in'],
    ['api.notAMember', false, 'You no longer have access to this home.', 'Refresh'],
  ])('%s, with older data %s, says what is wrong and what to do', (error, older, words, step) => {
    const onStep = vi.fn();
    render(<NotLoaded error={error} older={older} onStep={onStep} />);
    expect(screen.getByRole('alert').textContent).toBe(words + step);
    fireEvent.click(screen.getByRole('button', { name: step }));
    expect(onStep).toHaveBeenCalledTimes(1);
  });
});

describe('a first visit', () => {
  it('shows nothing for a second, then says it is loading', () => {
    vi.useFakeTimers();
    const { container } = render(<Loading />);
    const shapes = () => container.querySelector('[aria-busy="true"]')!.childElementCount;
    act(() => vi.advanceTimersByTime(999));
    expect([screen.getByRole('status').textContent, shapes()]).toEqual(['', 0]);
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole('status').textContent).toBe('Loading');
    expect(shapes()).toBeGreaterThan(0);
    // A live region inside a busy one may be held back (WAI-ARIA 1.2, aria-busy).
    expect(screen.getByRole('status').closest('[aria-busy]')).toBeNull();
  });
});

it('an empty list is a heading, a sentence and what to do', () => {
  render(
    <Empty title="Nothing is overdue" text="Next one in May">
      <button>Show all</button>
    </Empty>,
  );
  expect(screen.getByRole('heading', { name: 'Nothing is overdue' })).toBeTruthy();
  expect(screen.getByText('Next one in May')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Show all' })).toBeTruthy();
});
