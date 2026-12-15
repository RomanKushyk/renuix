import { defineConfig } from 'vitest/config';

// The root suite is the CI scripts alone; each workspace package runs its own.
export default defineConfig({
  test: { include: ['scripts/**/*.test.ts'] },
});
