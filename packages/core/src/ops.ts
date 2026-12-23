// The op vocabulary of `POST /mutations` and the phone's queue, and the one `apply` both run
// (Op model and merge). Keys, never prose: a refused op names the rule it broke.
import * as z from 'zod';

import {
  CoefficientSchema,
  HomeSchema,
  LabelSchema,
  NodeSchema,
  ReplacementSchema,
  type Coefficient,
  type Home,
  type Label,
  type Replacement,
  type TreeNode,
} from './entities';
import { StampSchema, receive, send, startClock, type Clock, type Stamp } from './hlc';
import { checkNesting, type NodeKind } from './nesting';
import { isWithin, rekey } from './tree';

const Id = ReplacementSchema.shape.id;
// Field name to value; `null` clears an optional field. The merged entity is validated in `apply`.
const Fields = z.record(z.string(), z.unknown());
const base = { id: Id, stamp: StampSchema };

/** False for what PostgreSQL cannot store: a NUL, or half of a surrogate pair. */
const isStorable = (text: string) => !text.includes('\0') && !/[\ud800-\udfff]/u.test(text);

interface Text {
  readonly path: string[];
  readonly text: string;
}
/** Every text in a value, with the path of its field. */
const textsOf = (value: unknown, path: string[] = []): Text[] => {
  if (typeof value === 'string') return [{ path, text: value }];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, v]) => textsOf(v, [...path, key]));
};

// A column of Aurora DSQL holds 1 MiB, and a character of a string takes 3 bytes at most. No stored
// field nests deeper than an op's own few levels.
const MAX_LENGTH = 64 * 1024;
const isShallow = (value: unknown, levels = 8): boolean =>
  typeof value !== 'object' ||
  value === null ||
  (levels > 0 && Object.values(value).every((v) => isShallow(v, levels - 1)));
const lengthOf = (value: unknown) => JSON.stringify(value).length;

const AnyOp = z.discriminatedUnion('op', [
  // Strict here and not in `HomeSchema`, which a stored home must still pass after losing a field.
  z.strictObject({
    ...base,
    op: z.literal('home.create'),
    home: z.strictObject(HomeSchema.shape),
  }),
  z.strictObject({ ...base, op: z.literal('home.update'), fields: Fields }),
  z.strictObject({ ...base, op: z.literal('node.create'), node: NodeSchema }),
  z.strictObject({ ...base, op: z.literal('node.update'), nodeId: Id, fields: Fields }),
  z.strictObject({
    ...base,
    op: z.literal('node.move'),
    nodeId: Id,
    parentId: Id,
    sortKey: z.string().min(1).optional(),
  }),
  z.strictObject({
    ...base,
    op: z.literal('node.delete'),
    nodeId: Id,
    removedFromSpending: z.boolean().optional(),
  }),
  z.strictObject({ ...base, op: z.literal('node.restore'), nodeId: Id }),
  z.strictObject({ ...base, op: z.literal('replacement.log'), replacement: ReplacementSchema }),
  z.strictObject({ ...base, op: z.literal('replacement.edit'), replacementId: Id, fields: Fields }),
  z.strictObject({ ...base, op: z.literal('replacement.delete'), replacementId: Id }),
  z.strictObject({ ...base, op: z.literal('replacement.restore'), replacementId: Id }),
  z.strictObject({ ...base, op: z.literal('label.create'), label: LabelSchema }),
  z.strictObject({
    ...base,
    op: z.literal('label.point'),
    token: LabelSchema.shape.token,
    nodeId: Id,
  }),
  z.strictObject({ ...base, op: z.literal('coefficient.create'), coefficient: CoefficientSchema }),
  z.strictObject({
    ...base,
    op: z.literal('coefficient.update'),
    coefficientId: Id,
    fields: Fields,
  }),
  z.strictObject({ ...base, op: z.literal('coefficient.delete'), coefficientId: Id }),
  z.strictObject({ ...base, op: z.literal('coefficient.restore'), coefficientId: Id }),
]);
// What the server can never store must not enter a phone's queue: it would stop there.
// The path names the field, so a form shows the key under it. The size is the whole op's: the
// longest text answers for it.
export const OpSchema = AnyOp.superRefine((op, ctx) => {
  const refuse = (message: string, path: string[]) =>
    ctx.addIssue({ code: 'custom', message, path });
  if (!isShallow(op)) return refuse('op.tooLarge', []);
  const texts = textsOf(op);
  if (lengthOf(op) > MAX_LENGTH) {
    // Each is measured once: an op this large may hold any number of them.
    const longest = texts
      .map(({ path, text }) => ({ path, length: lengthOf(text) }))
      .reduce((a, b) => (b.length > a.length ? b : a));
    return refuse('op.tooLarge', longest.path);
  }
  for (const { path, text } of texts) if (!isStorable(text)) refuse('op.unstorableText', path);
});

