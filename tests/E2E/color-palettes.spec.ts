import { test, expect, type Locator, type Page } from '@playwright/test';

import { pickCustomColor } from './sandbox';

/**
 * Палитра цветов — одного вида во всём редакторе: цвет текста и выделение (панель форматирования), фон блока (меню
 * блока), фон ячеек и цвет границ (меню таблицы). Везде одна сетка одинаковых скруглённых образцов: первый — «×», за ним
 * цвета палитры, последний — «Свой цвет…».
 */

const toolbar = '[data-inkbrick-ui="toolbar"]';
const contextMenu = '[data-inkbrick-ui="context-menu"]';

async function look(swatches: Locator) {
  await expect(swatches).toBeVisible();

  return swatches.evaluate((grid) => {
    const items = [
      ...grid.querySelectorAll<HTMLElement>(
        '[data-inkbrick-part="swatch"],[data-inkbrick-part="custom-color"]',
      ),
    ];
    const style = getComputedStyle(items[1]);

    return {
      first: items[0].getAttribute('data-color'),
      firstHasCross: items[0].querySelector('svg') !== null,
      custom: items.at(-1)?.dataset.color === 'custom',
      fullWidth:
        Math.abs(items.at(-1)!.getBoundingClientRect().right - grid.getBoundingClientRect().right) <
          1 && items.every((item) => Math.abs(item.offsetWidth - item.offsetHeight) <= 1),
      height: style.height,
      radius: style.borderTopLeftRadius,
      // Все образцы одного размера.
      sameSize: items.every((item) => Math.abs(item.offsetWidth - items[1].offsetWidth) <= 1),
    };
  });
}

async function formattingPanel(page: Page, format: 'color' | 'highlight') {
  await page.goto('/?lang=en&formatting=toolbar');
  await page.locator('.editable').first().click();
  await page.keyboard.type('tint');
  await page.keyboard.press('Shift+Home');
  await page.locator(`${toolbar} [data-format="${format}"]`).click();

  return page.locator(`${toolbar} [data-kind="${format}"] [data-inkbrick-part="swatches"]`);
}

test('highlight preview, text background and toolbar indicator match', async ({ page }) => {
  const panel = await formattingPanel(page, 'highlight');
  const pink = panel.locator('[data-color="pink"]');
  const color = await pink.evaluate((node) => getComputedStyle(node).backgroundColor);
  await pink.click();
  await expect(page.locator('.editable [data-inkbrick-bg="pink"]').first()).toHaveCSS(
    'background-color',
    color,
  );
  await expect(
    page.locator(`${toolbar} [data-format="highlight"] [data-inkbrick-part="indicator"]`),
  ).toHaveCSS('background-color', color);
});

async function blockMenu(page: Page) {
  await page.goto('/?lang=en');

  const grip = page.locator('[data-testid="block-handle"] [data-action="grip"]');

  // Ручка блока — ленивый чанк: наведение до его загрузки ничего не показывает, наводим снова.
  await expect(async () => {
    await page.mouse.move(0, 0);
    await page.locator('.editable').first().hover();
    await expect(grip).toBeVisible({ timeout: 1000 });
  }).toPass();
  await grip.click();

  return page.getByTestId('block-menu').locator('[data-inkbrick-part="swatches"]');
}

async function tableFlyout(page: Page, path: readonly string[]) {
  await page.goto('/?lang=en');
  await page.locator('.editable').first().click();
  await page.keyboard.type('/table');
  await page.keyboard.press('Enter');

  const cell = page.locator('[data-inkbrick-block="table"] td').nth(4);

  await expect(cell).toBeVisible();

  const box = (await cell.boundingBox())!;

  await page.mouse.click(box.x + box.width - 8, box.y + box.height / 2, { button: 'right' });
  await expect(page.locator(contextMenu)).toBeVisible();

  for (const action of path) {
    await page.locator(`[data-action="${action}"]`).first().hover();
    await expect(page.locator(`[data-flyout="${action}"]`)).toBeVisible();
  }

  return page.locator(`[data-flyout="${path.at(-1)}"] [data-inkbrick-part="swatches"]`);
}

test('every colour palette has the same look: × first, «+ Custom color…» in the grid, full-width rows and corners', async ({
  page,
}) => {
  const palettes = {
    text: await look(await formattingPanel(page, 'color')),
    highlight: await look(await formattingPanel(page, 'highlight')),
    block: await look(await blockMenu(page)),
    cell: await look(await tableFlyout(page, ['table-cell-background'])),
    border: await look(await tableFlyout(page, ['table-cell-borders', 'table-border-colorMenu'])),
  };
  const reference = palettes.block;

  for (const [where, palette] of Object.entries(palettes)) {
    expect(palette, where).toEqual({
      first: '',
      firstHasCross: true,
      custom: true,
      fullWidth: true,
      height: expect.any(String),
      radius: reference.radius,
      sameSize: true,
    });
  }

  expect(reference.radius).not.toBe('50%');
  expect(parseFloat(reference.radius)).toBeLessThan(parseFloat(reference.height) / 2);
});

