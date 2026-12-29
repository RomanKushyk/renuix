import {
  type HomeState,
  type Interval,
  type Op,
  type TreeNode,
  children,
  isLive,
  lastReplacedOn,
  spares,
  toFit,
} from '@renuix/core';
import * as z from 'zod';
import { date } from '../format';
import { ticksOver } from '../home/outbox';
import {
  optional,
  typedCount,
  typedDate,
  typedDays,
  typedEan,
  typedLink,
  typedName,
} from '../typed';

// What the one form of a room, a place, a device, a part and an item holds, as it is typed and as core
// stores it [Forms and organising].

const CONTAINERS = ['room', 'place', 'device', 'part'] as const;
/** What stands in a room. All four go into the same places. */
export const INSIDE = ['consumable', 'place', 'device', 'part'] as const;

/** By the names core has for them, so a field an op was refused for is found. */
const item = z.object({
  kind: z.literal('consumable'),
  interval: typedDays,
  /** Every one it has, those the form does not show too. */
  coefficientIds: z.array(z.string()),
  brand: optional(typedName),
  productName: optional(typedName),
  partNumber: optional(typedName),
  ean: optional(typedEan),
  buyLink: optional(typedLink),
  /** Of its first replacement. */
  date: optional(typedDate),
  spareStock: optional(typedCount),
});
const PRODUCT = ['brand', 'productName', 'partNumber', 'ean'] as const;

interface Named {
  readonly name: string;
  /** Empty for a room, which stands in the home. */
  readonly place: string;
}
export type ItemValues = Omit<z.output<typeof item>, 'kind'>;
type ItemTexts = Omit<z.input<typeof item>, 'kind'>;
export type Texts = Named & ItemTexts & { readonly kind: TreeNode['kind'] };
export type Saved = Named &
  ({ readonly kind: (typeof CONTAINERS)[number] } | z.output<typeof item>);

/** What was typed for an item is not read of another kind, so nothing in it is wrong there; the cast
 *  says that it is still held. So is a date while there is no field for it. */
export function schemaOf(isPlace: (place: string) => boolean, hasDate: boolean) {
  const named = { name: typedName, place: z.string().refine(isPlace, 'place') };
  return z.discriminatedUnion('kind', [
    z.object({ ...named, kind: z.enum(CONTAINERS) }),
    item.extend({ ...named, ...(!hasDate && { date: z.string().transform(() => undefined) }) }),
  ]) as z.ZodType<Saved, Texts>;
}

/** The fields of an item as text. An op takes a value out by null. */
export const textsOf = (
  values: { readonly [Field in keyof ItemValues]?: ItemValues[Field] | null } = {},
): ItemTexts => ({
  interval: values.interval?.toString() ?? '',
  coefficientIds: values.coefficientIds ?? [],
  brand: values.brand ?? '',
  productName: values.productName ?? '',
  partNumber: values.partNumber ?? '',
  ean: values.ean ?? '',
  buyLink: values.buyLink ?? '',
  date: values.date ? date(values.date) : '',
  spareStock: values.spareStock?.toString() ?? '',
});

/** The home with this item in a room of it: in a place that is gone it would have no history. */
function withItemIn(state: HomeState, id: string): HomeState {
  const [room] = children(state, state.homeId);
  const kept = state.nodes[id];
  if (isLive(state, id) || !room || !kept) return state;
  const value = { ...kept.value, parentId: room.id };
  return { ...state, nodes: { ...state.nodes, [id]: { ...kept, value } } };
}

type Item = Extract<TreeNode, { kind: 'consumable' }>;

/** What an item was made with. */
export const madeWith = ({ interval, coefficientIds = [], ...item }: Item): ItemValues => ({
  interval: interval.value,
  coefficientIds,
  brand: item.brand,
  productName: item.productName,
  partNumber: item.partNumber,
  ean: item.ean,
  buyLink: item.buyLink,
  date: undefined,
  spareStock: item.spareStock,
});

