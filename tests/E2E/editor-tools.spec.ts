import { test, expect } from '@playwright/test';

test('pinned tools keep the selection and share commands with the palette', async ({ page }) => {
  await page.goto('/?lang=en');
  const panel = page.getByTestId('editor-tools');
  const button = (id: string) => panel.locator('[data-tool="' + id + '"]');
  const text = page.locator('.editable').first();
  await text.click();
  await page.keyboard.type('sample');
  await expect(button('format.bold')).toBeDisabled();
  await button('align.right').click();
  await expect(button('align.right')).toHaveAttribute('aria-pressed', 'true');
  await button('align.right').hover();
  await expect
    .poll(() =>
      button('align.right').evaluate((el) => {
        const css = getComputedStyle(el);
        const brand = document.createElement('span');
        brand.style.backgroundColor = 'var(--inkbrick-brand-bg)';
        el.append(brand);
        const visible =
          css.backgroundColor === getComputedStyle(brand).backgroundColor &&
          css.backgroundColor !== getComputedStyle(el.querySelector('svg')!).color;
        brand.remove();
        return visible;
      }),
    )
    .toBe(true);
  await page.keyboard.press('Shift+Home');
  await button('format.bold').click();
  await expect(button('format.bold')).toHaveAttribute('aria-pressed', 'true');
  await expect(text.locator('strong,b,[data-bold="true"],span[style*="font-weight"]')).toHaveText(
    'sample',
  );
  await button('align.center').click();
  await expect(button('align.center')).toHaveAttribute('aria-pressed', 'true');
  await button('format.clear').click();
  await expect(button('format.bold')).toHaveAttribute('aria-pressed', 'false');
  await button('history.undo').click();
  await expect(text.locator('strong,b,[data-bold="true"],span[style*="font-weight"]')).toHaveText(
    'sample',
  );
  await panel.getByTestId('open-commands').click();
  await expect(page.getByTestId('command-palette')).toBeVisible();
});

test('pinned tools follow Markdown and source mode', async ({ page }) => {
  await page.goto('/?lang=en');
  page.on('dialog', (dialog) => dialog.accept());
  const panel = page.getByTestId('editor-tools');
  await expect(panel.locator('[data-tool="format.underline"]')).toBeVisible();
  await page.getByTestId('mode-read').click();
  await expect(panel).toHaveCount(0);
  await page.getByTestId('mode-edit').click();
  await page.getByTestId('mode-markdown').click();
  await expect(panel.locator('[data-tool="format.underline"],[data-group="align"]')).toHaveCount(0);
  await expect(panel.locator('[data-tool="format.bold"]')).toBeVisible();
  await expect(panel.locator('[data-tab="layout"]')).toHaveCount(0);
  await page.locator('.editable').first().click();
  await panel.locator('[data-tab="insert"]').click();
  await expect(panel.locator('[data-tool="insert.image"]')).toBeVisible();
  await expect(
    panel.locator('[data-tool="insert.columns2"],option[value="insert.columns3"]'),
  ).toHaveCount(0);
  await page.getByTestId('view-source').click();
  await expect(panel).toHaveCount(0);
});

test('ribbon inserts a table after the chosen paragraph and edits its properties', async ({
  page,
}) => {
  await page.goto('/?lang=en');
  const text = page.locator('.editable').first();
  await text.click();
  await page.keyboard.type('before');
  await page.keyboard.press('Enter');
  await page.keyboard.type('after');
  await text.click();
  await page.locator('[data-tab="insert"]').click();
  await page.locator('[data-tool="insert.table"]').click();
  const table = page.locator('[data-inkbrick-block="table"]');
  await expect(table).toBeVisible();
  await expect(page.locator('.page-content > .block').nth(1)).toHaveAttribute(
    'data-inkbrick-block',
    'table',
  );
  await table.locator('td').first().click();
  await page.locator('[data-tab="table"]').click();
  await page.locator('[data-tool="table.striped.on"]').click();
  await expect(page.locator('[data-tool="table.striped.off"]')).toBeVisible();
  await page.getByTestId('undo').click();
  await expect(page.locator('[data-tool="table.striped.on"]')).toBeVisible();
  await text.click();
  await expect(page.locator('[data-tab="table"]')).toHaveCount(0);
});

test('ribbon handles layout, columns and view', async ({ page }) => {
  await page.goto('/?lang=ru');
  await page.locator('.editable').first().click();
  await page.locator('[data-tab="insert"]').click();
  await page.locator('[data-tool="insert.columns2"]').click();
  const columns = page.locator('[data-inkbrick-block="column"]');
  await expect(columns).toHaveCount(2);
  await columns.first().locator('.editable').first().click();
  await page.locator('[data-tab="columns"]').click();
  await page.locator('[data-tool="columns.add"]').click();
  await expect(columns).toHaveCount(3);
  await page.locator('#columnGap-value').fill('23');
  await expect(page.getByTestId('columnGap')).toHaveValue('23');
  await page.locator('.spacing-setting').first().getByRole('button').click();
  await page.locator('.spacing-presets').getByText('32 px', { exact: true }).click();
  await expect(page.getByTestId('columnGap')).toHaveValue('32');
  await page.getByTestId('columnGap').press('End');
  await page.locator('[data-tab="layout"]').click();
  await page.locator('[data-tool="spacing.reset"]').click();
  await expect(page.getByTestId('columnGap')).toHaveValue('10');
  await page.locator('[data-tab="view"]').click();
  await page.getByTestId('toggle-toc').click();
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  const status = page.locator('.playground-stats');
  await expect(status).toHaveCSS('position', 'fixed');
  await expect(status.getByRole('button')).toHaveAttribute('aria-pressed', 'false');
  await status.getByRole('button').click();
  await expect(status.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
});

test('sticky ribbon covers column controls when the table scrolls underneath', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('.editable').first().click();
  await page.locator('[data-tab="insert"]').click();
  await page.locator('[data-tool="insert.table"]').click();
  const cell = page.locator('td').first();
  await cell.click();
  const grip = page.locator('[data-inkbrick-part="column-grip"]').first();
  await expect(grip).toBeVisible();
  await grip.evaluate((el) => {
    document.body.style.minHeight = '220vh';
    const bar = document.querySelector('.spacing-bar')!.getBoundingClientRect();
    window.scrollBy(0, el.getBoundingClientRect().top - bar.bottom + 16);
  });
  await expect
    .poll(() =>
      grip.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const x = rect.left + rect.width / 2,
          y = rect.top + rect.height / 2;
        return rect.width > 0 && !!document.elementFromPoint(x, y)?.closest('.spacing-bar');
      }),
    )
    .toBe(true);
});
