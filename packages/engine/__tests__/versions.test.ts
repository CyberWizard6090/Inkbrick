import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Editor } from '../src';
import {
  compareSnapshots,
  memoryVersionStorage,
  RestoreDocumentCommand,
  VersionHistory,
} from '../src/versions';

const noteOf = (editor: Editor) => editor.document.getBlock(editor.document.rootId)!.children[0];
const firstBlock = (editor: Editor) => editor.document.getBlock(noteOf(editor))!.children[0];
const textOf = (editor: Editor, id: string) =>
  editor.document
    .getBlock(id)!
    .content.map((node) => node.insert)
    .join('');
const type = (editor: Editor, blockId: string, text: string) =>
  editor.dispatch({ type: 'replaceText', payload: { blockId, from: 0, to: 0, text } });
const addParagraph = (editor: Editor, afterId: string, text: string) => {
  const { blockId } = editor.dispatch({
    type: 'insertBlock',
    payload: { flavour: 'block:paragraph', afterId },
  })!;

  type(editor, blockId, text);

  return blockId;
};

/** Редактор с командой восстановления (её регистрирует `VersionHistory` или приложение). */
const restorable = () => {
  const editor = new Editor();

  editor.dispatcher.register(RestoreDocumentCommand);

  return editor;
};

describe('restoreDocument', () => {
  it('returns the document to a snapshot in one undoable edit', () => {
    const editor = restorable();
    const first = firstBlock(editor);

    type(editor, first, 'one');

    const snapshot = editor.serialize();
    const second = addParagraph(editor, first, 'two');

    type(editor, first, 'zero ');
    editor.sealHistory();

    const result = editor.dispatch({ type: 'restoreDocument', payload: { snapshot } });

    // Первый блок изменён, второй удалён.
    expect(result).toEqual({ changed: 3 });
    expect(textOf(editor, first)).toBe('one');
    expect(editor.document.getBlock(second)).toBeUndefined();
    expect(editor.document.getBlock(noteOf(editor))!.children).toEqual([first]);

    editor.undo();
    expect(textOf(editor, first)).toBe('zero one');
    expect(textOf(editor, second)).toBe('two');
  });

  it('changes nothing for the current state and refuses a foreign or broken snapshot', () => {
    const editor = restorable();

    expect(
      editor.dispatch({ type: 'restoreDocument', payload: { snapshot: editor.serialize() } }),
    ).toEqual({ changed: 0 });

    const other = new Editor({ rootId: 'another-root' } as never);
    const foreign = { ...other.serialize(), rootId: 'elsewhere' };

    expect(editor.can('restoreDocument', { snapshot: foreign })).toBe(false);
    expect(editor.can('restoreDocument', { snapshot: { blocks: {} } as never })).toBe(false);
  });

  it('is refused in read-only mode', () => {
    const editor = restorable();
    const snapshot = editor.serialize();

    type(editor, firstBlock(editor), 'text');
    editor.setReadOnly(true);

    expect(editor.dispatch({ type: 'restoreDocument', payload: { snapshot } })).toBeUndefined();
    expect(textOf(editor, firstBlock(editor))).toBe('text');
  });
});

describe('compareSnapshots', () => {
  it('lists added, removed and changed blocks, ignoring meta', () => {
    const editor = new Editor();
    const first = firstBlock(editor);
    const before = editor.serialize();
    const second = addParagraph(editor, first, 'new');

    type(editor, first, 'edited');

    const diff = compareSnapshots(before, editor.serialize());

    expect(diff.added).toEqual([second]);
    expect(diff.removed).toEqual([]);
    // У заметки поменялся только список детей: она не «изменена», а «переставлена».
    expect(diff.changed).toEqual([first]);
    expect(diff.reordered).toEqual([noteOf(editor)]);
    expect(compareSnapshots(editor.serialize(), before).removed).toEqual([second]);

    const same = editor.serialize();
    const restamped = structuredClone(same);

    for (const block of Object.values(restamped.blocks))
      block.meta = { createdAt: 1, updatedAt: 2 };

    expect(compareSnapshots(same, restamped)).toEqual({
      added: [],
      removed: [],
      changed: [],
      reordered: [],
    });
  });
});

