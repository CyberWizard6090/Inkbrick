import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Editor } from '../src';
import { memoryVersionStorage, VersionHistory, type VersionStorage } from '../src/versions';
import { expectConsole } from '../../../tests/support/strictConsole';

/** Хранилище версий — чужой код (сервер, IndexedDB): оно отвергает запись, и редактор должен это пережить. */

const firstBlock = (editor: Editor) =>
  editor.document.getBlock(editor.document.getBlock(editor.document.rootId)!.children[0])!
    .children[0];

const edit = (editor: Editor, text: string) =>
  editor.dispatch({
    type: 'replaceText',
    payload: { blockId: firstBlock(editor), from: 0, to: 0, text },
  });

function failing(overrides: Partial<VersionStorage> = {}): VersionStorage {
  const memory = memoryVersionStorage();

  return {
    ...memory,
    save: () => Promise.reject(new Error('quota exceeded')),
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a version storage that refuses', () => {
  it('rejects a manual save with the storage error and leaves the document alone', async () => {
    const editor = new Editor();
    const history = new VersionHistory(editor, { storage: failing(), autoSave: false });

    edit(editor, 'draft');
    await expect(history.save('v1')).rejects.toThrow('quota exceeded');
    expect(editor.document.getBlock(firstBlock(editor))!.content[0].insert).toBe('draft');
    history.dispose();
  });

  it('reports a failed autosave to onError, not as an unhandled rejection, and tries again on the next edit', async () => {
    const editor = new Editor();
    const errors: unknown[] = [];
    let refuse = true;
    const memory = memoryVersionStorage();
    const history = new VersionHistory(editor, {
      storage: {
        ...memory,
        save: (info, snapshot) =>
          refuse ? Promise.reject(new Error('offline')) : memory.save(info, snapshot),
      },
      autoSave: { intervalMs: 1000 },
      onError: (error) => errors.push(error),
    });
    const unhandled = vi.fn();

    process.on('unhandledRejection', unhandled);

    edit(editor, 'one');
    await vi.advanceTimersByTimeAsync(1000);
    expect(errors).toHaveLength(1);
    expect(await history.list()).toEqual([]);

    refuse = false;
    edit(editor, 'two');
    await vi.advanceTimersByTimeAsync(1000);
    expect(await history.list()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(10);
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    history.dispose();
  });

  it('writes a failed autosave to the console when there is no onError', async () => {
    expectConsole(/Auto-saving a version failed/);

    const editor = new Editor();
    const history = new VersionHistory(editor, {
      storage: failing(),
      autoSave: { intervalMs: 1000 },
    });

    edit(editor, 'one');
    await vi.advanceTimersByTimeAsync(1000);
    history.dispose();
  });

  it('keeps the document when restoring fails, because the unsaved work could not be saved first', async () => {
    const editor = new Editor();
    const memory = memoryVersionStorage();
    let refuse = false;
    const history = new VersionHistory(editor, {
      storage: {
        ...memory,
        save: (info, snapshot) =>
          refuse ? Promise.reject(new Error('read-only')) : memory.save(info, snapshot),
      },
      autoSave: false,
    });

    edit(editor, 'first');

    const { id } = await history.save('v1');

    edit(editor, 'second ');
    refuse = true;
    await expect(history.restore(id)).rejects.toThrow('read-only');
    expect(editor.document.getBlock(firstBlock(editor))!.content[0].insert).toBe('second first');
    history.dispose();
  });

  it('survives a storage that lists garbage or loses a snapshot', async () => {
    const editor = new Editor();
    const history = new VersionHistory(editor, {
      storage: {
        list: () => [{ id: 'x', createdAt: 1, auto: false }],
        load: () => undefined,
        save: () => undefined,
        remove: () => undefined,
      },
      autoSave: false,
    });

    expect(await history.restore('x')).toBe(false);
    expect(await history.changesIn('x')).toBeUndefined();
    expect(await history.rename('x', 'name')).toBe(false);
    history.dispose();
  });
});
