import type { HomeState, Op, TreeNode } from '@renuix/core';
import { useEffect, useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import * as z from 'zod';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { orName, write } from '../item/change-replacement';
import { Choices } from '../parts/choices';
import { Field } from '../parts/field';
import { FormSheet, type Refused, useMistakes, useTypedForm } from '../parts/form';
import { PlaceField, placesOf } from '../parts/place-field';
import { useLand } from '../shell/landing';
import { useChanged } from '../shell/undo';
import { typedName } from '../typed';

/** What stands in a room; an item has a form of its own. All three go into the same places. */
const INSIDE = ['place', 'device', 'part'] as const;
const KINDS = ['room', ...INSIDE] as const;
type Kind = (typeof KINDS)[number];

interface Values {
  readonly kind: Kind;
  readonly name: string;
  /** Empty for a room, which stands in the home. */
  readonly place: string;
}

/** The name of a thing and where it stands [Forms and organising]. */
function NodeForm({
  id,
  start,
  typed,
  isNew = false,
  onSave,
}: {
  /** Of a thing that exists: it cannot go into itself. */
  id?: string;
  start: Values;
  /** What was typed before, when it was refused or lost. */
  typed?: Partial<Values>;
  isNew?: boolean;
  onSave: (values: Values) => ReturnType<typeof write> & { change?: Refused['change'] };
}) {
  const t = useT();
  const { state, retry } = useMyHome();
  const isRoom = start.kind === 'room';
  const places = isRoom ? [] : placesOf(state, { kind: start.kind, id });
  // One deleted meanwhile is no place any more, and the field shows none.
  const isPlace = (place: string) => isRoom || places.some((one) => one.id === place);
  const form = useTypedForm(
    z.object({ kind: z.enum(KINDS), name: typedName, place: z.string().refine(isPlace, 'place') }),
    start,
  );
  const { control, register, reset, setError } = form;
  const mistake = useMistakes(form);
  // Set over the ones it began with, so that closed again it is offered back.
  const [given] = useState(() => typed && { ...start, ...typed });
  useEffect(() => {
    if (given) reset(given, { keepDefaultValues: true });
  }, [given, reset]);
  const [kind, name] = useWatch({ control, name: ['kind', 'name'] });

  const { kinds, ...words } = t.thing;
  return (
    <FormSheet
      form={form}
      title={kinds[kind][isNew ? 'title' : 'change']}
      name={name}
      save={isNew ? t.add : t.save}
      onSave={(values) => {
        const done = onSave(values);
        if (done.ok) return true;
        if (done.field !== 'name')
          return { change: done.change ?? (isNew ? 'created' : 'edited'), error: done.error };
        setError('name', { message: done.error });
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
              hint={kinds[kind].hint}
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
    </FormSheet>
  );
}

/** Adds a room, or what stands in `place`. */
export function AddNode({
  place,
  typed,
  lost,
}: {
  place?: string;
  typed?: Partial<Values>;
  /** What was stored in a place that is gone: under the same kind it is moved, not added twice. */
  lost?: TreeNode;
}) {
  const home = useMyHome();
  const land = useLand();
  return (
    <NodeForm
      isNew
      start={{ kind: place === undefined ? 'room' : 'place', name: '', place: place ?? '' }}
      typed={typed}
      onSave={({ kind, name, place: chosen }) => {
        const parentId = kind === 'room' ? home.state.homeId : chosen;
        // Deleted by somebody since, it would stay so wherever it was moved.
        if (lost?.kind === kind && !home.state.nodes[lost.id]?.deleted) {
          const done = change(home, lost, { name, parentId });
          if (done.ok) land({ kind: 'added', id: lost.id, name, parentId });
          return done;
        }
        const id = crypto.randomUUID();
        const done = write(home, (base) => ({
          ...base,
          op: 'node.create',
          node: { id, kind, parentId, name },
        }));
        if (done.ok) land({ kind: 'added', id, name, parentId });
        return done;
      }}
    />
  );
}

/** Changes a room, a place, a device or a part. */
export function ChangeNode({
  node,
  typed,
}: {
  /** As it was when the form was opened. */
  node: TreeNode;
  typed?: Partial<Values>;
}) {
  const home = useMyHome();
  const land = useLand();
  const changed = useChanged();
  const { id, kind, parentId } = node;
  if (kind === 'consumable') return null;
  return (
    <NodeForm
      id={id}
      start={{ kind, name: node.name, place: kind === 'room' ? '' : parentId }}
      typed={typed}
      onSave={({ name, place }) => {
        // Deleted elsewhere meanwhile, it would take the change and show it nowhere.
        if (home.state.nodes[id]?.deleted) return { ok: false, error: 'op.targetNotFound' };
        const to = kind === 'room' ? parentId : place;
        const done = change(home, node, { name, parentId: to });
        if (done.ok && to !== parentId) land({ kind: 'moved', id, name, parentId: to });
        else if (done.ok && name !== node.name) changed();
        return done;
      }}
    />
  );
}

/** Two changes, for the server may take the name and refuse the place. A place that is the same is not
 *  sent: a move with no key would put the thing last. */
function change(
  home: ReturnType<typeof useMyHome>,
  { id: nodeId, ...was }: TreeNode,
  { name, parentId }: Pick<TreeNode, 'name' | 'parentId'>,
) {
  if (name !== was.name) {
    const done = write(home, (base) => ({ ...base, op: 'node.update', nodeId, fields: { name } }));
    if (!done.ok) return done;
  }
  if (parentId === was.parentId) return { ok: true as const };
  const done = write(home, (base) => ({ ...base, op: 'node.move', nodeId, parentId }));
  return done.ok ? done : { ...done, change: 'moved' as const };
}

/** The form a change of one of these was made in, with what was typed; undefined for any other. */
export function nodeFormFor(op: Op, state: HomeState) {
  if (op.op === 'node.create') {
    const { id, kind, parentId } = op.node;
    if (kind === 'consumable') return undefined;
    const lost = state.nodes[id]?.value;
    // It may have another one since.
    const { name } = lost ?? op.node;
    if (kind === 'room') return <AddNode typed={{ name }} lost={lost} />;
    return <AddNode place={parentId} typed={{ kind, name }} lost={lost} />;
  }
  if (op.op !== 'node.update' && op.op !== 'node.move') return undefined;
  const kept = state.nodes[op.nodeId];
  if (!kept || kept.deleted || kept.value.kind === 'consumable') return undefined;
  const node = kept.value;
  if (op.op === 'node.move')
    return (
      // Where it was moved to may be gone, and then nothing is chosen.
      <ChangeNode node={node} typed={{ place: node.parentId === op.parentId ? '' : op.parentId }} />
    );
  const { name } = op.fields;
  return <ChangeNode node={node} typed={typeof name === 'string' ? { name } : {}} />;
}
