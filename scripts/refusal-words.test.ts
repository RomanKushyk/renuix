import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { en, uk } from '../apps/web/src/i18n/messages.ts';
import { REFUSALS, refusalOf } from '../apps/web/src/parts/refusals.ts';
import { OpSchema } from '../packages/core/src/index.ts';

// Core and the API refuse a change with a key, and an app says it in words [Shared parts]. The keys
// are read from the source: whatever looks like one has words, or stands below with the reason. One
// glued together at run time would not be seen.
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

const SIGN_IN = 'the sign-in screen has its own words for it (#52)';
const NEEDS_NONE: Record<string, string> = {
  ...Object.fromEntries(OpSchema.options.map((op) => [op.shape.op.value, 'an op, not a refusal'])),
  'reminder.digest': 'a reminder',
  'reminder.overdue': 'a reminder',
  'api.batchTooLarge': 'the client sends the batch again in smaller parts',
  'auth.codeExpired': SIGN_IN,
  'auth.codeWrong': SIGN_IN,
  'auth.emailUnverified': SIGN_IN,
  'auth.googleRefused': SIGN_IN,
  'auth.passkeyRefused': SIGN_IN,
  'auth.passkeyUnknown': 'the key is already gone, so settings read the list again',
  'auth.requestInvalid': SIGN_IN,
  'auth.signInAgain': SIGN_IN,
  'auth.tooManyAttempts': SIGN_IN,
  'auth.unavailable': SIGN_IN,
};

/** Every string in a file that has the shape of a key, `op.targetNotFound`. */
function keysIn(file: string) {
  const keys: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) && /^[a-z]+\.[a-z][a-zA-Z]+$/.test(node.text))
      keys.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest));
  return keys;
}
const sources = ['packages/core/src', 'infra/src'].flatMap((dir) =>
  readdirSync(join(REPO, dir), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => join(REPO, dir, file)),
);
const returned = [...new Set(sources.flatMap(keysIn))].sort();

/** The signed rows: the keys of one, its Ukrainian, its English, and its link in both. */
const signed = readFileSync(join(REPO, 'docs/specs/shared-parts/README.md'), 'utf8')
  .split(/\r?\n/)
  .filter((line) => /^\| `[a-z]+\.[a-zA-Z]+`/.test(line))
  .map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim()),
  )
  .flatMap(([keys, ...words]) =>
    [...keys.matchAll(/`([^`]+)`/g)].map(([, key]) => [key, ...words]),
  );

describe('a refusal key', () => {
  it('of core or the API has words, or a reason to have none', () => {
    expect(returned.filter((key) => !(key in REFUSALS) && !(key in NEEDS_NONE))).toEqual([]);
  });

  it('that needs no words is still one they use', () => {
    expect(Object.keys(NEEDS_NONE).filter((key) => !returned.includes(key))).toEqual([]);
  });

  it.each(Object.keys(REFUSALS))('%s is said in both languages', (key) => {
    const { why, step } = refusalOf(key);
    for (const { refusal } of [en, uk])
      expect([refusal.why[why], refusal.step[step]]).toEqual([
        expect.stringMatching(/\p{L}/u),
        expect.stringMatching(/\p{L}/u),
      ]);
  });

  it.each(signed)('%s has the signed words', (key, ukrainian, english, link) => {
    const { why, step } = refusalOf(key);
    expect(key in REFUSALS).toBe(true);
    expect([uk.refusal.why[why], en.refusal.why[why]]).toEqual([ukrainian, english]);
    expect(`${uk.refusal.step[step]} / ${en.refusal.step[step]}`).toBe(link);
  });

  it('is read from the spec’s table', () => {
    expect(signed.length).toBeGreaterThan(20);
  });
});
