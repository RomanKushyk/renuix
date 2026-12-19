import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

// That the shared rules are wired here. What each one refuses: apps/mobile/eslint.config.test.ts.
const eslint = new ESLint();

it.each([
  ['<p>Hello</p>', 'src/sample.tsx', 1],
  [`<p style={{ color: 'red' }} />`, 'src/sample.tsx', 1],
  ['<p className="bg-[#fff]" />', 'src/sample.tsx', 1],
  ['<p className="bg-card p-16">{t.name}</p>', 'src/sample.tsx', 0],
  [`{ title: 'Замінено' }`, 'src/i18n/sample.ts', 0],
])(
  '%s in %s is refused %i times',
  async (code, filePath, times) => {
    const [result] = await eslint.lintText(`export const sample = ${code};\n`, { filePath });
    const refused = result!.messages.filter(
      ({ ruleId, fatal }) => fatal || ruleId === 'no-restricted-syntax',
    );
    expect(refused).toHaveLength(times);
  },
  60_000,
);
