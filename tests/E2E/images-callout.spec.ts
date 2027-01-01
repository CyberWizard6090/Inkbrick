import { test, expect, type Page } from '@playwright/test';

import { useSystemClipboard } from './sandbox';

const editable = '.editable';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_DATA_URL = `data:image/png;base64,${PNG_BASE64}`;
const png = (name = 'pic.png') => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(PNG_BASE64, 'base64'),
});

interface Row {
  flavour: string;
  text: string;
  props: Record<string, any>;
}

const doc = (page: Page) =>
  page.evaluate(() => {
    const snap = (window as any).__inkbrick.main.snapshot();
    const rows: Row[] = [];
    const walk = (id: string) => {
      const block = snap.blocks[id];
      if (block.flavour !== 'block:page' && block.flavour !== 'block:note') {
        rows.push({
          flavour: block.flavour.replace('block:', ''),
          text: block.content.map((c: any) => c.insert).join(''),
          props: block.props,
        });
      }
      block.children.forEach(walk);
    };
    walk(snap.rootId);
    return rows;
  });

const kinds = async (page: Page) => (await doc(page)).map((r) => r.flavour);

async function paste(
  page: Page,
  data: {
    html?: string;
    text?: string;
    files?: Array<{ name: string; type: string; base64: string }>;
  },
) {
  await page.evaluate((payload) => {
    const dt = new DataTransfer();

    if (payload.html !== undefined) dt.setData('text/html', payload.html);
    if (payload.text !== undefined) dt.setData('text/plain', payload.text);
    for (const f of payload.files ?? []) {
      const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
      dt.items.add(new File([bytes], f.name, { type: f.type }));
    }

    const root = document.querySelector('.inkbrick-editor') as HTMLElement;
    root.focus();
    root.dispatchEvent(
      Object.defineProperty(
        new Event('paste', { bubbles: true, cancelable: true }),
        'clipboardData',
        { value: dt },
      ),
    );
  }, data);
}

const pngFile = (name = 'shot.png') => ({ name, type: 'image/png', base64: PNG_BASE64 });

async function insertImageBlock(page: Page) {
  await page.locator(editable).first().click();
  await page.keyboard.type('/image');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('image-picker')).toBeVisible();
}

/** Вкладка «Ссылка» выбора картинки (по умолчанию открыта «Загрузка»). */
const linkTab = (page: Page) => page.getByRole('tab', { name: 'Link' }).click();

/** Картинка из выбора сразу открывает окно обрезки (`images.cropOnAdd`): закрываем его «Отменой». */
async function skipCrop(page: Page) {
  await page.getByTestId('image-cropper').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('image-cropper')).toHaveCount(0);
}

test.describe('Callout', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.locator(editable).first().click();
  });

  test('slash menu creates a callout; the icon cycles the tone', async ({ page }) => {
    await page.keyboard.type('/callout');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Careful');

    const callout = page.locator('.block-callout');
    await expect(callout).toHaveAttribute('data-tone', 'info');
    await expect(callout.locator('.editable')).toHaveText('Careful');

    for (const tone of ['warning', 'success', 'danger', 'info']) {
      await callout.locator('.callout-icon').click();
      await expect(callout).toHaveAttribute('data-tone', tone);
    }

    await callout.locator('.editable').click();
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await expect(callout.locator('.editable')).toHaveText('Careful!');
  });

  test('Enter continues the callout with the same tone; Enter on an empty one leaves it', async ({
    page,
  }) => {
    await page.keyboard.type('/callout');
    await page.keyboard.press('Enter');
    await page.locator('.callout-icon').click(); // warning
    await page.locator('.block-callout .editable').click();
    await page.keyboard.type('one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');

    await expect(page.locator('.block-callout[data-tone="warning"]')).toHaveCount(2);

    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    expect(await kinds(page)).toEqual(['callout', 'callout', 'paragraph']);
  });

  test('copy puts <aside data-callout> in the HTML; pasting it back (or from elsewhere) makes a callout', async ({
    page,
    context,
  }) => {
    await useSystemClipboard(context);
    await page.keyboard.type('/callout');
    await page.keyboard.press('Enter');
    await page.locator('.callout-icon').click();
    await page.locator('.block-callout .editable').click();
    await page.keyboard.type('Heads up');
    await page.keyboard.press(`${modifier}+A`);
    await page.keyboard.press(`${modifier}+C`);

    const html = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      return await (await item.getType('text/html')).text();
    });
    expect(html).toContain('<aside data-callout="warning">Heads up</aside>');

    await paste(page, {
      html: '<aside data-callout="danger">Stop</aside><aside data-callout="bogus">Odd</aside>',
    });
    const rows = await doc(page);

    expect(rows.slice(-2).map((r) => [r.flavour, r.text, r.props.tone])).toEqual([
      ['callout', 'Stop', 'danger'],
      ['callout', 'Odd', 'info'],
    ]);
  });

  test('"Turn into" from the block menu works and undo restores the paragraph', async ({
    page,
  }) => {
    await page.keyboard.type('note');
    await page.locator(editable).first().hover();
    await page.locator('[data-testid="block-handle"] [data-action="grip"]').click();
    await page.locator('[data-testid="block-menu"] [data-action="callout"]').click();

    await expect(page.locator('.block-callout .editable')).toHaveText('note');

    await page.keyboard.press(`${modifier}+Z`);
    await expect(page.locator('.block-callout')).toHaveCount(0);
  });
});

