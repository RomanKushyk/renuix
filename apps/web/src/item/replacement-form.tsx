import type { Price, Replacement } from '@renuix/core';
import { type ReactNode, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Controller } from 'react-hook-form';
import * as z from 'zod';
import { amount, currencySign, date } from '../format';
import { useLanguage, useT } from '../i18n/use-t';
import { DateField } from '../parts/date-field';
import { Field } from '../parts/field';
import { FormSheet, type Refused, useMistakes, useTypedForm } from '../parts/form';
import { LinkButton } from '../parts/link';
import { RouteStep } from '../rooms/path-to';
import type { SheetProps } from '../parts/sheet';
import { optional, typedDate, typedDateOr, typedName, typedPrice } from '../typed';

/** What the form changes; null takes a value out. */
export interface Changed {
  readonly date?: string;
  readonly product?: Replacement['product'];
  readonly price?: Price | null;
  readonly note?: string | null;
}

/** What came of a change, and the field it was refused for when it was one. */
export type Answer = { ok: true } | { ok: false; error: string; field?: PropertyKey };

const PRODUCT = ['brand', 'productName', 'partNumber'] as const;

const schemaOf = (kept: string, currency: string) =>
  z.object({
    date: typedDateOr(kept),
    brand: optional(typedName),
    productName: optional(typedName),
    partNumber: optional(typedName),
    price: optional(typedPrice(currency)),
    note: optional(typedName),
  });
type Values = z.output<ReturnType<typeof schemaOf>>;

/** What the fields differ in from `was`, so a change made meanwhile to the rest stays. */
function changedIn(values: Values, was: Replacement): Changed {
  const { price, note } = values;
  return {
    ...(values.date !== was.date && { date: values.date }),
    // Whole, and with no barcode: it is of the product that was there [Barcode lookup].
    ...(PRODUCT.some((field) => values[field] !== was.product[field]) && {
      product: Object.fromEntries(
        PRODUCT.flatMap((field) => (values[field] ? [[field, values[field]]] : [])),
      ),
    }),
    ...(price?.amountMinor !== was.price?.amountMinor && { price: price ?? null }),
    ...(note !== was.note && { note: note ?? null }),
  };
}

/** The date, the product, the price and the note of one replacement (R-REPL-3)
 *  [Item card, The form of a replacement]. */
