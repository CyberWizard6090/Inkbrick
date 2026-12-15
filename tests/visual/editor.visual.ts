import { existsSync } from 'node:fs';

import { test, expect, type Locator, type Page } from '@playwright/test';

import { useTool } from '../E2E/sandbox';

/**
 * Снимок, если для него есть эталон; без эталона (локальный запуск, новый снимок до прогона в CI) тест пропускается, а в
 * режиме обновления (`--update-snapshots`) эталон снимается.
 */
async function snapshot(target: Page | Locator, name: string) {
  const info = test.info();
  const file = info.snapshotPath(`${name}.png`);

  if (
    !existsSync(file) &&
    info.config.updateSnapshots !== 'all' &&
    info.config.updateSnapshots !== 'changed'
  ) {
    test.skip(true, `no baseline for ${name} yet: CI makes it (workflow "Visual baselines")`);
  }

  await expect(target).toHaveScreenshot(`${name}.png`);
}

async function open(page: Page, theme: 'light' | 'dark' = 'light') {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  await page.goto('/?lang=en');
  await page.evaluate((value) => {
    document.documentElement.setAttribute('data-inkbrick-theme', value);
    document.documentElement.style.colorScheme = value;
  }, theme);
  await useTool(page, 'load-sample');
  await page.mouse.move(0, 0);
  // Формулы и подсветка кода приходят отдельными чанками: снимок — после них.
  await expect(page.locator('[data-inkbrick-token]').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const editor = (page: Page) => page.locator('.playground-editor');

for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} theme`, () => {
    test('the sample document', async ({ page }) => {
      await open(page, theme);
      await snapshot(editor(page), `document-${theme}`);
    });

    test('block menu', async ({ page }) => {
      await open(page, theme);
      await page.locator('.editable').first().hover();
      await page.locator('[data-testid="block-handle"] [data-action="grip"]').click();
      await expect(page.getByTestId('block-menu')).toBeVisible();
      await snapshot(page.getByTestId('block-menu'), `block-menu-${theme}`);
    });

    test('slash menu', async ({ page }) => {
      await open(page, theme);
      await page.locator('.editable').first().click();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/');
      await expect(page.getByTestId('slash-menu')).toBeVisible();
      await snapshot(page.getByTestId('slash-menu'), `slash-menu-${theme}`);
    });

    test('formatting toolbar and the color panel', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
      await page.goto('/?lang=en&formatting=toolbar');
      await page.evaluate(
        (value) => document.documentElement.setAttribute('data-inkbrick-theme', value),
        theme,
      );
      await useTool(page, 'load-sample');
      await page.locator('.editable').first().click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+Home');
      await expect(page.getByTestId('toolbar')).toBeVisible();
      await snapshot(page.getByTestId('toolbar'), `toolbar-${theme}`);
      await page.locator('[data-testid="toolbar"] [data-format="color"]').click();
      await snapshot(page.locator('[data-testid="toolbar"]'), `toolbar-colors-${theme}`);
    });

    test('table with its controls', async ({ page }) => {
      await open(page, theme);

      const table = page.locator('[data-inkbrick-block="table"]').first();

      await table.scrollIntoViewIfNeeded();
      await table.locator('[data-inkbrick-block="table-cell"]').first().hover();
      await expect(page.locator('[data-inkbrick-part="row-grip"]').first()).toBeVisible();
      await snapshot(page, `table-${theme}`);
    });
  });
}

test('phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await snapshot(page, 'phone');
});

test('Markdown source mode', async ({ page }) => {
  await open(page);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByTestId('mode-markdown').click();
  await page.getByTestId('view-source').click();
  await expect(
    page.locator('[data-inkbrick-ui="markdown-source"] [data-inkbrick-token]').first(),
  ).toBeVisible();
  await snapshot(page.locator('[data-inkbrick-ui="markdown-source"]'), 'markdown-source');
});
