import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Core is pure: the hoisted node_modules would resolve React, Expo or a network client from
// packages/core, so its imports are held to an allowlist here.
const CORE = join(dirname(fileURLToPath(import.meta.url)), '../packages/core/src');
const ALLOWED = new Set(['zod']);

// Every file tsc compiles under src, nested ones and .tsx/.mts/.cts included.
const sources = readdirSync(CORE, { recursive: true, encoding: 'utf8' }).filter(
  (f) => /\.[cm]?tsx?$/.test(f) && !/\.test\.[cm]?tsx?$/.test(f),
);

// A relative import is core's own while it resolves inside src.
const isOwn = (file: string, name: string) =>
  name.startsWith('.') && !relative(CORE, resolve(CORE, dirname(file), name)).startsWith('..');

describe('packages/core imports', () => {
  it.each(sources)('%s imports only its own modules and zod', (file) => {
    const { importedFiles } = ts.preProcessFile(readFileSync(join(CORE, file), 'utf8'), true, true);
    const outside = importedFiles
      .map((f) => f.fileName)
      .filter((name) => !isOwn(file, name) && !ALLOWED.has(name));
    expect(outside).toEqual([]);
  });
});
