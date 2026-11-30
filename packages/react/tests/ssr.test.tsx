// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Серверный рендер (SSR): редактор рисуется в Node без `window` и `document` (Next.js, Remix, Astro, свой сервер).
 * Тесты идут в окружении node и на чистом графе модулей: `tests/setup.ts` заранее грузит ленивые чанки, а на сервере их
 * нет, и поведение без них — то, что здесь проверяется.
 */

type Server = typeof import('react-dom/server');
type Document = import('@inkbrick/document').DocumentSnapshot;
type InlineNode = import('@inkbrick/document').InlineNode;
type TextAttributes = import('@inkbrick/document').TextAttributes;

const errors: string[] = [];

beforeEach(() => {
  errors.length = 0;
  vi.spyOn(console, 'error').mockImplementation(
    (...args) => void errors.push(args.map(String).join(' ')),
  );
  vi.spyOn(console, 'warn').mockImplementation(
    (...args) => void errors.push(args.map(String).join(' ')),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Всё, что нужно серверу, из чистого графа модулей. */
async function fresh() {
  vi.resetModules();

  const server: Server = await import('react-dom/server');
  const document = await import('@inkbrick/document');
  const { Editor } = await import('@inkbrick/engine');
  const react = await import('../src');

  return { ...server, ...document, Editor, ...react };
}

type Fresh = Awaited<ReturnType<typeof fresh>>;

/** Снимок документа: `children` — блоки заметки, каждый — [flavour, props, содержимое]. */
function snapshotOf(
  _t: Fresh,
  blocks: Array<[string, Record<string, unknown>, InlineNode[]]>,
): Document {
  const all: Document['blocks'] = {
    root: {
      id: 'root',
      flavour: 'block:page',
      parentId: null,
      children: ['note'],
      content: [],
      props: {},
    },
    note: {
      id: 'note',
      flavour: 'block:note',
      parentId: 'root',
      children: [],
      content: [],
      props: {},
    },
  };

  blocks.forEach(([flavour, props, content], index) => {
    const id = `b${index}`;

    all[id] = { id, flavour, parentId: 'note', children: [], content, props };
    all.note.children.push(id);
  });

  return { version: 1, rootId: 'root', blocks: all } as Document;
}

/** Блоки, которые приложение подключает и к редактору, и к `EditorProvider` (компоненты). */
const blocksOf = (t: Fresh) => [
  ...t.tableBlocks,
  ...t.columnsBlocks,
  ...t.toggleBlocks,
  ...t.footnoteBlocks,
  ...t.tocBlocks,
];

function editorFrom(t: Fresh, snapshot: Document) {
  const blocks = [
    ...t.tableBlocks,
    ...t.columnsBlocks,
    ...t.toggleBlocks,
    ...t.footnoteBlocks,
    ...t.tocBlocks,
  ];
  // Схема собирается из блоков: документ читается по ней, а редактор берёт и схему, и возможности блоков.
  const probe = new t.Editor({ blocks });

  return new t.Editor({
    blocks,
    document: t.deserializeDocument(snapshot, { schema: probe.schema }),
  });
}

const text = (insert: string, attributes?: TextAttributes): InlineNode =>
  attributes ? { insert, attributes } : { insert };

const SAMPLE = (t: Fresh) =>
  snapshotOf(t, [
    ['block:heading', { level: 1 }, [text('Title')]],
    [
      'block:paragraph',
      {},
      [
        text('Plain '),
        text('bold', { bold: true }),
        text(' and '),
        text('link', { link: 'https://example.com' }),
      ],
    ],
    ['block:list', { type: 'bullet' }, [text('bullet item')]],
    ['block:list', { type: 'todo', checked: true }, [text('done task')]],
    ['block:quote', {}, [text('a quote')]],
    ['block:code', { language: 'ts' }, [text('const answer = 42;')]],
    ['block:callout', { tone: 'info' }, [text('note')]],
    ['block:divider', {}, []],
    ['block:toc', {}, []],
  ]);

describe('server rendering (no window, no document)', () => {
  it('runs in an environment without browser globals', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });

  it('renders every default block of a document to HTML, without warnings or errors', async () => {
    const t = await fresh();
    const editor = editorFrom(t, SAMPLE(t));
    const html = t.renderToString(
      <t.EditorProvider
        editor={editor}
        blocks={[
          ...t.tableBlocks,
          ...t.columnsBlocks,
          ...t.toggleBlocks,
          ...t.footnoteBlocks,
          ...t.tocBlocks,
        ]}
      >
        <t.DocumentView />
      </t.EditorProvider>,
    );

    for (const part of [
      'Title',
      'bullet item',
      'done task',
      'a quote',
      'const answer = 42;',
      'note',
    ]) {
      expect(html).toContain(part);
    }

    expect(html).toContain('data-inkbrick-block="heading"');
    expect(html).toContain('data-inkbrick-block="list"');
    expect(html).toContain('data-inkbrick-block="quote"');
    expect(html).toContain('data-inkbrick-block="code"');
    expect(html).toContain('data-inkbrick-block="callout"');
    expect(html).toContain('data-inkbrick-block="divider"');
    expect(html).toMatch(/<a [^>]*href="https:\/\/example\.com"[^>]*>link<\/a>/);
    expect(errors.map((e) => e.slice(0, 400))).toEqual([]);
  });

  it('renders the same markup twice: nothing random or time-dependent in the render', async () => {
    const t = await fresh();
    const editor = editorFrom(t, SAMPLE(t));
    const render = () =>
      t.renderToString(
        <t.EditorProvider editor={editor} blocks={blocksOf(t)}>
          <t.DocumentView />
        </t.EditorProvider>,
      );

    expect(render()).toBe(render());
  });

  it('renders a read-only document as read-only', async () => {
    const t = await fresh();
    const editor = editorFrom(t, SAMPLE(t));
    const html = t.renderToString(
      <t.EditorProvider editor={editor} blocks={blocksOf(t)} readOnly>
        <t.DocumentView />
      </t.EditorProvider>,
    );

    // React 19 пишет атрибут как `contentEditable`, React 18 — как `contenteditable`: разметка одна и та же.
    expect(html).toMatch(/contenteditable="false"/i);
    expect(html).toContain('aria-readonly="true"');
    expect(html).toContain('data-readonly');
    expect(html).not.toContain('aria-description');
    expect(errors.map((e) => e.slice(0, 400))).toEqual([]);
  });

  it('puts the announcer, the label and the language into the markup (accessible before hydration)', async () => {
    const t = await fresh();
    const editor = editorFrom(t, SAMPLE(t));
    const html = t.renderToString(
      <t.EditorProvider editor={editor} blocks={blocksOf(t)} spellcheck={{ lang: 'de' }}>
        <t.DocumentView label="My document" />
      </t.EditorProvider>,
    );

    expect(html).toContain('aria-label="My document"');
    expect(html).toContain('role="textbox"');
    expect(html).toContain('data-inkbrick-ui="announcer"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('lang="de"');
  });

  it('escapes the document text: markup in the content does not become markup', async () => {
    const t = await fresh();
    const editor = editorFrom(
      t,
      snapshotOf(t, [
        ['block:paragraph', {}, [text('<script>alert(1)</script> & <img src=x onerror=alert(2)>')]],
        ['block:code', { language: 'html' }, [text('</code><script>alert(3)</script>')]],
        ['block:paragraph', {}, [text('bad', { link: 'javascript:alert(4)' })]],
      ]),
    );
    const html = t.renderToString(
      <t.EditorProvider editor={editor} blocks={blocksOf(t)}>
        <t.DocumentView />
      </t.EditorProvider>,
    );

    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(errors.map((e) => e.slice(0, 400))).toEqual([]);
  });

  it('draws a block of an unknown type instead of failing', async () => {
    const t = await fresh();
    const editor = new t.Editor({
      schema: t.createSchemaRegistry(),
      document: t.deserializeDocument(snapshotOf(t, [['block:paragraph', {}, [text('known')]]]), {
        schema: t.createSchemaRegistry(),
      }),
    });

    // Документ из хранилища с блоком, о котором этот сервер не знает (новая версия приложения писала, старая читает).
    editor.document.getBlock('note')!.children.push('mystery');
    editor.document._setBlock({
      id: 'mystery',
      flavour: 'block:from-the-future',
      parentId: 'note',
      children: [],
      content: [{ insert: 'still readable' }],
      props: {},
    });

    const html = t.renderToString(
      <t.EditorProvider editor={editor} blocks={blocksOf(t)}>
        <t.DocumentView />
      </t.EditorProvider>,
    );

    expect(html).toContain('known');
    expect(html).toContain('data-block-id="mystery"');
    // Библиотека предупреждает о типе без компонента (один раз на блок), больше ничего.
    expect(errors).toEqual([expect.stringContaining('block:from-the-future')]);
  });

  it('draws tables, columns, toggles and footnotes on the server', async () => {
    const t = await fresh();
    const editor = editorFrom(t, snapshotOf(t, [['block:paragraph', {}, [text('start')]]]));
    const first = editor.document.getBlock(
      editor.document.getBlock(editor.document.rootId)!.children[0],
    )!.children[0];

    editor.dispatch({ type: 'insertBlock', payload: { flavour: 'block:table', afterId: first } });
    editor.dispatch({ type: 'insertBlock', payload: { flavour: 'block:columns', afterId: first } });
    editor.dispatch({
      type: 'insertBlock',
      payload: { flavour: 'block:toggle', afterId: first, content: [text('open me')] },
    });

    const html = t.renderToString(
      <t.EditorProvider
        editor={editor}
        blocks={[
          ...t.tableBlocks,
          ...t.columnsBlocks,
          ...t.toggleBlocks,
          ...t.footnoteBlocks,
          ...t.tocBlocks,
        ]}
      >
        <t.DocumentView />
      </t.EditorProvider>,
    );

    expect(html).toContain('data-inkbrick-block="table"');
    expect(html).toContain('data-inkbrick-block="columns"');
    expect(html).toContain('data-inkbrick-block="toggle"');
    expect(html).toContain('open me');
    expect(errors.map((e) => e.slice(0, 400))).toEqual([]);
  });
});

describe('server rendering of large documents', () => {
  function large(t: Fresh, count: number) {
    const blocks: Document['blocks'] = {
      root: {
        id: 'root',
        flavour: 'block:page',
        parentId: null,
        children: ['note'],
        content: [],
        props: {},
      },
      note: {
        id: 'note',
        flavour: 'block:note',
        parentId: 'root',
        children: [],
        content: [],
        props: {},
      },
    };

    for (let i = 0; i < count; i++) {
      blocks[`p${i}`] = {
        id: `p${i}`,
        flavour: 'block:paragraph',
        parentId: 'note',
        children: [],
        content: [{ insert: `paragraph ${i}` }],
        props: {},
      };
      blocks.note.children.push(`p${i}`);
    }

    const schema = t.createSchemaRegistry();

    return new t.Editor({
      schema,
      document: t.deserializeDocument({ version: 1, rootId: 'root', blocks } as Document, {
        schema,
      }),
    });
  }

  const paragraphs = (html: string) => html.match(/data-inkbrick-block="paragraph"/g)?.length ?? 0;

  it('renderer="virtual" does not leave the server markup empty while its chunk is not loaded', async () => {
    const t = await fresh();
    const html = t.renderToString(
      <t.EditorProvider editor={large(t, 1000)}>
        <t.DocumentView renderer="virtual" />
      </t.EditorProvider>,
    );

    // Начало документа есть (поисковик и первый кадр без скрипта), но не все 1000 блоков.
    expect(paragraphs(html)).toBeGreaterThan(0);
    expect(paragraphs(html)).toBeLessThan(200);
    expect(html).toContain('paragraph 0');
    expect(errors.map((e) => e.slice(0, 400))).toEqual([]);
  });

  it('the default renderer draws the whole document', async () => {
    const t = await fresh();
    const html = t.renderToString(
      <t.EditorProvider editor={large(t, 300)}>
        <t.DocumentView />
      </t.EditorProvider>,
    );

    expect(paragraphs(html)).toBe(300);
  });

  it('the word count in the server markup is exact and does not depend on timing', async () => {
    const t = await fresh();
    const editor = large(t, 5000);
    const render = () =>
      t.renderToString(
        <t.EditorProvider editor={editor}>
          <t.DocumentView renderer="virtual" />
          <t.WordCount />
        </t.EditorProvider>,
      );

    // Два слова в каждом абзаце («paragraph N»): число выводится в разметку целиком, а не «сколько успело посчитаться».
    expect(render()).toContain('Words: 10000');
    expect(render()).toBe(render());
  });

  it('a large document renders in a reasonable time', async () => {
    const t = await fresh();
    const editor = large(t, 5000);
    const started = performance.now();

    t.renderToString(
      <t.EditorProvider editor={editor} blocks={blocksOf(t)}>
        <t.DocumentView />
      </t.EditorProvider>,
    );

    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe('server rendering of the other components', () => {
  it('WordCount, TocPanel and the command palette render nothing that needs a window', async () => {
    const t = await fresh();
    const editor = editorFrom(t, SAMPLE(t));
    const html = t.renderToString(
      <t.EditorProvider editor={editor} blocks={blocksOf(t)}>
        <t.DocumentView />
        <t.WordCount />
        <t.TocPanel />
        <t.FindReplacePanel />
        <t.CommandPalette commands={[]} />
      </t.EditorProvider>,
    );

    expect(html).toContain('data-testid="word-count"');
    expect(errors.map((e) => e.slice(0, 400))).toEqual([]);
  });

  it('MarkdownSourceView renders its text as a textarea and escapes it', async () => {
    const t = await fresh();
    const html = t.renderToString(
      <t.EditorProvider editor={editorFrom(t, SAMPLE(t))}>
        <t.MarkdownSourceView
          value={'# Title\n</textarea><script>alert(1)</script>'}
          onChange={() => {}}
        />
      </t.EditorProvider>,
    );

    expect(html).toContain('<textarea');
    expect(html).toContain('data-inkbrick-ui="markdown-source"');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;/textarea&gt;');
    expect(errors.map((e) => e.slice(0, 400))).toEqual([]);
  });

  it('formulas and footnote references are atoms the CSS fills in (no shadow DOM on the server)', async () => {
    const t = await fresh();
    const editor = editorFrom(
      t,
      snapshotOf(t, [
        [
          'block:paragraph',
          {},
          [
            text('Euler '),
            text('\uFFFC', { formula: 'e^{i\\pi} = -1' }),
            text(' and a note'),
            text('\uFFFC', { footnote: 'fn1' }),
          ],
        ],
        ['block:formula', { latex: 'E = mc^2' }, []],
        ['block:footnote', { id: 'fn1' }, [text('the note')]],
      ]),
    );
    const html = t.renderToString(
      <t.EditorProvider editor={editor} blocks={blocksOf(t)}>
        <t.DocumentView />
      </t.EditorProvider>,
    );

    expect(html).toContain('data-inkbrick-formula=""');
    expect(html).toContain('data-latex="e^{i\\pi} = -1"');
    expect(html).toContain('data-inkbrick-footnote="fn1"');
    expect(html).toContain('data-state="fallback"');
    expect(html).toContain('data-inkbrick-block="formula"');
    expect(html).toContain('the note');
    expect(errors).toEqual([]);
  });

  it('puts the text of every block into the markup, with its formatting', async () => {
    const t = await fresh();
    const editor = editorFrom(
      t,
      snapshotOf(t, [
        [
          'block:paragraph',
          {},
          [
            text('plain '),
            text('bold', { bold: true }),
            text(' '),
            text('both', { bold: true, italic: true }),
            text(' '),
            text('code', { code: true }),
            text(' '),
            text('red', { color: 'red' }),
            text(' '),
            text('custom', { backgroundColor: '#12ab34' }),
          ],
        ],
      ]),
    );
    const html = t.renderToString(
      <t.EditorProvider editor={editor} blocks={blocksOf(t)}>
        <t.DocumentView />
      </t.EditorProvider>,
    );

    expect(html).toContain('plain ');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em><strong>both</strong></em>');
    expect(html).toContain('<code spellcheck="false">code</code>');
    expect(html).toContain('data-inkbrick-color="red"');
    expect(html).toContain('data-inkbrick-bg="custom"');
    expect(html).toContain('--inkbrick-custom-bg:#12ab34');
  });
});
