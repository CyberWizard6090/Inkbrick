import { createSchemaRegistry } from '@inkbrick/document';
import { createMarkdownFile } from '@inkbrick/document/markdown';
import { Editor } from '@inkbrick/engine';
import { EditorProvider } from '../src';
import { useEditorUI } from '../src/ui/EditorUIContext';
import { act, fireEvent, waitFor, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { loadDefaultHighlighter } from '../src/code/lazyHighlight';
import { MarkdownSourceView, useMarkdownSource, type MarkdownSource } from '../src';
import { mountEditor } from './harness';

let source: MarkdownSource;

function Source() {
  source = useMarkdownSource();

  return source.active ? (
    <MarkdownSourceView value={source.text} onChange={source.setText} />
  ) : null;
}

const textarea = () =>
  document.querySelector<HTMLTextAreaElement>('[data-inkbrick-ui="markdown-source"] textarea');
const texts = (editor: ReturnType<typeof mountEditor>['editor']) => {
  const note = editor.document.getBlock(editor.document.rootId)!.children[0];

  return editor.document.getBlock(note)!.children.map((id) =>
    editor.document
      .getBlock(id)!
      .content.map((node) => node.insert)
      .join(''),
  );
};

describe('режим исходного Markdown', () => {
  it('keeps the draft open when another edit changed the underlying file', async () => {
    const file = createMarkdownFile('Original', createSchemaRegistry());
    const editor = new Editor({ markdown: file });
    render(
      <EditorProvider editor={editor}>
        <Source />
      </EditorProvider>,
    );
    await act(() => source.open());
    act(() => source.setText('draft'));
    const note = editor.document.getBlock(editor.document.rootId)!.children[0];
    const blockId = editor.document.getBlock(note)!.children[0];
    act(() => {
      editor.dispatch({
        type: 'insertText',
        payload: { text: '!', selection: { anchor: { blockId, offset: 8 } } },
      });
    });
    await act(async () => {
      expect(await source.close()).toBe(false);
    });
    expect(source.text).toBe('draft');
    expect(file.read(editor.document)).toBe('Original!');
  });
  it('uses the original file and applies the Markdown profile to editor controls', async () => {
    const file = createMarkdownFile('# Hello\r\n\r\n__bold__', createSchemaRegistry());
    const editor = new Editor({ markdown: file });
    function Controls() {
      const ui = useEditorUI();
      expect(ui.slashItems.some((item) => item.flavour === 'block:formula')).toBe(false);
      expect(ui.slashItems.some((item) => item.flavour === 'block:heading')).toBe(true);
      expect(ui.keymap.some((key) => key.id === 'format.underline')).toBe(false);
      return <Source />;
    }
    render(
      <EditorProvider editor={editor}>
        <Controls />
      </EditorProvider>,
    );
    await act(() => source.open());
    expect(source.text).toBe('# Hello\r\n\r\n__bold__');
    fireEvent.change(textarea()!, { target: { value: '# Hello\n\n__edited__' } });
    await act(async () => void (await source.close()));
    expect(file.read(editor.document)).toBe('# Hello\r\n\r\n__edited__');
    act(() => {
      editor.undo();
    });
    expect(file.read(editor.document)).toBe('# Hello\r\n\r\n__bold__');
  });
  it('показывает документ текстом и переносит правки одной правкой, которую отменяет undo', async () => {
    const { editor } = mountEditor(['первый', 'второй'], { extra: <Source /> });
    const [, second] = editor.document.getBlock(
      editor.document.getBlock(editor.document.rootId)!.children[0],
    )!.children;

    await act(() => source.open());
    expect(textarea()!.value).toBe('# Новый документ\n\nпервый\n\nвторой\n');
    expect(textarea()!.getAttribute('aria-label')).toBe('Markdown source');

    fireEvent.change(textarea()!, {
      target: { value: '# Новый документ\n\nпервый абзац\n\nвторой\n\n## новый\n' },
    });
    expect(source.dirty).toBe(true);

    let closed = false;

    await act(async () => {
      closed = await source.close();
    });

    expect(closed).toBe(true);
    expect(textarea()).toBeNull();
    expect(texts(editor)).toEqual(['первый абзац', 'второй', 'новый']);
    // Нетронутый блок остался тем же блоком.
    expect(editor.document.getBlock(second)).toBeDefined();

    act(() => editor.undo());
    expect(texts(editor)).toEqual(['первый', 'второй']);
  });

  it('без правок и в режиме только для чтения документ не меняется', async () => {
    const { editor } = mountEditor(['текст'], { extra: <Source /> });

    await act(() => source.open());
    await act(async () => void (await source.close()));
    expect(editor.canUndo).toBe(false);

    act(() => editor.setReadOnly(true));
    await act(() => source.open());
    fireEvent.change(textarea()!, { target: { value: 'другое\n' } });
    await act(async () => void (await source.close()));
    expect(texts(editor)).toEqual(['текст']);
  });

  it('close() сразу после open() дожидается открытия и закрывает режим', async () => {
    const { editor } = mountEditor(['текст'], { extra: <Source /> });
    let closed = false;

    await act(async () => {
      void source.open();
      closed = await source.close();
    });

    expect(closed).toBe(true);
    expect(source.active).toBe(false);
    expect(editor.canUndo).toBe(false);
  });

  it('слишком большой текст не применяется: режим остаётся с ошибкой', async () => {
    mountEditor(['текст'], { extra: <Source /> });

    await act(() => source.open());
    fireEvent.change(textarea()!, { target: { value: 'x'.repeat(1_000_001) } });

    let closed = true;

    await act(async () => {
      closed = await source.close();
    });

    expect(closed).toBe(false);
    expect(source.error).toBe('too-large');
    expect(textarea()).not.toBeNull();
  });

  it('подсвечивает разметку, когда подсветчик загружен', async () => {
    await loadDefaultHighlighter();
    mountEditor(['текст'], { extra: <Source /> });

    await act(() => source.open());
    fireEvent.change(textarea()!, { target: { value: '# Заголовок\n\n- пункт\n' } });

    await waitFor(() =>
      expect(
        document.querySelectorAll('[data-inkbrick-part="highlight"] [data-inkbrick-token]').length,
      ).toBeGreaterThan(0),
    );
    expect(document.querySelector('[data-inkbrick-part="highlight"]')!.textContent).toBe(
      '# Заголовок\n\n- пункт\n\n',
    );
  });
});
