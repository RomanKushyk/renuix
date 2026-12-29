// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Path } from './path';

const NAMES = ['Bedroom', 'Closet', 'Shelf', 'Purifier', 'Cassette'];
const levels = (count: number) =>
  NAMES.slice(0, count).map((name) => ({ name, href: `#${name.toLowerCase()}` }));
const links = () => screen.queryAllByRole('link').map((link) => link.textContent);

/** jsdom measures nothing: the room there is, then the width of the whole path and of the short one. */
const widths = (room: number, whole: number, short: number) =>
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const sized = this.matches('nav') ? room : this.previousElementSibling ? short : whole;
    return { width: sized } as DOMRect;
  });

beforeEach(() => {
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a path in an item', () => {
  it('that fits is every level, each a link', () => {
    widths(300, 300, 200);
    render(<Path levels={levels(3)} />);
    expect(screen.getByRole('navigation', { name: 'Path' })).toBeTruthy();
    expect(links()).toEqual(['Bedroom', 'Closet', 'Shelf']);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('that does not is the parent, and a button that opens every level in place', () => {
    widths(300, 301, 200);
    render(<Path levels={levels(5)} />);
    const all = screen.getByRole('button', { name: 'All 5 levels' });
    expect(links()).toEqual(['Cassette']);
    expect(all.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(all);
    expect(all.getAttribute('aria-expanded')).toBe('true');
    expect(links()).toEqual(['Cassette', ...NAMES]);
    fireEvent.click(all);
    expect(links()).toEqual(['Cassette']);
  });

  it('opens its levels where it is told to, when the line it stands on is pinned', () => {
    widths(300, 301, 200);
    const under = document.body.appendChild(document.createElement('div'));
    render(<Path levels={levels(5)} under={under} />);
    const all = screen.getByRole('button', { name: 'All 5 levels' });
    fireEvent.click(all);
    expect([...under.querySelectorAll('a')].map((link) => link.textContent)).toEqual(NAMES);
    expect(under.querySelector('ol')!.id).toBe(all.getAttribute('aria-controls'));
    under.remove();
  });

  it('of two levels is shortened only when that takes one line', () => {
    widths(300, 400, 200);
    const { unmount } = render(<Path levels={levels(2)} />);
    expect(links()).toEqual(['Closet']);
    unmount();
    widths(300, 400, 301);
    render(<Path levels={levels(2)} />);
    expect(links()).toEqual(['Bedroom', 'Closet']);
  });

  it('of one level is never shortened', () => {
    widths(300, 400, 200);
    render(<Path levels={levels(1)} />);
    expect(links()).toEqual(['Bedroom']);
  });
});