export type Op = z.infer<typeof OpSchema>;

/** A stored record: its fields, whether it is deleted, and the stamp that last wrote each. */
export interface Entry<T> {
  readonly value: T;
  readonly deleted: boolean;
  readonly stamps: Readonly<Record<string, Stamp>>;
}

/** One home's records. Deleted ones stay, so a late edit or a replay cannot bring them back. */
export interface HomeState {
  readonly homeId: string;
  /** Null until the home's own create has been applied. */
  readonly home: Entry<Home> | null;
  readonly nodes: Readonly<Record<string, Entry<TreeNode>>>;
  readonly replacements: Readonly<Record<string, Entry<Replacement>>>;
  /** By token: a printed label keeps its token for life and is re-pointed, never re-created. */
  readonly labels: Readonly<Record<string, Entry<Label>>>;
  readonly coefficients: Readonly<Record<string, Entry<Coefficient>>>;
}

export type ApplyResult = { ok: true; state: HomeState } | { ok: false; error: string };

export function emptyHome(homeId: string): HomeState {
  return {
    homeId: Id.parse(homeId),
    home: null,
    nodes: {},
    replacements: {},
    labels: {},
    coefficients: {},
  };
}

const DELETED = 'deleted';
// Identity, place in the tree and a delete's answer: an update never writes them. A move writes
// the parent and the sort key together, since a sort key orders one parent's children; a reorder is
// a move.
const FIXED = new Set(['id', 'kind', 'parentId', 'sortKey', 'consumableId', 'removedFromSpending']);
const writable = (schema: z.ZodObject) =>
  new Set(Object.keys(schema.shape).filter((k) => !FIXED.has(k)));
const HOME_FIELDS = writable(HomeSchema);
const [ContainerSchema, ConsumableSchema] = NodeSchema.options;
const CONTAINER_FIELDS = writable(ContainerSchema);
const CONSUMABLE_FIELDS = writable(ConsumableSchema);
const REPLACEMENT_FIELDS = writable(ReplacementSchema);
const COEFFICIENT_FIELDS = writable(CoefficientSchema);

const get = <T>(records: Readonly<Record<string, T>>, id: string): T | undefined =>
  Object.hasOwn(records, id) ? records[id] : undefined;

const refuse = (error: string): ApplyResult => ({ ok: false, error });

// The key field is written only by the op that created the record, so its stamp names that op.
const created = (state: HomeState, entry: Entry<unknown>, stamp: Stamp, key = 'id'): ApplyResult =>
  entry.stamps[key] === stamp ? { ok: true, state } : refuse('op.idTaken');

/** Each field takes the op's value only when the op's stamp is later than the field's own. */
function write<T>(entry: Entry<T> | undefined, fields: Record<string, unknown>, stamp: Stamp) {
  const value: Record<string, unknown> = { ...entry?.value };
  const stamps: Record<string, Stamp> = { ...entry?.stamps };
  let deleted = entry?.deleted ?? false;
  for (const [key, v] of Object.entries(fields)) {
    const current = stamps[key];
    if (current !== undefined && stamp <= current) continue;
    stamps[key] = stamp;
    if (key === DELETED) deleted = v === true;
    else if (v === null) delete value[key];
    else value[key] = v;
  }
  return { value, deleted, stamps };
}

