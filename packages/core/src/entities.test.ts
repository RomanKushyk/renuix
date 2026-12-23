import { describe, expect, it } from 'vitest';

import {
  CoefficientSchema,
  HomeSchema,
  LabelSchema,
  NodeSchema,
  ReplacementSchema,
} from './entities';

const minimal = {
  id: '0193e1a2-7b4c-7d8e-9f01-23456789abcd',
  kind: 'consumable',
  parentId: '0193e1a2-7b4c-7d8e-9f01-23456789abce',
  name: 'Water filter cartridge',
  interval: { value: 180, unit: 'days' },
} as const;

function issues(input: unknown) {
  const result = NodeSchema.safeParse(input);
  return result.success ? [] : result.error.issues;
}

describe('consumable: required fields (R-ITEM-1)', () => {
  it('passes with only name, location and interval', () => {
    expect(NodeSchema.safeParse(minimal).success).toBe(true);
  });

  it.each(['name', 'parentId', 'interval'] as const)('fails without %s', (field) => {
    const { [field]: _dropped, ...rest } = minimal;
    expect(issues(rest).map((i) => i.path)).toContainEqual([field]);
  });

  it('fails with a blank name', () => {
    expect(issues({ ...minimal, name: '   ' }).map((i) => i.path)).toContainEqual(['name']);
  });
});

describe('consumable: exact product (R-ITEM-2)', () => {
  it('carries brand, exact product name, part number, EAN and buy link', () => {
    const product = {
      brand: 'Brita',
      productName: 'Maxtra Pro All-in-1',
      partNumber: '1050413',
      // GS1 UK's worked example: 501234567000 takes check digit 3.
      ean: '5012345670003',
      buyLink: 'https://example.com/maxtra-pro',
    };
    expect(NodeSchema.parse({ ...minimal, ...product })).toMatchObject(product);
  });

  it('rejects an EAN whose check digit is wrong', () => {
    expect(issues({ ...minimal, ean: '5012345670004' })).toContainEqual(
      expect.objectContaining({ path: ['ean'], message: 'ean.invalidCheckDigit' }),
    );
  });
});

describe('a barcode has one form (R-QR-9)', () => {
  const stored = (ean: string) => NodeSchema.parse({ ...minimal, ean });

  it.each(['036000291452', '0036000291452', '00036000291452'])(
    'stores the UPC written as %s as its EAN-13',
    (ean) => {
      expect(stored(ean)).toMatchObject({ ean: '0036000291452' });
    },
  );

  it.each(['96385074', '000096385074', '0000096385074', '00000096385074'])(
    'stores the EAN-8 written as %s in its eight digits',
    (ean) => {
      expect(stored(ean)).toMatchObject({ ean: '96385074' });
    },
  );

  // Every op reads the whole record again, so a stored code must come back as it is.
  it.each(['0036000291452', '96385074', '01234565', '5012345670003', '10036000291459'])(
    'leaves %s as it is',
    (ean) => {
      expect(stored(ean)).toMatchObject({ ean });
    },
  );
});

describe('consumable: integrity', () => {
  it('gives a badly formed EAN no check-digit key', () => {
    const found = issues({ ...minimal, ean: '12345' });
    expect(found.map((i) => i.code)).toEqual(['invalid_format']);
  });

  it.each(['javascript:alert(1)', 'file:///etc/passwd', 'mailto:a@b.c'])(
    'rejects %s as a buy link',
    (buyLink) => {
      expect(issues({ ...minimal, buyLink }).map((i) => i.path)).toContainEqual(['buyLink']);
    },
  );

  it('rejects the same coefficient listed twice', () => {
    const k = '0193e1a2-7b4c-7d8e-9f01-23456789abcf';
    expect(issues({ ...minimal, coefficientIds: [k, k] })).toContainEqual(
      expect.objectContaining({ path: ['coefficientIds'], message: 'coefficients.duplicate' }),
    );
  });

  it('accepts a buy link on a Cyrillic domain', () => {
    expect(issues({ ...minimal, buyLink: 'https://магазин.укр/p' })).toEqual([]);
  });

  it('trims a pasted EAN', () => {
    expect(NodeSchema.parse({ ...minimal, ean: ' 5012345670003\n' })).toMatchObject({
      ean: '5012345670003',
    });
  });

  it('stores ids lowercase', () => {
    expect(NodeSchema.parse({ ...minimal, id: minimal.id.toUpperCase() }).id).toBe(minimal.id);
  });

  it('treats ids that differ only in case as the same id', () => {
    const k = '0193e1a2-7b4c-7d8e-9f01-23456789abcf';
    expect(issues({ ...minimal, coefficientIds: [k, k.toUpperCase()] })).toContainEqual(
      expect.objectContaining({ message: 'coefficients.duplicate' }),
    );
    expect(issues({ ...minimal, parentId: minimal.id.toUpperCase() })).toContainEqual(
      expect.objectContaining({ message: 'nesting.ownParent' }),
    );
  });

  it('rejects a node that is its own parent', () => {
    expect(issues({ ...minimal, parentId: minimal.id })).toContainEqual(
      expect.objectContaining({ path: ['parentId'], message: 'nesting.ownParent' }),
    );
  });
});

