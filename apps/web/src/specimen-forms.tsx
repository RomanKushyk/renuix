import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import * as z from 'zod';
import { factor } from './format';
import type { Dict } from './i18n/messages';
import { useLanguage, useT } from './i18n/use-t';
import { Button } from './parts/button';
import { CheckRow } from './parts/check-row';
import { Choices } from './parts/choices';
import { DateField } from './parts/date-field';
import { Field } from './parts/field';
import { FormSheet, useMistakes, useTypedForm } from './parts/form';
import { More } from './parts/more';
import { type Place, PlaceField, type Places } from './parts/place-field';
import { Stepper } from './parts/stepper';
import { type Message, UndoMessage, follows } from './parts/undo-message';
import { INSIDE } from './rooms/node-values';
import { ScanView } from './scan/scan-step';
import { WithForms, useOpenForm } from './shell/forms';
import { Card, HELD, Section, Shown, Wide } from './specimen-parts';
import { optional, typedCount, typedDate, typedFactor, typedName, typedPrice } from './typed';

/** Every level the items of the specimen stand in, each once. */
function placesIn({ places }: Dict['specimen']): Place[] {
  const all = Object.values(places).flatMap((path) =>
    path.map((name, i) => ({ id: path.slice(0, i + 1).join('/'), name, way: path.slice(0, i) })),
  );
  return all.filter(({ id }, i) => all.findIndex((other) => other.id === id) === i);
}

const hintOf = (t: Dict, kind: (typeof INSIDE)[number]) =>
  kind === 'consumable' ? undefined : t.thing.kinds[kind].hint;
const COEFFICIENTS = [
  ['water', 0.7],
  ['people', 0.8],
] as const;

const schema = z.object({
  kind: z.enum(INSIDE),
  name: typedName,
  place: z.string().min(1, 'place'),
  coefficients: z.array(z.string()),
  date: optional(typedDate),
  price: optional(typedPrice('UAH')),
  factor: optional(typedFactor),
  spares: optional(typedCount),
});
const EMPTY: z.input<typeof schema> = {
  kind: 'consumable',
  name: '',
  place: '',
  coefficients: [],
  date: '',
  price: '',
  factor: '',
  spares: '',
};

/** What the camera's step says with no picture, and with one. */
const SCANS = ['asking', 'starting', 'refused', 'none', 'busy', 'notLoaded'] as const;
const PICTURES = ['on', 'loading', 'nothing', 'notProduct'] as const;
const READ = { code: '4006381333931', box: { left: 25, top: 30, width: 50, height: 40 } };

/** A form with every part there is. A real one has its own fields. */
function LiveForm({ start, say }: { start?: Partial<typeof EMPTY>; say: (said: Message) => void }) {
  const t = useT();
  const language = useLanguage();
  const s = t.specimen;
  const f = s.forms;
  const form = useTypedForm(schema, { ...EMPTY, ...start });
  const { control, register } = form;
  const mistake = useMistakes(form);
  const [kind, name] = useWatch({ control, name: ['kind', 'name'] });
  const nothing = () => {};
  return (
    <FormSheet
      form={form}
      title={t.thing.kinds[kind][start ? 'change' : 'title']}
      name={name}
      save={start ? t.save : t.add}
      onSave={(saved) => say({ kind: start ? 'moved' : 'added', name: saved.name, show: nothing })}
      onDelete={start && (() => say({ kind: 'deleted', name, undo: nothing }))}
    >
      {!start && (
        <Controller
          control={control}
          name="kind"
          render={({ field }) => (
            <Choices
              form
              name={t.thing.whatToAdd}
              value={field.value}
              onChange={field.onChange}
              options={INSIDE.map((value) => ({ value, label: t.thing.kinds[value].name }))}
              hint={hintOf(t, kind)}
            />
          )}
        />
      )}
      <Field label={t.thing.name} {...register('name')} error={mistake('name')} />
      <Controller
        control={control}
        name="place"
        render={({ field }) => (
          <PlaceField
            label={t.thing.where}
            value={field.value}
            onChange={field.onChange}
            places={placesIn(s)}
            error={mistake('place')}
          />
        )}
      />
      {kind === 'consumable' && (
        <>
          <div>
            <p className="text-small text-muted">{t.coefficients}</p>
            {COEFFICIENTS.map(([of, by]) => (
              <CheckRow
                key={of}
                {...register('coefficients')}
                value={of}
                label={s.coefficients[of]}
                after={factor(language, by)}
              />
            ))}
          </div>
          <More
            hasMistake={(['date', 'price', 'factor', 'spares'] as const).some(
              (field) => mistake(field) !== undefined,
            )}
          >
            <h3 className="-mb-8 text-row">{t.item.toFit}</h3>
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
            <Field
              label={f.price}
              inputMode="decimal"
              {...register('price')}
              error={mistake('price')}
            />
            <Field
              label={t.coefficient.factor}
              inputMode="decimal"
              hint={t.coefficient.factorHint}
              {...register('factor')}
              error={mistake('factor')}
            />
            <Controller
              control={control}
              name="spares"
              render={({ field }) => (
                <Stepper
                  label={t.item.spareNumber}
                  value={field.value}
                  onChange={field.onChange}
                  error={mistake('spares')}
                />
              )}
            />
          </More>
        </>
      )}
    </FormSheet>
  );
}