test('the palette inside the main context menu fits the menu: no horizontal scrollbar', async ({
  page,
}) => {
  await page.goto('/?lang=en');
  await page.locator('.editable').first().click();
  await page.keyboard.type('tint');
  await page.keyboard.press('Shift+Home');

  const box = (await page.locator('.editable').first().boundingBox())!;

  await page.mouse.click(box.x + 40, box.y + box.height / 2, { button: 'right' });

  const menu = page.locator(contextMenu);

  await menu.locator('[data-format="color"]').click();
  await expect(menu.locator('[data-inkbrick-part="swatches"]')).toBeVisible();

  const fits = await menu.evaluate((node) => node.scrollWidth <= node.clientWidth);

  expect(fits).toBe(true);
});

test('the main context menu keeps its width when the palette or «Turn into» opens; the list goes under the whole row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/?lang=en');
  await page.locator('.editable').first().click();
  await page.keyboard.type('tint word');
  await page.keyboard.press('Shift+Home');

  const box = (await page.locator('.editable').first().boundingBox())!;

  await page.mouse.click(box.x + 20, box.y + box.height / 2, { button: 'right' });

  const menu = page.locator(contextMenu);
  const width = () => menu.evaluate((node) => node.getBoundingClientRect().width);
  const closed = await width();

  await menu.locator('[data-format="color"]').click();
  await expect(menu.locator('[data-inkbrick-part="swatches"]')).toBeVisible();
  expect(Math.abs((await width()) - closed)).toBeLessThanOrEqual(4);

  await menu.locator('[data-format="color"]').click();
  await menu.locator('[data-format="turn-into"]').click();

  const list = menu.locator('[data-inkbrick-part="turn-menu"]');

  await expect(list).toBeVisible();
  expect(Math.abs((await width()) - closed)).toBeLessThanOrEqual(4);

  // Все кнопки форматирования — в одном ряду над списком, а не после него.
  const listTop = (await list.boundingBox())!.y;
  const rows = await menu
    .locator('[data-inkbrick-ui="toolbar"] > button')
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));

  expect(new Set(rows.map(Math.round)).size).toBe(1);
  expect(Math.max(...rows)).toBeLessThan(listTop);
});

test('«+ Custom color…» opens the picker in a popover beside the menu; Escape or a click elsewhere closes only it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  const menu = page.getByTestId('block-menu');
  const palette = await blockMenu(page);
  const button = page.getByTestId('block-menu').locator('[data-inkbrick-part="custom-color"]');

  await expect(palette).toBeVisible();
  await button.click();

  const popover = page.locator('[data-inkbrick-part="color-popover"]');

  await expect(popover.locator('[data-inkbrick-part="color-area"]')).toBeFocused();

  // Рядом с меню, а не поверх него.
  const menuBox = (await menu.boundingBox())!;
  const popoverBox = (await popover.boundingBox())!;

  expect(
    popoverBox.x >= menuBox.x + menuBox.width || popoverBox.x + popoverBox.width <= menuBox.x,
  ).toBe(true);

  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await expect(menu).toBeVisible();
  await expect(button).toBeFocused();

  await button.click();
  await expect(popover).toBeVisible();
  // Клик по другому месту меню закрывает окошко, меню остаётся.
  await menu.locator('[data-inkbrick-part="swatch"][data-color=""]').hover();
  await page.mouse.down();
  await expect(popover).toHaveCount(0);
  await page.mouse.up();
});

