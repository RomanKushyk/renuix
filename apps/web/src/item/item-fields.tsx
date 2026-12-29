import { coefficientsByName, effectiveInterval } from '@renuix/core';
import { Info } from 'lucide-react';
import { useId } from 'react';
import { Controller, type UseFormReturn, useWatch } from 'react-hook-form';
import { factor } from '../format';
import { useReadAgain } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import { useLanguage, useT } from '../i18n/use-t';
import { CheckRow } from '../parts/check-row';
import { DateField } from '../parts/date-field';
import { Field } from '../parts/field';
import { useMistakes } from '../parts/form';
import { Icon } from '../parts/icon';
import { More } from '../parts/more';
import { Loading, NotLoaded } from '../parts/states';
import { Stepper } from '../parts/stepper';
import type { Saved, Texts } from '../rooms/node-values';
import { typedDays } from '../typed';

type Form = UseFormReturn<Texts, unknown, Saved>;

/** What is under More in the form of a new item. */
const REST = [
  'brand',
  'productName',
  'partNumber',
  'ean',
  'buyLink',
  'date',
  'spareStock',
] as const;

/** What an item has besides its name and its place [Forms and organising, The item form]. */
export function ItemFields({
  form,
  isNew,
  hasDate,
  ticked,
}: {
  form: Form;
  isNew: boolean;
  /** Whether it can be told when the item was last replaced. */
  hasDate: boolean;
  /** The coefficients the form began with. */
  ticked: readonly string[];
}) {
  const t = useT();
  const words = t.item;
  const { control, register } = form;
  const mistake = useMistakes(form);
  const rest = (
    <>
      <h3 className="-mb-8 text-row">{words.toFit}</h3>
      <Field label={t.replacement.brand} {...register('brand')} error={mistake('brand')} />
      <Field
        label={words.productName}
        {...register('productName')}
        error={mistake('productName')}
      />
      <Field
        label={t.replacement.partNumber}
        {...register('partNumber')}
        error={mistake('partNumber')}
      />
      <Field
        label={words.barcode}
        inputMode="numeric"
        autoComplete="off"
        {...register('ean')}
        error={mistake('ean')}
      />
      <Field
        label={words.shop}
        inputMode="url"
        autoComplete="off"
        {...register('buyLink')}
        error={mistake('buyLink')}
      />
      {hasDate && (
        <Controller
          control={control}
          name="date"
          render={({ field }) => (
            <DateField
              label={t.replacement.last}
              value={field.value}
              onChange={field.onChange}
              error={mistake('date')}
            />
          )}
        />
      )}
      <Controller
        control={control}
        name="spareStock"
        render={({ field }) => (
          <Stepper
            label={words.spareNumber}
            value={field.value}
            onChange={field.onChange}
            error={mistake('spareStock')}
          />
        )}
      />
    </>
  );
  return (
    <>
      <Field
        label={words.intervalInDays}
        inputMode="numeric"
        autoComplete="off"
        {...register('interval')}
        error={mistake('interval')}
      />
      <Coefficients form={form} ticked={ticked} />
      {isNew ? (
        <More hasMistake={REST.some((field) => mistake(field) !== undefined)}>{rest}</More>
      ) : (
        rest
      )}
    </>
  );
}

/** Those of the home, which apply to every item, those of this one, and what the interval comes to
 *  with them [Forms and organising, The coefficients in the form]. */
function Coefficients({ form: { control }, ticked }: { form: Form; ticked: readonly string[] }) {
  const t = useT();
  const language = useLanguage();
  const id = useId();
  const { state, reads, offline, retry } = useMyHome();
  const againAfter = useReadAgain({ retry });
  const [interval, coefficientIds] = useWatch({ control, name: ['interval', 'coefficientIds'] });

  const { known, error } = reads.coefficients;
  const heading = <p className="text-small text-muted">{t.coefficients}</p>;
  if (!known) {
    // Without a connection there is no answer to expect, and the screen says so.
    if (offline && !error) return null;
    return (
      <div className="flex flex-col gap-8">
        {heading}
        {error ? (
          <NotLoaded bare error={error} older={false} onStep={againAfter(error)} />
        ) : (
          <Loading>
            <Shapes />
          </Loading>
        )}
      </div>
    );
  }

  const all = coefficientsByName(state, language);
  if (all.length === 0) return null;
  const days = typedDays.safeParse(interval).data;
  const result =
    days === undefined
      ? undefined
      : effectiveInterval({ interval: { value: days, unit: 'days' }, coefficientIds }, all);
  return (
    <div>
      <div role="group" aria-labelledby={id}>
        <div id={id}>{heading}</div>
        {all
          .filter(({ scope }) => scope === 'home')
          .map((one) => (
            <p key={one.id} className="mt-8 flex flex-wrap gap-x-12 text-small text-muted">
              <span className="min-w-0 grow basis-[4.5em] wrap-anywhere">
                {t.item.forHome(one.name)}
              </span>{' '}
              <span className="ml-auto font-data whitespace-nowrap">
                {factor(language, one.factor)}
              </span>
            </p>
          ))}
        <Controller
          control={control}
          name="coefficientIds"
          render={({ field }) => (
            <>
              {all
                .filter(({ scope }) => scope === 'item')
                .map((one) => (
                  <CheckRow
                    key={one.id}
                    label={one.name}
                    after={factor(language, one.factor)}
                    checked={field.value.includes(one.id)}
                    onChange={({ target }) =>
                      field.onChange(withTick(field.value, one.id, target.checked, ticked))
                    }
                  />
                ))}
            </>
          )}
        />
      </div>
      {/* There before its words are, or they would not be said. */}
      <div role="status">
        {result && (
          <p className="mt-8 font-medium wrap-anywhere">
            {t.item.withCoefficients(Math.ceil(result.days))}
          </p>
        )}
        {result?.unusual && (
          <p className="mt-8 flex items-start gap-8 text-small text-muted">
            <span className="flex h-(--text-small--line-height) items-center">
              <Icon of={Info} size={16} />
            </span>
            <span className="min-w-0 wrap-anywhere">
              {t.item.unusual[result.unusual](Math.ceil(result.days), result.base)}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}

/** One ticked again goes back to where it was in `first`, so the form is as it began. */
function withTick(
  ids: readonly string[],
  id: string,
  isOn: boolean,
  first: readonly string[],
): string[] {
  const next = isOn ? [...ids, id] : ids.filter((other) => other !== id);
  return [
    ...first.filter((other) => next.includes(other)),
    ...next.filter((other) => !first.includes(other)),
  ];
}

/** Two rows, each a box, a name and a factor. */
const Shapes = () => (
  <div className="breathe">
    {['w-[44%]', 'w-[36%]'].map((width) => (
      <div key={width} className="flex h-[44px] items-center gap-12">
        <div className="size-[1.25rem] shrink-0 rounded-[5px] bg-hairline" />
        <div className={`h-12 rounded-[4px] bg-hairline ${width}`} />
        <div className="ml-auto h-12 w-[12%] rounded-[4px] bg-hairline" />
      </div>
    ))}
  </div>
);
