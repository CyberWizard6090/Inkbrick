import { pickCustomColor } from './sandbox';
import { test, expect } from '@playwright/test';

test('block properties change only the selected block and reset in one step', async ({ page }) => {
  await page.goto('/?lang=ru&persist=1');
  const text = page.locator('.editable');
  await text.first().click();
  await page.keyboard.type('first');
  await page.keyboard.press('Enter');
  await page.keyboard.type('second');
  const blocks = page.locator('.block-paragraph');
  const first = blocks.first();
  const second = blocks.nth(1);
  const original = await first.boundingBox();
  const toggle = page.getByTestId('properties-toggle');
  await toggle.click();
  const panel = page.getByTestId('block-properties');
  await expect(panel).toBeVisible();
  const field = (key: string) => page.getByTestId('box-' + key);
  await field('all').fill('12');
  await field('paddingLeft').fill('20');
  await field('left').fill('16');
  await field('after').fill('18');
  await field('thickness').fill('3');
  await field('line').click();
  await page.locator('.spacing-presets [data-value="dashed"]').click();
  await panel.locator('.box-fill button').nth(1).click();
  await expect(second).toHaveAttribute('data-background', 'gray');
  await field('radius').fill('14');
  await field('shadow').click();
  await page.locator('.spacing-presets [data-value="medium"]').click();
  await expect(second).toHaveCSS('border-top-style', 'dashed');
  await expect(second).toHaveCSS('border-top-width', '3px');
  await expect(second).toHaveCSS('border-radius', '14px');
  await expect(second).toHaveCSS('padding-top', '12px');
  await expect(second).toHaveCSS('padding-left', '20px');
  await expect(second).toHaveCSS('margin-left', '16px');
  await expect(second).toHaveCSS('margin-bottom', '18px');
  await expect(second).not.toHaveCSS('box-shadow', 'none');
  await expect(first).toHaveCSS('padding-left', '56px');
  expect((await first.boundingBox())!.height).toBe(original!.height);
  await text.first().click();
  await expect(field('thickness')).toHaveValue('0');
  await text.nth(1).click();
  await expect(field('thickness')).toHaveValue('3');
  await field('reset').click();
  await expect(second).toHaveCSS('border-top-width', '0px');
  await expect(second).toHaveCSS('padding-left', '56px');
  await page.getByTestId('undo').click();
  await expect(second).toHaveCSS('padding-left', '20px');
  await toggle.click();
  await expect(panel).toHaveCount(0);
  await page.getByTestId('mode-read').click();
  await expect(second).toHaveCSS('border-radius', '14px');
  await expect(toggle).toHaveCount(0);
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
                resolve(JSON.stringify(read.result ?? {}).includes('"paddingLeft":20'));
              };
            };
          }),
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(second).toHaveCSS('padding-left', '20px');
  await expect(second).toHaveCSS('border-top-style', 'dashed');
});

test('block properties distinguish column content and the entire group', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('.editable').first().click();
  await page.keyboard.type('/2 col');
  await page.keyboard.press('Enter');
  const group = page.locator('[data-inkbrick-block="columns"]');
  const child = group.locator('.block-paragraph').first();
  await child.locator('.editable').click();
  await page.getByTestId('properties-toggle').click();
  await page.getByTestId('box-left').fill('15');
  await expect(child).toHaveCSS('margin-left', '15px');
  await page.getByTestId('box-target').click();
  await page.locator('.spacing-presets [data-value="columns"]').click();
  await page.getByTestId('box-thickness').fill('2');
  await expect(group).toHaveCSS('border-left-width', '2px');
  await expect(child).toHaveCSS('border-left-width', '0px');
  await page.getByTestId('clear-styles').click();
  await expect(group).toHaveCSS('border-left-width', '0px');
  await expect(child).toHaveCSS('margin-left', '0px');
});

