import { layout } from '@renuix/theme';
import type { ReactNode } from 'react';
import { useT } from '../i18n/use-t';
import { useWindowFrom } from '../parts/window';

/** A screen whose rows open an item: from 1200 the card has a place of its own beside the list, which
 *  so keeps its width [Navigation and Home, The place of the item panel]. */
export function ItemPlace({
  card,
  isOpen,
  hasItems,
  children,
}: {
  /** The item's sheet: below 1200 it is over the page, wherever it is drawn. */
  card: ReactNode;
  isOpen: boolean;
  /** Whether there is one to choose; with none the place has no words. */
  hasItems: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const isDocked = useWindowFrom(layout.dockedFrom);
  return (
    <div className="docked:flex docked:items-start docked:gap-20">
      <div className="min-w-0 grow">{children}</div>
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
