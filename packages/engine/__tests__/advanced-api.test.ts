import { describe, it, expect, vi } from 'vitest';
import { SetBlockChange } from '@inkbrick/store';
import { ProgrammaticEditor, applyPatch, onPatch, toggleFeature } from '@inkbrick/engine';
function setup() {
  const editor = new ProgrammaticEditor();
  const parentId = editor.document.getChildren(editor.document.rootId)[0].id;
  const blockId = editor.document.getChildren(parentId)[0].id;
  const op = { command: 'replaceText', payload: { blockId, from: 0, to: 0, text: 'abc' } };
  return { editor, op, parentId, blockId };
}
describe('operation context and preview', () => {
  it('rejects invalid text positions consistently and rolls back a partially applied batch', () => {
    const { editor, op, blockId } = setup();
    const before = editor.serialize();
    const invalid = { ...op, payload: { ...op.payload, from: 50, to: 51 } };
    expect(editor.diagnostics.validateCommand(invalid)).toMatchObject([
      { code: 'INVALID_RANGE', path: ['from'] },
    ]);
    expect(editor.commands.canExecute(invalid.command, invalid.payload)).toBe(false);
    expect(editor.preview.execute([invalid])).toMatchObject({
      valid: false,
      diagnostics: [{ code: 'INVALID_RANGE' }],
    });
    expect(editor.commands.execute('replaceText', invalid.payload)).toMatchObject({
      success: false,
      errors: [{ code: 'INVALID_RANGE' }],
    });
    expect(editor.commands.batch([op, invalid])).toMatchObject({
      success: false,
      errors: [{ code: 'INVALID_RANGE', step: 1 }],
    });
    const point = { blockId, offset: 3 };
    const insert = { command: 'insertText', payload: { text: '!', selection: { anchor: point } } };
    expect(editor.preview.execute([insert]).valid).toBe(false);
    expect(
      editor.commands.execute('deleteRange', { from: { blockId, offset: 0 }, to: point }).success,
    ).toBe(false);
    expect(editor.commands.execute('splitBlock', point).success).toBe(false);
    expect(editor.serialize()).toEqual(before);
    expect(editor.canUndo).toBe(false);
    expect(editor.commands.batch([op, insert]).success).toBe(true);
    expect(editor.query.getText()).toContain('abc!');
  });

  it('previews metadata-only remote patches before applying them', () => {
    const { editor, blockId } = setup();
    const block = editor.query.getBlock(blockId)!;
    const before = editor.serialize();
    const meta = { createdAt: 1, updatedAt: 2, updatedBy: 'review' };
    const preview = editor.patch.preview({ blocks: { [blockId]: { ...block, meta } } });
    expect(preview).toMatchObject({
      valid: true,
      affectedBlocks: [blockId],
      changes: [{ type: 'MetadataChanged', blockId, after: { meta } }],
    });
    expect(editor.serialize()).toEqual(before);
    expect(editor.preview.apply(preview).success).toBe(true);
    expect(editor.diff.compare(before, editor.serialize())).toMatchObject([
      { type: 'MetadataChanged', blockId },
    ]);
  });

  it('unwinds installed features on configuration failure', () => {
    const teardown = vi.fn();
    expect(
      () =>
        new ProgrammaticEditor({
          features: [{ name: 'fixture', teardown }],
          commandPolicy: { maxOperations: 0 },
        }),
    ).toThrow(/operation limit/);
    expect(teardown).toHaveBeenCalledOnce();
  });

  it('removes renderer registrations independently in either order', async () => {
    const { editor } = setup();
    const renderer = {
      render: async () => ({ format: 'png' as const, mimeType: 'image/png', data: 'original' }),
    };
    const removeA = editor.render.register('png', renderer);
    const removeB = editor.render.register('png', renderer);
    removeA();
    expect((await editor.render.render({ format: 'png' })).data).toBe('original');
    removeB();
    const removeC = editor.render.register('png', renderer);
    removeB();
    expect(editor.render.formats()).toContain('png');
    removeC();
    expect(editor.render.formats()).not.toContain('png');
  });

  it('bounds block reads for a caret and a backwards range inside one paragraph', () => {
    const { editor, op, blockId } = setup();
    editor.commands.batch([op]);
    const start = { blockId, offset: 0 },
      end = { blockId, offset: 3 };
    const reads = vi.spyOn(editor.document, 'getBlock');
    editor.formatsAt(start, start);
    editor.formatsAt(end, start);
    expect(reads.mock.calls.every(([id]) => id === blockId)).toBe(true);
    expect(reads.mock.calls.length).toBeLessThanOrEqual(4);
    reads.mockRestore();
  });

  it('publishes the finished undo stack before a synchronous subscriber edits', () => {
    const { editor, op, blockId } = setup();
    editor.commands.batch([op]);
    const seen: boolean[] = [];
    const stop = editor.store.subscribeBlock(blockId, () => {
      seen.push(editor.canRedo);
      stop();
      editor.commands.batch([{ ...op, payload: { ...op.payload, text: 'new' } }]);
    });
    editor.undo();
    expect(seen).toEqual([true]);
    expect(editor.canRedo).toBe(false);
    expect(editor.redo()).toBeUndefined();
    expect(editor.query.getText()).toContain('new');
  });

  it('publishes redo once with the restored undo entry', () => {
    const { editor, op } = setup();
    editor.commands.batch([op]);
    editor.undo();
    const seen: boolean[][] = [];
    const stop = editor.store.subscribe(() => seen.push([editor.canUndo, editor.canRedo]));
    editor.redo();
    stop();
    expect(seen).toEqual([[true, false]]);
  });

  it('passes context through commands, undo, redo and patches', () => {
    const { editor, op } = setup();
    const contexts: unknown[] = [];
    onPatch(editor, (p) => contexts.push(p.context));
    const listener = vi.fn();
    editor.subscribeCommands(listener);
    const context = { operationId: 'id', source: 'automation' as const, actorId: 'alice' };
    editor.commands.batch([op], context);
    expect(listener.mock.calls[0][0].context).toEqual(context);
    editor.undo();
    editor.redo();
    expect(contexts).toEqual([context, context, context]);
    editor.clearHistory();
    expect(editor.revision.get()).toBe('3');
  });
  it('isolates preview and rejects a stale or forged plan', () => {
    const { editor, op } = setup();
    const before = editor.serialize();
    const listener = vi.fn();
    onPatch(editor, listener);
    const preview = editor.preview.execute([op]);
    expect(preview.valid).toBe(true);
    expect(preview.changes.map((x) => x.type)).toContain('TextChanged');
    expect(editor.serialize()).toEqual(before);
    expect(editor.canUndo).toBe(false);
    expect(editor.revision.get()).toBe('0');
    expect(listener).not.toHaveBeenCalled();
    expect(editor.preview.apply({ ...preview }).success).toBe(false);
    op.payload.text = 'changed';
    expect(editor.preview.apply(preview).success).toBe(true);
    expect(editor.query.getText()).toContain('abc');
    expect(editor.preview.apply(preview)).toMatchObject({
      success: false,
      errors: [{ code: 'REVISION_CONFLICT' }],
    });
  });
  it('does not execute external commands in preview', () => {
    const { editor } = setup();
    const execute = vi.fn();
    editor.commands.register({ type: 'external', canExecute: () => true, execute });
    expect(editor.preview.execute([{ command: 'external' }]).valid).toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });
  it('rolls back a remote edit when normalization fails', () => {
    const { editor, blockId, op } = setup();
    editor.commands.batch([op]);
    const before = editor.serialize();
    const revision = editor.revision.get();
    const listener = vi.fn();
    editor.store.subscribe(listener);
    const block = editor.query.getBlock(blockId)!;
    const patch = { blocks: { [blockId]: { ...block, content: [{ insert: 'remote' }] } } };
    const normalize = vi.spyOn(editor.engine.normalizer, 'normalizeBlocks');
    normalize.mockImplementationOnce(() => {
      throw new Error('normalization failed');
    });
    try {
      expect(() => applyPatch(editor, patch)).toThrow('normalization failed');
    } finally {
      normalize.mockRestore();
    }
    expect(editor.serialize()).toEqual(before);
    expect(editor.revision.get()).toBe(revision);
    expect(editor.canUndo).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    const history: boolean[] = [];
    editor.store.subscribe(() => history.push(editor.canUndo));
    applyPatch(editor, patch);
    expect(history).toEqual([false]);
  });

  it('previews valid transport patches and rejects broken references', () => {
    const { editor, blockId } = setup();
    const block = editor.query.getBlock(blockId)!;
    const patch = { blocks: { [blockId]: { ...block, content: [{ insert: 'Updated' }] } } };
    expect(editor.patch.validate(patch)).toEqual([]);
    const preview = editor.patch.preview(patch);
    expect(preview.valid).toBe(true);
    preview.createdBlocks.push('forged');
    preview.removedBlocks.push('forged');
    expect(editor.revision.get()).toBe('0');
    expect(editor.preview.apply(preview)).toMatchObject({
      success: true,
      createdBlocks: [],
      removedBlocks: [],
    });
    expect(editor.query.getText()).toContain('Updated');
    expect(
      editor.diagnostics.validatePatch({ blocks: { [editor.document.rootId]: null } }),
    ).not.toEqual([]);
    expect(editor.diagnostics.validateDocument()).toEqual([]);
    expect(editor.diagnostics.validateBlock('missing')[0].code).toBe('BLOCK_NOT_FOUND');
  });
});