test('properties respect reduced motion and keep frame and fill together', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?lang=en');
  await page.locator('.editable').first().click();
  await page.getByTestId('properties-toggle').click();
  const panel = page.getByTestId('block-properties');
  await expect(panel).toHaveCSS('animation-name', 'none');
  const swatch = panel.locator('.box-fill button').nth(3);
  await swatch.click();
  const block = page.locator('.block-paragraph').first();
  await expect(block).toHaveCSS(
    'background-color',
    await swatch.evaluate((el) => getComputedStyle(el).backgroundColor),
  );
  await page.getByTestId('box-thickness').fill('4');
  await page.getByTestId('box-radius').fill('18');
  await expect(block).toHaveCSS('border-radius', '18px');
  await expect(block).toHaveCSS('border-top-width', '4px');
  await page.getByTestId('box-reset').click();
  await expect(block).not.toHaveAttribute('data-background', /.+/);
  await expect(block).toHaveCSS('border-radius', '0px');
});

test('sheet, sidebar and shared colour controls', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
  await page.goto('/?lang=en');
  const sidebar = page.locator('#sandbox-sidebar');
  const sheet = page.locator('.playground-content');
  await expect(sheet).not.toHaveCSS('box-shadow', 'none');
  expect(
    await sheet.evaluate(
      (el) =>
        getComputedStyle(el).backgroundColor !== getComputedStyle(document.body).backgroundColor,
    ),
  ).toBe(true);
  await page.getByTestId('sheet-toggle').click();
  await expect(sheet).toHaveCSS('box-shadow', 'none');
  await page.reload();
  await expect(page.getByTestId('sheet-toggle')).toHaveAttribute('aria-checked', 'false');
  await expect(sidebar).toHaveCSS('opacity', '1');
  for (const visible of [false, true]) {
    const moving = await page.getByTestId('sidebar-toggle').evaluate((toggle) => {
      const sidebar = document.querySelector('#sandbox-sidebar')!;
      (toggle as HTMLButtonElement).click();
      return new Promise<boolean>((resolve) =>
        requestAnimationFrame(() => resolve(sidebar.getAnimations().length > 0)),
      );
    });
    expect(moving).toBe(true);
    await expect(sidebar).toHaveCSS('opacity', visible ? '1' : '0');
    await expect(sidebar).toHaveCSS('visibility', visible ? 'visible' : 'hidden');
  }
  await page.locator('.editable').first().click();
  await expect(page.locator('#spaceBefore-value')).toHaveCount(0);
  await page.getByTestId('properties-toggle').click();
  const panel = page.getByTestId('block-properties');
  await expect(panel.locator('input[type=color]')).toHaveCount(0);
  await pickCustomColor(panel.locator('.box-fill'), '#123456');
  const block = page.locator('.block-paragraph').first();
  await expect(block).toHaveCSS('background-color', 'rgb(18, 52, 86)');
  await pickCustomColor(panel.locator('.frame-color'), '#abcdef');
  await expect(block).toHaveCSS('border-top-color', 'rgb(171, 205, 239)');
});