describe('consumable: interval units (R-ITEM-3)', () => {
  it.each(['litres', 'hours', 'cycles'])('rejects %s as not yet supported', (unit) => {
    expect(issues({ ...minimal, interval: { value: 100, unit } })).toContainEqual(
      expect.objectContaining({
        path: ['interval', 'unit'],
        message: 'interval.unitNotSupported',
      }),
    );
  });
});

describe('consumable: interval bounds (R-ITEM-3)', () => {
  const read = (value: number) => issues({ ...minimal, interval: { value, unit: 'days' } });

  it.each([0, 36_501, 1.5])('refuses an interval of %s days', (value) => {
    expect(read(value).map((i) => i.path)).toEqual([['interval', 'value']]);
  });

  it.each([1, 36_500])('takes an interval of %s days', (value) => {
    expect(read(value)).toEqual([]);
  });
});

const ID = '0193e1a2-7b4c-7d8e-9f01-23456789abd0';

describe('home', () => {
  const home = { id: ID, name: 'Flat', currency: 'UAH' };

  it('passes with an ISO 4217 currency', () => {
    expect(HomeSchema.safeParse(home).success).toBe(true);
  });

  it.each(['uah', 'UA', 'hryvnia'])('rejects currency %s', (currency) => {
    expect(HomeSchema.safeParse({ ...home, currency }).success).toBe(false);
  });
});

describe('coefficient', () => {
  const hardWater = {
    id: ID,
    name: 'Hard water',
    factor: 0.7,
    scope: 'home',
  };

  it.each([0.1, 0.7, 10])('takes factor %s (R-ITEM-4)', (factor) => {
    expect(CoefficientSchema.safeParse({ ...hardWater, factor }).success).toBe(true);
  });

  it.each([0, -0.5, 0.09, 10.01])('rejects factor %s (R-ITEM-4)', (factor) => {
    expect(CoefficientSchema.safeParse({ ...hardWater, factor }).success).toBe(false);
  });
});

describe('replacement', () => {
  const replacement = {
    id: ID,
    consumableId: minimal.id,
    date: '2026-12-16',
    product: { brand: ' Brita ' },
    price: { amountMinor: 45000, currency: 'UAH' },
  };

  it('keeps a trimmed product snapshot and a price in minor units', () => {
    expect(ReplacementSchema.parse(replacement)).toMatchObject({
      product: { brand: 'Brita' },
      price: { amountMinor: 45000 },
    });
  });

  it('accepts one stored with no barcode, and adds none (R-QR-9)', () => {
    expect(ReplacementSchema.parse(replacement).product).toEqual({ brand: 'Brita' });
  });

  it.each(['16.12.2026', '2026-02-30'])('rejects date %s', (date) => {
    expect(ReplacementSchema.safeParse({ ...replacement, date }).success).toBe(false);
  });

  it('rejects a fractional minor amount', () => {
    const price = { amountMinor: 450.5, currency: 'UAH' };
    expect(ReplacementSchema.safeParse({ ...replacement, price }).success).toBe(false);
  });
});

describe('label', () => {
  const label = { token: 'k3Jx9q', nodeId: minimal.id, printedOn: '2026-12-16' };

  it('passes with a token, a node and a printed date', () => {
    expect(LabelSchema.safeParse(label).success).toBe(true);
  });

  it('rejects an empty token', () => {
    expect(LabelSchema.safeParse({ ...label, token: '' }).success).toBe(false);
  });
});
