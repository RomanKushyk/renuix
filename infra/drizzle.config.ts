import { defineConfig } from 'drizzle-kit';

// `pnpm --filter @renuix/infra generate`, then move each new table's foreign keys from the
// ALTER TABLE lines into its CREATE TABLE (Database schema).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './migrations',
});
