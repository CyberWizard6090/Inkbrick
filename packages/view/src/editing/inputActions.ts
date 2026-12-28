import type { CaretResult, Editor, EditorIntent } from '@inkbrick/engine';

import { syncSlashMenu } from '../slash/syncSlashMenu';
import type { SlashMenuItem } from '../slash/types';
import { toggleFormatInSelection } from '../toolbar/formatting';
import type { EditorView } from './EditorView';
import { readDocSelection, type DocSelection } from './selection';

export interface InputActions {
  exec<T>(intent: EditorIntent): T | undefined;
  run(action: () => CaretResult | undefined): void;
  syncSlash(): void;
  blockText(blockId: string): string;
  deleteSelection(selection: DocSelection, mode?: 'replace'): CaretResult | undefined;
  insertAt(blockId: string, offset: number, text: string): CaretResult | undefined;
  replaceSelection(selection: DocSelection, text: string): CaretResult | undefined;
  toggleFormat(format: string): void;
  undo(): void;
  redo(): void;
}

export function createInputActions(
  editor: Editor,
  view: EditorView,
  root: HTMLElement,
  slashItems: readonly SlashMenuItem[],
): InputActions {
  const exec = <T>(intent: EditorIntent) => editor.dispatch(intent) as T | undefined;

  const run = (action: () => CaretResult | undefined) => {
    let caret: CaretResult | undefined;

    view.commit(() => {
      caret = action();
    });

    if (caret) {
      const target = editable(caret);

      view.placeCaret(target.blockId, target.offset);
    }

    syncSlash();
  };

  /**
   * Каретка, которую вернула история, может указывать на блок без текста (таблицу после отмены вставки строки): в нём
   * её не поставить, и браузер уводил её из таблицы. Тогда — первый текстовый блок внутри него (ячейка).
   */
  const editable = (caret: CaretResult): CaretResult => {
    if (view.getElement(caret.blockId)) return caret;

    const stack = [...(editor.store.getBlock(caret.blockId)?.children ?? [])].reverse();

    while (stack.length > 0) {
      const id = stack.pop()!;

      if (view.getElement(id)) return { blockId: id, offset: 0 };

      stack.push(...[...(editor.store.getBlock(id)?.children ?? [])].reverse());
    }

    return caret;
  };

  const syncSlash = () => syncSlashMenu(editor, view, slashItems);

  const blockText = (blockId: string) => {
    const block = editor.store.getBlock(blockId);
    return block ? editor.engine.inline.toPlainText(block.content) : '';
  };

  const isSingleBlock = (selection: DocSelection) =>
    selection.from.blockId === selection.to.blockId;

  // A browser selection of a paragraph prefix can include the newline after a list.
  // Preserve the paragraph only on replacement, never on an explicit cut or delete.
  const replacementRange = (selection: DocSelection): DocSelection => {
    const { from, to } = selection;
    if (isSingleBlock(selection) || !from.offset || !to.offset) return selection;
    const item = editor.store.getBlock(from.blockId);
    if (
      item?.flavour !== 'block:list' ||
      item.children.length ||
      !item.parentId ||
      from.offset !== blockText(item.id).length
    )
      return selection;
    const siblings = editor.store.getBlock(item.parentId)?.children;
    if (
      siblings &&
      siblings[siblings.indexOf(item.id) + 1] === to.blockId &&
      editor.store.getBlock(to.blockId)?.flavour === 'block:paragraph'
    ) {
      return { ...selection, from: { blockId: to.blockId, offset: 0 } };
    }
    return selection;
  };

  const deleteSelection = (range: DocSelection, mode?: 'replace') => {
    const selection = mode === 'replace' ? replacementRange(range) : range;
    return isSingleBlock(selection)
      ? exec<CaretResult>({
          type: 'deleteText',
          payload: {
            blockId: selection.from.blockId,
            from: selection.from.offset,
            to: selection.to.offset,
          },
        })
      : exec<CaretResult>({
          type: 'deleteRange',
          payload: { from: selection.from, to: selection.to },
        });
  };

  const insertAt = (blockId: string, offset: number, text: string) =>
    exec<CaretResult>({
      type: 'replaceText',
      payload: { blockId, from: offset, to: offset, text },
    });

  const replaceSelection = (selection: DocSelection, text: string) => {
    // Обычный ввод идёт без batch: иначе набор подряд не сливается в один шаг undo.
    if (selection.collapsed) {
      return insertAt(selection.from.blockId, selection.from.offset, text);
    }

    return editor.batch(() => {
      const caret = deleteSelection(selection, 'replace');

      return caret ? insertAt(caret.blockId, caret.offset, text) : undefined;
    });
  };

  const toggleFormat = (format: string) => {
    const selection = readDocSelection(root);

    if (selection) toggleFormatInSelection(editor, view, selection, format);
  };

  const undo = () => run(() => editor.undo()?.caret);
  const redo = () => run(() => editor.redo()?.caret);

  return {
    exec,
    run,
    syncSlash,
    blockText,
    deleteSelection,
    insertAt,
    replaceSelection,
    toggleFormat,
    undo,
    redo,
  };
}
