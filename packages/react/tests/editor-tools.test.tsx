import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Editor } from '@inkbrick/engine';
import {
  EditorProvider,
  useBlockTools,
  useEditorTools,
  useTypography,
  type PaletteCommand,
} from '../src';
import { wholeText } from '../src/toolbar/useTypography';

function setup() {
  const editor = new Editor();
  const [note] = editor.document.getChildren(editor.document.rootId);
  const [paragraph] = editor.document.getChildren(note.id);
  const blockId = paragraph.id;
  editor.execute('replaceText', { blockId, from: 0, to: 0, text: 'sample' });
  editor.selection.caret({ blockId, offset: 2 });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <EditorProvider editor={editor}>{children}</EditorProvider>
  );
  return { editor, blockId, wrapper };
}

it('uses the entire paragraph at a caret and restores copied typography', () => {
  const { editor, blockId, wrapper } = setup();
  const { result } = renderHook(() => useTypography(true), { wrapper });
  const block = () => editor.store.getBlock(blockId)!;
  expect(wholeText(editor, 'missing')).toBeNull();
  expect(result.current.canText).toBe(true);
  act(() => result.current.onFocus());
  act(() => result.current.setFont('Georgia'));
  act(() => result.current.setSize('18'));
  act(() => result.current.setColor('color', '#123456'));
  act(() => result.current.setSpacing(1.5));
  expect(block().props.lineHeight).toBe(1.5);
  expect(block().content[0].attributes).toMatchObject({
    fontFamily: 'Georgia',
    fontSize: '18',
    color: '#123456',
  });
  act(() => result.current.copy());
  expect(result.current.hasSample).toBe(true);
  act(() => result.current.setFont('Arial'));
  expect(block().content[0].attributes?.fontFamily).toBe('Arial');
  act(() => result.current.paste());
  expect(block().content[0].attributes?.fontFamily).toBe('Georgia');
  act(() => result.current.onBlur());
  act(() => editor.setReadOnly(true));
  expect(result.current.canText).toBe(false);
  act(() => result.current.setSpacing(2));
  expect(block().props.lineHeight).toBe(1.5);
});

it('resolves tool overrides and rechecks the command guard before running', () => {
  const { editor, wrapper, blockId } = setup();
  const run = vi.fn();
  let permitted = true;
  const command: PaletteCommand = {
    id: 'action.custom',
    title: 'Custom',
    shortcut: 'Ctrl+B',
    tool: { group: 'format', symbol: 'C', pressed: () => true },
    when: () => permitted,
    run,
  };
  const commands = [command, { ...command, id: 'table.custom' }];
  const { result } = renderHook(
    () => ({
      tools: useEditorTools(commands, true),
      insert: useBlockTools('insert', blockId, commands),
      table: useBlockTools('table', blockId, commands),
    }),
    { wrapper },
  );
  const tool = result.current.tools.find((item) => item.id === command.id)!;
  expect(tool).toMatchObject({ title: 'Custom', enabled: true, pressed: true });
  tool.run();
  expect(run.mock.calls[0][0].selection).toMatchObject({
    from: { blockId, offset: 0 },
    to: { blockId, offset: 6 },
  });
  const insert = result.current.insert.find((item) => item.id === command.id)!;
  insert.run();
  result.current.table.find((item) => item.id === 'table.custom')!.run();
  expect(run).toHaveBeenCalledTimes(3);
  permitted = false;
  tool.run();
  insert.run();
  expect(run).toHaveBeenCalledTimes(3);
  act(() => editor.setReadOnly(true));
  expect(result.current.insert).toEqual([]);
  expect(result.current.table).toEqual([]);
  expect(result.current.tools.find((item) => item.id === command.id)?.enabled).toBe(false);
});

it('leaves text and history untouched for a collapsed selection', () => {
  const { editor, wrapper } = setup();
  const { result } = renderHook(() => useTypography(), { wrapper });
  const version = editor.store.getHistoryVersion();
  expect(result.current.canText).toBe(false);
  act(() => {
    result.current.copy();
    result.current.paste();
    result.current.setSize('24');
    editor.selection.set(null);
  });
  expect(result.current.hasSample).toBe(false);
  expect(result.current.canSpace).toBe(false);
  expect(editor.store.getHistoryVersion()).toBe(version);
});
