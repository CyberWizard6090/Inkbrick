import { test, expect } from '@playwright/test';

import { useTool } from './sandbox';

/**
 * Порядок слоёв: каждый всплывающий элемент лежит над тем, что под ним должно быть. Элементы создаются с теми же
 * атрибутами, что у настоящих, а z-index читается из стилей (`--inkbrick-z-*`).
 */
test.describe('Layers', () => {
  test('editor layers go in a fixed order, from the side panel up to tooltips', async ({
    page,
  }) => {
    await page.goto('/?lang=en');
    await page.locator('[data-inkbrick-root]').waitFor();

    const z = await page.evaluate(() => {
      const root = document.querySelector('[data-inkbrick-root]')!;
      const layers: Array<[string, string]> = [
        ['panel', 'toc-panel'],
        ['handle', 'block-handle'],
        ['tableControls', 'table-controls'],
        ['menu', 'block-menu'],
        ['contextMenu', 'context-menu'],
        ['drop', 'drop-indicator'],
        ['toolbar', 'toolbar'],
        ['slash', 'slash-menu'],
        ['select', 'select'],
        ['find', 'find'],
        ['cropper', 'image-cropper'],
        ['viewer', 'image-viewer'],
        ['tooltip', 'tooltip'],
      ];
      const result: Record<string, number> = {};

      for (const [name, ui] of layers) {
        const element = document.createElement('div');

        element.setAttribute('data-inkbrick-ui', ui);
        (root.parentElement ?? document.body).append(element);
        result[name] = Number(getComputedStyle(element).zIndex);
        element.remove();
      }

      return result;
    });

    for (const value of Object.values(z)) expect(Number.isFinite(value)).toBe(true);

    expect(z.panel).toBeLessThan(z.handle);
    expect(z.handle).toBeLessThanOrEqual(z.tableControls);
    expect(z.tableControls).toBeLessThan(z.menu);
    expect(z.menu).toBe(z.contextMenu);
    expect(z.menu).toBeLessThan(z.drop);
    expect(z.drop).toBeLessThan(z.toolbar);
    expect(z.toolbar).toBeLessThan(z.slash);
    expect(z.slash).toBe(z.select);
    expect(z.select).toBe(z.find);
    expect(z.find).toBeLessThan(z.cropper);
    expect(z.cropper).toBe(z.viewer);
    expect(z.viewer).toBeLessThan(z.tooltip);
  });

  test('the outline shifts beside JSON and properties without covering the document', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.goto('/?lang=en&toc=right');
    await useTool(page, 'load-sample');

    const outline = page.locator('[data-inkbrick-ui="toc-panel"]');

    await expect(outline).toBeVisible();
    await useTool(page, 'toggle-debug');

    const debug = page.locator('.debug-panel');

    await expect(debug).toBeVisible();

    const check = async () => {
      await expect(outline).toBeVisible();
      const bounds = (await outline.boundingBox())!;
      expect(bounds.x + bounds.width).toBeLessThanOrEqual((await debug.boundingBox())!.x);
      const content = (await page.locator('.playground-editor').boundingBox())!;
      expect(content.x + content.width).toBeLessThanOrEqual(bounds.x);
    };
    await check();
    await page.setViewportSize({ width: 1920, height: 939 });
    await page.getByTestId('properties-toggle').click();
    await check();
    const props = (await page.getByTestId('block-properties').boundingBox())!;
    expect(props.y + props.height).toBeLessThanOrEqual((await debug.boundingBox())!.y);
    await useTool(page, 'toggle-debug');
    await expect(outline).toBeVisible();
    const shifted = (await outline.boundingBox())!;
    expect(shifted.x + shifted.width).toBeLessThanOrEqual(
      (await page.getByTestId('block-properties').boundingBox())!.x,
    );
    await page.getByTestId('properties-toggle').click();
    await expect(page.getByTestId('block-properties')).toHaveCount(0);
    await expect.poll(async () => (await outline.boundingBox())!.x).toBeGreaterThan(shifted.x);
  });

  test('an open image tools menu lies over the blocks below the picture', async ({ page }) => {
    await page.goto('/?lang=en&toc=right');
    await useTool(page, 'load-sample');

    const figure = page.locator('[data-inkbrick-part="figure"]').first();

    await figure.scrollIntoViewIfNeeded();
    await figure.hover();
    await page.locator('[data-tool="more"]').click();

    const popover = page.locator('[data-popover="more"]');

    await expect(popover).toBeVisible();

    const box = (await popover.boundingBox())!;
    const hits = await page.evaluate(
      ([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-popover="more"]'),
      [box.x + box.width / 2, box.y + box.height - 6] as const,
    );

    expect(hits).toBe(true);
  });
});
