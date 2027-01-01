// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProgrammaticEditor } from '@inkbrick/engine';
import { measureDocument } from '../src/programmatic/measure';
import { resolvePageSettings, type LayoutOptions } from '../src/programmatic/layout';
import type { RichBlock } from '../src/programmatic/rich';

const rect = (height: number, top = 0) => new DOMRect(0, top, 40, height);
const block = (id: string, html: string, atomic = false): RichBlock => ({
  id,
  html: '<div data-block="' + id + '">' + html + '</div>',
  heading: false,
  atomic,
});

function layout(blocks: RichBlock[], options: LayoutOptions = {}) {
  const settings = resolvePageSettings({
    width: 120,
    height: 40,
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    lineHeight: 10,
    fontSize: 10,
    ...options,
  });
  return measureDocument({ blocks, settings, css: '' });
}

// jsdom supplies the real Range and table APIs. Only geometry and font loading are synthetic.
const fonts = { ready: Promise.resolve(), add: vi.fn(), delete: vi.fn() };
const original = Object.getOwnPropertyDescriptor(document, 'fonts');
const originalRange = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect');
const originalText = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText');

function restore(target: object, key: string, descriptor?: PropertyDescriptor) {
  if (descriptor) Object.defineProperty(target, key, descriptor);
  else Reflect.deleteProperty(target, key);
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true,
    get(this: HTMLElement) {
      return this.textContent;
    },
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Range) {
      return rect(10, Math.floor(this.startOffset / 4) * 10);
    },
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this instanceof HTMLTableRowElement) return rect(15, this.rowIndex * 15);
    const rows = this.querySelectorAll('tr').length;
    return rect(rows ? rows * 15 : 10 * Math.max(1, Math.ceil((this.textContent ?? '').length / 4)));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restore(document, 'fonts', original);
  restore(Range.prototype, 'getBoundingClientRect', originalRange);
  restore(HTMLElement.prototype, 'innerText', originalText);
  expect(document.body.children).toHaveLength(0);
});

it('preserves nested marks and text across columns and forced page breaks', async () => {
  const text = 'abcd efgh ijkl mnop qrst uvwx';
  const { pages } = await layout([block('a', '<b>' + text + '</b>'), block('b', 'end')], {
    columns: 2,
    gap: 4,
    breakBefore: ['b'],
    header: 'Page {page}',
  });
  expect(pages.map((page) => page.header)).toEqual(['Page 1', 'Page 2']);
  const fragments = pages[0].blocks;
  expect(fragments.map((b) => b.column)).toEqual([0, 1]);
  expect(fragments.flatMap((b) => b.lines).join('')).toBe(text);
  expect(fragments.every((b) => b.html?.includes('<b>'))).toBe(true);
  expect(pages[1].blocks[0].blockId).toBe('b');
});

it('keeps connected table rows together and exports cell geometry', async () => {
  const table =
    '<table><colgroup><col style="width:200px"></colgroup><tbody>' +
    '<tr data-row="r1"><td rowspan="2" data-cell="a">A</td></tr>' +
    '<tr data-row="r2"><td data-cell="b">B</td></tr>' +
    '<tr data-row="r3"><td data-cell="c">C</td></tr></tbody></table>';
  const { pages } = await layout([block('grid', table)]);
  expect(pages.map((p) => p.blocks.map((b) => b.blockId))).toEqual([
    ['grid', 'r1', 'a', 'r2', 'b'],
    ['grid', 'r3', 'c'],
  ]);
  expect(pages[1].blocks[2]).toMatchObject({ containerId: 'grid', lines: ['C'] });
});

it('wraps around anchors and diagnoses collisions and missing references', async () => {
  const anchor = { page: 1, x: 0, y: 0, width: 30, height: 20 };
  const { pages, diagnostics } = await layout(
    [block('one', 'a'), block('two', 'b'), block('body', 'text')],
    { anchors: ['one', 'two', 'missing'].map((blockId) => ({ ...anchor, blockId })) },
  );
  expect(pages[0].blocks[2]).toMatchObject({ x: 30, width: 90 });
  expect(diagnostics.map((d) => d.code)).toEqual(['COLLISION', 'BROKEN_REFERENCE']);
});

it('moves indivisible content to a fresh page and warns if it still overflows', async () => {
  const { pages, diagnostics } = await layout([
    block('start', 'hello'),
    block('large', 'x'.repeat(30), true),
  ]);
  expect(pages[1].blocks[0].blockId).toBe('large');
  expect(diagnostics.some((d) => d.code === 'OVERFLOW')).toBe(true);
});

it('releases loaded faces and the shadow host on invalid geometry', async () => {
  vi.stubGlobal('FontFace', class {
    async load() {
      return this;
    }
  });
  await expect(
    layout([], {
      fonts: [{ family: 'Test', data: 'data:font/woff2;base64,AAAA' }],
      anchors: [{ blockId: 'bad', page: 0, x: 0, y: 0, width: 1, height: 1 }],
    }),
  ).rejects.toThrow('Invalid anchor geometry');
  expect(fonts.add).toHaveBeenCalledOnce();
  expect(fonts.delete).toHaveBeenCalledWith(fonts.add.mock.calls[0][0]);
});

it('rejects stale measurements and prints the current revision through the host adapter', async () => {
  const editor = new ProgrammaticEditor();
  const [block] = editor.query.getBlocksByType('block:paragraph');
  const pending = editor.layout.measure();
  editor.commands.execute('replaceText', { blockId: block.id, from: 0, to: 0, text: 'Ready' });
  await expect(pending).rejects.toThrow('changed during measurement');
  const page = {
    evaluate<R, A>(fn: (value: A) => Promise<R>, value: A) {
      return fn(value);
    },
    setViewportSize: vi.fn(async () => undefined),
    setContent: vi.fn(async (_html: string) => undefined),
    screenshot: vi.fn(async () => new Uint8Array([1])),
    pdf: vi.fn(async () => new Uint8Array([2])),
  };
  const svg = await editor.render.render({ format: 'svg' });
  expect(svg.data).toContain('Ready');
  expect(editor.layout.snapshot().metrics).toBe('browser');
  expect(editor.layout.getAnchors()).toEqual([]);
  const png = await editor.render.print(page, { format: 'png' });
  expect(png.data).toEqual(new Uint8Array([1]));
  expect(page.setContent.mock.calls[0][0]).toContain('Ready');
  expect(page.screenshot).toHaveBeenCalledWith({ type: 'png', fullPage: true });
  const pdf = await editor.render.print(page, { format: 'pdf' });
  expect(pdf.data).toEqual(new Uint8Array([2]));
  expect(page.pdf).toHaveBeenCalledWith({ printBackground: true, preferCSSPageSize: true });
  await expect(editor.render.print(page, { format: 'html' })).rejects.toThrow('PNG or PDF');
  editor.dispose();
});
