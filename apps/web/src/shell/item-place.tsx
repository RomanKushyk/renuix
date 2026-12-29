import { layout } from '@renuix/theme';
import { type ReactNode, useDeferredValue } from 'react';
import { useT } from '../i18n/use-t';
import { useWindowFrom } from '../parts/window';

/** A screen whose rows open an item: from 1200 the card has a place of its own beside the list, which
 *  so keeps its width [Navigation and Home, The place of the item panel]. */
export function ItemPlace({
  card,
  isOpen,
  item,
  list,
  hasItems,
  children,
}: {
  /** The item's sheet: below 1200 it is over the page, wherever it is drawn. */
  card: ReactNode;
  isOpen: boolean;
  /** The one in the address. */
  item: string | undefined;
  /** What the screen's list is narrowed to and grouped by. */
  list: string;
  /** Whether there is one to choose; with none the place has no words. */
  hasItems: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const isDocked = useWindowFrom(layout.dockedFrom);
  // A long list takes longer to draw than a card, so an opened one goes first and its row is marked
  // after it (R-NFR-1). Another list is drawn at once, since the router scrolls what it finds, and so
  // is whatever else has changed.
  const drawn = useDeferredValue(children);
  const isOpening = useDeferredValue(item) !== item;
  const isSameList = useDeferredValue(list) === list;
  return (
    <div className="docked:flex docked:items-start docked:gap-20">
      <div className="min-w-0 grow">{isOpening && isSameList ? drawn : children}</div>
      <div className="docked:sticky docked:top-16 docked:w-[22.5rem] docked:shrink-0">
        {card}
        {isDocked && !isOpen && (
          <div className="flex h-[calc(100dvh-32px)] items-center justify-center rounded-card border border-hairline p-32 text-center text-body text-muted">
            {hasItems && <p className="fade-part">{t.chooseItem}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
