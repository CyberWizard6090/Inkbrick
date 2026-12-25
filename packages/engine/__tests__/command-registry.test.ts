import { describe, it, expect, vi } from 'vitest';
import { z } from '@inkbrick/document';
import {
  Editor,
  CommandRegistry,
  columnsFeature,
  tableFeature,
  ReplaceDocumentCommand,
  type Command,
} from '@inkbrick/engine';
import { RestoreDocumentCommand } from '@inkbrick/engine/versions';

describe('headless command registry', () => {
  it('serializes every installed command, including optional commands', () => {
    const editor = new Editor({ features: [columnsFeature, tableFeature] });
    const registry = new CommandRegistry(editor.dispatcher);
    editor.dispatcher.register(ReplaceDocumentCommand);
    registry.register(RestoreDocumentCommand);
    const all = registry.list();
    expect(all.map((item) => item.id)).toEqual([...editor.dispatcher.commands.keys()]);
    expect(JSON.parse(JSON.stringify(all))).toEqual(all);
    for (const { id, inputSchema } of all) {
      expect(inputSchema.type, id).toBe('object');
      expect(registry.validate(id, null).ok, id).toBe(false);
    }
    expect(
      registry
        .list({ category: 'columns', supportsHeadless: true, requiresDOM: false })
        .map((x) => x.id),
    ).toContain('moveBlockToSide');
    expect(registry.list({ supportsHeadless: false })).toEqual([]);
    expect(registry.validate('restoreDocument', { snapshot: editor.serialize() }).ok).toBe(true);
    expect(registry.validate('replaceDocument', { document: editor.document }).ok).toBe(true);
    expect(registry.validate('replaceDocument', { document: {} }).ok).toBe(false);
  });
  it('rejects invalid input without editing or notifying', () => {
    const editor = new Editor();
    const registry = new CommandRegistry(editor.dispatcher);
    const before = editor.serialize();
    const listener = vi.fn();
    editor.subscribeCommands(listener);
    const type: string = 'insertText';
    const payload = { text: 'x', selection: { anchor: { blockId: 'a' } } };
    expect(registry.validate(type, payload)).toMatchObject({
      ok: false,
      errors: [{ path: ['selection', 'anchor', 'offset'] }],
    });
    expect(editor.can(type, payload)).toBe(false);
    expect(editor.execute(type, payload)).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
    expect(editor.serialize()).toEqual(before);
    expect(registry.validate('toggle-heading', { id: 'a', level: 7 }).ok).toBe(false);
  });
  it('tracks plugin registration and removal and validates before canExecute', () => {
    const editor = new Editor();
    const registry = new CommandRegistry(editor.dispatcher);
    const canExecute = vi.fn(() => true);
    const execute = vi.fn(() => 1);
    const command: Command<{ count: number }, number> = {
      type: 'example',
      canExecute,
      execute,
      metadata: {
        title: 'Example',
        description: 'Count items',
        version: 1,
        category: 'test',
        input: z.object({ count: z.int() }),
        capabilities: { ...registry.describe('insertText')!.capabilities, mutatesDocument: false },
      },
    };
    registry.register(command);
    expect(registry.get('example')).toBe(command);
    expect(registry.describe('example')?.inputSchema.required).toEqual(['count']);
    editor.execute('example', { count: '1' });
    expect(canExecute).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(editor.execute('example', { count: 1 })).toBe(1);
    editor.dispatcher.unregister('example');
    expect(registry.has('example')).toBe(false);
    expect(registry.validate('example', {})).toMatchObject({
      ok: false,
      errors: [{ code: 'UNKNOWN_COMMAND' }],
    });
  });
  it('keeps unannotated legacy commands callable without inventing descriptors', () => {
    const registry = new CommandRegistry();
    registry.register({ type: 'insertText', canExecute: () => true, execute: () => 42 });
    expect(registry.list()).toEqual([]);
    expect(registry.has('insertText')).toBe(true);
    registry.unregister('insertText');
    expect(registry.has('insertText')).toBe(false);
  });
});