test.describe('Image: adding', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('the slash menu inserts an image block with a picker and a paragraph below', async ({
    page,
  }) => {
    await insertImageBlock(page);

    expect(await kinds(page)).toEqual(['image', 'paragraph']);

    await page.keyboard.type('after');
    await expect(page.locator(editable).first()).toHaveText('after');
  });

  test('embedding by link: normalises the address, rejects unsafe ones', async ({ page }) => {
    await insertImageBlock(page);
    await linkTab(page);
    const input = page.getByLabel('Image URL');

    for (const bad of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', '   ']) {
      await input.fill(bad);
      await input.press('Enter');
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(page.locator('.image-figure')).toHaveCount(0);
    }

    await input.fill(PNG_DATA_URL);
    await input.press('Enter');

    await expect(page.locator('.image-figure img')).toHaveAttribute('src', PNG_DATA_URL);
    expect((await doc(page))[0].props.src).toBe(PNG_DATA_URL);
  });

  test('a bare domain gets https://; an unreachable image shows a recoverable error', async ({
    page,
  }) => {
    await insertImageBlock(page);
    await page.route('https://images.invalid/**', (route) => route.abort());

    await linkTab(page);
    await page.getByLabel('Image URL').fill('images.invalid/a.png');
    await page.getByRole('button', { name: 'Embed' }).click();

    expect((await doc(page))[0].props.src).toBe('https://images.invalid/a.png');
    await expect(page.getByText('The image could not be loaded')).toBeVisible();

    await page.getByRole('button', { name: 'Replace' }).click();
    await expect(page.getByTestId('image-picker')).toBeVisible();
    expect((await doc(page))[0].props.src).toBe('');
  });

  test('uploading a file embeds it as a data URL', async ({ page }) => {
    await insertImageBlock(page);
    await page.getByTestId('image-file').setInputFiles(png('My Photo.png'));

    await expect(page.locator('.image-figure img')).toBeVisible();
    const [image] = await doc(page);

    expect(image.props.src).toBe(PNG_DATA_URL);
    expect(image.props.alt).toBe('My Photo');
  });

  test('unsupported types and oversized files are rejected with a message in the block', async ({
    page,
  }) => {
    await insertImageBlock(page);

    await page
      .getByTestId('image-file')
      .setInputFiles({ name: 'doc.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
    await expect(page.getByRole('alert')).toContainText('Unsupported image type');

    await page
      .getByTestId('image-file')
      .setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(1_600_000) });
    await expect(page.getByRole('alert')).toContainText('larger than');

    expect((await doc(page))[0].props.src).toBe('');
  });

  test('pasting an image file from the clipboard replaces an empty paragraph; one undo removes it', async ({
    page,
  }) => {
    await page.locator(editable).first().click();
    await paste(page, { files: [pngFile()] });

    await expect(page.locator('.image-figure img')).toBeVisible();
    expect(await kinds(page)).toEqual(['image', 'paragraph']);
    expect((await doc(page))[0].props.src).toBe(PNG_DATA_URL);

    await page.keyboard.type('x'); // каретка стоит в абзаце под картинкой
    await expect(page.locator(editable).first()).toHaveText('x');
    await page.keyboard.press(`${modifier}+Z`);
    await page.keyboard.press(`${modifier}+Z`);

    expect(await kinds(page)).toEqual(['paragraph']);
  });

  test('a pasted image goes after the current block when the paragraph is not empty; several files keep their order', async ({
    page,
  }) => {
    await page.locator(editable).first().click();
    await page.keyboard.type('caption text');
    await paste(page, { files: [pngFile('a.png'), pngFile('b.png')] });

    await expect(page.locator('.image-figure img')).toHaveCount(2);
    expect(await kinds(page)).toEqual(['paragraph', 'image', 'image', 'paragraph']);
    expect((await doc(page)).slice(1, 3).map((r) => r.props.alt)).toEqual(['a', 'b']);
  });

  test('files that are not supported images, and files next to text, do not create images', async ({
    page,
  }) => {
    await page.locator(editable).first().click();
    await paste(page, { files: [{ name: 'a.pdf', type: 'application/pdf', base64: 'AAAA' }] });
    await paste(page, { text: 'spreadsheet cell', files: [pngFile()] }); // текст рядом → обычная вставка

    expect(await kinds(page)).toEqual(['paragraph']);
    expect((await doc(page))[0].text).toBe('spreadsheet cell');
  });

  test('dropping an image file inserts it after the block under the pointer', async ({ page }) => {
    await page.locator(editable).first().click();
    await page.keyboard.type('one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');

    const box = (await page.locator(editable).first().boundingBox())!;

    await page.evaluate(
      ([x, y, b64]) => {
        const dt = new DataTransfer();
        dt.items.add(
          new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'drop.png', {
            type: 'image/png',
          }),
        );
        (document.querySelector('.inkbrick-editor') as HTMLElement).dispatchEvent(
          new DragEvent('drop', {
            dataTransfer: dt,
            clientX: x as number,
            clientY: y as number,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      [box.x + 20, box.y + box.height / 2, PNG_BASE64] as const,
    );

    await expect(page.locator('.image-figure img')).toBeVisible();
    expect((await doc(page)).map((r) => `${r.flavour}:${r.text}`)).toEqual([
      'paragraph:one',
      'image:',
      'paragraph:two',
    ]);
  });
});

test.describe('Image: dragging in from outside', () => {
  /** Перетаскивание над документом: `dragover` (или `drop`) с файлом картинки либо с картинкой с сайта. */
  async function dragTo(
    page: Page,
    type: 'dragover' | 'drop' | 'dragleave',
    x: number,
    y: number,
    from: 'file' | 'site',
  ) {
    await page.evaluate(
      ([type, x, y, from, b64, url]) => {
        const dt = new DataTransfer();

        if (from === 'file') {
          dt.items.add(
            new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'drop.png', {
              type: 'image/png',
            }),
          );
        } else {
          dt.setData('text/uri-list', url);
          dt.setData(
            'text/html',
            `<a href="https://site.test/page"><img src="${url}" alt="site"></a>`,
          );
        }

        (document.querySelector('.inkbrick-editor') as HTMLElement).dispatchEvent(
          new DragEvent(type, {
            dataTransfer: dt,
            clientX: x as number,
            clientY: y as number,
            bubbles: true,
            cancelable: true,
            relatedTarget: null,
          }),
        );
      },
      [type, x, y, from, PNG_BASE64, PNG_DATA_URL] as const,
    );
  }

  async function twoLines(page: Page) {
    await page.goto('/');
    await page.locator(editable).first().click();
    await page.keyboard.type('one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');
  }

  test('the insertion line shows where a dragged file lands, like for a moved block', async ({
    page,
  }) => {
    await twoLines(page);

    const one = (await page.locator(editable).first().boundingBox())!;
    const two = (await page.locator(editable).nth(1).boundingBox())!;
    const line = page.getByTestId('drop-indicator');

    // Верхняя половина строки — перед блоком, нижняя — после него.
    await expect
      .poll(async () => {
        await dragTo(page, 'dragover', one.x + 20, one.y + 3, 'file');

        return line.count();
      })
      .toBe(1);

    const before = (await line.boundingBox())!;

    expect(Math.abs(before.y - one.y)).toBeLessThan(8);

    await dragTo(page, 'dragover', two.x + 20, two.y + two.height - 3, 'file');
    await expect
      .poll(async () => (await line.boundingBox())!.y)
      .toBeGreaterThan(two.y + two.height - 6);

    // Унесли с документа — линии нет.
    await dragTo(page, 'dragleave', 0, 0, 'file');
    await expect(line).toHaveCount(0);

    await dragTo(page, 'dragover', one.x + 20, one.y + 3, 'file');
    await expect(line).toHaveCount(1);
    await dragTo(page, 'drop', one.x + 20, one.y + 3, 'file');

    await expect(page.locator('.image-figure img')).toBeVisible();
    await expect(line).toHaveCount(0);
    expect((await doc(page)).map((r) => `${r.flavour}:${r.text}`)).toEqual([
      'image:',
      'paragraph:one',
      'paragraph:two',
    ]);
  });

  test('an image dragged from a website is inserted by its address where the line was', async ({
    page,
  }) => {
    await twoLines(page);

    const two = (await page.locator(editable).nth(1).boundingBox())!;

    await expect
      .poll(async () => {
        await dragTo(page, 'dragover', two.x + 20, two.y + 3, 'site');

        return page.getByTestId('drop-indicator').count();
      })
      .toBe(1);
    await dragTo(page, 'drop', two.x + 20, two.y + 3, 'site');

    await expect(page.locator('.image-figure img')).toHaveAttribute('src', PNG_DATA_URL);
    expect((await doc(page)).map((r) => r.flavour)).toEqual(['paragraph', 'image', 'paragraph']);
  });

  test('the picker: Upload and Link tabs; an image dropped from a website fills the block', async ({
    page,
  }) => {
    await page.goto('/');
    await insertImageBlock(page);

    const upload = page.getByRole('tab', { name: 'Upload' });
    const link = page.getByRole('tab', { name: 'Link' });

    await expect(upload).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('image-file')).toBeAttached();
    await expect(page.getByRole('textbox', { name: 'Image URL' })).toHaveCount(0);

    await upload.focus();
    await page.keyboard.press('ArrowRight');
    await expect(link).toHaveAttribute('aria-selected', 'true');
    await expect(link).toBeFocused();
    await expect(page.getByRole('textbox', { name: 'Image URL' })).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(upload).toHaveAttribute('aria-selected', 'true');

    // Картинка с сайта, брошенная на выбор, встаёт в этот же блок (линия документа над выбором не нужна).
    const picker = (await page.getByTestId('image-picker').boundingBox())!;

    await page.evaluate(
      ([x, y, url]) => {
        const dt = new DataTransfer();

        dt.setData('text/uri-list', url as string);

        const zone = document.querySelector('[data-testid="image-picker"]')!;

        for (const type of ['dragover', 'drop']) {
          zone.dispatchEvent(
            new DragEvent(type, {
              dataTransfer: dt,
              clientX: x as number,
              clientY: y as number,
              bubbles: true,
              cancelable: true,
            }),
          );
        }
      },
      [picker.x + 20, picker.y + 20, PNG_DATA_URL] as const,
    );

    await skipCrop(page);
    await expect(page.getByTestId('drop-indicator')).toHaveCount(0);
    expect((await doc(page)).map((r) => r.flavour)).toEqual(['image', 'paragraph']);
    expect((await doc(page))[0].props.src).toBe(PNG_DATA_URL);
  });
});

