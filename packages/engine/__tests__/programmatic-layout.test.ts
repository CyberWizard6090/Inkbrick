import { it, describe, expect } from 'vitest';
import { ProgrammaticEditor, tableFeature, toggleFeature } from '@inkbrick/engine';

function setup() {
  const editor = new ProgrammaticEditor();
  const [first] = editor.query.getBlocksByType('block:paragraph');
  editor.commands.execute('replaceText', {
    blockId: first.id,
    from: 0,
    to: 0,
    text: '<script> & hello',
  });
  editor.semantic.document.append({
    flavour: 'block:paragraph',
    content: [{ insert: 'Body text' }],
  });
  const [a, b] = editor.query.getBlocksByType('block:paragraph');
  return { editor, a, b };
}
describe('layout and rendering', () => {
  it('paginates across columns and respects explicit breaks and page numbers', () => {
    const { editor, a, b } = setup();
    editor.layout.configure(
      {
        width: 200,
        height: 100,
        margins: { top: 30, left: 10, bottom: 30, right: 10 },
        lineHeight: 20,
        fontSize: 14,
        columns: 2,
        breakBefore: [b.id],
      },
      (text) => Array.from(text).length * 11,
    );
    expect(editor.layout.getBlockGeometry(a.id).some((g) => g.column === 1)).toBe(true);
    expect(editor.layout.getPage('page-2')?.footer).toBe('2');
    expect(editor.layout.getBlockGeometry(b.id)[0].pageId).toBe('page-2');
    const before = editor.layout.getPages();
    editor.commands.execute('replaceText', {
      blockId: b.id,
      from: 0,
      to: 0,
      text: 'long '.repeat(30),
    });
    expect(editor.layout.getPages().length).toBeGreaterThan(before.length);
    expect(() => editor.layout.configure({ columns: 0 })).toThrow();
  });
  it('wraps around anchors and reports collisions and overflow', () => {
    const { editor, a, b } = setup();
    const anchor = { blockId: a.id, x: 64, y: 64, width: 100, height: 48, page: 1 };
    editor.layout.configure({ anchors: [anchor] });
    expect(editor.layout.getBlockGeometry(b.id)[0].x).toBe(164);
    editor.layout.configure({ anchors: [{ ...anchor, wrap: false, height: 10 }] });
    expect(editor.layout.getOverflows()).toHaveLength(1);
    expect(editor.layout.validate().some((d) => d.code === 'COLLISION')).toBe(true);
  });
  it('escapes text, supports detached layout JSON and optional renderers', async () => {
    const { editor } = setup();
    for (const format of ['html', 'svg'] as const) {
      const { data } = await editor.render.render({ format });
      expect(data).toContain('&lt;script&gt; &amp;');
      expect(data).not.toContain('<script>');
    }
    expect((await editor.render.render({ format: 'layout' })).data).toEqual(
      editor.layout.snapshot(),
    );
    const off = editor.render.register('png', {
      async render(snapshot) {
        snapshot.blocks = {};
        return { format: 'png', mimeType: 'image/png', data: new Uint8Array([1]) };
      },
    });
    expect(editor.describe().supportedFormats).toContain('png');
    await editor.render.render({ format: 'png' });
    expect(editor.query.getText()).toContain('Body');
    off();
    await expect(editor.render.render({ format: 'png' })).rejects.toThrow();
  });
});

describe('rich document export', () => {
  it('refuses partial exports from estimates but still filters layout JSON', async () => {
    const { editor, b } = setup();
    editor.layout.configure({ breakBefore: [b.id] });
    const pageId = 'page-2';
    for (const format of ['html', 'svg'] as const) {
      await expect(editor.render.render({ format, pageId })).rejects.toThrow(/browser measurement/);
    }
    const result = await editor.render.render({ format: 'layout', pageId });
    expect(result.data).toMatchObject({ pages: [{ id: pageId }] });
    expect(editor.layout.getPages()).toHaveLength(2);
  });

  it('preserves image geometry and XML attributes alongside box styles', async () => {
    const editor = new ProgrammaticEditor({ features: [tableFeature, toggleFeature] });
    const put = editor.semantic.document.append;
    const box = { paddingTop: 4 };
    put({ flavour: 'block:toggle', props: { open: true, box } });
    put({ flavour: 'block:table', props: { striped: true, box } });
    put({
      flavour: 'block:image',
      props: { src: 'https://example.org/a.png', width: 50, align: 'right', box },
    });
    const { data } = await editor.render.render({ format: 'svg' });
    expect(data).toContain('<details open="open" style=');
    expect(data).toContain('data-striped="" style=');
    expect(data).toMatch(/<figure style="width:50%;margin:0 0 0 auto;[^"]*padding-top:4px/);
    expect(data).toContain('<style>.ib{');
  });

  it('serializes markup, cell styles and inline and display math without a DOM', async () => {
    const editor = new ProgrammaticEditor({ features: [tableFeature] });
    const put = editor.semantic.document.append;
    put({
      flavour: 'block:paragraph',
      content: [
        {
          insert: '<private>',
          attributes: { bold: true, italic: true, underline: true, strike: true, color: 'red' },
        },
        { insert: 'snippet', attributes: { code: true } },
        { insert: '\ufffc', attributes: { formula: 'x^2' } },
      ],
    });
    put({ flavour: 'block:formula', props: { latex: '\\frac{1}{2}' } });
    put({ flavour: 'block:table', props: { header: true, striped: true } });
    const [table] = editor.query.getBlocksByType('block:table');
    editor.commands.execute('mergeTableCells', {
      blockId: table.id,
      range: { top: 0, bottom: 1, left: 0, right: 1 },
    });
    const before = editor.serialize();
    for (const format of ['html', 'svg'] as const) {
      const { data } = await editor.render.render({ format });
      expect(data).toContain('<mfrac>');
      expect(data).toContain('<msup>');
      expect(data).toContain('<code>snippet</code>');
      expect(data).toContain('<s><u><em><strong>&lt;private&gt;</strong></em></u></s>');
      expect(data).toContain('colspan="2" rowspan="2"');
      expect(data).not.toContain('<private>');
    }
    expect(editor.serialize()).toEqual(before);
  });
  it('rejects invalid font styles and reports unavailable exact metrics', async () => {
    const { editor } = setup();
    expect(() => editor.layout.configure({ fontFamily: '</style>' })).toThrow();
    expect(() =>
      editor.layout.configure({ fonts: [{ family: 'Example', data: 'url(bad)' }] }),
    ).toThrow();
    await expect(editor.layout.measure()).rejects.toThrow(/browser/);
    expect(editor.layout.snapshot().metrics).toBe('estimated');
  });
});
