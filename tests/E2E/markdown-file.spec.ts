import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const editable = (page: Page) => page.locator('.playground-content .editable');
const source = (page: Page) => page.locator('[data-inkbrick-ui="markdown-source"] textarea');

async function stored(page: Page, key: 'draft' | 'text') {
  return page.evaluate(async (field) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('inkbrick-sandbox');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const read = db.transaction('documents').objectStore('documents').get('document');
      return await new Promise<string | undefined>((resolve, reject) => {
        read.onsuccess = () => resolve(read.result?.[field]);
        read.onerror = () => reject(read.error);
      });
    } finally {
      db.close();
    }
  }, key);
}

async function load(page: Page, text: string) {
  await page.getByTestId('import-file').setInputFiles({
    name: 'example.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(text),
  });
  await expect(page.locator('.playground-header')).toContainText('.md');
}

async function download(page: Page) {
  const sidebar = page.getByTestId('sidebar-toggle');
  if ((await sidebar.getAttribute('aria-expanded')) === 'false') await sidebar.click();
  await page.getByTestId('tools-menu').click();
  const result = page.waitForEvent('download');
  await page.getByTestId('export-markdown').click();
  const file = await result;
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  return readFile(await file.path(), 'utf8');
}

test('restores a Markdown draft after restarting the browser', async ({
  playwright,
  browserName,
  baseURL,
}, info) => {
  test.slow();
  const launch = () =>
    playwright[browserName].launchPersistentContext(info.outputPath('profile'), { baseURL });
  const first = await launch();
  try {
    const page = await first.newPage();
    await page.goto('/?lang=en&persist=1');
    await load(page, 'Original');
    await page.getByTestId('view-source').click();
    await source(page).fill('Restart **draft**');
    await expect.poll(() => stored(page, 'draft'), { timeout: 15000 }).toBe('Restart **draft**');
  } finally {
    await first.close();
  }
  const second = await launch();
  try {
    const page = await second.newPage();
    await page.goto('/?lang=en&persist=1');
    await expect(source(page)).toHaveValue('Restart **draft**');
    await page.getByTestId('view-blocks').click();
    await expect(editable(page).first()).toHaveText('Restart draft');
    await page.getByTestId('undo').click();
    await expect(editable(page).first()).toHaveText('Original');
  } finally {
    await second.close();
  }
});

