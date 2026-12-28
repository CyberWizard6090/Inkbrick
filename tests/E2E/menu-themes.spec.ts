import { useTool } from './sandbox';
import { test, expect, type Locator } from '@playwright/test';

async function surface(menu: Locator) {
  await expect(menu).toBeVisible();
  return menu.evaluate((el) => {
    const { backgroundColor, color, fontSize, borderRadius, boxShadow } = getComputedStyle(el);
    return { backgroundColor, color, fontSize, borderRadius, boxShadow };
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe('Menu consistency ' + colorScheme, () => {
    test.use({ colorScheme });
    test('code, formula and image actions use the same control size', async ({ page }) => {
      const start = async (shortcut: string) => {
        await page.goto('/?lang=en&persist=0');
        await page.locator('.editable').first().click();
        await page.keyboard.type(shortcut);
      };
      await start('``` ');
      const lang = page.locator('[data-inkbrick-block="code"] [data-inkbrick-part="language"]');
      await lang.focus();
      await page.keyboard.press('ArrowDown');
      const list = page.locator('[data-inkbrick-ui="select"]');
      const base = await surface(list);
      await expect(list.locator('[data-inkbrick-part="option"]').first()).toHaveCSS(
        'height',
        '32px',
      );
      await page.keyboard.press('Escape');
      await expect(lang).toBeFocused();
      await start('$$ ');
      await page.locator('.formula-source').fill('x');
      await page.locator('dialog [data-primary]').click();
      await page.locator('.formula-display').hover();
      const actions = page.locator('.formula-actions');
      await expect(actions).toHaveCSS('opacity', '1');
      await expect(actions.locator('button').first()).toHaveCSS('height', '32px');
      await expect(actions).toHaveCSS('background-color', base.backgroundColor);
      await useTool(page, 'load-sample');
      const image = page.locator('.image-figure').first();
      await image.hover();
      await expect(image.locator('[data-inkbrick-part="tool"]').first()).toHaveCSS(
        'height',
        '32px',
      );
    });
    test('ribbon, slash, selection and block menus share controls and surfaces', async ({
      page,
    }) => {
      await page.goto('/?lang=en&persist=0');
      const text = page.locator('.editable').first();
      await text.click();
      await page.keyboard.type('/');
      const slash = page.locator('[data-inkbrick-ui="slash-menu"]');
      const base = await surface(slash);
      const red = Number(base.backgroundColor.match(/\d+/)?.[0]);
      expect(red > 128).toBe(colorScheme === 'light');
      await page.keyboard.press('Escape');
      await page.keyboard.type('example');
      const align = page.getByTestId('editor-tools').locator('[data-tool="align.right"]');
      await align.click();
      await expect(align).toHaveCSS('height', '32px');
      await expect(align).toHaveAttribute('aria-pressed', 'true');
      const line = page.locator('.spacing-bar').getByTestId('line-height');
      await line.click();
      const choices = page.locator('.spacing-presets');
      expect(await surface(choices)).toEqual(base);
      await expect(choices.locator('button').first()).toHaveCSS('height', '32px');
      await page.keyboard.press('Escape');
      await text.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+Home');
      await text.click({ button: 'right', position: { x: 10, y: 10 } });
      const context = page.locator('[data-inkbrick-ui="context-menu"]').first();
      expect(await surface(context)).toEqual(base);
      const rows = ':scope > [data-inkbrick-part="item"]';
      await expect(context.locator(rows).first()).toHaveCSS('height', '32px');
      await page.keyboard.press('Escape');
      await text.click();
      const grip = page.locator('[data-testid="block-handle"] [data-action="grip"]');
      await expect(async () => {
        await page.mouse.move(0, 0);
        await text.hover();
        await expect(grip).toBeVisible({ timeout: 800 });
      }).toPass({ timeout: 5000 });
      await grip.click();
      const block = page.getByTestId('block-menu');
      expect(await surface(block)).toEqual(base);
      await expect(block.locator(rows).first()).toHaveCSS('height', '32px');
    });
  });
}
