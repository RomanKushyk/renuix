import type { Replacement } from '@renuix/core';
import { type Ref, useId } from 'react';
import { date, price } from '../format';
import { useLanguage, useT } from '../i18n/use-t';
import { LINE, ROW, ROW_CONTROL, ROW_LEAD, ROW_STILL } from './rows';

/** One replacement: in an item the product that was fitted leads, in the History tab the item does. */
export function HistoryRow({
  replacement: { id: replacementId, date: on, product, price: paid, note },
  person,
  item,
  ref,
  onOpen,
  'data-show': show,
}: {
  replacement: Pick<Replacement, 'date' | 'product' | 'price' | 'note'> & { id?: string };
  person?: string;
  /** The item's name, in the History tab. */
  item?: string;
  /** The row takes focus itself when it is no button. */
  ref?: Ref<HTMLLIElement>;
  /** Opens its form; with none the row is no button. */
  onOpen?: () => void;
  'data-show'?: 'hover' | 'active' | 'focus-visible';
}) {
  const t = useT();
  const language = useLanguage();
  const id = useId();

  // The part number says which product it is, so its name would only be longer [Item card].
  const named = [product.brand, !product.partNumber && product.productName]
    .filter(Boolean)
    .join(' ');
  const fitted = (named || product.partNumber) && (
    <>
      {named}
      {named && product.partNumber && ' '}
      {product.partNumber && (
        <span className="inline-block max-w-full font-data">{product.partNumber}</span>
      )}
    </>
  );
  const under = item ? fitted : undefined;
  const lead = item ?? (fitted || t.history.replaced);

  return (
    <li
      ref={ref}
      tabIndex={onOpen ? undefined : -1}
      className={onOpen ? ROW : ROW_STILL}
      data-show={show}
    >
      <div className={LINE}>
        {onOpen ? (
          <button
            type="button"
            id={id}
            aria-labelledby={`${id} ${id}-date`}
            className={ROW_CONTROL}
            data-show={show}
            data-replacement={replacementId}
            onClick={onOpen}
          >
            {lead}
          </button>
        ) : (
          <span className={ROW_LEAD}>{lead}</span>
        )}
        <span id={`${id}-date`} className="font-data text-body text-muted">
          {date(on)}
        </span>
      </div>
      {(under || person || paid) && (
        <div className={`${LINE} mt-4 text-small text-muted`}>
          <span className="wrap-anywhere">
            {under}
            {under && person && ' · '}
            {person}
          </span>
          {paid && <span className="font-data">{price(language, paid)}</span>}
        </div>
      )}
      {note && <p className="mt-4 text-small wrap-anywhere text-muted">{note}</p>}
    </li>
  );
}
