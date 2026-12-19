// @vitest-environment jsdom
import { type Consumable, wear } from '@renuix/core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusLabel } from './status-label';
import { WearBar } from './wear-bar';

const START = '2026-01-01';
const after = (days: number) =>
  new Date(Date.parse(START) + days * 86_400_000).toISOString().slice(0, 10);

/** What core says of a part with this interval, replaced on START and read `used` days later. */
function worn(interval: number, used?: number) {
  const part: Consumable = {
    id: '0193e1a2-7b4c-7d8e-9f01-0000000000c1',
    kind: 'consumable',
    parentId: '0193e1a2-7b4c-7d8e-9f01-0000000000b1',
    name: 'Cartridge',
    interval: { value: interval, unit: 'days' },
  };
  return used === undefined ? wear(part, [], undefined, START) : wear(part, [], START, after(used));
}

const speak = (language: string) =>
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([language]);

/** The bar's pieces from the left: their colour, and the length that is set on them, in percent. */
function pieces() {
  return [...screen.getByRole('meter').children].map((piece) => {
    const { flexBasis } = (piece as HTMLElement).style;
    return {
      colour: piece.className.match(/bg-(ok-bar|due-soon|overdue)/)?.[1],
      length: flexBasis ? parseFloat(flexBasis) : undefined,
    };
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the bar and core agree', () => {
  it('no data: no bar, since an empty one reads as replaced today', () => {
    const { container } = render(<WearBar wear={worn(100)} />);
    expect(container.innerHTML).toBe('');
  });

  it.each([
    ['OK', 'ok', 'ok-bar', 0, 0],
    ['OK', 'ok', 'ok-bar', 58, 58],
    ['due soon', 'dueSoon', 'due-soon', 93, 93],
    ['due soon at 100%', 'dueSoon', 'due-soon', 100, 100],
  ])('%s: one piece, as long as the wear', (_, status, colour, used, length) => {
    const read = worn(100, used);
    expect(read.status).toBe(status);
    render(<WearBar wear={read} />);
    expect(pieces()).toEqual([{ colour, length: expect.closeTo(length, 3) }]);
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe(String(length));
  });

  it.each([
    ['its first day, when it prints 100%', 365, 366],
    ['340%', 365, 1241],
    ['1,235%', 100, 1235],
  ])('overdue, %s: full, and split at the due day', (_, interval, used) => {
    const read = worn(interval, used);
    expect(read.status).toBe('overdue');
    render(<WearBar wear={read} />);
    const [before, late, ...more] = pieces();
    expect(more).toEqual([]);
    expect(before!.colour).toBe('overdue');
    expect(before!.length).toBeCloseTo((interval / used) * 100, 3);
    // The rest of the bar, whatever is left of it.
    expect(late).toEqual({ colour: 'overdue', length: undefined });
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('100');
  });
});

it('an overdue part that is replaced keeps its piece, so the bar moves to the new value', () => {
  const { rerender } = render(<WearBar wear={worn(365, 1241)} />);
  const piece = screen.getByRole('meter').firstChild;
  rerender(<WearBar wear={worn(365, 0)} />);
  expect(screen.getByRole('meter').firstChild).toBe(piece);
  expect(pieces()).toEqual([{ colour: 'ok-bar', length: 0 }]);
});

describe('the status and core agree', () => {
  it.each([
    ['no data', undefined, 'No data', 'circle-dashed', 'text-muted'],
    ['OK', 79, 'OK', 'circle-check', 'text-muted'],
    ['due soon', 80, 'Due soon', 'clock', 'text-due-soon'],
    ['due soon at 100%', 100, 'Due soon', 'clock', 'text-due-soon'],
    ['overdue', 101, 'Overdue', 'triangle-alert', 'text-overdue'],
    ['overdue at 1,235%', 1235, 'Overdue', 'triangle-alert', 'text-overdue'],
  ])('%s', (_, used, words, icon, colour) => {
    speak('en');
    const { container } = render(<StatusLabel wear={worn(100, used)} />);
    const label = container.firstElementChild!;
    expect(label.textContent).toBe(words);
    expect(label.classList.contains(colour)).toBe(true);
    expect(label.querySelector(`.lucide-${icon}`)).toBeTruthy();
  });

  it('in an item it says how late an overdue part is', () => {
    speak('uk');
    const { container, rerender } = render(<StatusLabel wear={worn(100, 102)} days />);
    expect(container.textContent).toBe('Прострочено на 2 дні');
    rerender(<StatusLabel wear={worn(100, 90)} days />);
    expect(container.textContent).toBe('Скоро');
  });
});

describe('the bar for a screen reader', () => {
  const said = (interval: number, used: number) => {
    render(<WearBar wear={worn(interval, used)} />);
    const meter = screen.getByRole('meter');
    expect([meter.getAttribute('aria-valuemin'), meter.getAttribute('aria-valuemax')]).toEqual([
      '0',
      '100',
    ]);
    return [meter.getAttribute('aria-label'), meter.getAttribute('aria-valuetext')];
  };

  it('is named, and says the percentage and the due date', () => {
    speak('uk');
    expect(said(100, 72)).toEqual(['Знос', '72% зношено, до 11.04.2026']);
    cleanup();
    speak('en');
    expect(said(100, 72)).toEqual(['Wear', '72% worn, due 11.04.2026']);
  });

  it.each([
    [1, '1 день', '1 day'],
    [2, '2 дні', '2 days'],
    [5, '5 днів', '5 days'],
    [11, '11 днів', '11 days'],
    [21, '21 день', '21 days'],
    [876, '876 днів', '876 days'],
  ])('says %i days overdue in both languages', (days, uk, en) => {
    speak('uk');
    expect(said(1000, 1000 + days)[1]).toMatch(
      new RegExp(`^1\\d\\d% зношено, прострочено на ${uk}$`),
    );
    cleanup();
    speak('en');
    expect(said(1000, 1000 + days)[1]).toMatch(new RegExp(`^1\\d\\d% worn, overdue by ${en}$`));
  });
});
