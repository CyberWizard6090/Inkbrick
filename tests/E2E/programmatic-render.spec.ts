import { test, expect } from '@playwright/test';
import { buildSync } from 'esbuild';

const bundle = buildSync({
  entryPoints: ['packages/engine/src/index.ts'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  globalName: 'Inkbrick',
  write: false,
}).outputFiles[0].text;
declare global {
  interface Window {
    Inkbrick: typeof import('@inkbrick/engine');
  }
}

test('measures styled text, math, images and merged tables in the browser', async ({ page }) => {
  await page.setContent('<!doctype html><body></body>');
  await page.addScriptTag({ content: bundle });
  const result = await page.evaluate(async () => {
    const { ProgrammaticEditor, tableFeature } = window.Inkbrick;
    const editor = new ProgrammaticEditor({ features: [tableFeature] });
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 80;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#175bba';
    ctx.fillRect(0, 0, 160, 80);
    const put = editor.semantic.document.append;
    put({
      flavour: 'block:paragraph',
      content: [
        {
          insert: 'AV ffi Текст ',
          attributes: {
            bold: true,
            italic: true,
            underline: true,
            color: 'blue',
            backgroundColor: 'yellow',
            link: 'https://example.com',
          },
        },
        { insert: '\ufffc', attributes: { formula: '\\sqrt{x}' } },
      ],
    });
    put({
      flavour: 'block:image',
      props: { src: canvas.toDataURL(), width: 50, caption: 'Picture', align: 'right' },
    });
    put({ flavour: 'block:formula', props: { latex: '\\frac{a}{b}' } });
    put({ flavour: 'block:table', props: { header: true, striped: true } });
    const [table] = editor.query.getBlocksByType('block:table');
    for (let i = 0; i < 12; i++)
      editor.commands.execute('insertTableRow', { blockId: table.id, index: 1 });
    editor.commands.execute('mergeTableCells', {
      blockId: table.id,
      range: { top: 1, bottom: 2, left: 0, right: 1 },
    });
    const long = '👩‍💻 AV лигатуры e\u0301 '.repeat(80);
    put({ flavour: 'block:paragraph', content: [{ insert: long, attributes: { italic: true } }] });
    const last = editor.query.getBlocksByType('block:paragraph').at(-1)!;
    editor.layout.configure({
      width: 410,
      height: 380,
      margins: { top: 32, left: 30, right: 30, bottom: 32 },
      fontFamily: 'Georgia, serif',
    });
    const layout = await editor.layout.measure();
    const html = await editor.render.render({ format: 'html' });
    const svg = await editor.render.render({ format: 'svg' });
    const xml = new DOMParser().parseFromString(String(svg.data), 'image/svg+xml');
    const frame = document.createElement('iframe');
    const ready = new Promise<void>((resolve) => {
      frame.onload = () => resolve();
    });
    frame.srcdoc = String(html.data);
    document.body.append(frame);
    await ready;
    const doc = frame.contentDocument!;
    await doc.fonts.ready;
    const img = doc.querySelector('img')!;
    await img.decode();
    const rect = img.getBoundingClientRect();
    const all = Array.from(doc.querySelectorAll<HTMLElement>('[data-block]'));
    const actual = all
      .filter((el) => el.dataset.block === last.id)
      .map((el) => el.textContent)
      .join('');
    const expected = layout.pages.flatMap((p) => p.blocks.filter((b) => !b.containerId));
    const line = expected.find((b) => b.blockId === last.id)!.lineBoxes![0];
    const text = doc.querySelector<HTMLElement>('[data-block="' + last.id + '"] em')!.firstChild!;
    const range = doc.createRange();
    range.setStart(text, 0);
    range.setEnd(text, line.text.length);
    const actualWidth = range.getBoundingClientRect().width;
    return {
      issues: layout.diagnostics,
      metrics: layout.metrics,
      xml: !!xml.querySelector('parsererror'),
      width: rect.width,
      height: rect.height,
      styles: !!doc.querySelector('a u em strong'),
      math: doc.querySelectorAll('math').length,
      fractions: doc.querySelectorAll('mfrac').length,
      merges: doc.querySelectorAll('[rowspan="2"][colspan="2"]').length,
      repeated: doc.querySelectorAll('thead').length,
      rows: doc.querySelectorAll('tbody tr').length,
      exact:
        all.length === expected.length &&
        all.every(
          (el, i) => Math.abs(el.getBoundingClientRect().height - expected[i].height) < 0.2,
        ),
      accurateWidth: Math.abs(actualWidth - line.width) < 0.2,
      complete: actual === long,
      unchanged: !document.querySelector('.ib'),
      pages: layout.pages.length,
    };
  });
  expect(result).toMatchObject({
    metrics: 'browser',
    xml: false,
    width: 175,
    styles: true,
    math: 2,
    fractions: 1,
    merges: 1,
    exact: true,
    accurateWidth: true,
    complete: true,
    unchanged: true,
    issues: [],
  });
  expect(result.height).toBeCloseTo(87.5, 0);
  expect(result.repeated).toBeGreaterThan(1);
  expect(result.pages).toBeGreaterThan(2);
  expect(result.rows).toBeGreaterThanOrEqual(14);
});

test('prints the selected page to PNG and PDF and validates headless SVG', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'PDF printing requires Chromium');
  const source = buildSync({
    entryPoints: ['packages/engine/src/index.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
  }).outputFiles[0].contents;
  const engine: typeof import('@inkbrick/engine') = await import(
    'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  );
  const editor = new engine.ProgrammaticEditor({
    features: [engine.toggleFeature, engine.tableFeature],
  });
  const put = editor.semantic.document.append;
  const box = { paddingTop: 4 };
  put({ flavour: 'block:toggle', props: { open: true, box } });
  put({ flavour: 'block:table', props: { striped: true, box } });
  put({ flavour: 'block:paragraph', content: [{ insert: 'Second page' }] });
  const svg = await editor.render.render({ format: 'svg' });
  expect(
    await page.evaluate((xml) => {
      const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
      return (
        !doc.querySelector('parsererror') &&
        !!doc.querySelector('details[open]') &&
        !!doc.querySelector('table[data-striped]')
      );
    }, String(svg.data)),
  ).toBe(true);
  const last = editor.query.getBlocksByType('block:paragraph').at(-1)!;
  editor.layout.configure({ width: 640, height: 800, breakBefore: [last.id] });
  const pageId = 'page-2';
  const png = await editor.render.print(page, { format: 'png', pageId });
  const bytes = Buffer.from(png.data as Uint8Array);
  expect(bytes.readUInt32BE(16)).toBe(640);
  expect(bytes.readUInt32BE(20)).toBe(800);
  await expect(page.locator('body')).toContainText('Second page');
  await expect(page.locator('table')).toHaveCount(0);
  const pdf = await editor.render.print(page, { format: 'pdf', pageId });
  expect(
    Buffer.from(pdf.data as Uint8Array)
      .subarray(0, 5)
      .toString(),
  ).toBe('%PDF-');
  await expect(page.locator('.ib-page')).toHaveCount(1);
});

test('exports measured paragraph fragments without duplicating neighbouring pages', async ({
  page,
}) => {
  await page.addScriptTag({ content: bundle });
  const result = await page.evaluate(async () => {
    const editor = new window.Inkbrick.ProgrammaticEditor();
    const text = Array.from({ length: 240 }, (_, index) => 'word' + index).join(' ');
    editor.semantic.document.append({ flavour: 'block:paragraph', content: [{ insert: text }] });
    editor.layout.configure({
      width: 320,
      height: 240,
      margins: { top: 24, left: 24, right: 24, bottom: 24 },
    });
    const measured = await editor.layout.measure();
    const fragments: string[] = [];
    for (const { id } of measured.pages) {
      const html = await editor.render.render({ format: 'html', pageId: id });
      const doc = new DOMParser().parseFromString(String(html.data), 'text/html');
      fragments.push(Array.from(doc.querySelectorAll('p'), (p) => p.textContent).join(''));
    }
    return { text, fragments };
  });
  expect(result.fragments.length).toBeGreaterThan(2);
  expect(result.fragments.join('')).toBe(result.text);
});
