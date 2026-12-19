import type { Replacement } from '@renuix/core';
import { useId } from 'react';
import { date, price } from '../format';
import { useLanguage, useT } from '../i18n/use-t';
import { LINE, ROW, ROW_CONTROL } from './rows';

/** One replacement: in an item the product that was fitted leads, in the History tab the item does. */
export function HistoryRow({
  replacement: { date: on, product, price: paid, note },
  person,
  item,
  onOpen,
  'data-show': show,
}: {
  replacement: Pick<Replacement, 'date' | 'product' | 'price' | 'note'>;
  person?: string;
  /** The item's name, in the History tab. */
  item?: string;
  onOpen: () => void;
  'data-show'?: 'hover' | 'active' | 'focus-visible';
}) {
  const t = useT();
  const language = useLanguage();
  const id = useId();

  const named = [product.brand, product.productName].filter(Boolean).join(' ');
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

  return (
    <li className={ROW} data-show={show}>
      <div className={LINE}>
        <button
          type="button"
          id={id}
          aria-labelledby={`${id} ${id}-date`}
          className={ROW_CONTROL}
          data-show={show}
          onClick={onOpen}
        >
          {item ?? (fitted || t.history.replaced)}
        </button>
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
