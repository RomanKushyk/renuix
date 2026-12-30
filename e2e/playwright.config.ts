import { defineConfig } from '@playwright/test';
import { ORIGIN } from './server';

const FLOWS = [
  'flow.spec.ts',
  'keyboard.spec.ts',
  'large-text.spec.ts',
  'offline.spec.ts',
  'order.spec.ts',
  'scan.spec.ts',
  'settings.spec.ts',
];

// What it covers and what it leaves out: docs/DECISIONS.md, Review, gates, tests.
export default defineConfig({
  forbidOnly: !!process.env.CI,
  // One server and one database for the run, and nothing beside a load that is being timed.
  workers: 1,
  globalTimeout: 10 * 60_000,
  timeout: 2 * 60_000,
  // A browser that has never run takes seconds over its first view transition, and in CI each one is new.
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    baseURL: ORIGIN,
    locale: 'en-GB',
    trace: 'retain-on-failure',
    // Nothing but this machine has an address, so no request can leave it.
    launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] },
  },
  // The three layouts: the tabs, the sidebar, and the item docked beside the list [Foundations].
  projects: [
    {
      name: '360',
      testMatch: [...FLOWS, 'accessible.spec.ts'],
      use: { viewport: { width: 360, height: 740 } },
    },
    { name: '768', testMatch: FLOWS, use: { viewport: { width: 768, height: 1024 } } },
    { name: '1440', testMatch: FLOWS, use: { viewport: { width: 1440, height: 900 } } },
    { name: 'load', testMatch: 'load.spec.ts', use: { viewport: { width: 1440, height: 900 } } },
  ],
});
