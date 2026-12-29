import {
  type HomeState,
  type Op,
  type Replacement,
  apply,
  history,
  replaced,
  send,
  startClock,
  supplies,
  toFit,
  undoReplaced,
} from '@renuix/core';
import { type ComponentProps, type ReactNode, useMemo, useState } from 'react';
import { date } from './format';
import type { Dict } from './i18n/messages';
import { useT } from './i18n/use-t';
import { ItemCard, type Shown } from './item/item-card';
import { type Answer, FirstDateForm, ReplacementForm } from './item/replacement-form';
import { Button } from './parts/button';
import { ItemRow } from './parts/item-row';
import { Rows } from './parts/rows';
import { ChangeError, Waiting } from './parts/states';
import { type Message, UndoMessage, follows } from './parts/undo-message';
import { WithForms, useOpenForm } from './shell/forms';
import { Section, TODAY } from './specimen-parts';

const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HOME = idOf(0);
const DAY = 86_400_000;
const daysBefore = (days: number) =>
  new Date(Date.parse(TODAY) - days * DAY).toISOString().slice(0, 10);

type Name = keyof Dict['specimen']['items'];
type Write = (base: Pick<Op, 'id' | 'stamp'>, state: HomeState) => Op;

/** Each condition of the card, by the item that shows it [Item card, The card by condition]. */
const ITEMS: readonly {
  name: Name;
  days: number;
  /** Days since each replacement, the newest first. */
  past: readonly number[];
  coefficients?: readonly (readonly [keyof Dict['specimen']['coefficients'], number])[];
  fields?: object;
}[] = [
  // Overdue, with everything there is to know.
  {
    name: 'osmosis',
    days: 180,
    past: [113, 214, 312, 413, 512, 614, 715, 818, 909, 1010, 1113, 1212],
    coefficients: [
      ['water', 0.7],
      ['people', 0.8],
    ],
    fields: { spareStock: 2, buyLink: 'https://www.rozetka.com.ua/ua/filter' },
  },
  // Due soon, with no spare.
  {
    name: 'battery',
    days: 365,
    past: [340, 700],
    fields: { spareStock: 0, buyLink: 'https://shop.example/cr123a' },
  },
  // OK, five levels down, with spares that are not tracked.
  { name: 'air', days: 180, past: [76, 260, 441] },
  // Replaced today.
  { name: 'bag', days: 90, past: [0, 92], fields: { spareStock: 3 } },
  // No data.
  { name: 'humidifier', days: 90, past: [], fields: { spareStock: 1 } },
];
const PRODUCTS: Record<Name, object> = {
  osmosis: { brand: 'Aquafilter', partNumber: 'PP-10-5M' },
  battery: { brand: 'Duracell', partNumber: 'CR123A' },
  air: { partNumber: 'F7-287×130' },
  bag: { brand: 'Bosch', partNumber: 'VB-30' },
  humidifier: { brand: 'Boneco' },
};

/** The writes a home of these comes from, the same as the app's own. */
function writesOf({ items, places, coefficients, product, note }: Dict['specimen']): Write[] {
  let last = 0;
  const next = () => idOf(++last);
  const writes: Write[] = [
    (base) => ({ ...base, op: 'home.create', home: { id: HOME, name: HOME, currency: 'UAH' } }),
  ];
  for (const { name, days, past, fields, coefficients: applied = [] } of ITEMS) {
    let parentId = HOME;
    places[name].forEach((level, i) => {
      const node = { id: next(), kind: i === 0 ? 'room' : 'place', parentId, name: level };
      writes.push((base) => ({ ...base, op: 'node.create', node }) as Op);
      parentId = node.id;
    });
    const coefficientIds = applied.map(([of, factor]) => {
      const coefficient = { id: next(), name: coefficients[of], factor, scope: 'item' as const };
      writes.push((base) => ({ ...base, op: 'coefficient.create', coefficient }));
      return coefficient.id;
    });
    const fitted = { ...PRODUCTS[name], ...(name === 'osmosis' && { productName: product }) };
    const item = {
      id: next(),
      kind: 'consumable',
      parentId,
      name: items[name],
      interval: { value: days, unit: 'days' },
      coefficientIds,
      ...fitted,
      ...fields,
    };
    writes.push((base) => ({ ...base, op: 'node.create', node: item }) as Op);
    past.forEach((before, i) => {
      const replacement = {
        id: next(),
        consumableId: item.id,
        date: daysBefore(before),
        product: fitted,
        ...(i % 3 !== 2 && before > 0 && { price: { amountMinor: 18900, currency: 'UAH' } }),
        ...(i === 1 && { note }),
      };
      writes.push((base) => ({ ...base, op: 'replacement.log', replacement }) as Op);
    });
  }
  return writes;
}

function homeOf(writes: readonly Write[]): HomeState {
  const nothing: HomeState = {
    homeId: HOME,
    home: null,
    nodes: {},
    replacements: {},
    labels: {},
    coefficients: {},
  };
  let clock = startClock('00000000000000E5');
  return writes.reduce((state, write, i) => {
    const sent = send(clock, Date.parse(TODAY) + i);
    clock = sent.clock;
    const result = apply(state, write({ id: idOf(i), stamp: sent.stamp }, state));
    return result.ok ? result.state : state;
  }, nothing);
}

type State = keyof Dict['specimen']['cardStates'];

/** The item card with every control it has, live, in each condition and state, and the form of a
 *  replacement in each of its variants [Item card]. */
