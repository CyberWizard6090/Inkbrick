import { describe, expect, it } from 'vitest';

import { Document } from '@inkbrick/document';

import { Editor, ReplaceDocumentCommand } from '../src';

const noteOf = (editor: Editor) => editor.document.getBlock(editor.document.rootId)!.children[0];

/** Копия документа редактора, в которой текст первого блока заменён. */
function withText(editor: Editor, text: string): Document {
  const copy = new Document(editor.document.rootId);
  const first = editor.document.getBlock(noteOf(editor))!.children[0];

  for (const block of Object.values(editor.document.dump())) {
    copy._setBlock(block.id === first ? { ...block, content: [{ insert: text }] } : block);
  }

  return copy;
}

describe('replaceDocument', () => {
  it('меняет только отличающиеся блоки одной правкой, которую отменяет undo', () => {
    const editor = new Editor();

    editor.dispatcher.register(ReplaceDocumentCommand);

    const first = editor.document.getBlock(noteOf(editor))!.children[0];
    const result = editor.dispatch({
      type: 'replaceDocument',
      payload: { document: withText(editor, 'новый') },
    });

    expect(result).toEqual({ changed: 1 });
    expect(editor.document.getBlock(first)!.content).toEqual([{ insert: 'новый' }]);

    editor.undo();
    expect(editor.document.getBlock(first)!.content).toEqual([]);
  });

  it('отклоняет документ с другим корнем и не работает только для чтения', () => {
    const editor = new Editor();

    editor.dispatcher.register(ReplaceDocumentCommand);
    expect(editor.can('replaceDocument', { document: new Document('other') })).toBe(false);

    const document = withText(editor, 'x');

    editor.setReadOnly(true);
    expect(editor.dispatch({ type: 'replaceDocument', payload: { document } })).toBeUndefined();
  });
});