test('properties animate both ways and colour fields fit their panel', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
  await page.goto('/?lang=ru');
  await page.locator('.editable').first().click();
  await page.keyboard.type('longtext'.repeat(12));
  const toggle = page.getByTestId('properties-toggle');
  const panel = page.getByTestId('block-properties');
  await page.evaluate(() => {
    document.addEventListener('animationstart', (event) => {
      if ((event.target as Element).id === 'block-properties')
        document.body.dataset.slide = event.animationName;
    });
  });
  await toggle.click();
  await expect(page.locator('body')).toHaveAttribute('data-slide', 'sandbox-panel');
  for (const name of ['left', 'right', 'all']) await page.getByTestId('box-' + name).fill('80');
  const text = page.locator('.editable').first();
  expect((await text.boundingBox())!.width).toBeGreaterThanOrEqual(47);
  for (const selector of ['.box-fill', '.frame-color']) {
    await panel.locator(selector + ' [data-color=custom]').click();
    const picker = panel.locator('[data-inkbrick-ui=color-picker]');
    await expect(picker).toBeVisible();
    for (const format of ['hex', 'rgb', 'hsb']) {
      await picker.locator('select').selectOption(format);
      expect(await picker.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await picker.locator('[data-inkbrick-part=color-cancel]').click();
  }
  await toggle.click();
  await expect(page.locator('body')).toHaveAttribute('data-slide', 'sandbox-panel-out');
  await expect(panel).toHaveCount(0);
});

test('empty coloured paragraph keeps the slash hint inside for every alignment', async ({
  page,
}) => {
  await page.goto('/?lang=ru');
  const text = page.locator('.editable').first();
  await text.click();
  await page.keyboard.type('Пример');
  await page.getByTestId('properties-toggle').click();
  await page.locator('.box-fill button').nth(3).click();
  await text.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const empty = page.locator('.editable').nth(1);
  for (const align of ['right', 'center', 'justify', 'left']) {
    await page.locator('[data-tool="align.' + align + '"]').click();
    await expect(empty).toHaveAttribute('data-focused', /.*/);
    const expected = align === 'left' ? /^(start|left)$/ : new RegExp('^' + align + '$');
    await expect(empty).toHaveCSS('text-align', expected);
    const geometry = await empty.evaluate((el) => {
      const hint = getComputedStyle(el, '::before');
      return {
        content: hint.content,
        align: hint.textAlign,
        width: parseFloat(hint.width),
        available: el.clientWidth,
        overflow: el.scrollWidth - el.clientWidth,
      };
    });
    expect(geometry.content).toContain('/');
    expect(geometry.align).toMatch(expected);
    expect(geometry.width).toBeLessThanOrEqual(geometry.available + 1);
    expect(geometry.overflow).toBeLessThanOrEqual(1);
  }
});

test('sheet width belongs to the block and its inner margins are editable', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 939 });
  await page.goto('/?lang=ru');
  const text = page.locator('.editable').first();
  await text.click();
  await page.getByTestId('properties-toggle').click();
  const block = page.locator('.block-paragraph').first();
  const sheet = page.locator('.playground-content');
  await expect(page.getByTestId('box-paddingLeft')).toHaveValue('56');
  await expect(page.getByTestId('box-left')).toHaveValue('10');
  await page.getByTestId('box-left').fill('0');
  await page.getByTestId('box-right').fill('0');
  expect((await block.boundingBox())!.width).toBeCloseTo((await sheet.boundingBox())!.width, 0);
  await page.getByTestId('box-all').fill('0');
  expect((await text.boundingBox())!.width).toBeCloseTo((await sheet.boundingBox())!.width, 0);
  await text.hover();
  const handle = page.getByTestId('block-handle');
  await expect(handle).toBeVisible();
  const bounds = (await handle.boundingBox())!;
  expect(bounds.x + bounds.width).toBeLessThan((await sheet.boundingBox())!.x);
  await expect(page.getByTestId('block-properties').locator('select')).toHaveCount(0);
});

test('zero spacing leaves no gap between adjacent paragraphs', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('.editable').first().click();
  await page.keyboard.type('one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await page.getByTestId('properties-toggle').click();
  await page.getByTestId('box-spaceBefore').fill('0');
  const blocks = page.locator('.block-paragraph');
  const first = (await blocks.first().boundingBox())!;
  expect((await blocks.nth(1).boundingBox())!.y).toBeCloseTo(first.y + first.height, 1);
});
test('formula ink and fill are independent', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('.editable').first().click();
  await page.keyboard.type('$$ ');
  await page.locator('.formula-source').fill('x');
  await page.locator('dialog [data-primary]').click();
  await page.locator('.formula-display math').click();
  await page.getByTestId('properties-toggle').click();
  await page.locator('[data-property="color"] button').nth(3).click();
  await page.locator('[data-property="background"] button').nth(2).click();
  await expect(page.locator('.block-formula')).toHaveAttribute('data-background', 'brown');
  await expect(page.locator('.block-formula')).toHaveAttribute('style', /inkbrick-color-gray/);
  await page.getByTestId('box-radius').fill('80');
  await page.getByTestId('box-thickness').fill('12');
  await page.locator('.formula-display math').click();
  await expect(page.locator('.block-formula')).toHaveCSS('border-radius', '80px');
  await expect(page.locator('.formula-display')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const actions = (await page.locator('.formula-actions').boundingBox())!;
  expect(actions.y + actions.height).toBeLessThan(
    (await page.locator('.block-formula').boundingBox())!.y,
  );
});