test.describe('Image: uploads (custom uploader)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.locator(editable).first().click();
  });

  test('deleting the block while it uploads is safe: nothing reappears, no errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await paste(page, { files: [pngFile('slow.png')] });
    await expect(page.getByRole('status')).toHaveText('Uploading…');

    await page.evaluate(() => {
      const { editor } = (window as any).__inkbrick.main;
      const image = Object.values(editor.document.dump()).find(
        (block: any) => block.flavour === 'block:image',
      ) as { id: string };

      editor.execute('delete-block', { id: image.id });
    });

    await page.waitForTimeout(1000);

    expect(await kinds(page)).not.toContain('image');
    await expect(page.getByRole('status')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a block appears at once with an "Uploading…" state and is filled when the upload finishes', async ({
    page,
  }) => {
    await paste(page, { files: [pngFile('slow.png')] });

    await expect(page.getByRole('status')).toHaveText('Uploading…');
    expect((await kinds(page))[0]).toBe('image');

    await expect(page.locator('.image-figure img')).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0);
  });

  test('a failed upload removes the empty block and reports the error', async ({ page }) => {
    await page.keyboard.type('keep');
    await paste(page, { files: [pngFile('fail.png')] });

    await expect
      .poll(() => page.evaluate(() => (window as any).__imageErrors))
      .toEqual(['Upload failed']);
    await expect.poll(() => kinds(page)).toEqual(['paragraph', 'paragraph']);
    await expect(page.locator('.block-image')).toHaveCount(0);
  });

  test('the picker upload uses the custom uploader too', async ({ page }) => {
    await page.keyboard.type('/image');
    await page.keyboard.press('Enter');
    await page.getByTestId('image-file').setInputFiles(png('fail-in-picker.png'));

    await expect(page.getByRole('alert')).toHaveText('Upload failed');
    await expect(page.getByTestId('image-picker')).toBeVisible();
  });
});

