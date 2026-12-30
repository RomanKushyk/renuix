import type { HomeState, Op, TreeNode } from '@renuix/core';
import { useQueryClient } from '@tanstack/react-query';
import { type ComponentProps, useContext, useEffect, useMemo, useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { myHomeNow, useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { firstOn, nameBehind, orName, write } from '../item/change-replacement';
import { ItemFields } from '../item/item-fields';
import { Choices } from '../parts/choices';
import { Field } from '../parts/field';
import { FormPlace, FormSheet, type Refused, useMistakes, useTypedForm } from '../parts/form';
import { PlaceField, placesOf } from '../parts/place-field';
import { WithScan } from '../scan/barcode-field';
import { usePersonId } from '../session';
import { useLand } from '../shell/landing';
import { useChanged, useShowUndo } from '../shell/undo';
import { DeleteQuestion, insideOf, isSameSum } from './deleting';
import {
  INSIDE,
  type ItemValues,
  type Saved,
  type Texts,
  changedIn,
  hasNoDate,
  itemOf,
  madeWith,
  schemaOf,
  textsOf,
  typedIn,
  valuesOf,
} from './node-values';

type Done = ReturnType<typeof write> & { change?: Refused['change'] };

/** The name of a thing and where it stands, and what an item has besides [Forms and organising]. */
function NodeForm({
  id,
  start,
  typed,
  isNew = false,
  hasDate = true,
  onSave,
  onDelete,
  returnTo = orName,
}: {
  /** Of a thing that exists: it cannot go into itself. */
  id?: string;
  start: Texts;
  /** What was typed before, when it was refused or lost. */
  typed?: Partial<Texts>;
  isNew?: boolean;
  /** Whether an item can be told when it was last replaced. */
  hasDate?: boolean;
  onSave: (values: Saved) => Done;
  /** False when it asks first. */
  onDelete?: () => boolean | Refused;
} & Pick<ComponentProps<typeof FormSheet>, 'returnTo'>) {
  const t = useT();
  const { state, retry } = useMyHome();
  const isRoom = start.kind === 'room';
  const places = isRoom ? [] : placesOf(state, { kind: start.kind, id });
  // One deleted meanwhile is no place any more, and the field shows none.
  const isPlace = (place: string) => isRoom || places.some((one) => one.id === place);
  const form = useTypedForm(schemaOf(isPlace, hasDate), start);
  const { control, register, reset, setError } = form;
  const mistake = useMistakes(form);
  // Set over the ones it began with, so that closed again it is offered back.
  const [given] = useState(() => typed && { ...start, ...typed });
  useEffect(() => {
    if (given) reset(given, { keepDefaultValues: true });
  }, [given, reset]);
  const [kind, name] = useWatch({ control, name: ['kind', 'name'] });

  const { kinds, ...words } = t.thing;
  const about: { title: string; change: string; hint?: string } = kinds[kind];
  return (
    <WithScan form={form} returnTo={returnTo}>
      <FormSheet
        form={form}
        title={about[isNew ? 'title' : 'change']}
        name={name}
        save={isNew ? t.add : t.save}
        onSave={(values) => {
          const done = onSave(values);
          if (done.ok) return true;
          const field = (Object.keys(start) as (keyof Texts)[]).find((one) => one === done.field);
          if (field === undefined)
            return { change: done.change ?? (isNew ? 'created' : 'edited'), error: done.error };
          setError(field, { message: done.error });
          return false;
        }}
        onDelete={onDelete}
        onAgain={() => retry(id)}
        returnTo={returnTo}
      >
        {isNew && kind !== 'room' && (
          <Controller
            control={control}
            name="kind"
            render={({ field }) => (
              <Choices
                form
                name={words.whatToAdd}
                value={kind}
                onChange={field.onChange}
                options={INSIDE.map((value) => ({ value, label: kinds[value].name }))}
                hint={about.hint}
              />
            )}
          />
        )}
        <Field label={words.name} {...register('name')} error={mistake('name')} />
        {!isRoom && (
          <Controller
            control={control}
            name="place"
            render={({ field }) => (
              <PlaceField
                label={words.where}
                value={field.value}
                onChange={field.onChange}
                places={places}
                error={mistake('place')}
              />
            )}
          />
        )}
        {kind === 'consumable' && (
          <ItemFields form={form} isNew={isNew} hasDate={hasDate} ticked={start.coefficientIds} />
        )}
      </FormSheet>
    </WithScan>
  );
}

/** Adds a room, or what stands in `place`: an item, unless another kind is chosen. */
export function AddNode({
  place,
  typed,
  lost,
}: {
  /** Empty where it is still to be chosen; none for a room. */
  place?: string;
  typed?: Partial<Texts>;
  /** What was stored in a place that is gone: under the same kind it is moved, not added twice. */
  lost?: TreeNode;
}) {
  const home = useMyHome();
  const land = useLand();
  const doneBy = usePersonId()!;
  const [was] = useState(() => lost && valuesOf(home.state, lost));
  return (
    <NodeForm
      isNew
      start={{
        ...textsOf(),
        kind: place === undefined ? 'room' : 'consumable',
        name: '',
        place: place ?? '',
      }}
      typed={typed}
      hasDate={!lost || canDate(home, lost.id)}
      onSave={(values) => {
        const { kind, name } = values;
        const parentId = kind === 'room' ? home.state.homeId : values.place;
        // Deleted by somebody since, it would stay so wherever it was moved.
        if (lost?.kind === kind && !home.state.nodes[lost.id]?.deleted) {
          const done = change({ home, doneBy, node: lost, was, values, parentId });
          if (done.ok) land({ kind: 'added', id: lost.id, name, parentId });
          return done;
        }
        const id = crypto.randomUUID();
        const node = { id, parentId, name };
        const done = write(home, (base) => ({
          ...base,
          op: 'node.create',
          node:
            values.kind === 'consumable'
              ? { ...itemOf(values), ...node, kind: values.kind }
              : { ...node, kind: values.kind },
        }));
        if (!done.ok) return done;
        // It is the server alone that can refuse this one, and then the row says so.
        if (values.kind === 'consumable' && values.date)
          write(home, firstOn(id, values.date, doneBy));
        land({ kind: 'added', id, name, parentId });
        return done;
      }}
    />
  );
}

/** The link of a thing on the screen: its row, or the heading of a place. */
const rowOf = (id: string) => document.querySelector<HTMLElement>(`main [data-nodes~="${id}"] a`);

/** Changes a room, a place, a device, a part or an item, or deletes it. */
export function ChangeNode({
  node,
  typed,
  returnTo = orName,
}: {
  /** As it was when the form was opened. */
  node: TreeNode;
  typed?: Partial<Texts>;
} & Pick<ComponentProps<typeof NodeForm>, 'returnTo'>) {
  const home = useMyHome();
  const land = useLand();
  const changed = useChanged();
  const showUndo = useShowUndo();
  const t = useT();
  const doneBy = usePersonId()!;
  const { id, kind, name: named, parentId } = node;
  const [was] = useState(() => valuesOf(home.state, node));

  // The question stands in the form's place, and the form is held under it with what was typed.
  const place = useContext(FormPlace);
  const queryClient = useQueryClient();
  const [asked, setAsked] = useState<{ turn: number; state: HomeState }>();
  const [isAsking, setIsAsking] = useState(false);
  if (isAsking && !place.open) setIsAsking(false);
  // It says what the tick takes out by now, and what it said last once the thing is gone or it closes.
  else if (isAsking && asked && asked.state !== home.state && !home.state.nodes[id]?.deleted)
    setAsked({ ...asked, state: home.state });
  const inside = useMemo(() => asked && insideOf(asked.state, id), [asked, id]);

  /** `error` is why the undo was refused when it was pressed before. */
  const offerUndo = (more?: string, error?: string) =>
    showUndo(
      {
        kind: 'deleted',
        name: named,
        more,
        error,
        undo: () => {
          if (error) home.retry();
          const done = home.change((base) => ({ ...base, op: 'node.restore', nodeId: id }));
          if (!done.ok) return offerUndo(more, done.error);
          // The message goes, and what had the focus before it may be gone too.
          requestAnimationFrame(() => (rowOf(id) ?? nameBehind())?.focus({ preventScroll: true }));
        },
      },
      (now) => now.nodes[id]?.deleted === true,
    );
  /** At a press, not at the last render: "Try again" has just brought back what was held. Deleted by
   *  another device, a thing takes no change, and that device's answer about the prices stands. */
  const now = () => {
    const state = myHomeNow(queryClient);
    return { state, isDeleted: state.nodes[id]?.deleted === true };
  };
  const isGone: Refused = { change: 'deleted', error: 'op.targetNotFound' };
  function erase(items: number, isTicked = false): true | Refused {
    const done = write(home, (base) => ({
      ...base,
      op: 'node.delete',
      nodeId: id,
      ...(isTicked && { removedFromSpending: true }),
    }));
    if (!done.ok) return { change: 'deleted', error: done.error };
    offerUndo(items > 0 ? t.undo.inside(items) : undefined);
    return true;
  }
  function askOrErase() {
    const { state, isDeleted } = now();
    if (isDeleted) return isGone;
    const { items, paid } = insideOf(state, id);
    if (paid.length === 0) return erase(items);
    setAsked((last) => ({ turn: (last?.turn ?? 0) + 1, state }));
    setIsAsking(true);
    return false;
  }

  const form = (
    <NodeForm
      id={id}
      start={{ ...textsOf(was), kind, name: named, place: kind === 'room' ? '' : parentId }}
      typed={typed}
      returnTo={returnTo}
      hasDate={canDate(home, id)}
      onSave={(values) => {
        // Deleted elsewhere meanwhile, it would take the change and show it nowhere.
        const { state, isDeleted } = now();
        if (isDeleted) return { ok: false, error: 'op.targetNotFound' };
        const { name } = values;
        const to = kind === 'room' ? parentId : values.place;
        const done = change({ home: { ...home, state }, doneBy, node, was, values, parentId: to });
        if (done.ok && to !== parentId) land({ kind: 'moved', id, name, parentId: to });
        else if (done.ok && done.isChanged) changed();
        return done;
      }}
      // Without the history nobody knows whether there are prices to ask about.
      onDelete={home.reads.replacements.known ? askOrErase : undefined}
    />
  );
  return (
    <>
      <FormPlace value={{ ...place, open: place.open && !isAsking }}>{form}</FormPlace>
      {asked && inside && (
        <DeleteQuestion
          key={asked.turn}
          open={place.open && isAsking}
          name={named}
          inside={inside}
          returnTo={returnTo}
          onDelete={(isTicked) => {
            const { state, isDeleted } = now();
            if (isDeleted) return isGone;
            const { items, paid } = insideOf(state, id);
            if (isTicked && !isSameSum(paid, inside.paid)) return false;
            const done = erase(items, isTicked);
            if (done === true) place.onLeave();
            return done;
          }}
          onAgain={() => home.retry(id)}
          onKeep={() => setIsAsking(false)}
        />
      )}
    </>
  );
}

/** Without the history nobody knows whether an item has a date already. */
const canDate = ({ reads, state }: ReturnType<typeof useMyHome>, id: string) =>
  reads.replacements.known && hasNoDate(state, id);

/** Up to three changes, for the server may take one and refuse the next. What is the same is not sent:
 *  a move with no key would put the thing last, and a product or a count would be a new one. */
function change({
  home,
  doneBy,
  node: { id: nodeId, name, parentId: from },
  was,
  values,
  parentId,
}: {
  home: ReturnType<typeof useMyHome>;
  doneBy: string;
  node: TreeNode;
  /** What an item had when the form was opened. */
  was?: ItemValues;
  values: Saved;
  parentId: string;
}): Done & { isChanged?: boolean } {
  const item = values.kind === 'consumable' ? values : undefined;
  const now = home.state.nodes[nodeId]?.value;
  const ticked = now?.kind === 'consumable' ? now.coefficientIds : undefined;
  const fields = {
    ...(values.name !== name && { name: values.name }),
    ...(item && was && changedIn(item, was, ticked)),
  };
  const steps: { change?: Refused['change']; make: Parameters<typeof write>[1] }[] = [];
  if (Object.keys(fields).length > 0)
    steps.push({ make: (base) => ({ ...base, op: 'node.update', nodeId, fields }) });
  if (parentId !== from)
    steps.push({
      change: 'moved',
      make: (base) => ({ ...base, op: 'node.move', nodeId, parentId }),
    });
  if (item?.date && canDate(home, nodeId))
    steps.push({ change: 'replaced', make: firstOn(nodeId, item.date, doneBy) });
  for (const { change, make } of steps) {
    const done = write(home, make);
    if (!done.ok) return { ...done, change };
  }
  return { ok: true, isChanged: steps.length > 0 };
}

/** The form a change of one of these was made in, with what was typed; undefined for any other. `all`
 *  is whatever of the same thing did not go through, for one save may be several changes. */
export function nodeFormFor(op: Op, all: readonly Op[], state: HomeState) {
  if (op.op === 'node.create') {
    const { id, kind, parentId } = op.node;
    const lost = state.nodes[id]?.value;
    // It may have another name since.
    const { name } = lost ?? op.node;
    const values =
      (lost && valuesOf(state, lost)) ??
      (op.node.kind === 'consumable' ? madeWith(op.node) : undefined);
    const typed = { kind, name, ...(values && textsOf(values)), ...typedIn(all, state) };
    return <AddNode place={kind === 'room' ? undefined : parentId} typed={typed} lost={lost} />;
  }
  if (op.op !== 'node.update' && op.op !== 'node.move') return undefined;
  const kept = state.nodes[op.nodeId];
  if (!kept || kept.deleted) return undefined;
  return <ChangeNode node={kept.value} typed={typedIn(all, state)} />;
}