describe('VersionHistory', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('saves named versions, lists them newest first, renames and removes', async () => {
    const editor = new Editor();
    let now = 1000;
    const history = new VersionHistory(editor, { now: () => now, autoSave: false });
    const changes = vi.fn();

    history.subscribe(changes);

    const draft = await history.save('  Draft  ');

    now = 2000;
    type(editor, firstBlock(editor), 'text');

    const final = await history.save();

    expect(draft).toMatchObject({ label: 'Draft', auto: false, createdAt: 1000 });
    expect(final.label).toBeUndefined();
    expect((await history.list()).map((version) => version.id)).toEqual([final.id, draft.id]);

    await history.rename(final.id, 'Final');
    expect((await history.list())[0].label).toBe('Final');

    await history.remove(draft.id);
    expect(await history.list()).toHaveLength(1);
    expect(changes).toHaveBeenCalledTimes(4);
  });

  it('takes an auto snapshot after the interval only when the document changed', async () => {
    const editor = new Editor();
    const history = new VersionHistory(editor, { autoSave: { intervalMs: 1000 } });

    await vi.advanceTimersByTimeAsync(5000);
    expect(await history.list()).toEqual([]);

    type(editor, firstBlock(editor), 'a');
    type(editor, firstBlock(editor), 'b');
    await vi.advanceTimersByTimeAsync(999);
    expect(await history.list()).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);

    const versions = await history.list();

    expect(versions).toHaveLength(1);
    expect(versions[0].auto).toBe(true);

    // Без правок новых автоснимков нет.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await history.list()).toHaveLength(1);

    history.dispose();
    type(editor, firstBlock(editor), 'c');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await history.list()).toHaveLength(1);
  });

  it('keeps only the last auto snapshots, never removes named versions', async () => {
    const editor = new Editor();
    let now = 0;
    const history = new VersionHistory(editor, {
      now: () => ++now,
      autoSave: { intervalMs: 10, keep: 2 },
    });
    const named = await history.save('Keep me');

    for (const letter of 'abcd') {
      type(editor, firstBlock(editor), letter);
      await vi.advanceTimersByTimeAsync(10);
    }

    const versions = await history.list();

    expect(versions.filter((version) => version.auto)).toHaveLength(2);
    expect(versions.some((version) => version.id === named.id)).toBe(true);
  });

  it('restores a version in one undoable step and keeps unsaved edits as an auto snapshot', async () => {
    const editor = new Editor();
    const storage = memoryVersionStorage();
    const history = new VersionHistory(editor, { storage, autoSave: false });
    const first = firstBlock(editor);

    type(editor, first, 'version one');

    const v1 = await history.save('One');

    type(editor, first, 'unsaved ');

    expect(await history.restore(v1.id)).toBe(true);
    expect(textOf(editor, first)).toBe('version one');

    // Несохранённое состояние стало автоснимком перед восстановлением.
    const [kept] = (await history.list()).filter((version) => version.auto);

    expect(compareSnapshots((await history.load(kept.id))!, editor.serialize()).changed).toEqual([
      first,
    ]);

    editor.undo();
    expect(textOf(editor, first)).toBe('unsaved version one');
    expect(await history.restore('missing')).toBe(false);
  });

  it('reports what changed in a version compared with the previous one', async () => {
    const editor = new Editor();
    let now = 0;
    const history = new VersionHistory(editor, { now: () => ++now, autoSave: false });
    const first = firstBlock(editor);
    const v1 = await history.save();
    const second = addParagraph(editor, first, 'added');
    const v2 = await history.save();

    expect(await history.changesIn(v2.id)).toMatchObject({ added: [second], removed: [] });
    // У первой версии всё содержимое — добавленное.
    expect((await history.changesIn(v1.id))!.added).toContain(first);
    expect(await history.changesIn('missing')).toBeUndefined();
  });
});
