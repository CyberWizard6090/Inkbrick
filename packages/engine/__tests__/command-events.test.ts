import { describe, expect, it, vi } from 'vitest';

import { Editor } from '../src';

describe('Editor.subscribeCommands', () => {
  it('сообщает о выполненных командах после записи в документ и молчит о невыполненных', () => {
    const editor = new Editor();
    const note = editor.document.getBlock(editor.document.rootId)!.children[0];
    const first = editor.document.getBlock(note)!.children[0];
    const events: Array<{ type: string; length: number }> = [];
    const off = editor.subscribeCommands(({ type }) =>
      events.push({ type, length: editor.document.getBlock(note)!.children.length }),
    );

    editor.dispatch({
      type: 'insertBlock',
      payload: { flavour: 'block:paragraph', afterId: first },
    });
    editor.execute('duplicateBlocks', { ids: [first] });
    // Нет такого блока — команда не выполнена.
    editor.dispatch({ type: 'indentBlock', payload: { blockId: 'missing' } });

    expect(events).toEqual([
      { type: 'insertBlock', length: 2 },
      { type: 'duplicateBlocks', length: 3 },
    ]);

    off();
    editor.dispatch({
      type: 'insertBlock',
      payload: { flavour: 'block:paragraph', afterId: first },
    });
    expect(events).toHaveLength(2);
  });

  it('ошибка подписчика не мешает команде и другим подписчикам', () => {
    const editor = new Editor();
    const note = editor.document.getBlock(editor.document.rootId)!.children[0];
    const first = editor.document.getBlock(note)!.children[0];
    const report = vi.fn();

    vi.stubGlobal('reportError', report);
    const second = vi.fn();

    editor.subscribeCommands(() => {
      throw new Error('boom');
    });
    editor.subscribeCommands(second);

    const result = editor.dispatch({
      type: 'insertBlock',
      payload: { flavour: 'block:paragraph', afterId: first },
    });

    expect(result).toBeDefined();
    expect(second).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
