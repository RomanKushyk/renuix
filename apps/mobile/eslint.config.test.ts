import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

// A selector that stops matching still passes `pnpm lint`, so each one is shown text it must refuse.
const eslint = new ESLint();

// The first text loads the whole Expo config, which a busy machine takes longer over than one test may.
beforeAll(async () => {
  await refusals('0');
}, 60_000);

async function refusals(code: string, filePath = 'src/components/sample.tsx') {
  const [result] = await eslint.lintText(`export const sample = ${code};\n`, { filePath });
  return result!.messages
    .filter(({ ruleId, fatal }) => fatal || ruleId === 'no-restricted-syntax')
    .map(({ message }) => message);
}

describe('a colour', () => {
  it.each([
    `'#208AEF'`,
    `{ color: 'red' }`,
    `{ backgroundColor: '#fff' }`,
    `{ boxShadow: '0 4px 16px rgba(60,40,20,.12)' }`,
    '{ boxShadow: `0 ${y}px 16px rgba(60,40,20,.12)` }',
    `<Image tintColor="blue" />`,
    `<Image tintColor={'blue'} />`,
    `{ color: dark ? 'white' : ink }`,
    `{ color: late ? (worn ? 'red' : 'orange') : ink }`,
    `{ color: 'red' as const }`,
    `{ 'color': 'red' }`,
    `{ boxShadow: '0 0 4px black' }`,
    `<Path fill="red" />`,
    `<Path stroke={late ? 'red' : ink} />`,
  ])('is refused in %s', async (code) => {
    expect(await refusals(code)).toContainEqual(expect.stringContaining('@renuix/theme'));
  });

  it.each([
    `{ color: colors.ink }`,
    `{ backgroundColor: 'transparent' }`,
    `{ boxShadow: 'none' }`,
    `<Path fill="none" />`,
    `{ color: status === 'overdue' ? colors.overdue : colors.ink }`,
    `'item #12'`,
  ])('is not seen in %s', async (code) => {
    expect(await refusals(code)).toEqual([]);
  });
});

describe('a text', () => {
  it.each([
    `<Text>Hello</Text>`,
    `<Text>{'Hi'}</Text>`,
    '<Text>{`Due ${date}`}</Text>',
    `<Text>{late ? 'Overdue' : word}</Text>`,
    `<Text>{late && 'Overdue'}</Text>`,
    `<><Text />Loose</>`,
    `<View accessibilityLabel="Close" />`,
    `<View aria-label={open ? 'Close' : word} />`,
    '<Image alt={`Photo of ${name}`} />',
    `<Stack.Screen options={{ title: 'Home' }} />`,
    `<Text>{'Due ' + date}</Text>`,
    `<Text>{count + ' items left'}</Text>`,
    `<Text>{late ? (worn ? 'Worn' : 'Late') : word}</Text>`,
    `<View accessibilityLabel={'Close ' + name} />`,
    `{ 'title': 'Home' }`,
    `Alert.alert('Delete it?')`,
    `Alert.alert(t.title, t.body, [{ text: 'Cancel' }])`,
    `word('Замінено')`,
  ])('is refused in %s', async (code) => {
    expect(await refusals(code)).toContainEqual(expect.stringContaining('src/i18n'));
  });

  it.each([
    `<Text>{t.name}</Text>`,
    `<Text> · </Text>`,
    '<Text>{`${size} / ${line}`}</Text>',
    `<View role="button" />`,
    `<Text>{status === 'overdue' ? t.overdue : t.ok}</Text>`,
    `<View>{status === 'overdue' && <Text>{t.overdue}</Text>}</View>`,
    `<Text style={{ textAlign: 'center' }}>{word}</Text>`,
    `<View>{words.map((word) => <Text key="a" role="heading">{word}</Text>)}</View>`,
  ])('is not seen in %s', async (code) => {
    expect(await refusals(code)).toEqual([]);
  });

  it('may be written in src/i18n', async () => {
    expect(await refusals(`{ title: 'Замінено' }`, 'src/i18n/sample.ts')).toEqual([]);
  });
});
