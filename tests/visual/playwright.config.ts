import { defineConfig, devices } from '@playwright/test';

import base from '../../playwright.config';

/*
 * Визуальные тесты: снимки экрана блоков, меню и тем сравниваются с эталонами. Эталоны снимает CI (Linux, Chromium,
 * workflow «Visual baselines») — шрифты и сглаживание у разных систем разные, поэтому локально снимки не сравниваются:
 * без эталона тест пропускается. Запуск: `pnpm test:visual`; новые эталоны — `pnpm test:visual:update` в CI.
 */
export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: '**/*.visual.ts',
  retries: 0,
  // Эталоны общие для всех платформ, где их снимает CI: без суффикса системы в имени.
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFileName}/{arg}{ext}',
  expect: {
    timeout: 5_000,
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.002 },
  },
  use: { ...base.use, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], deviceScaleFactor: 1 } }],
});