test.describe('Image: editing', () => {
  async function withImage(page: Page) {
    await page.goto('/');
    await insertImageBlock(page);
    await linkTab(page);
    await page.getByLabel('Image URL').fill(PNG_DATA_URL);
    await page.getByLabel('Image URL').press('Enter');
    await skipCrop(page);
    await expect(page.locator('.image-figure img')).toBeVisible();
    await page.locator('.image-figure').hover();
  }

  test('image handle remains reachable through a neighbouring column with adjustable spacing', async ({
    page,
  }) => {
    await page.goto('/?lang=en');
    await page.locator(editable).first().click();
    await page.keyboard.type('/2 col');
    await page.keyboard.press('Enter');
    const cols = page.locator('[data-inkbrick-block="column"]');
    await cols.first().locator(editable).first().click();
    await page.keyboard.type('neighbour');
    await cols.nth(1).locator(editable).first().click();
    await page.keyboard.type('/image');
    await page.keyboard.press('Enter');
    await linkTab(page);
    await page.getByLabel('Image URL').fill(PNG_DATA_URL);
    await page.getByLabel('Image URL').press('Enter');
    await skipCrop(page);
    const picture = cols.nth(1).locator('.image-figure img');
    const handle = page.getByTestId('block-handle');
    await picture.click();
    await page.keyboard.press('Escape');
    for (const gap of [10, 0, 20]) {
      if (gap === 0) await page.getByTestId('columnGap').press('Home');
      if (gap === 20)
        for (let i = 0; i < 20; i++) await page.getByTestId('columnGap').press('ArrowRight');
      const left = (await cols.first().boundingBox())!;
      expect((await cols.nth(1).boundingBox())!.x - left.x - left.width).toBeCloseTo(gap, 0);
      await picture.hover();
      await cols.nth(1).locator('[data-inkbrick-part="resize"][data-side="start"]').hover();
      await picture.hover();
      const id = await cols
        .nth(1)
        .locator('[data-inkbrick-block="image"]')
        .getAttribute('data-block-id');
      await expect(handle).toHaveAttribute('data-block', id!);
      const grip = handle.locator('[data-action="grip"]');
      const box = (await grip.boundingBox())!;
      await page.mouse.move(box.x + 12, box.y + 12, { steps: 32 });
      await expect(handle).toHaveAttribute('data-block', id!);
      await page.mouse.click(box.x + 12, box.y + 12);
      await expect(page.getByTestId('block-menu')).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });
  test('ribbon edits the selected image and restores width', async ({ page }) => {
    await withImage(page);
    await page.locator('.image-figure img').first().click();
    await page.locator('[data-tab="image"]').click();
    await page.locator('[data-tool="image.right"]').click();
    await expect(page.locator('.image-figure')).toHaveAttribute('data-align', 'right');
    await page.getByTestId('image-width').press('Home');
    await expect(page.getByTestId('image-width')).toHaveValue('10');
    await page.getByTestId('undo').click();
    expect((await doc(page))[0].props.width).toBe(100);
    await page.locator('.image-figure img').first().click();
    await page.getByTestId('properties-toggle').click();
    const panel = page.getByTestId('block-properties');
    await panel.getByTestId('image-width-value').focus();
    await panel.getByTestId('image-width-value').pressSequentially('75');
    await expect(panel.getByTestId('image-width')).toHaveValue('75');
    await panel.locator('[data-tool="image.left"]').click();
    await expect(page.locator('.image-figure')).toHaveAttribute('data-align', 'left');
  });

  test('alignment and width change the props and the layout', async ({ page }) => {
    await withImage(page);

    await page.getByRole('button', { name: 'Alignment' }).click();
    await page.getByRole('menuitemradio', { name: 'Align right' }).click();
    // Ширина — боковой ручкой: с клавиатуры по 5 %.
    const sliders = page.locator('[data-inkbrick-part="picture"] > [data-inkbrick-part="resize"]');
    await expect(sliders).toHaveCount(2);
    for (const slider of await sliders.all()) await expect(slider).toHaveCSS('width', '10px');
    await page.getByRole('slider', { name: 'Image width' }).first().focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');

    expect((await doc(page))[0].props).toMatchObject({ align: 'right', width: 50 });
    await expect(page.locator('.image-figure')).toHaveAttribute('data-align', 'right');
    expect(
      await page.locator('.image-figure').evaluate((el) => (el as HTMLElement).style.width),
    ).toBe('50%');
  });

  test('caption and alt text are saved on Enter/blur — one history step each — and survive undo/redo', async ({
    page,
  }) => {
    await withImage(page);

    await page.getByRole('button', { name: 'Add a caption' }).click();
    await page.getByRole('textbox', { name: 'Caption' }).fill('A tiny image');
    await page.getByRole('textbox', { name: 'Caption' }).press('Enter');
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByLabel('Alt text').fill('pixel');
    await page.getByLabel('Alt text').press('Enter');

    expect((await doc(page))[0].props).toMatchObject({ caption: 'A tiny image', alt: 'pixel' });
    await expect(page.locator('.image-figure img')).toHaveAttribute('alt', 'pixel');

    await page.locator(editable).last().click();
    await page.keyboard.press(`${modifier}+Z`); // alt
    await page.keyboard.press(`${modifier}+Z`); // caption
    expect((await doc(page))[0].props).toMatchObject({ caption: '', alt: '', showCaption: true });
    await expect(page.getByRole('textbox', { name: 'Caption' })).toHaveValue('');
    await page.keyboard.press(`${modifier}+Shift+Z`); // caption again
    await expect(page.getByRole('textbox', { name: 'Caption' })).toHaveValue('A tiny image');
  });

  test('typing in the caption does not leak into the document as text or shortcuts', async ({
    page,
  }) => {
    await withImage(page);

    await page.getByRole('button', { name: 'Add a caption' }).click();
    await page.getByRole('textbox', { name: 'Caption' }).click();
    await page.keyboard.type('# not a heading /image');
    await page.keyboard.press('Escape'); // отмена: значение не сохраняется

    expect(await kinds(page)).toEqual(['image', 'paragraph']);
    expect((await doc(page))[0].props.caption).toBe('');
    await expect(page.getByTestId('slash-menu')).toHaveCount(0);
  });

  test('Replace returns to the picker; the image block has a handle and a working menu', async ({
    page,
  }) => {
    await withImage(page);

    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Replace image' }).click();
    await expect(page.getByTestId('image-picker')).toBeVisible();

    await linkTab(page);
    await page.getByLabel('Image URL').fill(PNG_DATA_URL);
    await page.getByLabel('Image URL').press('Enter');
    await skipCrop(page);
    // Картинка 1×1 растягивается на всю ширину: наводим на её верх без прокрутки (прокрутка прячет ручку).
    await expect(page.locator('.image-figure img')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('.image-figure').hover({ position: { x: 20, y: 20 } });
    await page.locator('[data-testid="block-handle"] [data-action="grip"]').click();
    await page.locator('[data-testid="block-menu"] [data-action="duplicate"]').click();

    await expect(page.locator('.image-figure img')).toHaveCount(2);
  });

  test('Backspace below an image removes it; Delete above it does nothing', async ({ page }) => {
    await withImage(page);
    await page.locator(editable).last().click();
    await page.keyboard.type('below');

    await page.locator(editable).last().click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect(page.locator('.block-image')).toHaveCount(0);

    await page.keyboard.press(`${modifier}+Z`);
    await expect(page.locator('.block-image')).toHaveCount(1);

    await page.evaluate(() => {
      const { editor } = (window as any).__inkbrick.main;
      const note = editor.document.getBlock(editor.document.rootId).children[0];
      const image = editor.document.getBlock(note).children[0];
      editor.dispatch({
        type: 'insertBlock',
        payload: { flavour: 'block:paragraph', parentId: note },
      });
      const above = editor.document.getBlock(note).children[0];
      editor.dispatch({
        type: 'replaceText',
        payload: { blockId: above, from: 0, to: 0, text: 'above' },
      });
      return image;
    });
    await page.locator(editable).first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Delete');

    expect((await doc(page)).map((r) => r.flavour)).toEqual(['paragraph', 'image', 'paragraph']);
    expect((await doc(page))[0].text).toBe('above');
  });
});

test.describe('Image: clipboard and HTML', () => {
  test.beforeEach(async ({ page, context }) => {
    await useSystemClipboard(context);
    await page.goto('/');
    await page.locator(editable).first().click();
  });

  test('HTML figures and inline images become image blocks; unsafe or relative sources are ignored', async ({
    page,
  }) => {
    await paste(page, {
      html: `<figure><img src="${PNG_DATA_URL}" alt="pic"><figcaption>  The   caption </figcaption></figure>
        <p>text <img src="https://cdn.test/a.png" alt="remote"> more</p>
        <img src="/relative.png"><img src="javascript:window.__pwned=1"><img src="data:image/svg+xml;base64,PHN2Zz4=">
        <p><img src="http://x.test/no onerror" onerror="window.__pwned=1"></p>`,
    });

    const rows = await doc(page);

    expect(rows.map((r) => r.flavour)).toEqual(['image', 'paragraph', 'image', 'paragraph']);
    expect(rows[0].props).toMatchObject({ src: PNG_DATA_URL, alt: 'pic', caption: 'The caption' });
    expect(rows[1].text).toBe('text more');
    expect(rows[2].props.src).toBe('https://cdn.test/a.png');
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
  });

  test('copying an image block puts a <figure> in the HTML and the caption in the plain text', async ({
    page,
  }) => {
    await paste(page, {
      html: `<figure><img src="${PNG_DATA_URL}" alt="pic"><figcaption>Cap</figcaption></figure><p>tail</p>`,
    });
    await page.locator(editable).last().click();
    await page.keyboard.press(`${modifier}+A`); // первое нажатие — текст блока, второе — все блоки
    await page.keyboard.press(`${modifier}+A`);
    await expect(page.locator('[data-picked]')).toHaveCount(2); // выбранные блоки подсвечены, картинка тоже
    await page.keyboard.press(`${modifier}+C`);

    const { html, text } = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      return {
        html: await (await item.getType('text/html')).text(),
        text: await (await item.getType('text/plain')).text(),
      };
    });

    expect(html).toContain(
      `<figure><img src="${PNG_DATA_URL}" alt="pic"><figcaption>Cap</figcaption></figure>`,
    );
    expect(text).toBe('Cap\ntail');
  });

  test('an image pasted as an exact fragment keeps its props', async ({ page }) => {
    await page.evaluate((src) => {
      const dt = new DataTransfer();
      dt.setData(
        'application/x-inkbrick-fragment',
        JSON.stringify({
          blocks: [
            {
              flavour: 'block:image',
              props: { src, alt: 'a', caption: 'c', width: 50, align: 'left' },
              content: [],
              children: [],
              complete: true,
            },
          ],
        }),
      );
      const root = document.querySelector('.inkbrick-editor') as HTMLElement;
      root.focus();
      root.dispatchEvent(
        Object.defineProperty(
          new Event('paste', { bubbles: true, cancelable: true }),
          'clipboardData',
          { value: dt },
        ),
      );
    }, PNG_DATA_URL);

    expect((await doc(page))[0]).toMatchObject({
      flavour: 'image',
      props: { src: PNG_DATA_URL, alt: 'a', caption: 'c', width: 50, align: 'left' },
    });
  });

  test('a hostile fragment with an unsafe image source degrades safely', async ({ page }) => {
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData(
        'application/x-inkbrick-fragment',
        JSON.stringify({
          blocks: [
            {
              flavour: 'block:image',
              props: { src: 'javascript:window.__pwned=1', caption: 'x' },
              content: [],
              children: [],
              complete: true,
            },
          ],
        }),
      );
      const root = document.querySelector('.inkbrick-editor') as HTMLElement;
      root.focus();
      root.dispatchEvent(
        Object.defineProperty(
          new Event('paste', { bubbles: true, cancelable: true }),
          'clipboardData',
          { value: dt },
        ),
      );
    });

    const rows = await doc(page);

    expect(rows.every((r) => r.props.src !== 'javascript:window.__pwned=1')).toBe(true);
    await expect(page.locator('.block-image img')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
  });
});