/** What it has now: what to fit and the spares that are left, as its card counts them. */
export function valuesOf(state: HomeState, node: TreeNode): ItemValues | undefined {
  if (node.kind !== 'consumable') return undefined;
  const now = withItemIn(state, node.id);
  const { brand, productName, partNumber, ean } = toFit(now, node.id);
  const spareStock = spares(now, node.id);
  return { ...madeWith(node), brand, productName, partNumber, ean, spareStock };
}

/** Its first replacement is still to be logged; one with a history has it changed there. */
export const hasNoDate = (state: HomeState, id: string) =>
  lastReplacedOn(withItemIn(state, id), id) === undefined;

const daysOf = (value: number): Interval => ({ value, unit: 'days' });

/** A new item: what was left empty is not in it. Its first date is a replacement. */
export function itemOf({ interval, coefficientIds, ...item }: ItemValues) {
  const typed = [...PRODUCT, 'buyLink', 'spareStock'] as const;
  return {
    interval: daysOf(interval),
    ...(coefficientIds.length > 0 && { coefficientIds }),
    ...Object.fromEntries(
      typed.flatMap((field) => (item[field] === undefined ? [] : [[field, item[field]]])),
    ),
  };
}

type Fields = Extract<Op, { op: 'node.update' }>['fields'];

/** What the fields differ in from `was`, so a change made meanwhile to the rest stays. The product is
 *  whole, or two would be mixed; `ticked` are the coefficients the item has by now. */
export function changedIn(
  values: ItemValues,
  was: ItemValues,
  ticked: readonly string[] = [],
): Fields {
  const isTicked =
    values.coefficientIds.length !== was.coefficientIds.length ||
    values.coefficientIds.some((id) => !was.coefficientIds.includes(id));
  return {
    ...(values.interval !== was.interval && { interval: daysOf(values.interval) }),
    ...(isTicked && {
      coefficientIds: ticksOver(ticked, was.coefficientIds, values.coefficientIds),
    }),
    ...(PRODUCT.some((field) => values[field] !== was[field]) &&
      Object.fromEntries(PRODUCT.map((field) => [field, values[field] ?? null]))),
    ...(values.buyLink !== was.buyLink && { buyLink: values.buyLink ?? null }),
    ...(values.spareStock !== was.spareStock && { spareStock: values.spareStock ?? null }),
  };
}

/** What was typed in a form, by the ops it was sent in. */
export function typedIn(ops: readonly Op[], state: HomeState): Partial<Texts> {
  let typed: Partial<Texts> = {};
  // What was logged with no spare taken, by its id: it may have been changed or deleted since.
  const dates = new Map<string, string>();
  const gone = new Set<string>();
  for (const op of ops) {
    if (op.op === 'node.update') {
      const { name, interval, ...rest } = op.fields as Partial<Item>;
      const texts = Object.entries(textsOf({ ...rest, interval: interval?.value }));
      typed = {
        ...typed,
        ...(name !== undefined && { name }),
        ...Object.fromEntries(texts.filter(([field]) => Object.hasOwn(op.fields, field))),
      };
    } else if (op.op === 'node.move') {
      // Where it was moved to may be gone, and then nothing is chosen.
      typed = { ...typed, place: isLive(state, op.parentId) ? op.parentId : '' };
    } else if (op.op === 'replacement.log') {
      const { id, consumableId, date: on, tookSpare } = op.replacement;
      if (tookSpare === false && hasNoDate(state, consumableId)) dates.set(id, on);
    } else if (op.op === 'replacement.edit') {
      const { date: on } = op.fields;
      if (typeof on === 'string' && dates.has(op.replacementId)) dates.set(op.replacementId, on);
    } else if (op.op === 'replacement.delete') gone.add(op.replacementId);
    else if (op.op === 'replacement.restore') gone.delete(op.replacementId);
  }
  // The latest, as the card has it.
  const last = [...dates]
    .flatMap(([id, on]) => (gone.has(id) ? [] : [on]))
    .sort()
    .at(-1);
  return last ? { ...typed, date: date(last) } : typed;
}
