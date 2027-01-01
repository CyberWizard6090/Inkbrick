import { wholeText } from '../toolbar/useTypography';
import { useMemo, useSyncExternalStore } from 'react';
import { useEditor } from '../hooks/useEditor';
import { useEditorView } from '../hooks/useEditorView';
import { useReadOnly } from '../hooks/useReadOnly';
import { useT } from '../hooks/useT';
import { tableRangeFormats } from '../table/cellFormatting';
import { syncToolbar } from '../toolbar/syncToolbar';
import { useEditorUI } from '../ui/EditorUIContext';
import { builtinCommands, editorCommands, formatShortcut } from './builtin';
import { mergeCommands, resolveCommand, type PaletteCommand, type PaletteContext } from './types';

/** Команды закреплённой панели. Расширения с тем же id заменяют встроенные команды. */
export function useEditorTools(commands: readonly PaletteCommand[] = [], whole = false) {
  const editor = useEditor();
  const view = useEditorView();
  const t = useT();
  const readOnly = useReadOnly();
  const toolbar = useSyncExternalStore(
    view.toolbar.subscribe,
    view.toolbar.getState,
    view.toolbar.getState,
  );
  const cells = useSyncExternalStore(view.cells.subscribe, view.cells.get, view.cells.get);
  useSyncExternalStore(
    (cb) => editor.store.subscribe(cb),
    () => editor.store.getHistoryVersion(),
    () => 0,
  );
  const current = useSyncExternalStore(
    (cb) => editor.selection.subscribe(cb),
    () => editor.selection.get(),
    () => null,
  );
  const caret =
    current?.type === 'text' &&
    current.anchor.blockId === current.focus.blockId &&
    current.anchor.offset === current.focus.offset &&
    editor.store.getBlock(current.anchor.blockId)
      ? { from: current.anchor, to: current.focus, collapsed: true }
      : null;
  const selection = cells
    ? null
    : (toolbar.range ?? (whole && caret ? wholeText(editor, caret.from.blockId) : caret));
  const builtin = useMemo(() => editorCommands(t), [t]);
  const formats = cells
    ? tableRangeFormats(editor, cells.tableId, cells.range)
    : (toolbar.formats ?? (selection ? editor.formatsAt(selection.from, selection.to) : undefined));
  const context: PaletteContext = { editor, view, t, readOnly, selection, formats };
  return mergeCommands(builtin, commands).flatMap((command) => {
    if (!command.tool || command.visible?.(context) === false) return [];
    const { title } = resolveCommand(command, t);
    const enabled = command.when?.(context) !== false;
    return [
      {
        id: command.id,
        title,
        group: command.tool.group,
        icon: command.tool.icon,
        symbol: command.tool.symbol,
        shortcut: command.shortcut ? formatShortcut(command.shortcut) : undefined,
        enabled,
        pressed: command.tool.pressed ? !!formats && command.tool.pressed(formats) : undefined,
        run() {
          if (!enabled || command.when?.(context) === false) return;
          command.run(context);
          if (toolbar.range) syncToolbar(editor, view);
        },
      },
    ];
  });
}

/** Вставка после выбранного блока или команды таблицы с той же проверкой, что в палитре. */
export function useBlockTools(
  kind: 'insert' | 'table',
  blockId: string | undefined,
  commands: readonly PaletteCommand[] = [],
) {
  const editor = useEditor();
  const view = useEditorView();
  const t = useT();
  const readOnly = useReadOnly();
  const { slashItems } = useEditorUI();
  const builtin = useMemo(
    () => builtinCommands(kind === 'insert' ? slashItems : [], t),
    [kind, slashItems, t],
  );
  const current = useSyncExternalStore(
    (cb) => editor.selection.subscribe(cb),
    () => editor.selection.get(),
    () => null,
  );
  const cells = useSyncExternalStore(view.cells.subscribe, view.cells.get, view.cells.get);
  useSyncExternalStore(
    (cb) => editor.store.subscribe(cb),
    () => editor.store.getVersion(),
    () => 0,
  );
  const point =
    current?.type === 'text' && current.focus.blockId === blockId
      ? current.focus
      : blockId
        ? { blockId, offset: 0 }
        : null;
  const selection = point ? { from: point, to: point, collapsed: true } : null;
  const context = { editor, view, t, readOnly, selection };
  if (readOnly || (!point && !cells)) return [];
  return mergeCommands(builtin, commands).flatMap((command) => {
    const insert = command.id.startsWith('insert.') || command.id.startsWith('action.');
    if (
      kind === 'insert'
        ? !insert
        : !command.id.startsWith('table.') || command.id.startsWith('table.background.')
    )
      return [];
    if (command.visible?.(context) === false || command.when?.(context) === false) return [];
    const item = insert
      ? slashItems.find((item) => item.id === command.id.split('.')[1])
      : undefined;
    return [
      {
        id: command.id,
        title: item?.title ?? resolveCommand(command, t).title,
        run: () => {
          if (command.when?.(context) === false) return;
          editor.sealHistory();
          command.run(context);
          editor.sealHistory();
        },
      },
    ];
  });
}
