import { test, expect } from '@playwright/test';

test('typography survives selection changes, style transfer, undo and reload', async ({ page }) => {
  await page.goto('/?lang=en&persist=1');
  const text = page.locator('.editable');
  await text.first().click();
  await page.keyboard.type('source');
  await page.keyboard.press('Enter');
  await page.keyboard.type('target');
  await text.first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  const font = page.getByTestId('font-family');
  const size = page.getByTestId('font-size');
  await expect(font).toBeEnabled();
  await font.click();
  await page.locator('.spacing-presets [data-value="Georgia"]').click();
  const span = text.first().locator('span').first();
  await expect(span).toHaveCSS('font-family', 'Georgia');
  await size.click();
  await page.locator('.spacing-presets [data-value="18"]').click();
  await expect(span).toHaveCSS('font-size', '24px');
  await page.getByTestId('line-height').click();
  await page.locator('.spacing-presets [data-value="2"]').click();
  await expect(span).toHaveCSS('line-height', '48px');
  await page.getByTestId('copy-format').click();
  await expect(page.getByTestId('paste-format')).toBeEnabled();
  // Click the glyphs, not the empty part of the line after a large line-height change.
  await text.nth(1).click({ position: { x: 6, y: 10 } });
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('target');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
  const link = page.locator('[data-inkbrick-part="link-form"] input');
  await expect(link).toBeFocused();
  await link.fill('https://example.org/target');
  await expect(link).toHaveValue('https://example.org/target');
  await link.press('Enter');
  await expect(text.nth(1).locator('a')).toHaveText('target');
  await page.getByTestId('paste-format').click();
  await expect(text.nth(1).locator('a')).toHaveAttribute('href', 'https://example.org/target');
  const painted = text.nth(1).locator('span').first();
  await expect(painted).toHaveCSS('font-family', 'Georgia');
  await expect(painted).toHaveCSS('font-size', '24px');
  await expect(text.nth(1)).toHaveText('target');
  await page.getByTestId('undo').click();
  await expect(text.nth(1).locator('span[style*="font-size"]')).toHaveCount(0);
  await page.getByTestId('redo').click();
  await expect(painted).toHaveCSS('font-size', '24px');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve, reject) => {
            const req = indexedDB.open('inkbrick-sandbox');
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const read = db.transaction('documents').objectStore('documents').get('document');
              read.onerror = () => reject(read.error);
              read.onsuccess = () => {
                db.close();
                resolve(JSON.stringify(read.result ?? {}).split('Georgia').length >= 3);
              };
            };
          }),
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(span).toHaveCSS('line-height', '48px');
  await expect(painted).toHaveCSS('font-family', 'Georgia');
  await page.getByTestId('clear-styles').click();
  await expect(text.first().locator('span[style*="font-size"]')).toHaveCount(0);
  await expect(text.first()).not.toHaveAttribute('style', /line-height/);
});

test('typography respects markdown, code and paragraph scope', async ({ page }) => {
  await page.goto('/?lang=en');
  const text = page.locator('.editable').first();
  await text.click();
  await page.keyboard.type('sample');
  await expect(page.getByTestId('font-size')).toBeDisabled();
  await page.getByTestId('line-height').click();
  await page.locator('.spacing-presets [data-value="1.5"]').click();
  await expect(text).toHaveCSS('line-height', '24px');
  await text.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await page.locator('[data-tool="format.code"]').click();
  await expect(page.getByTestId('font-size')).toBeDisabled();
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByTestId('mode-markdown').click();
  await expect(page.getByTestId('font-family')).toHaveCount(0);
  await expect(page.getByTestId('line-height')).toHaveCount(0);
});

test('properties panel preserves the range while changing text colour', async ({ page }) => {
  await page.goto('/?lang=en');
  const text = page.locator('.editable').first();
  await text.click();
  await page.keyboard.type('selected');
  await page.keyboard.press('Shift+Home');
  await page.getByTestId('properties-toggle').click();
  const panel = page.getByTestId('block-properties');
  await expect(panel.getByTestId('font-size')).toBeEnabled();
  await panel.locator('.property-colors > button').first().click();
  await panel.locator('.property-colors [data-color="red"]').click();
  await expect(text.locator('[data-inkbrick-color="red"]')).toHaveText('selected');
});