test.describe('Visual Markdown files', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?lang=en&persist=1');
    await expect(editable(page).first()).toBeVisible();
  });
  test('keeps selection in the second repeated paragraph and remembers the clean view', async ({
    page,
  }) => {
    const text = 'First **word**\r\n\r\nFirst **word**';
    await load(page, text);
    await editable(page).nth(1).click();
    await page.keyboard.press('End');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('word');
    await page.getByTestId('view-source').click();
    await expect
      .poll(() =>
        source(page).evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]),
      )
      .toEqual([24, 28]);
    await page.getByTestId('view-blocks').click();
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('word');
    await page.getByTestId('view-source').click();
    await expect(source(page)).toBeFocused();
    await page.reload();
    await expect(source(page)).toHaveValue(text.replace(/\r/g, ''));
    await source(page).fill('Changed\n\nSecond');
    await page.getByTestId('view-blocks').click();
    await expect(editable(page).last()).toHaveText('Second');
    await page.keyboard.type('!');
    await expect(editable(page).last()).toHaveText('Second!');
  });

  test('maps task labels past repeated list markers and preserves nested Markdown', async ({
    page,
  }) => {
    const text = '* [x] x\n   + __nested__\n   + _second_';
    await load(page, text);
    await editable(page).first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.getByTestId('view-source').click();
    await expect
      .poll(() =>
        source(page).evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]),
      )
      .toEqual([6, 7]);
    await page.getByTestId('view-blocks').click();
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('x');
    await page.keyboard.type('Task');
    expect(await download(page)).toBe(text.replace('] x', '] Task'));
  });

  test('filters slash commands and pasted rich formatting', async ({ page }) => {
    await load(page, '');
    await editable(page).first().click();
    await page.keyboard.type('/');
    const menu = page.getByTestId('slash-menu');
    await expect(menu).toBeVisible();
    await expect(
      menu.getByRole('option').filter({
        hasText: /^(columns|callout|formula|toggle|counter|footnote|table of contents)/i,
      }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Backspace');
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', 'Bold plain');
      data.setData('text/html', '<p><b>Bold</b> <u style="color:red">plain</u></p>');
      document
        .querySelector('.inkbrick-editor')!
        .dispatchEvent(
          Object.defineProperty(
            new Event('paste', { bubbles: true, cancelable: true }),
            'clipboardData',
            { value: data },
          ),
        );
    });
    await expect(editable(page).first()).toHaveText('Bold plain');
    expect(await download(page)).toBe('**Bold** plain');
  });

  test('keeps the viewport and history through repeated switches and reopening', async ({
    page,
  }) => {
    const text = Array.from({ length: 80 }, (_, i) => 'Paragraph ' + i).join('\n\n');
    await load(page, text);
    await editable(page).nth(50).click();
    await page.keyboard.press('End');
    const top = await page.evaluate(() => scrollY);
    expect(top).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) {
      await page.getByTestId('view-source').click();
      await expect(source(page)).toBeFocused();
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
      await page.getByTestId('view-blocks').click();
      await expect(editable(page).nth(50)).toBeInViewport();
    }
    await page.getByTestId('view-source').click();
    await source(page).fill(text + '!');
    await page.getByTestId('view-blocks').click();
    await page.getByTestId('undo').click();
    await expect(editable(page).last()).toHaveText('Paragraph 79');
    await page.getByTestId('redo').click();
    await expect(editable(page).last()).toHaveText('Paragraph 79!');
    await expect.poll(() => stored(page, 'text')).toBe(text + '!');
    const next = await page.context().newPage();
    await page.close();
    await next.goto('/?lang=en&persist=1');
    await expect(editable(next).last()).toHaveText('Paragraph 79!');
  });

  test('rejects side columns and unsupported table and image actions', async ({ page }) => {
    await load(
      page,
      'First\n\nSecond\n\n| Key | Value |\n| --- | --- |\n| Name | Alice |\n\n![Photo](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==)',
    );
    await editable(page).first().hover();
    const grip = page.getByTestId('block-handle').locator('[data-action="grip"]');
    await expect(grip).toBeVisible();
    const box = (await grip.boundingBox())!;
    const target = (await editable(page).nth(1).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 6, target.y + target.height / 2, { steps: 10 });
    await page.mouse.up();
    await expect(page.locator('[data-inkbrick-block="columns"]')).toHaveCount(0);
    await editable(page).filter({ hasText: 'Alice' }).click({ button: 'right' });
    const menu = page.getByTestId('context-menu');
    await expect(menu).toBeVisible();
    await expect(menu.locator('[data-action="table-column-wider"]')).toHaveCount(0);
    await expect(menu).not.toContainText(/merge cells|cell color|table design/i);
    await page.keyboard.press('Escape');
    const image = page.locator('.playground-content [data-inkbrick-block="image"]');
    await image.hover();
    await expect(image.locator('[data-tool="view"]')).toHaveCount(1);
    await expect(
      image.locator('[data-tool="crop"],[data-tool="align"],[data-tool="caption"]'),
    ).toHaveCount(0);
  });

  test('preserves indentation after a source edit and reload', async ({ page }) => {
    await load(page, 'abc');
    await editable(page).first().click();
    await page.keyboard.press('Home');
    await page.keyboard.insertText('    ');
    await page.getByTestId('view-source').click();
    await expect(source(page)).toHaveValue('&#32;&#32;&#32;&#32;abc');
    await source(page).fill('&#32;&#32;&#32;&#32;abc<br>---<br>end');
    await page.getByTestId('view-blocks').click();
    await expect(editable(page)).toHaveCount(1);
    await expect.poll(() => stored(page, 'text')).toBe('&#32;&#32;&#32;&#32;abc<br>---<br>end');
    await page.reload();
    await expect(editable(page)).toHaveCount(1);
    await expect(
      page.locator('.playground-content [data-inkbrick-block="paragraph"]'),
    ).toBeVisible();
    await expect(editable(page)).toHaveText(/ {4}abc/);
  });

  test('keeps bytes, edits a list visually, downloads the open draft and restores after reload', async ({
    page,
  }) => {
    const text = '\ufeff# Title\r\n\r\n__Bold__\r\n\r\n* First\r\n* Last\r\n\r\n<!-- keep -->';
    await load(page, text);
    expect(await download(page)).toBe(text);
    await editable(page).filter({ hasText: 'Last' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' item');
    const changed = text.replace('Last', 'Last item');
    expect(await download(page)).toBe(changed);
    await page.getByTestId('view-source').click();
    await expect(source(page)).toHaveValue(changed.replace(/\r/g, ''));
    await source(page).fill('## Changed\n\n**Done**');
    expect(await download(page)).toBe('## Changed\r\n\r\n**Done**');
    await page.getByTestId('view-blocks').click();
    await expect(editable(page).first()).toContainText('Changed');
    await expect
      .poll(() => stored(page, 'text'), { timeout: 20000 })
      .toBe('## Changed\r\n\r\n**Done**');
    await page.reload();
    await expect(editable(page).first()).toContainText('Changed');
    expect(await download(page)).toBe('## Changed\r\n\r\n**Done**');
  });
  test('an uncommitted source draft survives a reload', async ({ page }) => {
    await load(page, 'Original');
    await page.getByTestId('view-source').click();
    await source(page).fill('Draft **text**');
    await expect.poll(() => stored(page, 'draft'), { timeout: 20000 }).toBe('Draft **text**');
    await page.reload();
    await expect(source(page)).toHaveValue('Draft **text**');
    await page.getByTestId('view-blocks').click();
    await expect(editable(page).first()).toHaveText('Draft text');
    await page.getByTestId('undo').click();
    expect(await download(page)).toBe('Original');
  });
  test('a table, checkbox and untouched metadata survive a visual edit on a narrow screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const text =
      '---\ntitle: Example\n---\n\n| Key | Value |\n| :-- | --: |\n| Name | Alice |\n\n- [x] Done\n\n<!-- keep -->';
    await load(page, text);
    const cell = editable(page).filter({ hasText: 'Alice' });
    await cell.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Smith');
    expect(await download(page)).toBe(text.replace('Alice', 'Alice Smith'));
  });
  test('renders links and indented code while preserving the original Markdown', async ({
    page,
  }) => {
    const text =
      'Read https://example.org/help. <dev@example.org> [local](../README.md)\n\n    # code\n    **literal**';
    await load(page, text);
    const links = editable(page).locator('a');
    await expect(links).toHaveCount(3);
    await expect(links.nth(0)).toHaveAttribute('href', 'https://example.org/help');
    await expect(links.nth(1)).toHaveAttribute('href', 'mailto:dev@example.org');
    await expect(links.nth(2)).toHaveAttribute('href', '../README.md');
    await expect(page.locator('[data-inkbrick-block="code"]')).toContainText('**literal**');
    expect(await download(page)).toBe(text);
  });
  test('round-trips the manual example and changes just one checkbox', async ({ page }) => {
    const text = await readFile('tests/support/markdown-example.md', 'utf8');
    await load(page, text);
    expect(await download(page)).toBe(text);
    const check = page.locator('.playground-content input[type="checkbox"]').nth(1);
    await check.check();
    await expect(check).toBeChecked();
    expect(await download(page)).toBe(text.replace('- [ ] Фотоаппарат', '- [x] Фотоаппарат'));
    await page.getByTestId('undo').click();
    expect(await download(page)).toBe(text);
  });
  test('recovers oversized autosaves in source mode without overwriting the saved file', async ({
    page,
  }) => {
    const text = '* item\n'.repeat(20001);
    await load(page, 'Initial');
    await expect.poll(() => stored(page, 'text'), { timeout: 20000 }).toBe('Initial');
    await page.evaluate(async (text) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('inkbrick-sandbox');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const transaction = db.transaction('documents', 'readwrite');
      transaction.objectStore('documents').put({ format: 'markdown', text }, 'document');
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
      });
      db.close();
    }, text);
    await page.reload();
    await expect(source(page)).toBeVisible({ timeout: 20000 });
    expect(await download(page)).toBe(text);
    expect(await stored(page, 'text')).toBe(text);
  });
  test('new file has no generated H1, supports bold and rejects underline', async ({ page }) => {
    await page.getByTestId('tools-menu').click();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByTestId('new-markdown').click();
    await expect(page.locator('.playground-header')).toContainText('.md');
    await editable(page).first().click();
    await page.keyboard.type('Hello');
    await page.keyboard.press('Shift+Home');
    await page.keyboard.press('Control+b');
    await page.keyboard.press('Control+u');
    expect(await download(page)).toBe('**Hello**');
  });
});