/** A domain rule's key when one failed, else a generic one: Zod's own messages are never shown. */
function validated<T>(
  schema: z.ZodType<T>,
  value: unknown,
  otherwise = 'op.invalidEntity',
): { data: T } | { error: string } {
  const parsed = schema.safeParse(value);
  if (parsed.success) return { data: parsed.data };
  const rule = parsed.error.issues.find((i) => i.code === 'custom');
  return { error: rule?.message ?? otherwise };
}

/** The op in an untrusted value, or the key of what is wrong with it. */
export function parseOp(input: unknown): { ok: true; op: Op } | { ok: false; error: string } {
  const parsed = validated(OpSchema, input, 'op.invalid');
  return 'error' in parsed ? { ok: false, error: parsed.error } : { ok: true, op: parsed.data };
}

function parentError(state: HomeState, parentId: string, kind: NodeKind): string | null {
  if (parentId === state.homeId) return checkNesting('home', kind);
  const parent = get(state.nodes, parentId);
  // A deleted subtree still takes writes: they stay dead with it and return when it does.
  if (!parent) return 'op.parentNotFound';
  return checkNesting(parent.value.kind, kind);
}

function putHome(state: HomeState, entry: ReturnType<typeof write>): ApplyResult {
  const checked = validated(HomeSchema, entry.value);
  if ('error' in checked) return refuse(checked.error);
  return { ok: true, state: { ...state, home: { ...entry, value: checked.data } } };
}

function putNode(state: HomeState, entry: ReturnType<typeof write>): ApplyResult {
  const checked = validated(NodeSchema, entry.value);
  if ('error' in checked) return refuse(checked.error);
  const node = { ...entry, value: checked.data };
  return { ok: true, state: { ...state, nodes: { ...state.nodes, [node.value.id]: node } } };
}

function putLabel(state: HomeState, entry: ReturnType<typeof write>): ApplyResult {
  const checked = validated(LabelSchema, entry.value);
  if ('error' in checked) return refuse(checked.error);
  const label = { ...entry, value: checked.data };
  return { ok: true, state: { ...state, labels: { ...state.labels, [label.value.token]: label } } };
}

function putReplacement(state: HomeState, entry: ReturnType<typeof write>): ApplyResult {
  const checked = validated(ReplacementSchema, entry.value);
  if ('error' in checked) return refuse(checked.error);
  const replacement = { ...entry, value: checked.data };
  const replacements = { ...state.replacements, [replacement.value.id]: replacement };
  return { ok: true, state: { ...state, replacements } };
}

function putCoefficient(state: HomeState, entry: ReturnType<typeof write>): ApplyResult {
  const checked = validated(CoefficientSchema, entry.value);
  if ('error' in checked) return refuse(checked.error);
  const coefficient = { ...entry, value: checked.data };
  const coefficients = { ...state.coefficients, [coefficient.value.id]: coefficient };
  return { ok: true, state: { ...state, coefficients } };
}

// A day comes first at UTC+14 (Pacific/Kiritimati): by that day nobody is refused their own today.
const FIRST_ZONE = 14 * 3_600_000;

// Read off the op, not the merged record, so the answer is the same in any arrival order.
/** True for a date that had come nowhere on Earth when the op was stamped. */
function isInFuture(date: unknown, stamp: Stamp): boolean {
  const { data } = ReplacementSchema.shape.date.safeParse(date);
  const latest = new Date(Date.parse(stamp.slice(0, 24)) + FIRST_ZONE).toISOString().slice(0, 10);
  return data !== undefined && data > latest;
}

const onlyWritable = (fields: Record<string, unknown>, allowed: Set<string>) =>
  Object.keys(fields).every((key) => allowed.has(key));

