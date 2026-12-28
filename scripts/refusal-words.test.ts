import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { type Dict, en, uk } from '../apps/web/src/i18n/messages.ts';
import { REFUSALS, refusalOf } from '../apps/web/src/parts/refusals.ts';
import { OpSchema } from '../packages/core/src/index.ts';

// Core and the API refuse a change with a key, and an app says it in words [Shared parts]. The keys
// are read from the source: whatever looks like one has words, or stands below with the reason. One
// glued together at run time would not be seen.
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

const NEEDS_NONE: Record<string, string> = {
  ...Object.fromEntries(OpSchema.options.map((op) => [op.shape.op.value, 'an op, not a refusal'])),
  'reminder.digest': 'a reminder',
  'reminder.overdue': 'a reminder',
  'api.batchTooLarge': 'the client sends the batch again in smaller parts',
  'auth.otherPerson': 'the page turns to the person who is signed in now',
  'auth.passkeyUnknown': 'the key is already gone, so settings read the list again',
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

/** The signed rows of a spec: the keys of one, and its other cells. */
const rowsOf = (spec: string) =>
  readFileSync(join(REPO, `docs/specs/${spec}/README.md`), 'utf8')
    .split(/\r?\n/)
    .filter((line) => /^\| `[a-z]+\.[a-zA-Z]+`/.test(line))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .flatMap(([keys, ...cells]) =>
      [...keys.matchAll(/`([^`]+)`/g)].map(([, key]) => [key, ...cells]),
    );
/** Of a change: its Ukrainian, its English, and its link in both. */
const signed = rowsOf('shared-parts');
/** Of signing in: where it is said, its Ukrainian and its English. */
const signedIn = rowsOf('sign-in-and-settings');

/** Every sentence of signing in, by the row it stands in. */
const wordsOf = ({ signIn, refusal }: Dict): Record<string, string> => {
  const { refused, failed, again, tryAgain } = signIn;
  const said = (name: keyof typeof refused) => refused[name].join(' ');
  return {
    'auth.codeWrong, under the boxes': said('codeWrong'),
    'auth.codeExpired, the same': said('codeExpired'),
    'auth.passkeyRefused, signing in': said('passkey'),
    'auth.passkeyRefused, adding one': `${failed.passkeyNotAdded} ${tryAgain}`,
    'auth.googleRefused, signing in': said('google'),
    'auth.emailUnverified, signing in': said('emailUnverified'),
    'auth.signInAgain, the account': `${again.toAdd} · ${again.toDelete}`,
    'auth.tooManyAttempts, the step': said('tooManyAttempts'),
    'auth.codesUsedUp, the step': said('codesUsedUp'),
    'auth.unavailable, signing in': `${said('unavailable')} (${tryAgain})`,
    'auth.unavailable, the offer': [
      failed.passkeyNotAdded,
      failed.passkeyNotDeleted,
      `${failed.notSignedOut} ${refusal.why.noAnswer}`,
    ].join(' · '),
    'auth.requestInvalid, the step': said('app'),
  };
};

describe('a refusal key', () => {
  it('of core or the API has words, or a reason to have none', () => {
    const said = new Set([...Object.keys(REFUSALS), ...signedIn.map(([key]) => key)]);
    expect(returned.filter((key) => !said.has(key) && !(key in NEEDS_NONE))).toEqual([]);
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

  // What a cell says besides the words: "Then:", and where one sentence more stands.
  const plain = (cell: string) =>
    cell.replace(' Then: ', ' ').replace('(on the first screen also: ', '(');
  const spoken = signedIn.filter(([key]) => !(key in REFUSALS) && !(key in NEEDS_NONE));

  it.each(spoken)('%s, said %s, has the signed words', (key, where, ukrainian, english) => {
    const row = Object.keys(wordsOf(en)).find((name) => {
      const [of, at] = name.split(', ');
      return of === key && where.startsWith(at);
    });
    expect(row).toBeDefined();
    expect([wordsOf(uk)[row!], wordsOf(en)[row!]]).toEqual([plain(ukrainian), plain(english)]);
  });

  it('of signing in is in the spec, and nothing more is', () => {
    const keys = spoken.map(([key]) => key);
    expect(spoken).toHaveLength(Object.keys(wordsOf(en)).length);
    expect(returned.filter((key) => key.startsWith('auth.') && !keys.includes(key))).toEqual([
      'auth.otherPerson',
      'auth.passkeyUnknown',
      'auth.sessionExpired',
    ]);
  });
});
