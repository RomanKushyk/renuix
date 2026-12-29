import {
  type Coefficient,
  CoefficientSchema,
  type HomeState,
  type Op,
  appliesTo,
  coefficientsByName,
} from '@renuix/core';
import { useEffect, useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import * as z from 'zod';
import { decimal } from '../format';
import { useMyHome } from '../home/use-home';
import { useLanguage, useT } from '../i18n/use-t';
import { nameBehind, orName, rowLeft, write } from '../item/change-replacement';
import { Choices } from '../parts/choices';
import { Field } from '../parts/field';
import { FormSheet, type Refused, useMistakes, useTypedForm } from '../parts/form';
import type { SheetProps } from '../parts/sheet';
import { useLand } from '../shell/landing';
import { useChanged, useShowUndo } from '../shell/undo';
import { typedFactor, typedName } from '../typed';

type Values = Omit<Coefficient, 'id'>;
type Scope = Coefficient['scope'];

const SCOPES: readonly Scope[] = ['home', 'item'];
const schema = z.object({
  name: typedName,
  factor: typedFactor,
  scope: CoefficientSchema.shape.scope,
});

/** Those for the whole home, then those for single items; one with no rows is left out. */
export const groupsOf = (state: HomeState, language: string) => {
  const all = coefficientsByName(state, language);
  return SCOPES.map((scope) => ({ scope, rows: all.filter((one) => one.scope === scope) })).filter(
    ({ rows }) => rows.length > 0,
  );
};

/** The button of its row in the library. */
const rowOf = (id: string | undefined) =>
  document.querySelector<HTMLElement>(`main [data-nodes~="${id}"] button`);

/** The name of a coefficient, its factor and what it is for [Forms and organising]. */
function CoefficientForm({
  was = {},
  typed,
  countFor,
  onSave,
  ...sheet
}: {
  /** As it was when the form was opened; a new one has nothing. */
  was?: Partial<Values>;
  /** What was typed before, when it was refused. */
  typed?: Partial<Values>;
  /** How many items one that exists would apply to. */
  countFor?: (scope: Scope) => number;
  onSave: (values: Values) => ReturnType<typeof write>;
  onDelete?: () => true | Refused;
  returnTo: SheetProps['returnTo'];
}) {
  const t = useT();
  const words = t.coefficient;
  const language = useLanguage();
  const { retry } = useMyHome();
  const textsOf = ({ name = '', factor, scope = 'item' }: Partial<Values>) => ({
    name,
    factor: factor === undefined ? '' : decimal(language, factor),
    scope,
  });
  const form = useTypedForm(schema, textsOf(was));
  const { control, register, reset, setError } = form;
  const mistake = useMistakes(form);
  // Set over the ones it began with, so that closed again it is offered back.
  const [given] = useState(() => typed && textsOf({ ...was, ...typed }));
  useEffect(() => {
    if (given) reset(given, { keepDefaultValues: true });
  }, [given, reset]);
  const [name, scope] = useWatch({ control, name: ['name', 'scope'] });
  const count = countFor?.(scope);

  return (
    <FormSheet
      {...sheet}
      form={form}
      title={countFor ? words.change : words.title}
      name={name}
      save={countFor ? t.save : t.add}
      onSave={(values) => {
        const done = onSave(values);
        if (done.ok) return true;
        if (done.field !== 'name')
          return { change: countFor ? 'edited' : 'created', error: done.error };
        setError('name', { message: done.error });
        return false;
      }}
      onAgain={retry}
    >
      <Field label={words.name} {...register('name')} error={mistake('name')} />
      <Field
        label={words.factor}
        inputMode="decimal"
        autoComplete="off"
        hint={words.factorHint}
        {...register('factor')}
        error={mistake('factor')}
      />
      <Controller
        control={control}
        name="scope"
        render={({ field }) => (
          <Choices
            form
            labelled
            name={words.whatFor}
            value={scope}
            onChange={field.onChange}
            options={SCOPES.map((value) => ({ value, label: words.scopes[value] }))}
            // Of the choice in sight, or it would say something else than the switch over it.
            hint={
              count === undefined
                ? count
                : count > 0
                  ? words.appliesTo(count)
                  : `${words.notApplied}.`
            }
          />
        )}
      />
    </FormSheet>
  );
}

export function AddCoefficient({ typed }: { typed?: Partial<Values> }) {
  const home = useMyHome();
  const land = useLand();
  return (
    <CoefficientForm
      typed={typed}
      returnTo={orName}
      onSave={(values) => {
        const id = crypto.randomUUID();
        const done = write(home, (base) => ({
          ...base,
          op: 'coefficient.create',
          coefficient: { id, ...values },
        }));
        if (done.ok) land({ kind: 'added', id, name: values.name });
        return done;
      }}
    />
  );
}

export function ChangeCoefficient({
  coefficient,
  typed,
}: {
  /** As it was when the form was opened. */
  coefficient: Coefficient;
  typed?: Partial<Values>;
}) {
  const t = useT();
  const language = useLanguage();
  const home = useMyHome();
  const showUndo = useShowUndo();
  const changed = useChanged();
  const { id, name } = coefficient;
  const { state } = home;
  const kept = state.coefficients[id];
  const [inSight] = useState(() =>
    groupsOf(state, language).flatMap(({ rows }) => rows.map((row) => row.id)),
  );

  /** `more` is what it applied to, and `error` why the undo was refused when it was pressed before. */
  const offerUndo = (more?: string, error?: string) =>
    showUndo(
      {
        kind: 'deleted',
        name,
        more,
        error,
        undo: () => {
          if (error) home.retry();
          const done = home.change((base) => ({
            ...base,
            op: 'coefficient.restore',
            coefficientId: id,
          }));
          if (!done.ok) return offerUndo(more, done.error);
          // The message goes, and what had the focus before it may be gone too.
          requestAnimationFrame(() => rowOf(id)?.focus({ preventScroll: true }));
        },
      },
      (now) => now.coefficients[id]?.deleted === true,
    );

  return (
    <CoefficientForm
      was={coefficient}
      typed={typed}
      returnTo={(opener) => opener ?? rowLeft(inSight, id, rowOf) ?? nameBehind()}
      countFor={(scope) =>
        kept
          ? appliesTo(
              {
                ...state,
                coefficients: {
                  ...state.coefficients,
                  [id]: { ...kept, value: { ...kept.value, scope } },
                },
              },
              id,
            )
          : 0
      }
      onSave={(values) => {
        const fields = Object.fromEntries(
          Object.entries(values).filter(
            ([key, value]) => value !== coefficient[key as keyof Values],
          ),
        );
        if (Object.keys(fields).length === 0) return { ok: true };
        // Deleted elsewhere meanwhile, it would take the change and show it nowhere.
        if (kept?.deleted) return { ok: false, error: 'op.targetNotFound' };
        const done = write(home, (base) => ({
          ...base,
          op: 'coefficient.update',
          coefficientId: id,
          fields,
        }));
        if (done.ok) changed();
        return done;
      }}
      onDelete={() => {
        const count = kept?.value.scope === 'item' ? appliesTo(state, id) : 0;
        const done = write(home, (base) => ({
          ...base,
          op: 'coefficient.delete',
          coefficientId: id,
        }));
        if (!done.ok) return { change: 'deleted', error: done.error };
        offerUndo(count > 0 ? t.undo.appliedTo(count) : undefined);
        return true;
      }}
    />
  );
}

/** The form a change of a coefficient was made in, with what was typed; undefined for any other. */
export function coefficientFormFor(op: Op, state: HomeState) {
  if (op.op === 'coefficient.create') return <AddCoefficient typed={op.coefficient} />;
  if (op.op !== 'coefficient.update') return undefined;
  const kept = state.coefficients[op.coefficientId];
  return kept && !kept.deleted ? (
    <ChangeCoefficient coefficient={kept.value} typed={op.fields} />
  ) : undefined;
}