describe('semantic edits and events', () => {
  it('edits sections, inserts Markdown, normalizes headings and replaces text', () => {
    const { editor } = setup();
    const api = editor.semantic;
    expect(api.document.insertMarkdown('### First\n\nhello')).toMatchObject({ success: true });
    expect(editor.query.getOutline()[0]?.title).toBe('First');
    expect(api.document.normalizeHeadings().success).toBe(true);
    expect(editor.query.getOutline()[0].level).toBe(1);
    expect(api.content.replaceAll('hello', 'world').success).toBe(true);
    expect(editor.query.getText()).toContain('world');
    expect(api.section.create({ title: 'Last' }).success).toBe(true);
    const [first, last] = editor.query.getOutline();
    expect(api.section.move(last.id, first.id).success).toBe(true);
    expect(editor.query.getOutline()[0].title).toBe('Last');
    expect(api.section.remove(first.id).success).toBe(true);
    expect(editor.query.getText()).not.toContain('world');
  });
  it('groups and ungroups without losing block identity', () => {
    const editor = new ProgrammaticEditor({ features: [toggleFeature] });
    const [block] = editor.query.getBlocksByType('block:paragraph');
    expect(editor.semantic.block.wrap(block.id).success).toBe(true);
    const [toggle] = editor.query.getBlocksByType('block:toggle');
    expect(toggle.children).toEqual([block.id]);
    expect(editor.semantic.block.unwrap(toggle.id).success).toBe(true);
    expect(editor.query.getBlock(block.id)?.parentId).toBe(block.parentId);
  });
  it('sends committed events only after success', () => {
    const { editor, op } = setup();
    const order: string[] = [];
    for (const type of [
      'transaction:committed',
      'document:changed',
      'revision:changed',
      'block:updated',
      'transaction:rolledBack',
      'command:failed',
      'command:executed',
    ] as const)
      editor.events.on(type, (e) => order.push(e.type));
    editor.commands.batch([op, { command: 'missing' }]);
    expect(order).toEqual(['transaction:rolledBack', 'command:failed']);
    order.length = 0;
    editor.commands.batch([op]);
    expect(order).toEqual([
      'transaction:committed',
      'block:updated',
      'document:changed',
      'revision:changed',
      'command:executed',
    ]);
  });
});