/** The state after `op`, or the key of the rule it breaks; `state` is never changed. */
export function apply(state: HomeState, op: Op): ApplyResult {
  switch (op.op) {
    case 'home.create': {
      if (op.home.id !== state.homeId) return refuse('op.targetNotFound');
      if (state.home) return created(state, state.home, op.stamp);
      return putHome(state, write(undefined, { ...op.home, [DELETED]: false }, op.stamp));
    }
    case 'home.update': {
      if (!state.home) return refuse('op.targetNotFound');
      if (!onlyWritable(op.fields, HOME_FIELDS)) return refuse('op.fieldNotWritable');
      return putHome(state, write(state.home, op.fields, op.stamp));
    }
    case 'node.create': {
      const existing = get(state.nodes, op.node.id);
      if (existing) return created(state, existing, op.stamp);
      // A parent id equal to the home's means the home, so no node may take it.
      if (op.node.id === state.homeId) return refuse('op.idTaken');
      const error = parentError(state, op.node.parentId, op.node.kind);
      if (error) return refuse(error);
      return putNode(state, write(undefined, { ...op.node, [DELETED]: false }, op.stamp));
    }
    case 'node.update': {
      const node = get(state.nodes, op.nodeId);
      if (!node) return refuse('op.targetNotFound');
      const allowed = node.value.kind === 'consumable' ? CONSUMABLE_FIELDS : CONTAINER_FIELDS;
      if (!onlyWritable(op.fields, allowed)) return refuse('op.fieldNotWritable');
      return putNode(state, write(node, op.fields, op.stamp));
    }
    case 'node.move': {
      const node = get(state.nodes, op.nodeId);
      if (!node) return refuse('op.targetNotFound');
      const current = node.stamps.parentId;
      // A replay or an older move changes nothing; a sort key belongs to the parent it came with.
      if (current !== undefined && op.stamp <= current) return { ok: true, state };
      if (op.parentId === op.nodeId) return refuse('nesting.ownParent');
      if (isWithin(state, op.parentId, op.nodeId)) return refuse('nesting.ownDescendant');
      const error = parentError(state, op.parentId, node.value.kind);
      if (error) return refuse(error);
      const fields = { parentId: op.parentId, sortKey: op.sortKey ?? null };
      return putNode(state, write(node, fields, op.stamp));
    }
    case 'node.delete': {
      const node = get(state.nodes, op.nodeId);
      if (!node) return refuse('op.targetNotFound');
      // Written with no answer too, or an earlier delete's would stand for this one.
      const removedFromSpending = op.removedFromSpending || null;
      return putNode(state, write(node, { [DELETED]: true, removedFromSpending }, op.stamp));
    }
    case 'node.restore': {
      const node = get(state.nodes, op.nodeId);
      if (!node) return refuse('op.targetNotFound');
      // Written on a live node too: another device's earlier delete may still be on its way.
      return putNode(state, write(node, { [DELETED]: false }, op.stamp));
    }
    case 'replacement.log': {
      const existing = get(state.replacements, op.replacement.id);
      if (existing) return created(state, existing, op.stamp);
      const target = get(state.nodes, op.replacement.consumableId);
      if (!target || target.value.kind !== 'consumable') return refuse('op.targetNotFound');
      if (isInFuture(op.replacement.date, op.stamp)) return refuse('date.inFuture');
      return putReplacement(
        state,
        write(undefined, { ...op.replacement, [DELETED]: false }, op.stamp),
      );
    }
    case 'replacement.edit': {
      const replacement = get(state.replacements, op.replacementId);
      if (!replacement) return refuse('op.targetNotFound');
      if (!onlyWritable(op.fields, REPLACEMENT_FIELDS)) return refuse('op.fieldNotWritable');
      if (isInFuture(op.fields.date, op.stamp)) return refuse('date.inFuture');
      return putReplacement(state, write(replacement, op.fields, op.stamp));
    }
    case 'replacement.delete': {
      const replacement = get(state.replacements, op.replacementId);
      if (!replacement) return refuse('op.targetNotFound');
      return putReplacement(state, write(replacement, { [DELETED]: true }, op.stamp));
    }
    case 'replacement.restore': {
      const replacement = get(state.replacements, op.replacementId);
      if (!replacement) return refuse('op.targetNotFound');
      return putReplacement(state, write(replacement, { [DELETED]: false }, op.stamp));
    }
    case 'label.create': {
      const existing = get(state.labels, op.label.token);
      if (existing) return created(state, existing, op.stamp, 'token');
      if (!get(state.nodes, op.label.nodeId)) return refuse('op.targetNotFound');
      return putLabel(state, write(undefined, { ...op.label, [DELETED]: false }, op.stamp));
    }
    case 'label.point': {
      const label = get(state.labels, op.token);
      if (!label) return refuse('op.targetNotFound');
      const current = label.stamps.nodeId;
      // As with a move: an older re-point changes nothing, even when its node is deleted since.
      if (current !== undefined && op.stamp <= current) return { ok: true, state };
      if (!get(state.nodes, op.nodeId)) return refuse('op.targetNotFound');
      return putLabel(state, write(label, { nodeId: op.nodeId }, op.stamp));
    }
    case 'coefficient.create': {
      const existing = get(state.coefficients, op.coefficient.id);
      if (existing) return created(state, existing, op.stamp);
      return putCoefficient(
        state,
        write(undefined, { ...op.coefficient, [DELETED]: false }, op.stamp),
      );
    }
    case 'coefficient.update': {
      const coefficient = get(state.coefficients, op.coefficientId);
      if (!coefficient) return refuse('op.targetNotFound');
      if (!onlyWritable(op.fields, COEFFICIENT_FIELDS)) return refuse('op.fieldNotWritable');
      return putCoefficient(state, write(coefficient, op.fields, op.stamp));
    }
    case 'coefficient.delete': {
      const coefficient = get(state.coefficients, op.coefficientId);
      if (!coefficient) return refuse('op.targetNotFound');
      return putCoefficient(state, write(coefficient, { [DELETED]: true }, op.stamp));
    }
    case 'coefficient.restore': {
      const coefficient = get(state.coefficients, op.coefficientId);
      if (!coefficient) return refuse('op.targetNotFound');
      return putCoefficient(state, write(coefficient, { [DELETED]: false }, op.stamp));
    }
  }
}

