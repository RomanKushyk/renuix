// Stored entities only: wear, due dates and counts are derived (Derived, not stored).
// A failed domain rule carries a key as its message (Core is pure).
import * as z from 'zod';

import { NODE_KINDS } from './nesting';

// RFC 9562 lets one UUID be written in any case; lowercase makes equal ids equal strings.
const Id = z.uuid().toLowerCase();
const Name = z.string().trim().min(1);
// PostgreSQL's calendar has no year zero.
const IsoDate = z.iso.date().refine((date) => !date.startsWith('0000'), 'date.yearZero');
const Currency = z.string().regex(/^[A-Z]{3}$/);

export const INTERVAL_UNITS = ['days', 'litres', 'hours', 'cycles'] as const;

/** The shortest and the longest interval, as entered and after its coefficients. */
export const INTERVAL_DAYS = { min: 1, max: 36_500 } as const;

// Meter units (R-ITEM-3) are typed now but rejected until meter readings exist.
export const IntervalSchema = z.object({
  value: z.number().int().min(INTERVAL_DAYS.min).max(INTERVAL_DAYS.max),
  unit: z.enum(INTERVAL_UNITS).refine((unit) => unit === 'days', 'interval.unitNotSupported'),
});

// GS1 mod-10: weights 3 and 1 alternate from the digit next to the check digit.
function hasValidCheckDigit(gtin: string): boolean {
  const digits = [...gtin].map(Number);
  const check = digits.pop();
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

// Zeros in front leave the check digit as it is, so every spelling of one code passes it.
function oneForm(gtin: string): string {
  const digits = gtin.replace(/^0+/, '');
  return digits.padStart(digits.length > 8 ? 13 : 8, '0');
}

/** A barcode in its one form: an EAN-13, an EAN-8, or a GTIN-14 that is neither (Barcode lookup). */
export const EanSchema = z
  .string()
  .trim()
  .regex(/^(\d{8}|\d{12,14})$/, { abort: true })
  .refine(hasValidCheckDigit, 'ean.invalidCheckDigit')
  .overwrite(oneForm);

const NodeBase = {
  id: Id,
  // A room's parent is its home; every other node's parent is a node.
  parentId: Id,
  name: Name,
  photo: z.string().min(1).optional(),
  // Fractional index: siblings sort by this string, so a move rewrites one node only. With none,
  // the stamp that placed the node says where it stands (`tree.ts`).
  sortKey: z.string().min(1).optional(),
  // A delete's answer, read only while the node is deleted: whether the prices of what
  // is on it and under it left the spending too (Op model and merge).
  removedFromSpending: z.boolean().optional(),
};

const ContainerSchema = z.object({
  ...NodeBase,
  kind: z.enum(NODE_KINDS).exclude(['consumable']),
});

const ConsumableSchema = z.object({
  ...NodeBase,
  kind: z.literal('consumable'),
  interval: IntervalSchema,
  brand: Name.optional(),
  productName: Name.optional(),
  partNumber: Name.optional(),
  ean: EanSchema.optional(),
  // http(s) only: the link is opened, and a javascript: URL would run.
  // Any host, Cyrillic ones included, which httpUrl's ASCII-only TLD check refuses.
  buyLink: z.url({ protocol: /^https?$/ }).optional(),
  coefficientIds: z
    .array(Id)
    .refine((ids) => new Set(ids).size === ids.length, 'coefficients.duplicate')
    .optional(),
  spareStock: z.number().int().nonnegative().optional(),
});

export const NodeSchema = z
  .discriminatedUnion('kind', [ContainerSchema, ConsumableSchema])
  .refine((node) => node.parentId !== node.id, {
    message: 'nesting.ownParent',
    path: ['parentId'],
  });

export const HomeSchema = z.object({
  id: Id,
  name: Name,
  addressLabel: Name.optional(),
  currency: Currency,
});

export const CoefficientSchema = z.object({
  id: Id,
  name: Name,
  factor: z.number().min(0.1).max(10),
  scope: z.enum(['home', 'item']),
});

export const ReplacementSchema = z.object({
  id: Id,
  consumableId: Id,
  date: IsoDate,
  // What was fitted, copied at the time so a later edit of the consumable leaves history intact.
  product: ConsumableSchema.pick({ brand: true, productName: true, partNumber: true, ean: true }),
  // Whether this change used one of the consumable's spares (R-ITEM-6); a setup date does not.
  tookSpare: z.boolean().optional(),
  price: z.object({ amountMinor: z.number().int().nonnegative(), currency: Currency }).optional(),
  // Cognito's user id: a UUID in shape alone, its variant bits are not RFC 9562's.
  doneBy: z.guid().toLowerCase().optional(),
  note: z.string().optional(),
  photo: z.string().min(1).optional(),
});

export const LabelSchema = z.object({
  // Part of a database key, and Aurora DSQL's keys hold 1 KiB.
  token: z.string().min(1).max(255),
  nodeId: Id,
  printedOn: IsoDate,
});

export type Interval = z.infer<typeof IntervalSchema>;
export type IntervalUnit = (typeof INTERVAL_UNITS)[number];
export type TreeNode = z.infer<typeof NodeSchema>;
export type Consumable = z.infer<typeof ConsumableSchema>;
export type Home = z.infer<typeof HomeSchema>;
export type Coefficient = z.infer<typeof CoefficientSchema>;
export type Replacement = z.infer<typeof ReplacementSchema>;
export type Label = z.infer<typeof LabelSchema>;
