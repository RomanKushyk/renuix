import type { Replacement } from '@renuix/core';
import { Fragment, type Ref, useId } from 'react';
import { date, price } from '../format';
import { useLanguage, useT } from '../i18n/use-t';
import { LINE, ROW, ROW_CONTROL, ROW_LEAD, ROW_STILL } from './rows';

/** One replacement: in an item the product that was fitted leads, in the History tab the item does. */
export function HistoryRow({
  replacement: { id: replacementId, date: on, product, price: paid, note },
  person,
  item,
  gone = false,
  counts = true,
  ref,
  onOpen,
  'data-show': show,
}: {
  replacement: Pick<Replacement, 'date' | 'product' | 'price' | 'note'> & { id?: string };
  person?: string;
  /** The item's name, in the History tab. */
  item?: string;
  /** The item was deleted. */
  gone?: boolean;
  /** False once its price was taken out of the spending. */
  counts?: boolean;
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
  // A line through a word is not read out, so what it means is said too [Item card].
  const small = [item && fitted, gone && t.history.itemDeleted, person].filter(Boolean);
  const name = item ?? (fitted || t.history.replaced);
  const lead = gone ? <span className="text-muted line-through">{name}</span> : name;
  // On a phone the item has the line to itself, and the date goes under it.
  const line = item ? 'max-wide:basis-full' : '';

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
            className={`${ROW_CONTROL} ${line}`}
            data-show={show}
            data-replacement={replacementId}
            onClick={onOpen}
          >
            {lead}
          </button>
        ) : (
          <span className={`${ROW_LEAD} ${line}`}>{lead}</span>
        )}
        <span id={`${id}-date`} className="font-data text-body text-muted">
          {date(on)}
        </span>
      </div>
      {(small.length > 0 || paid) && (
        <div className={`${LINE} mt-4 text-small text-muted`}>
          <span className="wrap-anywhere">
            {small.map((part, i) => (
              <Fragment key={i}>
                {i > 0 && ' · '}
                {part}
              </Fragment>
            ))}
          </span>
          {paid && (
            <span className="font-data">
              {counts ? (
                price(language, paid)
              ) : (
                <>
                  <s>{price(language, paid)}</s>
                  <span className="sr-only"> {t.history.notCounted}</span>
                </>
              )}
            </span>
          )}
        </div>
      )}
      {note && <p className="mt-4 text-small wrap-anywhere text-muted">{note}</p>}
    </li>
  );
}