test.describe('Image: read-only', () => {
  test('no editing controls; the caption is plain text', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-inkbrick-root]').waitFor();
    await page.evaluate((src) => {
      const { editor } = (window as any).__inkbrick.main;
      const note = editor.document.getBlock(editor.document.rootId).children[0];
      const first = editor.document.getBlock(note).children[0];

      editor.dispatch({
        type: 'insertBlock',
        payload: {
          flavour: 'block:image',
          afterId: first,
          props: { src, caption: 'Static caption' },
        },
      });
      editor.dispatch({ type: 'insertBlock', payload: { flavour: 'block:image', afterId: first } });
    }, PNG_DATA_URL);
    await page.getByTestId('mode-read').click();

    await expect(page.locator('.image-figure img')).toBeVisible();
    // В режиме чтения у картинки только просмотр и скачивание.
    await expect(page.locator('[data-tool="view"]')).toHaveCount(1);
    await expect(page.locator('[data-tool="download"]')).toHaveCount(1);
    await expect(page.locator('[data-tool="crop"]')).toHaveCount(0);
    await expect(page.locator('[data-inkbrick-part="resize"]')).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Caption' })).toHaveCount(0);
    await expect(page.locator('figcaption')).toHaveText('Static caption');
    await expect(page.getByTestId('image-picker')).toHaveCount(0);
    await expect(page.getByText('No image')).toBeVisible();
  });
});

