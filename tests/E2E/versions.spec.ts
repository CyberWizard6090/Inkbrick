import { test, expect, type Page } from '@playwright/test';

import { useTool } from './sandbox';

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const panel = (page: Page) => page.getByTestId('version-history');
const part = (page: Page, name: string) => panel(page).locator(`[data-inkbrick-part="${name}"]`);
const texts = (page: Page) => page.locator('.playground-content .editable').allTextContents();

test.describe('Version history', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?lang=en');
    await page.locator('.editable').first().click();
    await page.keyboard.type('First draft');
  });

  test('saves a named version, shows what a later version added and restores it in one undo step', async ({
    page,
  }) => {
    await useTool(page, 'show-versions');
    await expect(panel(page)).toBeVisible();
    await expect(part(page, 'empty').first()).toContainText('No versions yet');

    await part(page, 'name').fill('Draft');
    await part(page, 'save-button').click();
    await expect(part(page, 'version')).toHaveCount(1);
    await expect(part(page, 'version-title')).toHaveText('Draft');

    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);

    await page.locator('.editable').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second paragraph');

    await useTool(page, 'show-versions');
    await part(page, 'save-button').click();
    await expect(part(page, 'version')).toHaveCount(2);

    // Новая версия — сверху; в ней добавлен один абзац, он подсвечен в просмотре.
    await part(page, 'open').first().click();
    await expect(part(page, 'legend')).toHaveText('Added: 1');

    const preview = panel(page).locator('[data-inkbrick-ui="versions-preview"]');

    await expect(preview.locator('.editable')).toHaveText(['First draft', 'Second paragraph']);
    await expect(preview.locator('[contenteditable="true"]')).toHaveCount(0);

    const marked = await preview
      .locator('[data-block-id]')
      .evaluateAll((nodes) =>
        nodes
          .filter(
            (node) =>
              getComputedStyle(node).getPropertyValue('--inkbrick-version-marked').trim() === '1',
          )
          .map((node) => node.textContent),
      );

    expect(marked).toEqual(['Second paragraph']);

    // Восстанавливаем «Draft»: окно закрывается, документ — как в версии; Ctrl+Z возвращает правку.
    await part(page, 'open').nth(1).click();
    await part(page, 'restore').click();
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => texts(page)).toEqual(['First draft']);

    await page.keyboard.press(`${modifier}+z`);
    await expect.poll(() => texts(page)).toEqual(['First draft', 'Second paragraph']);
  });

  test('renames and deletes a version; the restore button hides in read mode', async ({ page }) => {
    await useTool(page, 'show-versions');
    await part(page, 'save-button').click();
    await expect(part(page, 'version-title')).toHaveText('Saved version');

    await part(page, 'rename-button').click();
    await part(page, 'rename').locator('input').fill('Final');
    await part(page, 'rename').locator('input').press('Enter');
    await expect(part(page, 'version-title')).toHaveText('Final');

    await part(page, 'open').click();
    await expect(part(page, 'restore')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Read' }).click();
    await useTool(page, 'show-versions');
    await part(page, 'open').click();
    await expect(part(page, 'legend')).toBeVisible();
    await expect(part(page, 'restore')).toHaveCount(0);

    await part(page, 'delete-button').click();
    await expect(part(page, 'version')).toHaveCount(0);
    await expect(part(page, 'empty').first()).toBeVisible();
  });
});