/** The op with a replacement's date that is after `today` set to it. */
function redated(op: Op, today: string): Op {
  if (op.op === 'replacement.log' && op.replacement.date > today)
    return { ...op, replacement: { ...op.replacement, date: today } };
  if (op.op === 'replacement.edit' && typeof op.fields.date === 'string' && op.fields.date > today)
    return { ...op, fields: { ...op.fields, date: today } };
  return op;
}

/**
 * After an `op.stampAhead` refusal: the clock started again from `now`, and `ops` stamped anew in
 * their order, each under its own id. `seen` is the latest stamp this device knows the server has
 * stored, its own included. `ops` are those refused or never sent; what the client does before and
 * after this call is in Op model and merge. `today` is the person's own ISO date at `now`: a
 * replacement the fast clock dated after it becomes today's. A reorder stays after what it followed.
 */
export function restamp(
  clock: Clock,
  seen: Stamp | null,
  ops: readonly Op[],
  now: number,
  today: string,
): { clock: Clock; ops: Op[] } {
  let next = startClock(clock.node);
  if (seen !== null) next = receive(next, seen, now);
  const renewed = new Map<Stamp, Stamp>();
  const stamped = ops.map((op) => {
    const sent = send(next, now);
    next = sent.clock;
    const again = { ...redated(op, today), stamp: sent.stamp };
    if (again.op === 'node.move' && again.sortKey) again.sortKey = rekey(again.sortKey, renewed);
    renewed.set(op.stamp, sent.stamp);
    return again;
  });
  return { clock: next, ops: stamped };
}