for (const method of ['text', 'blocks']) {
  test('multiple properties via ' + method, async ({ page }) => {
    await page.goto('/?lang=en');
    const text = page.locator('.editable');
    await text.first().click();
    await page.keyboard.type('one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');
    await page.keyboard.press('Enter');
    await page.keyboard.type('three');
    await text.first().click();
    if (method === 'text') {
      const first = (await text.first().boundingBox())!;
      const second = (await text.nth(1).boundingBox())!;
      await page.mouse.move(first.x + 2, first.y + 12);
      await page.mouse.down();
      await page.mouse.move(second.x + 30, second.y + 12, { steps: 10 });
      await page.mouse.up();
    } else {
      await page.keyboard.press('Escape');
      await page.keyboard.press('Shift+ArrowDown');
    }
    await page.getByTestId('properties-toggle').click();
    await expect(page.locator('#block-properties strong')).toContainText('2');
    await page.getByTestId('box-radius').fill('24');
    const blocks = page.locator('.block-paragraph');
    await expect(blocks.first()).toHaveCSS('border-radius', '24px');
    await expect(blocks.nth(1)).toHaveCSS('border-radius', '24px');
    await expect(blocks.nth(2)).not.toHaveCSS('border-radius', '24px');
    await page.locator('.box-fill button').nth(1).click();
    await expect(page.locator('.block-paragraph[data-background="gray"]')).toHaveCount(2);
    await page.evaluate(() => window.__inkbrick!.main.editor.undo());
    await expect(page.locator('.block-paragraph[data-background="gray"]')).toHaveCount(0);
    await expect(blocks.nth(1)).toHaveCSS('border-radius', '24px');
  });
}

test('heading stays inside the sheet with asymmetric margins', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('.editable').first().click();
  await page.keyboard.type('## heading');
  await page.getByTestId('properties-toggle').click();
  await page.getByTestId('box-right').fill('40');
  const sheet = (await page.locator('.playground-content').boundingBox())!;
  const heading = (await page.locator('.block-heading').boundingBox())!;
  expect(sheet.x + sheet.width - heading.x - heading.width).toBeCloseTo(40, 0);
});

