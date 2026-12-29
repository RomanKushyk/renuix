// @vitest-environment jsdom
import { type Consumable, type Replacement, wear } from '@renuix/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HistoryRow } from './history-row';
import { ItemRow } from './item-row';

const PART: Consumable = {
  id: '0193e1a2-7b4c-7d8e-9f01-0000000000c1',
  kind: 'consumable',
  parentId: '0193e1a2-7b4c-7d8e-9f01-0000000000b1',
  name: 'Battery',
  interval: { value: 365, unit: 'days' },
};
const row = (since?: string, open = false) => (
  <ul>
    <ItemRow
      name="Battery"
      path={['Hallway', 'Detector']}
      href="#battery"
      open={open}
      wear={wear(PART, [], since, '2026-12-19')}
    />
  </ul>
);
const LATE = '2023-07-27';

beforeEach(() => {
  // jsdom lays nothing out, so it has no observer; Radix's positioning asks for one.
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

describe('an item row', () => {
  const enter = (pointerType: string) =>
    fireEvent(
      screen.getByRole('listitem'),
      Object.assign(new MouseEvent('pointerover', { bubbles: true }), { pointerType }),
    );
  const link = () => screen.getByRole('link', { name: 'Battery' });

  it('says the days overdue while the pointer is on it, until Escape', () => {
    render(row(LATE));
    expect(screen.queryByRole('tooltip')).toBeNull();
    enter('mouse');
    expect(screen.getByRole('tooltip').textContent).toBe('Overdue by 876 days');
    expect(screen.getByRole('link', { description: 'Overdue by 876 days' })).toBe(link());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(link().hasAttribute('aria-describedby')).toBe(false);
  });

  it.each([
    ['says them on keyboard focus', true, 1],
    ['not on a focus that a press gave', false, 0],
  ])('%s', (_, visible, labels) => {
    render(row(LATE));
    const real = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector) {
      return selector === ':focus-visible' ? visible : real.call(this, selector);
    });
    fireEvent.focus(link());
    expect(screen.queryAllByRole('tooltip')).toHaveLength(labels);
    fireEvent.blur(link());
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('prints the true percentage and the due date, and marks the open item', () => {
    const { rerender } = render(row(LATE));
    expect(screen.getByText('340%')).toBeTruthy();
    expect(screen.getByText('Due 26.07.2024')).toBeTruthy();
    expect(link().hasAttribute('aria-current')).toBe(false);
    rerender(row(LATE, true));
    expect(link().getAttribute('aria-current')).toBe('true');
  });

  it('keeps the label under the pointer when a press focuses the row, or the focus goes', () => {
    render(row(LATE));
    enter('mouse');
    fireEvent.focus(link());
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.blur(link());
    expect(screen.getByRole('tooltip')).toBeTruthy();
  });

  it('has no label for a finger, nor for a part that is not overdue', () => {
    const { rerender } = render(row(LATE));
    enter('touch');
    expect(screen.queryByRole('tooltip')).toBeNull();
    rerender(row('2026-12-01'));
    enter('mouse');
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('with no data asks for the date, and draws no bar', () => {
    render(row());
    expect(screen.queryByRole('meter')).toBeNull();
    expect(screen.getByText('Set the replacement date')).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
  });
});

describe('a history row', () => {
  const show = (item?: string, product = { brand: 'Aquafilter', partNumber: 'PP-10-5M' }) =>
    render(
      <ul>
        <HistoryRow
          item={item}
          person="Olia"
          replacement={{ date: '2026-06-02', product }}
          onOpen={() => {}}
        />
      </ul>,
    );
  const lead = () => screen.getByRole('button');

  it('leads with the product, and is named by it and the date', () => {
    show();
    expect(lead().textContent).toBe('Aquafilter PP-10-5M');
    expect(screen.getByRole('button', { name: 'Aquafilter PP-10-5M 02.06.2026' })).toBe(lead());
  });

  it('leads with the item in the History tab, the product under it', () => {
    show('Cartridge');
    expect(lead().textContent).toBe('Cartridge');
    expect(screen.getByText(/Olia/).textContent).toBe('Aquafilter PP-10-5M · Olia');
  });

  it('has the name of the product only when there is no part number', () => {
    const named = { brand: 'Aquafilter', productName: 'Foamed' };
    show(undefined, { ...named, partNumber: 'PP-10-5M' });
    expect(lead().textContent).toBe('Aquafilter PP-10-5M');
    cleanup();
    show(undefined, named as never);
    expect(lead().textContent).toBe('Aquafilter Foamed');
  });

  it('is no button while there is no form for it to open', () => {
    render(
      <ul>
        <HistoryRow replacement={{ date: '2026-06-02', product: { brand: 'Aquafilter' } }} />
      </ul>,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('listitem').textContent).toBe('Aquafilter02.06.2026');
  });

  it('with no product says it was replaced', () => {
    show(undefined, {} as never);
    expect(lead().textContent).toBe('Replaced');
  });

  describe('in the History tab, of an item that was deleted', () => {
    const UAH189 = { amountMinor: 18_900, currency: 'UAH' };
    const BOSCH = { brand: 'Bosch', partNumber: 'VB-30' };
    const row = (
      props: { gone?: boolean; counts?: boolean; person?: string },
      product: Replacement['product'] = BOSCH,
      paid?: Replacement['price'],
    ) =>
      render(
        <ul>
          <HistoryRow
            item="Cartridge"
            replacement={{ date: '2026-06-02', product, price: paid }}
            onOpen={() => {}}
            {...props}
          />
        </ul>,
      );
    const struck = () => screen.getByText('Cartridge').closest('.line-through');

    it('has its name crossed out, and no more than that, and is still named by it and the day', () => {
      row({ gone: true });
      expect(struck()).not.toBeNull();
      expect(screen.getByText('02.06.2026').closest('.line-through')).toBeNull();
      expect(screen.getByText(/VB-30/).closest('.line-through')).toBeNull();
      expect(screen.getByRole('button', { name: 'Cartridge 02.06.2026' })).toBe(lead());
      expect(lead().textContent).toBe('Cartridge');
    });

    it.each([
      ['after the product', BOSCH, undefined, 'Bosch VB-30 · item deleted'],
      [
        'after the product, and before a person',
        BOSCH,
        'Olia',
        'Bosch VB-30 · item deleted · Olia',
      ],
      ['alone, with no product named', {}, undefined, 'item deleted'],
      ['before a person, with no product named', {}, 'Olia', 'item deleted · Olia'],
    ])(
      'says in the small line that it is deleted, since a line through a word is not read out: %s',
      (_, product, person, small) => {
        row({ gone: true, person }, product);
        // The name, the day and then the small line, as with any row of this tab.
        expect(screen.getByRole('listitem').textContent).toBe(`Cartridge02.06.2026${small}`);
      },
    );

    it('has no line through the name and no such words when it is not deleted', () => {
      row({ person: 'Olia' });
      expect(document.querySelector('.line-through')).toBeNull();
      expect(screen.getByRole('listitem').textContent).toBe(
        'Cartridge02.06.2026Bosch VB-30 · Olia',
      );
    });

    it('has a price that was taken out of the spending in <s>, and says so in hidden words after it', () => {
      row({ gone: true, counts: false }, BOSCH, UAH189);
      expect(document.querySelectorAll('s')).toHaveLength(1);
      expect(document.querySelector('s')!.textContent).toBe('₴189.00');
      const words = screen.getByText('not in spending');
      // Outside the <s>, or a reader that skips what is struck would skip them too.
      expect(words.closest('s')).toBeNull();
      expect(words.closest('.sr-only')).not.toBeNull();
      expect(
        document.querySelector('s')!.compareDocumentPosition(words) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      // The words are not in the name of the button, which has only the item and the day.
      expect(screen.getByRole('button', { name: 'Cartridge 02.06.2026' })).toBe(lead());
    });

    it.each([
      ['says nothing of a price that counts', { gone: true }, UAH189],
      ['says nothing of one that counts, whatever is said', { gone: true, counts: true }, UAH189],
      [
        'has nothing to cross out where there is no price',
        { gone: true, counts: false },
        undefined,
      ],
    ])('%s', (_, props, paid) => {
      row(props, BOSCH, paid);
      expect(document.querySelector('s')).toBeNull();
      expect(screen.queryByText('not in spending')).toBeNull();
      expect(screen.getByRole('listitem').textContent).toContain(paid ? '₴189.00' : 'VB-30');
    });
  });
});