describe('integration boundaries', () => {
  it('skips features with unsafe hooks and protects live state', () => {
    const hook = vi.fn();
    const editor = new ProgrammaticEditor({
      features: [{ name: 'effects', afterCommand: [hook] }],
    });
    const [block] = editor.query.getBlocksByType('block:paragraph');
    const preview = editor.preview.execute([
      { command: 'replaceText', payload: { blockId: block.id, text: 'x', from: 0, to: 0 } },
    ]);
    expect(preview.diagnostics[0].code).toBe('PREVIEW_UNSUPPORTED');
    expect(hook).not.toHaveBeenCalled();
  });
  it('publishes local repairs once without echoing the incoming block', () => {
    const { editor, parentId, blockId } = setup();
    const parent = editor.query.getBlock(parentId)!;
    const block = editor.query.getBlock(blockId)!;
    const repair = { ...block, content: [{ insert: 'fixed' }] };
    const outgoing = vi.fn();
    const changed = vi.fn();
    onPatch(editor, outgoing);
    editor.store.subscribeChanges(changed);
    const normalize = vi.spyOn(editor.engine.normalizer, 'normalizeBlocks');
    normalize.mockImplementationOnce((_, transaction) => {
      transaction.apply(new SetBlockChange(repair));
    });
    try {
      applyPatch(editor, { blocks: { [parentId]: parent } });
    } finally {
      normalize.mockRestore();
    }
    expect(changed).toHaveBeenCalledTimes(1);
    expect(outgoing).toHaveBeenCalledTimes(1);
    expect(outgoing.mock.calls[0][0].blocks).toEqual({ [blockId]: repair });
    expect(editor.canUndo).toBe(false);
  });

  it('reports the remote context without sending the patch back', () => {
    const { editor, blockId } = setup();
    const block = editor.query.getBlock(blockId)!;
    const notify = vi.fn(),
      echo = vi.fn();
    onPatch(editor, echo);
    editor.events.on('document:changed', notify);
    const patch = { blocks: { [blockId]: { ...block, content: [{ insert: 'remote' }] } } };
    const result = editor.patch.apply(patch, { correlationId: 'c' });
    expect(result.success).toBe(true);
    expect(notify.mock.calls[0][0].context).toMatchObject({ source: 'remote', correlationId: 'c' });
    expect(echo).not.toHaveBeenCalled();
  });
  it('classifies preview edits and rejects mismatched constraints', () => {
    const { editor, op, parentId } = setup();
    expect(editor.preview.execute([op]).changes.map((c) => c.type)).toEqual(['TextChanged']);
    const invalid = editor.diagnostics.validateCommand({
      command: 'insertBlock',
      payload: { parentId, flavour: 'block:heading', props: { level: 9 } },
    });
    expect(invalid[0].code).toBe('INVALID_BLOCK_PROPS');
    const result = editor.preview.execute([
      { command: 'insertBlock', payload: { parentId, flavour: 'block:paragraph' } },
    ]);
    expect(result.createdBlocks.length).toBe(1);
    expect(result.changes.some((c) => c.type === 'ChildrenChanged')).toBe(true);
    expect(editor.preview.apply(result).success).toBe(true);
    editor.undo();
    expect(editor.query.getChildren(parentId)).toHaveLength(1);
  });
});

describe('feature dependencies', () => {
  function feature(id: string, dependencies: { id: string; optional?: boolean }[] = []) {
    return {
      name: id,
      manifest: { id, title: id, version: '1.0.0', capabilities: [], dependencies },
      setup: vi.fn(),
    };
  }

  it('orders setup once and tolerates missing optional features', () => {
    const base = feature('base');
    const child = feature('child', [{ id: 'base' }, { id: 'optional', optional: true }]);
    new ProgrammaticEditor({ features: [child, base, base] });
    expect(base.setup).toHaveBeenCalledTimes(1);
    expect(base.setup).toHaveBeenCalledBefore(child.setup);
  });

  it('rejects missing and cyclic dependencies before setup', () => {
    const a = feature('a', [{ id: 'b' }]);
    const b = feature('b', [{ id: 'a' }]);
    expect(() => new ProgrammaticEditor({ features: [a] })).toThrow(/Missing feature/);
    expect(() => new ProgrammaticEditor({ features: [a, b] })).toThrow(/Circular feature/);
    expect(a.setup).not.toHaveBeenCalled();
    expect(b.setup).not.toHaveBeenCalled();
  });
});
