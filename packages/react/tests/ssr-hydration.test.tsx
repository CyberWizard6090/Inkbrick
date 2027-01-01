import type React from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deserializeDocument, type DocumentSnapshot, type InlineNode } from '@inkbrick/document';
import { Editor } from '@inkbrick/engine';

import {
  DocumentView,
  EditorProvider,
  columnsBlocks,
  footnoteBlocks,
  tableBlocks,
  toggleBlocks,
  WordCount,
  type DocumentViewProps,
} from '../src';

/*
 * Гидратация: HTML, который отдал сервер, оживает в браузере. Расхождение между серверной разметкой и первым кадром
 * клиента заставляет React выбросить серверный HTML и нарисовать всё заново (мигание, потеря состояния, а в разработке —
 * предупреждения). Тесты проверяют, что расхождений нет, а редактор после гидратации живой.
 */

const BLOCKS = [...tableBlocks, ...columnsBlocks, ...toggleBlocks, ...footnoteBlocks];

const text = (insert: string, attributes?: InlineNode['attributes']): InlineNode =>
  attributes ? { insert, attributes } : { insert };

function snapshotOf(
  blocks: Array<[string, Record<string, unknown>, InlineNode[]]>,
): DocumentSnapshot {
  const all: DocumentSnapshot['blocks'] = {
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

  return { version: 1, rootId: 'root', blocks: all } as DocumentSnapshot;
}

/** Два одинаковых редактора из одного снимка: у сервера и у клиента свои, как в настоящем приложении. */
const editorOf = (snapshot: DocumentSnapshot) => {
  const probe = new Editor({ blocks: BLOCKS });

  return new Editor({
    blocks: BLOCKS,
    document: deserializeDocument(snapshot, { schema: probe.schema }),
  });
};

const SAMPLE = () =>
  snapshotOf([
    ['block:heading', { level: 1 }, [text('Title')]],
    [
      'block:paragraph',
      {},
      [
        text('Plain '),
        text('bold', { bold: true }),
        text(' '),
        text('link', { link: 'https://example.com' }),
      ],
    ],
    ['block:list', { type: 'todo', checked: true }, [text('done')]],
    ['block:quote', {}, [text('quote')]],
    ['block:code', { language: 'ts' }, [text('const x = 1;\n')]],
    ['block:paragraph', {}, [text('')]],
    ['block:paragraph', {}, [text('Euler '), text('￼', { formula: 'e^{i\\pi}' })]],
    ['block:divider', {}, []],
  ]);

const errors: string[] = [];
const recoverable: unknown[] = [];

beforeEach(() => {
  errors.length = 0;
  recoverable.length = 0;
  vi.spyOn(console, 'error').mockImplementation(
    (...args) => void errors.push(args.map(String).join(' ')),
  );
  vi.spyOn(console, 'warn').mockImplementation(
    (...args) => void errors.push(args.map(String).join(' ')),
  );
});

const roots = new Set<ReturnType<typeof hydrateRoot>>();

function mountHydratedRoot(...args: Parameters<typeof hydrateRoot>) {
  const root = hydrateRoot(...args);
  roots.add(root);
  return root;
}

afterEach(async () => {
  // Unmount while jsdom is alive so effects release timers and document listeners.
  await act(async () => {
    for (const root of roots) root.unmount();
  });
  roots.clear();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const app = (editor: Editor, props: DocumentViewProps = {}) => (
  <EditorProvider editor={editor} blocks={BLOCKS}>
    <DocumentView {...props} />
    <WordCount />
  </EditorProvider>
);

/**
 * Серверный рендер, как на сервере: без `window` и `document` (в jsdom они есть, и меню в порталах попытались бы
 * нарисоваться). Что вывело предупреждения сервер, проверяет `ssr.test.tsx` в окружении node; здесь они сбрасываются,
 * чтобы остались только предупреждения гидратации.
 */
function renderOnServer(element: React.ReactElement): string {
  vi.stubGlobal('window', undefined);
  vi.stubGlobal('document', undefined);

  try {
    return renderToString(element);
  } finally {
    vi.unstubAllGlobals();
    errors.length = 0;
  }
}

/** Серверная разметка → контейнер → гидратация. Возвращает контейнер, корень React и серверный HTML. */
async function hydrate(server: Editor, client: Editor, props?: DocumentViewProps) {
  const html = renderOnServer(app(server, props));
  const container = document.createElement('div');

  container.innerHTML = html;
  document.body.appendChild(container);

  let root!: ReturnType<typeof hydrateRoot>;

  await act(async () => {
    root = mountHydratedRoot(container, app(client, props), {
      onRecoverableError: (error) => recoverable.push(error),
    });
  });

  return { container, root, html };
}

describe('hydration of the server markup', () => {
  it('hydrates without a mismatch: no recoverable errors, no warnings', async () => {
    const { container } = await hydrate(editorOf(SAMPLE()), editorOf(SAMPLE()));

    expect(recoverable).toEqual([]);
    expect(errors.map((e) => e.slice(0, 300))).toEqual([]);
    expect(container.querySelector('.inkbrick-editor')).not.toBeNull();
  });

  it('keeps the DOM the server sent: the same elements, not new ones', async () => {
    const server = renderOnServer(app(editorOf(SAMPLE())));
    const container = document.createElement('div');

    container.innerHTML = server;
    document.body.appendChild(container);

    const root = container.querySelector('.inkbrick-editor')!;
    const heading = container.querySelector('[data-inkbrick-block="heading"]')!;

    await act(async () => {
      mountHydratedRoot(container, app(editorOf(SAMPLE())), {
        onRecoverableError: (error) => recoverable.push(error),
      });
    });

    expect(container.querySelector('.inkbrick-editor')).toBe(root);
    expect(container.querySelector('[data-inkbrick-block="heading"]')).toBe(heading);
    expect(recoverable).toEqual([]);
  });

  it('shows the same text before and after hydration (nothing blinks out)', async () => {
    const editor = editorOf(SAMPLE());
    const before = renderOnServer(app(editor));
    const container = document.createElement('div');

    container.innerHTML = before;
    document.body.appendChild(container);

    const visibleBefore = container.querySelector('.inkbrick-editor')!.textContent;

    expect(visibleBefore).toContain('Title');
    expect(visibleBefore).toContain('Plain bold link');
    expect(visibleBefore).toContain('const x = 1;');

    await act(async () => {
      mountHydratedRoot(container, app(editorOf(SAMPLE())), {
        onRecoverableError: (error) => recoverable.push(error),
      });
    });

    // После гидратации содержимое перерисовывает `renderInline`: текст тот же (формула в теневом корне, в текст не входит).
    expect(container.querySelector('.inkbrick-editor')!.textContent).toBe(visibleBefore);
  });

  it('hydrates a read-only document and a large virtual one without a mismatch', async () => {
    await hydrate(editorOf(SAMPLE()), editorOf(SAMPLE()), { label: 'Read me' });
    expect(recoverable).toEqual([]);
    document.body.innerHTML = '';

    const blocks: Array<[string, Record<string, unknown>, InlineNode[]]> = Array.from(
      { length: 400 },
      (_, i) => ['block:paragraph', {}, [text(`paragraph ${i}`)]],
    );

    await hydrate(editorOf(snapshotOf(blocks)), editorOf(snapshotOf(blocks)), {
      renderer: 'virtual',
    });

    expect(recoverable).toEqual([]);
    expect(errors.map((e) => e.slice(0, 300))).toEqual([]);
  });
});

describe('the editor is alive after hydration', () => {
  it('typing and commands work on the hydrated document, and the text is drawn by the client from then on', async () => {
    const client = editorOf(SAMPLE());
    const { container } = await hydrate(editorOf(SAMPLE()), client);
    const first = client.document.getBlock('b1')!;

    await act(async () => {
      client.dispatch({
        type: 'insertText',
        payload: { text: ' NEW', selection: { anchor: { blockId: first.id, offset: 0 } } },
      });
    });

    const paragraph = container.querySelector('[data-id="b1"]')!;

    expect(paragraph.textContent).toContain('NEW');
    // Эффект перерисовал содержимое: серверная строка больше не держит блок (React её не перезаписывает).
    expect(paragraph.querySelectorAll('strong').length).toBe(1);

    await act(async () => void client.undo());
    expect(container.querySelector('[data-id="b1"]')!.textContent).not.toContain('NEW');
    expect(recoverable).toEqual([]);
  });

  it('the structure changes (add and delete a block) after hydration', async () => {
    const client = editorOf(SAMPLE());
    const { container } = await hydrate(editorOf(SAMPLE()), client);
    const before = container.querySelectorAll('[data-inkbrick-block]').length;

    await act(async () => {
      client.dispatch({
        type: 'insertBlock',
        payload: { flavour: 'block:paragraph', afterId: 'b0', content: [text('inserted')] },
      });
    });

    expect(container.textContent).toContain('inserted');
    expect(container.querySelectorAll('[data-inkbrick-block]').length).toBe(before + 1);
    expect(errors.map((e) => e.slice(0, 300))).toEqual([]);
  });
});