test('properties switch between one cell, a rectangle and the table', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('.editable').first().click();
  await page.keyboard.type('/table');
  await page.keyboard.press('Enter');
  const cells = page.locator('td');
  await cells.nth(4).click();
  await page.keyboard.type('value');
  await page.getByTestId('properties-toggle').click();
  const panel = page.getByTestId('block-properties');
  const prop = (name: string) => panel.locator('[data-property="' + name + '"]');
  const fill = prop('table-cell-background');
  const gray = fill.locator('[data-color="gray"]');
  const blue = fill.locator('[data-color="blue"]');
  const background = (sample: typeof gray) =>
    sample.evaluate((el) => getComputedStyle(el).backgroundColor);
  const preview = await background(gray);
  expect(preview).not.toBe(await background(blue));
  await gray.hover();
  expect(await background(gray)).toBe(preview);
  await gray.click();
  await expect(cells.nth(4)).toHaveAttribute('data-background', 'gray');
  await expect.poll(() => background(cells.nth(4))).toBe(preview);
  await blue.click();
  await expect(cells.nth(4)).toHaveAttribute('data-background', 'blue');
  await expect(page.locator('td[data-background]')).toHaveCount(1);
  await prop('table-cell-borders').locator('summary').first().click();
  await prop('table-border-all').click();
  await expect(cells.nth(4)).toHaveAttribute('data-border-top', 'thin');
  await panel.getByTestId('property-column-type').click();
  await page.locator('.spacing-presets [data-value="number"]').click();
  await expect(panel.getByTestId('property-column-type')).toContainText('Number');
  await panel.getByRole('spinbutton', { name: 'Width, px' }).fill('140');
  await expect(panel.getByRole('spinbutton', { name: 'Width, px' })).toHaveValue('140');
  await page.getByTestId('property-column-width-presets').click();
  await page.locator('.spacing-presets [data-value=""]').click();
  await expect(page.getByTestId('property-column-width')).toHaveValue('');
  await expect(prop('table-striped')).toHaveRole('switch');
  await prop('table-striped').click();
  await expect(page.locator('.block-table')).toHaveAttribute('data-striped', 'true');
  await panel.locator('[data-action="table-style-green"]').click();
  await expect(page.locator('.block-table')).toHaveAttribute('data-table-style', 'green');
  expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
    1,
  );
  const a = (await cells.first().boundingBox())!,
    b = (await cells.nth(4).boundingBox())!;
  await page.mouse.move(a.x + 6, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('td[data-cell-selected]')).toHaveCount(4);
  await fill.locator('[data-color="red"]').click();
  await expect(page.locator('td[data-background="red"]')).toHaveCount(4);
  await prop('align.center').click();
  await expect(page.locator('td[data-align="center"]')).toHaveCount(4);
  await prop('mergeTableCells').click();
  await expect(cells.first()).toHaveAttribute('colspan', '2');
  await prop('splitTableCell').click();
  await expect(cells.first()).not.toHaveAttribute('colspan', '2');
});

test('properties format a whole paragraph at the caret and follow a heading', async ({ page }) => {
  await page.goto('/?lang=en');
  const text = page.locator('.editable');
  await text.first().click();
  await page.keyboard.type('paragraph');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## heading');
  await text.first().click();
  await page.getByTestId('properties-toggle').click();
  const panel = page.getByTestId('block-properties');
  await panel.locator('[data-property="format.bold"]').click();
  await expect(text.first().locator('strong,b,[data-bold]').first()).toHaveText('paragraph');
  await text.nth(1).click();
  await panel.getByTestId('property-level').click();
  await page.locator('.spacing-presets [data-value="3"]').click();
  await expect(page.locator('.block-heading')).toHaveAttribute('data-level', '3');
  await text.first().click();
  await expect(panel.getByTestId('property-level')).toHaveCount(0);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(
    'shared property controls fit the panel and work by keyboard in ' + colorScheme,
    async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto('/?lang=ru&persist=0');
      await page.locator('.editable').first().click();
      await page.keyboard.type('## Chapter');
      await page.getByTestId('properties-toggle').click();
      const panel = page.getByTestId('block-properties');
      const toggle = panel.getByRole('switch');
      await expect(toggle).toHaveAttribute('aria-checked', 'false');
      await toggle.press('Space');
      await expect(toggle).toHaveAttribute('aria-checked', 'true');
      await toggle.press('Space');
      await panel.getByTestId('box-radius-presets').click();
      await page.locator('.spacing-presets [data-value="24"]').click();
      await expect(panel.getByTestId('box-radius')).toHaveValue('24');
      await expect(page.locator('.block-heading')).toHaveCSS('border-radius', '24px');
      await expect(
        panel.locator(
          '.box-fill [data-inkbrick-part="swatches"], .frame-color [data-inkbrick-part="swatches"]',
        ),
      ).toHaveCount(2);
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    },
  );
}