async function compare(grid: Locator, expected: Record<string, string>, text = false) {
  await expect(grid).toBeVisible();
  const actual = await grid
    .locator('[data-inkbrick-part="swatch"]:not([data-color=""])')
    .evaluateAll(
      (buttons, isText) =>
        Object.fromEntries(
          buttons.map((b) => [
            b.getAttribute('data-color'),
            isText ? getComputedStyle(b).color : getComputedStyle(b).backgroundColor,
          ]),
        ),
      text,
    );
  expect(actual).toEqual(expected);
}
async function check(grid: Locator, target: Locator, property = 'background-color', text = false) {
  const colors: Record<string, string> = {};
  const samples = grid.locator(
    'button[data-color]:not([data-color=""]):not([data-color="custom"])',
  );
  await expect(samples.first()).toBeVisible();
  const count = await samples.count();
  expect(count).toBeGreaterThanOrEqual(14);
  for (const sample of await samples.all()) {
    const name = await sample.getAttribute('data-color');
    const expected = await sample.evaluate(
      (el, isText) => (isText ? getComputedStyle(el).color : getComputedStyle(el).backgroundColor),
      text,
    );
    colors[name!] = expected;
    await sample.click();
    await expect.soft(target, String(name)).toHaveCSS(property, expected, { timeout: 500 });
  }
  return colors;
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });
    test.beforeEach(async ({ page }) => {
      await page.goto('/?lang=en&persist=0');
      await page.locator('.editable').first().click();
    });
    test('imported six-digit marker keeps its original opacity in the picker and indicator', async ({
      page,
    }) => {
      await page.goto('/?lang=en&formatting=toolbar&persist=0');
      await page.locator('.editable').first().click();
      await page.keyboard.type('legacy');
      const snapshot = await page.evaluate(() => window.__inkbrick!.main.editor.serialize());
      const block = Object.values(snapshot.blocks).find((b) => b.flavour === 'block:paragraph')!;
      await page.getByTestId('import-file').setInputFiles({
        name: 'legacy.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({
            ...snapshot,
            blocks: {
              ...snapshot.blocks,
              [block.id]: {
                ...block,
                content: [{ insert: 'legacy', attributes: { backgroundColor: '#ff0000' } }],
              },
            },
          }),
        ),
      });
      const span = page.locator('[data-inkbrick-bg="custom"]');
      await expect(span).toHaveCSS('background-color', /0\.35/);
      await span.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+Home');
      const trigger = page.locator(toolbar + ' [data-format="highlight"]');
      await expect(trigger.locator('[data-inkbrick-part="indicator"]')).toHaveCSS(
        'background-color',
        'rgba(255, 0, 0, 0.35)',
      );
      await trigger.click();
      await expect(page.locator(toolbar + ' [data-inkbrick-part="custom-color-sample"]')).toHaveCSS(
        'background-image',
        /rgba\(255, 0, 0, 0\.35\)/,
      );
    });

    test('text and highlight in properties', async ({ page }) => {
      await page.keyboard.type('Test');
      await page.getByTestId('properties-toggle').click();
      const panel = page.locator('.property-colors');
      await panel.locator(':scope > button').first().click();
      const ink = await check(
        panel,
        page.locator('.editable [data-inkbrick-color]').first(),
        'color',
        true,
      );
      await panel.locator(':scope > button').nth(1).click();
      const highlight = await check(panel, page.locator('.editable [data-inkbrick-bg]').first());
      for (const kind of ['color', 'highlight'] as const) {
        const expected = kind === 'color' ? ink : highlight;
        const grid = await formattingPanel(page, kind);
        await compare(grid, expected, kind === 'color');
        await grid.locator('[data-color="blue"]').click();
        await expect(
          page.locator(toolbar + ' [data-format="' + kind + '"] [data-inkbrick-part="indicator"]'),
        ).toHaveCSS('background-color', expected.blue);
        await page.goto('/?lang=en&persist=0');
        const paragraph = page.locator('.editable').first();
        await paragraph.click();
        await page.keyboard.type('tint');
        await page.keyboard.press('Shift+Home');
        await paragraph.click({ button: 'right', position: { x: 10, y: 10 } });
        const menu = page.locator(contextMenu);
        await menu.locator('[data-format="' + kind + '"]').click();
        await compare(menu.locator('[data-inkbrick-part="swatches"]'), expected, kind === 'color');
      }
    });
    test('formula ink and block background', async ({ page }) => {
      await page.keyboard.type('$$ ');
      await page.locator('.formula-source').fill('x');
      await page.locator('dialog [data-primary]').click();
      const math = page.locator('.formula-display math');
      await math.click();
      await page.getByTestId('properties-toggle').click();
      await check(page.locator('[data-property="color"] .box-fill'), math, 'color');
      const fill = await check(
        page.locator('[data-property="background"] .box-fill'),
        page.locator('.block-formula'),
      );
      const block = page.locator('.block-formula');
      const frame = page.locator('.frame-color');
      expect(
        await frame
          .locator('button')
          .evaluateAll((buttons) =>
            buttons.every(
              (button) =>
                Math.abs(
                  button.getBoundingClientRect().width - button.getBoundingClientRect().height,
                ) <= 1,
            ),
          ),
      ).toBe(true);
      await check(frame, block, 'border-top-color');
      await frame.locator('button').first().click();
      await expect(block).toHaveCSS('border-top-color', 'rgb(129, 139, 156)');
      for (const [selector, css] of [
        ['[data-property="background"] .box-fill', 'background-color'],
        ['.frame-color', 'border-top-color'],
      ] as const) {
        const scope = page.locator(selector);
        if (css === 'border-top-color') await page.getByTestId('box-thickness').fill('3');
        await pickCustomColor(scope, '13579b');
        await expect(scope.locator('[data-inkbrick-part="custom-color-sample"]')).toHaveCSS(
          'background-color',
          'rgb(19, 87, 155)',
        );
        await expect(block).toHaveCSS(css, 'rgb(19, 87, 155)');
      }
      await compare(await blockMenu(page), fill);
    });
    test('cell background and borders', async ({ page }) => {
      await page.keyboard.type('/table');
      await page.keyboard.press('Enter');
      const cell = page.locator('td').nth(4);
      await cell.click();
      await page.getByTestId('properties-toggle').click();
      const prop = (id: string) => page.locator('#block-properties [data-property="' + id + '"]');
      const fill = await check(prop('table-cell-background'), cell);
      await prop('table-cell-borders').locator('summary').first().click();
      await prop('table-border-all').click();
      const border = prop('table-border-colorMenu');
      await border.locator('summary').click();
      const line = await check(border, cell, 'border-top-color');
      await compare(await tableFlyout(page, ['table-cell-background']), fill);
      await compare(
        await tableFlyout(page, ['table-cell-borders', 'table-border-colorMenu']),
        line,
      );
    });
  });
}
