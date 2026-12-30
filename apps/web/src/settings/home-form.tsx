import { type Home, HomeSchema, type HomeState, type Op } from '@renuix/core';
import { useEffect, useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import * as z from 'zod';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { orName, write } from '../item/change-replacement';
import { CurrencyField } from '../parts/currency-field';
import { Field } from '../parts/field';
import { FormSheet, useMistakes, useTypedForm } from '../parts/form';
import { useChanged } from '../shell/undo';
import { optional, typedName } from '../typed';

const schema = z.object({
  name: typedName,
  addressLabel: optional(typedName),
  currency: HomeSchema.shape.currency,
});
type Texts = z.input<typeof schema>;

/** The name of the home, its address and the currency of its prices [Sign-in and settings]. */
export function ChangeHome({
  home: was,
  typed,
}: {
  /** As it was when the form was opened. */
  home: Home;
  /** What was typed before, when it was refused. */
  typed?: Partial<Texts>;
}) {
  const t = useT();
  const words = t.settings;
  const home = useMyHome();
  const changed = useChanged();
  const start = { name: was.name, addressLabel: was.addressLabel ?? '', currency: was.currency };
  const form = useTypedForm(schema, start);
  const { control, register, reset, setError } = form;
  const mistake = useMistakes(form);
  // Set over the ones it began with, so that closed again it is offered back.
  const [given] = useState(() => typed && { ...start, ...typed });
  useEffect(() => {
    if (given) reset(given, { keepDefaultValues: true });
  }, [given, reset]);
  const name = useWatch({ control, name: 'name' });

  return (
    <FormSheet
      form={form}
      title={words.changeHome}
      name={name}
      save={t.save}
      returnTo={orName}
      onSave={(values) => {
        // Null clears a field that may be left empty.
        const fields = Object.fromEntries(
          (['name', 'addressLabel', 'currency'] as const)
            .filter((key) => values[key] !== was[key])
            .map((key) => [key, values[key] ?? null]),
        );
        if (Object.keys(fields).length === 0) return true;
        const done = write(home, (base) => ({ ...base, op: 'home.update', fields }));
        if (done.ok) return void changed();
        if (done.field !== 'name' && done.field !== 'addressLabel')
          return { change: 'edited', error: done.error };
        setError(done.field, { message: done.error });
        return false;
      }}
      onAgain={home.retry}
    >
      <Field label={t.firstHome.name} {...register('name')} error={mistake('name')} />
      <Field
        label={words.addressOptional}
        {...register('addressLabel')}
        error={mistake('addressLabel')}
      />
      <Controller
        control={control}
        name="currency"
        render={({ field }) => (
          <CurrencyField value={field.value} onChange={field.onChange} hint={words.keptCurrency} />
        )}
      />
    </FormSheet>
  );
}

/** The form a change of the home was made in, with what was typed; undefined for any other. */
export function homeFormFor(op: Op, all: readonly Op[], state: HomeState) {
  if (op.op !== 'home.update' || !state.home) return undefined;
  const fields = all.flatMap((one) => (one.op === 'home.update' ? [one.fields] : []));
  const typed = Object.fromEntries(
    Object.entries(Object.assign({}, ...fields) as Record<string, string | null>).map(
      ([key, value]) => [key, value ?? ''],
    ),
  );
  return <ChangeHome home={state.home.value} typed={typed} />;
}