test.describe('Select all', () => {
  test('selects the text even when the document starts with a callout or a list (non-editable marker first)', async ({
    page,
  }) => {
    await page.goto('/');
    await page.locator(editable).first().click();
    await page.keyboard.type('/callout');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Only block');

    await page.keyboard.press(`${modifier}+A`);
    expect(await page.evaluate(() => getSelection()!.toString())).toContain('Only block');

    await page.keyboard.press('Backspace');
    expect((await doc(page)).map((r) => [r.flavour, r.text])).toEqual([['callout', '']]);

    await page.keyboard.type('- item'); // не шорткат: это уже callout, но выделение и ввод работают
    await page.keyboard.press(`${modifier}+A`);
    expect(await page.evaluate(() => getSelection()!.toString())).toContain('- item');
  });
});

test.describe('Select all with blocks that have no text', () => {
  test.beforeEach(async ({ page, context }) => {
    await useSystemClipboard(context);
    await page.goto('/');
    await page.locator(editable).first().click();
  });

  test('a document that starts with an image: select all + delete clears everything', async ({
    page,
  }) => {
    await paste(page, {
      html: `<figure><img src="${PNG_DATA_URL}" alt="pic"></figure><p>text</p>`,
    });
    expect((await kinds(page))[0]).toBe('image');

    await page.locator(editable).last().click();
    await page.keyboard.press(`${modifier}+A`);
    await page.keyboard.press(`${modifier}+A`);
    await page.keyboard.press('Backspace');

    expect(await kinds(page)).toEqual(['paragraph']);
    expect((await doc(page))[0].text).toBe('');

    await page.keyboard.type('fresh');
    expect((await doc(page))[0].text).toBe('fresh');

    await page.keyboard.press(`${modifier}+Z`);
    await page.keyboard.press(`${modifier}+Z`);
    expect(await kinds(page)).toContain('image');
  });

  test('a document that starts with a divider: select all + typing replaces everything', async ({
    page,
  }) => {
    await page.keyboard.type('--- ');
    await page.keyboard.type('after');
    await page.keyboard.press('Enter');
    await page.keyboard.type('more');
    expect((await kinds(page))[0]).toBe('divider');

    await page.keyboard.press(`${modifier}+A`);
    await page.keyboard.press(`${modifier}+A`);
    await page.keyboard.press('Backspace');
    await page.keyboard.type('x');

    expect((await doc(page)).map((r) => [r.flavour, r.text])).toEqual([['paragraph', 'x']]);
  });

  test('select all + copy includes a leading image and the text after it', async ({ page }) => {
    await paste(page, {
      html: `<figure><img src="${PNG_DATA_URL}" alt="pic"><figcaption>Cap</figcaption></figure><p>text</p>`,
    });
    await page.locator(editable).last().click();
    await page.keyboard.press(`${modifier}+A`);
    await page.keyboard.press(`${modifier}+A`);
    await page.keyboard.press(`${modifier}+C`);

    const { html, text } = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      return {
        html: await (await item.getType('text/html')).text(),
        text: await (await item.getType('text/plain')).text(),
      };
    });

    expect(html).toContain('<figure><img');
    expect(html).toContain('<p>text</p>');
    expect(text).toBe('Cap\ntext');
  });

  test('clicking next to a divider still puts the caret in text (no typing into the divider)', async ({
    page,
  }) => {
    await page.keyboard.type('top');
    await page.keyboard.press('Enter');
    await page.keyboard.type('--- ');
    await page.keyboard.type('below');
    await page.locator('.block-divider').click();
    await page.keyboard.type('x');

    const rows = await doc(page);
    expect(rows.find((r) => r.flavour === 'divider')!.text).toBe('');
    expect(rows.map((r) => r.text).join('|')).toContain('x');
  });
});