function Openers({ say }: { say: (said: Message) => void }) {
  const t = useT();
  const s = t.specimen;
  const open = useOpenForm();
  const nothing = () => {};
  const name = s.items.osmosis;
  return (
    <div className="flex flex-wrap gap-12">
      <Button
        icon={Plus}
        label={t.thing.kinds.consumable.title}
        onClick={() => open(<LiveForm say={say} />)}
      />
      <Button
        variant="secondary"
        label={t.thing.kinds.consumable.change}
        onClick={() =>
          open(
            <LiveForm
              say={say}
              start={{ name, place: s.places.osmosis.join('/'), coefficients: ['water'] }}
            />,
          )
        }
      />
      {(['added', 'moved'] as const).map((kind) => (
        <Button
          key={kind}
          variant="secondary"
          label={t.undo[kind](s.items.bag)}
          onClick={() => say({ kind, name: s.items.bag, show: nothing })}
        />
      ))}
      {(['deleted', 'unsaved'] as const).map((kind) => (
        <Button
          key={kind}
          variant="secondary"
          label={t.undo[kind](s.items.bag)}
          onClick={() => say({ kind, name: s.items.bag, undo: nothing })}
        />
      ))}
    </div>
  );
}

/** The parts the forms share, in every state, and a form made of them [Forms and organising]. */
export function SpecimenForms() {
  const t = useT();
  const language = useLanguage();
  const s = t.specimen;
  const f = s.forms;
  const { mistake, refusal } = t;
  const places = placesIn(s);

  const [message, setMessage] = useState<Message>();
  const say = (next: Message) => setMessage((was) => follows(was, next));
  const [kind, setKind] = useState<(typeof INSIDE)[number]>('place');
  const [scope, setScope] = useState<'home' | 'item'>('item');
  const [place, setPlace] = useState(s.places.osmosis.join('/'));
  const [spares, setSpares] = useState(['', '2', '1,5']);
  const [dates, setDates] = useState(['', '22.12.2026', '22/12/2026', '31.02.2026', '01.01.2100']);
  const [asked, setAsked] = useState<Places>();
  const failed: Places = {
    error: 'api.unavailable',
    onAgain: () => {
      setAsked('loading');
      setTimeout(() => setAsked(places), 2000);
    },
  };
  const change = (values: string[], i: number, to: string) =>
    values.map((value, at) => (at === i ? to : value));
  const kinds = INSIDE.map((value) => ({ value, label: t.thing.kinds[value].name }));

  return (
    <WithForms say={say}>
      <Section title={f.form}>
        <Openers say={say} />
        <UndoMessage message={message} onClose={() => setMessage(undefined)} />
      </Section>

      <Section title={f.switch}>
        <Card>
          <Wide>
            {HELD.map(([state, show]) => (
              <Shown key={state} as={s.states[state]}>
                <Choices
                  form
                  name={t.thing.whatToAdd}
                  value={kind}
                  options={kinds}
                  onChange={setKind}
                  hint={hintOf(t, kind)}
                  data-show={show}
                />
              </Shown>
            ))}
            <Choices
              form
              labelled
              name={t.coefficient.whatFor}
              value={scope}
              options={[
                { value: 'home', label: t.coefficient.scopes.home },
                { value: 'item', label: t.coefficient.scopes.item },
              ]}
              onChange={setScope}
              hint={t.coefficient.appliesTo(3)}
            />
          </Wide>
        </Card>
      </Section>

      <Section title={f.placeField}>
        <Card>
          <Wide>
            <PlaceField label={t.thing.where} value={place} onChange={setPlace} places={places} />
            <PlaceField
              label={s.states.invalid}
              value=""
              onChange={setPlace}
              places={places}
              error={mistake.place}
            />
            <PlaceField label={t.loading} value="" onChange={setPlace} places="loading" />
            <PlaceField
              label={f.failed}
              value={place}
              onChange={setPlace}
              places={asked ?? failed}
            />
          </Wide>
        </Card>
      </Section>

      <Section title={f.dateAndNumbers}>
        <Card>
          <Wide>
            {dates.map((value, i) => (
              <DateField
                key={i}
                label={t.replacement.last}
                value={value}
                onChange={(to) => setDates(change(dates, i, to))}
                error={
                  [undefined, undefined, mistake.date, refusal.why.noDate, refusal.why.dayToCome][i]
                }
              />
            ))}
            <Field
              label={f.price}
              inputMode="decimal"
              defaultValue={f.badPrice}
              error={mistake.price}
            />
            <Field
              label={t.coefficient.factor}
              inputMode="decimal"
              hint={t.coefficient.factorHint}
            />
            <Field
              label={t.coefficient.factor}
              inputMode="decimal"
              defaultValue="11"
              hint={t.coefficient.factorHint}
              error={mistake.factor}
            />
            {spares.map((value, i) => (
              <Stepper
                key={i}
                label={t.item.spareNumber}
                value={value}
                onChange={(to) => setSpares(change(spares, i, to))}
                error={i === 2 ? mistake.count : undefined}
              />
            ))}
          </Wide>
        </Card>
      </Section>

      <Section title={f.checkRow}>
        <Card>
          <Wide>
            <div>
              <CheckRow label={s.coefficients.water} after={factor(language, 0.7)} defaultChecked />
              <CheckRow label={s.longTitle} after={factor(language, 0.125)} />
            </div>
            <div>
              <CheckRow label={s.states.focus} defaultChecked data-show="focus-visible" />
              <CheckRow label={s.states.rest} />
            </div>
          </Wide>
        </Card>
      </Section>

      <Section title={f.more}>
        <Card>
          <Wide>
            <div>
              <More>
                <Field label={t.thing.name} />
              </More>
            </div>
            <div>
              <More hasMistake>
                <Field label={t.thing.name} error={mistake.name} />
              </More>
            </div>
          </Wide>
        </Card>
      </Section>

      <Section title={t.scan.title}>
        <Wide>
          {SCANS.map((at) => (
            <Card key={at}>
              <ScanView at={at} onAgain={() => {}} />
            </Card>
          ))}
          {PICTURES.map((at) => (
            <Card key={at}>
              <ScanView at={at} onAgain={() => {}}>
                <div className="absolute inset-0 bg-ink/18" />
              </ScanView>
            </Card>
          ))}
          <Card>
            <ScanView at="on" read={READ} onAgain={() => {}}>
              <div className="absolute inset-0 bg-ink/18" />
            </ScanView>
          </Card>
        </Wide>
      </Section>
    </WithForms>
  );
}
