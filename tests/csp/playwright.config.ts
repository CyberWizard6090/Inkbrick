import { fileURLToPath } from 'node:url';

import { defineConfig, devices } from '@playwright/test';

import base from '../../playwright.config';

// Собранная песочница под строгой CSP (`serve.mjs`): любое нарушение политики падает в тесте.
const baseURL = 'http://127.0.0.1:4180';

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: '**/*.csp.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { ...base.use, baseURL },
  webServer: {
    command: 'node tests/csp/serve.mjs',
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
