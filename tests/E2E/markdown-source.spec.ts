import { test, expect, type Page } from '@playwright/test';

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const source = (page: Page) => page.locator('[data-inkbrick-ui="markdown-source"] textarea');
const texts = (page: Page) => page.locator('.playground-content .editable').allTextContents();

test.describe('Markdown source mode', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?lang=en');
    await expect(page.getByTestId('view-switch')).toHaveCount(0);
    await page.getByTestId('sidebar-toggle').click();
    await expect(page.locator('#sandbox-sidebar')).toBeHidden();
    await page.getByTestId('sidebar-toggle').click();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByTestId('mode-markdown').click();
    await expect(page.getByTestId('view-switch')).toBeVisible();
    await page.locator('.editable').first().click();
    await page.keyboard.type('First paragraph');
  });

  test('previews live Markdown without replacing the editor', async ({ page }) => {
    await page.getByTestId('preview-source').click();
    await expect(page.getByTestId('markdown-preview')).toContainText('First paragraph');
    await page.locator('.editable').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' changed');
    await expect(page.getByTestId('markdown-preview')).toContainText('changed');
  });
  test('shows the document as Markdown and applies the edits in one undo step', async ({
    page,
  }) => {
    await page.getByTestId('view-source').click();
    await expect(source(page)).toBeFocused();
    await expect(source(page)).toHaveValue(/First paragraph\n?$/);
    await expect(page.locator('.playground-content .editable')).toHaveCount(0);

    // Подсветка разметки под полем.
    await page.keyboard.press(`${modifier}+End`);
    await page.keyboard.type('\n## Added heading\n\n- item');
    await expect(
      page.locator('[data-inkbrick-part="highlight"] [data-inkbrick-token]').first(),
    ).toBeVisible();

    await page.getByTestId('view-blocks').click();
    await expect(source(page)).toHaveCount(0);
    await expect.poll(() => texts(page)).toEqual(['First paragraph', 'Added heading', 'item']);
    await expect(
      page.locator('.playground-content [data-inkbrick-block="heading"][data-level="2"]'),
    ).toHaveText('Added heading');

    // Каретка в документе: Ctrl+Z отменяет правки текста целиком.
    await page.keyboard.press(`${modifier}+z`);
    await expect.poll(() => texts(page)).toEqual(['First paragraph']);
  });

  test('converts the edited source to a block document', async ({ page }) => {
    await page.getByTestId('view-source').click();
    await source(page).fill('## Changed');
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByTestId('mode-blocks').click();
    await expect(page.getByTestId('view-switch')).toHaveCount(0);
    await expect.poll(() => texts(page)).toEqual(['Changed']);
  });

  test('going back without edits changes nothing', async ({ page }) => {
    await page.getByTestId('view-source').click();
    await page.getByTestId('view-blocks').click();
    await expect.poll(() => texts(page)).toEqual(['First paragraph']);

    await page.locator('.editable').first().click();
    await page.keyboard.press(`${modifier}+z`);
    // Отмена дошла до набранного текста — режим исходника не оставил своей правки.
    await expect.poll(() => texts(page)).not.toEqual(['First paragraph']);
  });
});
