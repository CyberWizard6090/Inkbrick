import { test, expect } from '@playwright/test';

test('A4 width ignores saved widths and fits narrow windows', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('inkbrick-sandbox-editor-width', '1100'));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?lang=en');
  const editor = page.locator('.playground-editor');
  await expect(editor).toBeVisible();
  expect((await editor.boundingBox())!.width).toBeCloseTo((210 * 96) / 25.4, 1);
  await expect(page.locator('.editor-width-handle')).toHaveCount(0);
  await page.setViewportSize({ width: 400, height: 800 });
  await expect.poll(async () => (await editor.boundingBox())!.width).toBeLessThanOrEqual(400);
});