export function ReplacementForm({
  replacement,
  typed,
  currency: own,
  item,
  onSave,
  onDelete,
  ...sheet
}: {
  /** As it was when the form was opened. */
  replacement: Replacement;
  /** What was typed before, when the server refused it. */
  typed?: Changed;
  /** The home's, for a price where there was none. */
  currency: string;
  /** Named over the title in the History tab, where no card is under the form. */
  item?: { readonly id: string; readonly name: string; readonly gone: boolean };
  /** Not called when nothing was changed. */
  onSave: (changed: Changed) => Answer;
  onDelete: () => Answer;
  onAgain?: () => void;
  returnTo?: SheetProps['returnTo'];
}) {
  const t = useT();
  const words = t.replacement;
  const language = useLanguage();
  const currency = (typed?.price ?? replacement.price)?.currency ?? own;
  const textsOf = ({ date: on, product, price, note }: Changed) => ({
    date: on ? date(on) : '',
    brand: product?.brand ?? '',
    productName: product?.productName ?? '',
    partNumber: product?.partNumber ?? '',
    price: price ? amount(language, price) : '',
    note: note ?? '',
  });

  const form = useTypedForm(schemaOf(replacement.date, currency), textsOf(replacement));
  const { control, register, setFocus, reset } = form;
  const mistake = useMistakes(form);
  // Set over the ones that are kept, so that closed again it is offered back.
  const [given] = useState(() => typed && textsOf({ ...replacement, ...typed }));
  useEffect(() => {
    if (given) reset(given, { keepDefaultValues: true });
  }, [given, reset]);

  const [isOther, setOther] = useState(typed?.product !== undefined);
  const { brand, productName, partNumber } = replacement.product;
  const named = [brand, productName].filter(Boolean).join(' ');

  const take = (change: Refused['change'], answer: Answer) => {
    if (answer.ok) return true;
    const field = Object.keys(form.getValues()).find((name) => name === answer.field);
    if (field === undefined) return { change, error: answer.error };
    form.setError(field as keyof Values, { message: answer.error });
    return false;
  };

  return (
    <FormSheet
      {...sheet}
      form={form}
      title={words.title}
      name={words.of(date(replacement.date))}
      save={t.save}
      onSave={(values) => {
        const changed = changedIn(values, replacement);
        return Object.keys(changed).length === 0 || take('edited', onSave(changed));
      }}
      onDelete={() => take('deleted', onDelete())}
      above={item && (() => <Over {...item} />)}
    >
      <Controller
        control={control}
        name="date"
        render={({ field }) => (
          <DateField
            label={words.date}
            value={field.value}
            onChange={field.onChange}
            error={mistake('date')}
          />
        )}
      />
      {isOther ? (
        <>
          <Field label={words.brand} {...register('brand')} error={mistake('brand')} />
          <Field label={words.name} {...register('productName')} error={mistake('productName')} />
          <Field
            label={words.partNumber}
            {...register('partNumber')}
            error={mistake('partNumber')}
          />
        </>
      ) : (
        <div>
          <p className="text-small text-muted">{words.fitted}</p>
          {named && <p className="mt-4 wrap-anywhere">{named}</p>}
          {partNumber && (
            <p className={`font-data wrap-anywhere ${named ? '' : 'mt-4'}`}>{partNumber}</p>
          )}
          <p className="mt-8">
            <LinkButton
              onClick={() => {
                // The link goes, and the focus with it.
                flushSync(() => setOther(true));
                setFocus('brand');
              }}
            >
              {named || partNumber ? words.other : words.unknown}
            </LinkButton>
          </p>
        </div>
      )}
      <Field
        label={words.price(currencySign(language, currency))}
        inputMode="decimal"
        autoComplete="off"
        {...register('price')}
        error={mistake('price')}
      />
      <Field label={words.note} {...register('note')} error={mistake('note')} />
    </FormSheet>
  );
}

const Line = ({ children }: { children: ReactNode }) => (
  <p className="flex min-h-[44px] items-center text-small wrap-anywhere text-muted">{children}</p>
);

/** The item a replacement is of, over the title: the way to it while it is there. */
function Over({ id, name, gone }: { id: string; name: string; gone: boolean }) {
  const { itemDeleted } = useT().history;
  return (
    <Line>
      {gone ? (
        `${name} · ${itemDeleted}`
      ) : (
        <RouteStep to="/supplies" search={{ item: id }}>
          {name}
        </RouteStep>
      )}
    </Line>
  );
}

const firstDate = z.object({ date: typedDate });

/** When an item with no data was last replaced (R-REPL-5). */
export function FirstDateForm({
  typed,
  onSave,
  ...sheet
}: {
  /** The day typed before, when the server refused it. */
  typed?: string;
  onSave: (date: string) => Answer;
  onAgain?: () => void;
  returnTo?: SheetProps['returnTo'];
}) {
  const t = useT();
  const words = t.replacement;
  const form = useTypedForm(firstDate, { date: '' });
  const { control, reset } = form;
  useEffect(() => {
    if (typed) reset({ date: date(typed) }, { keepDefaultValues: true });
  }, [typed, reset]);
  const mistake = useMistakes(form);
  return (
    <FormSheet
      {...sheet}
      form={form}
      title={words.last}
      name=""
      save={t.save}
      onSave={(values) => {
        const answer = onSave(values.date);
        return answer.ok || { change: 'replaced', error: answer.error };
      }}
    >
      <Controller
        control={control}
        name="date"
        render={({ field }) => (
          <DateField
            label={words.date}
            value={field.value}
            onChange={field.onChange}
            error={mistake('date')}
          />
        )}
      />
    </FormSheet>
  );
}