export function SpecimenCard() {
  const [message, setMessage] = useState<Message>();
  const say = (next: Message) => setMessage((was) => follows(was, next));
  return (
    <WithForms say={say}>
      <LiveCard say={say} />
      <UndoMessage message={message} onClose={() => setMessage(undefined)} />
    </WithForms>
  );
}

const TAKEN: Answer = { ok: true };
const REFUSED: Answer = { ok: false, error: 'op.stampAhead' };

function LiveCard({ say }: { say: (message: Message) => void }) {
  const t = useT();
  const s = t.specimen;
  const [own, setOwn] = useState<readonly Write[]>([]);
  const state = useMemo(() => homeOf([...writesOf(s), ...own]), [s, own]);
  const list = supplies(state, HOME, TODAY);

  const [opened, setOpened] = useState<{ itemId: string; as?: State }>();
  const [isOpen, setOpen] = useState(false);
  const openForm = useOpenForm();
  const open = (itemId: string, as?: State) => {
    setOpened({ itemId, as });
    setOpen(true);
  };
  const nothing = () => {};
  const write = (made: Write) => {
    setOwn((before) => [...before, made]);
    return TAKEN;
  };

  /** `given` is what a variant has of its own. */
  const change = (
    replacement: Replacement,
    given: Partial<ComponentProps<typeof ReplacementForm>> = {},
  ) => {
    const { id: replacementId } = replacement;
    openForm(
      <ReplacementForm
        replacement={replacement}
        currency="UAH"
        onSave={(changed) =>
          write((base) => ({
            ...base,
            op: 'replacement.edit',
            replacementId,
            fields: { ...changed },
          }))
        }
        onDelete={() => {
          say({
            kind: 'deleted',
            name: t.replacement.of(date(replacement.date)),
            undo: () => write((base) => ({ ...base, op: 'replacement.restore', replacementId })),
          });
          return write((base) => ({ ...base, op: 'replacement.delete', replacementId }));
        }}
        {...given}
      />,
    );
  };
  const setFirstDate = (consumableId: string) => {
    const replacementId = crypto.randomUUID();
    openForm(
      <FirstDateForm
        onSave={(on) =>
          write((base, before) =>
            replaced(before, {
              ...base,
              replacementId,
              consumableId,
              doneBy: HOME,
              date: on,
              takeSpare: false,
            }),
          )
        }
      />,
    );
  };
  const [first] = list;
  const { id: ofItem, name: named } = first!.consumable;
  const newest = history(state, ofItem)[0];
  const variants: Record<keyof Dict['specimen']['formVariants'], () => void> = {
    fromHistory: () => change(newest!, { item: { id: ofItem, name: named, gone: false } }),
    ofDeleted: () => change(newest!, { item: { id: ofItem, name: named, gone: true } }),
    unknown: () => change({ ...newest!, product: {} }),
    refused: () => change(newest!, { onSave: () => REFUSED, onDelete: () => REFUSED }),
  };

  const others: Partial<Record<State, Shown>> = {
    loading: { kind: 'loading' },
    failed: { kind: 'failed', error: 'api.unavailable' },
    gone: { kind: 'gone' },
  };
  const notes: Partial<Record<State, ReactNode>> = {
    waiting: <Waiting />,
    refused: <ChangeError change="replaced" error="op.stampAhead" onStep={nothing} />,
    unsaved: <ChangeError change="replaced" error="api.unavailable" onStep={nothing} />,
  };
  function replace(itemId: string, name: string, onUndone: () => void) {
    const replacementId = crypto.randomUUID();
    const log = (base: Pick<Op, 'id' | 'stamp'>, before: HomeState) =>
      replaced(before, { ...base, replacementId, consumableId: itemId, doneBy: HOME, date: TODAY });
    setOwn([...own, log]);
    say({
      kind: 'replaced',
      name,
      undo: () => {
        setOwn((made) => [...made, (base, before) => undoReplaced(log(base, before), base)]);
        onUndone();
      },
    });
  }

  return (
    <Section title={s.sheets}>
      <div className="grid items-start gap-20 docked:grid-cols-[1fr_22.5rem]">
        <div className="flex flex-col gap-16">
          <Rows>
            {list.map(({ consumable: { id, name }, wear, path }) => (
              <ItemRow
                key={id}
                name={name}
                path={path.map((level) => state.nodes[level]!.value.name)}
                partNumber={toFit(state, id).partNumber}
                wear={wear}
                href={`#${id}`}
                open={isOpen && opened?.itemId === id}
                onClick={(event) => {
                  event.preventDefault();
                  open(id);
                }}
              />
            ))}
          </Rows>
          <div className="flex flex-wrap gap-12">
            {(Object.keys(s.cardStates) as State[]).map((as) => (
              <Button
                key={as}
                variant="secondary"
                label={s.cardStates[as]}
                onClick={() => open(ofItem, as)}
              />
            ))}
            {newest &&
              (Object.keys(variants) as (keyof typeof variants)[]).map((variant) => (
                <Button
                  key={variant}
                  variant="secondary"
                  label={s.formVariants[variant]}
                  onClick={variants[variant]}
                />
              ))}
          </div>
        </div>
        {opened && (
          <ItemCard
            key={`${opened.itemId} ${opened.as}`}
            itemId={opened.itemId}
            shown={(opened.as && others[opened.as]) ?? { kind: 'item', state }}
            open={isOpen}
            today={TODAY}
            note={opened.as && notes[opened.as]}
            onReplaced={(name, onUndone) => replace(opened.itemId, name, onUndone)}
            onClose={() => setOpen(false)}
            onEdit={nothing}
            onChange={change}
            onSetDate={() => setFirstDate(opened.itemId)}
            onOpen={change}
          />
        )}
      </div>
    </Section>
  );
}
