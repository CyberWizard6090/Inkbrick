import { describe, expect, it } from 'vitest';

import { Editor, documentStats } from '../src';
import { countDocument } from '../src/internal';

const firstBlock = (editor: Editor) =>
  editor.document.getBlock(editor.document.getBlock(editor.document.rootId)!.children[0])!
    .children[0];

describe('documentStats', () => {
  it('follows edits of a block counted before (the per-block memo sees the new block)', () => {
    const editor = new Editor();
    const id = firstBlock(editor);
    const type = (text: string, offset: number) =>
      editor.dispatch({
        type: 'insertText',
        payload: { text, selection: { anchor: { blockId: id, offset } } },
      });

    type('one two', 0);
    expect(documentStats(editor).words).toBe(2);
    editor.sealHistory();

    type(' three', 7);
    expect(documentStats(editor)).toEqual({ words: 3, characters: 13, charactersNoSpaces: 11 });

    editor.undo();
    expect(documentStats(editor).words).toBe(2);
  });

  it('leaves code out with { code: false } even when the block was counted with code before', () => {
    const editor = new Editor();
    const id = firstBlock(editor);

    editor.dispatch({ type: 'convertBlock', payload: { blockId: id, flavour: 'block:code' } });
    editor.dispatch({
      type: 'insertText',
      payload: { text: 'const x = 1', selection: { anchor: { blockId: id, offset: 0 } } },
    });

    expect(documentStats(editor).words).toBe(3);
    expect(documentStats(editor, { code: false }).words).toBe(0);
  });

  it('counts in slices: stops when asked and resumes with the same total', () => {
    const editor = new Editor();
    let after = editor.document.getBlock(
      editor.document.getBlock(editor.document.rootId)!.children[0],
    )!.children[0];

    for (let i = 0; i < 1000; i++) {
      after = editor.dispatch({
        type: 'insertBlock',
        payload: { flavour: 'block:paragraph', afterId: after, content: [{ insert: `word ${i}` }] },
      })!.blockId;
    }

    const counter = countDocument(editor);
    let calls = 0;
    let total = counter.next(() => true);

    while (total === null) {
      calls++;
      total = counter.next(() => true);
    }

    // Остановка проверяется раз в 256 блоков: около тысячи блоков — несколько порций.
    expect(calls).toBeGreaterThanOrEqual(3);
    expect(total).toEqual(documentStats(editor));
    expect(total.words).toBe(2000);
  });
});
