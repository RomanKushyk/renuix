import type { HomeState, Op, TreeNode } from '@renuix/core';
import { useEffect, useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { firstOn, orName, write } from '../item/change-replacement';
import { ItemFields } from '../item/item-fields';
import { Choices } from '../parts/choices';
import { Field } from '../parts/field';
import { FormSheet, type Refused, useMistakes, useTypedForm } from '../parts/form';
import { PlaceField, placesOf } from '../parts/place-field';
import { usePersonId } from '../session';
import { useLand } from '../shell/landing';
import { useChanged } from '../shell/undo';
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
}) {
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
      onAgain={retry}
      returnTo={orName}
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

/** Changes a room, a place, a device, a part or an item. */
export function ChangeNode({
  node,
  typed,
}: {
  /** As it was when the form was opened. */
  node: TreeNode;
  typed?: Partial<Texts>;
}) {
  const home = useMyHome();
  const land = useLand();
  const changed = useChanged();
  const doneBy = usePersonId()!;
  const { id, kind, name: named, parentId } = node;
  const [was] = useState(() => valuesOf(home.state, node));
  return (
    <NodeForm
      id={id}
      start={{ ...textsOf(was), kind, name: named, place: kind === 'room' ? '' : parentId }}
      typed={typed}
      hasDate={canDate(home, id)}
      onSave={(values) => {
        // Deleted elsewhere meanwhile, it would take the change and show it nowhere.
        if (home.state.nodes[id]?.deleted) return { ok: false, error: 'op.targetNotFound' };
        const { name } = values;
        const to = kind === 'room' ? parentId : values.place;
        const done = change({ home, doneBy, node, was, values, parentId: to });
        if (done.ok && to !== parentId) land({ kind: 'moved', id, name, parentId: to });
        else if (done.ok && done.isChanged) changed();
        return done;
      }}
    />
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
