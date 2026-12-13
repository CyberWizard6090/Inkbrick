import { toMarkdown } from '@inkbrick/document';
import { mergeMarkdown } from '@inkbrick/document/markdown';
import { ReplaceDocumentCommand, type Editor } from '@inkbrick/engine';

/** Текст Markdown документа редактора — то, что показывает режим исходника. */
export const sourceOf = (editor: Editor): string =>
  editor.markdown?.read(editor.document) ??
  toMarkdown(editor.store.document, { schema: editor.schema });

/**
 * Переносит правки текста в документ одной правкой (её отменяет Ctrl+Z): блоки, строки которых не трогали, остаются как
 * были. `false` — правка не прошла (документ только для чтения, закреплённый блок).
 */
export function applySource(editor: Editor, text: string): boolean {
  const current = editor.store.document;
  const document =
    editor.markdown?.parse(text) ?? mergeMarkdown(current, text, { schema: editor.schema });

  if (document === current) return true;

  if (!editor.dispatcher.has('replaceDocument')) editor.dispatcher.register(ReplaceDocumentCommand);

  return (
    editor.can('replaceDocument', { document }) &&
    editor.dispatch({ type: 'replaceDocument', payload: { document } }) !== undefined
  );
}
