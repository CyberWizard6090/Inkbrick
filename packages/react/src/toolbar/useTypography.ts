import { tableRangeFormats } from '../table/cellFormatting';
import type { Editor } from '@inkbrick/engine';
import { useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import type { TextAttributes } from '@inkbrick/document';
import { useEditor } from '../hooks/useEditor';
import { useEditorView } from '../hooks/useEditorView';
import { useReadOnly } from '../hooks/useReadOnly';
import { syncToolbar } from './syncToolbar';

/** Inline typography and paragraph spacing of the current selection. */
export function wholeText(editor: Editor, blockId: string) {
  const block = editor.store.getBlock(blockId);
  if (!block) return null;
  const offset = editor.engine.inline.length(block.content);
  return { from: { blockId, offset: 0 }, to: { blockId, offset }, collapsed: offset === 0 };
}
export function useTypography(whole = false) {
  const editor = useEditor();
  const view = useEditorView();
  const readOnly = useReadOnly();
  const toolbar = useSyncExternalStore(
    view.toolbar.subscribe,
    view.toolbar.getState,
    view.toolbar.getState,
  );
  const current = useSyncExternalStore(
    (cb) => editor.selection.subscribe(cb),
    () => editor.selection.get(),
    () => null,
  );
  useSyncExternalStore(
    (cb) => editor.store.subscribe(cb),
    () => editor.store.getVersion(),
    () => 0,
  );
  const [sample, setSample] = useState<TextAttributes>();
  const [held, hold] = useState<typeof toolbar.range>(null);
  const cursor =
    current?.type === 'text' &&
    current.anchor.blockId === current.focus.blockId &&
    current.anchor.offset === current.focus.offset
      ? { from: current.anchor, to: current.focus, collapsed: true }
      : null;
  const cells = useSyncExternalStore(view.cells.subscribe, view.cells.get, view.cells.get);
  const ranges =
    whole && cells
      ? Array.from(cells.ids)
          .flatMap((id) => wholeText(editor, id) ?? [])
          .filter((item) => !item.collapsed)
      : [];
  const range =
    ranges[0] ??
    toolbar.range ??
    held ??
    (whole && cursor ? wholeText(editor, cursor.from.blockId) : cursor);
  const enabled =
    !!range && !editor.markdown && !readOnly && (current?.type === 'text' || ranges.length > 0);
  const formats =
    cells && ranges.length
      ? tableRangeFormats(editor, cells.tableId, cells.range)
      : enabled
        ? editor.formatsAt(range.from, range.to)
        : undefined;
  const canText =
    enabled &&
    !range.collapsed &&
    !formats?.code &&
    editor.can('setInlineAttributes', { from: range.from, to: range.to, attributes: {} });
  const canSpace =
    enabled &&
    !cells &&
    editor.can('setLineHeight', { from: range.from, to: range.to, lineHeight: null });
  function apply(attributes: TextAttributes | null, lineHeight: number | null = null) {
    if (!range || !(attributes ? canText : canSpace)) return;
    const { from, to } = range;
    editor.sealHistory();
    flushSync(() => {
      if (attributes && ranges.length)
        editor.batch(() => {
          for (const item of ranges)
            editor.dispatch({
              type: 'setInlineAttributes',
              payload: { from: item.from, to: item.to, attributes },
            });
        });
      else if (attributes)
        editor.dispatch({ type: 'setInlineAttributes', payload: { from, to, attributes } });
      else editor.dispatch({ type: 'setLineHeight', payload: { from, to, lineHeight } });
    });
    editor.sealHistory();
    if (!cells) view.placeSelection(from, to);
    hold(null);
    syncToolbar(editor, view);
  }
  return {
    formats,
    canText,
    canSpace,
    hasSample: !!sample,
    onFocus: () => hold(toolbar.range),
    onBlur: () => hold(null),
    setColor: (key: 'color' | 'backgroundColor', value: string | null) =>
      apply({ [key]: value ?? undefined }),
    setFont: (fontFamily?: string) => apply({ fontFamily }),
    setSize: (fontSize?: string) => apply({ fontSize }),
    setSpacing: (height: number | null) => apply(null, height),
    copy() {
      if (!canText || !formats) return;
      const { bold, italic, underline, strike, color, backgroundColor, fontFamily, fontSize } =
        formats;
      setSample({
        bold: bold || undefined,
        italic: italic || undefined,
        underline: underline || undefined,
        strike: strike || undefined,
        code: undefined,
        color,
        backgroundColor,
        fontFamily,
        fontSize,
      });
    },
    paste() {
      if (sample) apply(sample);
    },
  };
}
