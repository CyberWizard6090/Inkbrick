import { describe, expect, it, vi } from 'vitest';
import { createSchemaRegistry, deserializeDocument, ParagraphSchema } from '@inkbrick/document';
import { fromMarkdown } from '@inkbrick/document/markdown';
import { ProgrammaticEditor, columnsFeature, tableFeature } from '@inkbrick/engine';

function setup() {
  const editor = new ProgrammaticEditor({ features: [columnsFeature, tableFeature] });
  const parentId = editor.document.getChildren(editor.document.rootId)[0].id;
  const insert = {
    command: 'insertBlock',
    ref: 'heading',
    payload: { parentId, flavour: 'block:heading', content: [{ insert: 'Architecture' }] },
  };
  const update = {
    command: 'setBlockProps',
    payload: { blockId: { $ref: 'heading.blockId' }, props: { level: 2 } },
  };
  return { editor, parentId, insert, update };
}

describe('programmatic editor integration', () => {
  it('imports Markdown, edits a paragraph and restores a serialized document in Node', () => {
    expect(typeof window).toBe('undefined');
    const schema = createSchemaRegistry([{ ...ParagraphSchema, flavour: 'custom:paragraph' }]);
    const editor = new ProgrammaticEditor({
      schema,
      document: fromMarkdown('## Title\n\nOne\n\nTwo', { schema }),
    });
    expect(editor.describe().blocks.some((block) => block.flavour === 'custom:paragraph')).toBe(
      true,
    );
    const [first, second] = editor.query.getBlocksByType('block:paragraph');
    const selection = editor.selection.get();
    expect(
      editor.commands.execute('replaceText', { blockId: first.id, from: 0, to: 3, text: 'Changed' })
        .success,
    ).toBe(true);
    expect(editor.query.getBlock(second.id)).toEqual(second);
    expect(editor.selection.get()).toEqual(selection);
    const snapshot = editor.query.getDocument();
    const loaded = new ProgrammaticEditor({
      schema,
      document: deserializeDocument(snapshot, { schema }),
    });
    expect(loaded.serialize()).toEqual(snapshot);
    expect(loaded.query.getText()).toContain('Changed');
  });
  it('creates a table and edits its rows through the installed controller', () => {
    const { editor, parentId } = setup();
    expect(
      editor.commands.execute('insertBlock', { parentId, flavour: 'block:table' }).success,
    ).toBe(true);
    const [table] = editor.query.getBlocksByType('block:table');
    expect(editor.commands.execute('insertTableRow', { blockId: table.id, index: 0 }).success).toBe(
      true,
    );
    const rows = editor.query.getChildren(table.id);
    expect(rows).toHaveLength(table.children.length + 1);
    expect(rows.every((row) => row.flavour === 'block:table-row' && row.children.length > 0)).toBe(
      true,
    );
  });
  it('detects stale writes from both entry points before dispatch', () => {
    const { editor, insert } = setup();
    const expectedRevision = editor.revision.get();
    expect(editor.commands.batch([insert], { expectedRevision }).success).toBe(true);
    expect(editor.revision.matches(expectedRevision)).toBe(false);
    const before = editor.serialize();
    const failure = { success: false, errors: [{ code: 'REVISION_CONFLICT' }] };
    expect(editor.commands.batch([insert], { expectedRevision })).toMatchObject(failure);
    expect(
      editor.commands.execute(insert.command, insert.payload, { expectedRevision }),
    ).toMatchObject(failure);
    expect(editor.serialize()).toEqual(before);
  });
  it('runs referenced operations as one change and one undo', () => {
    const { editor, insert, update } = setup();
    const before = editor.serialize();
    const change = vi.fn();
    editor.store.subscribe(change);
    const result = editor.commands.batch([insert, update]);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toHaveLength(2);
    expect(result.createdBlocks).toHaveLength(1);
    const id = result.createdBlocks[0];
    expect(editor.query.getBlock(id)?.props.level).toBe(2);
    expect(change).toHaveBeenCalledTimes(1);
    editor.undo();
    expect(editor.serialize()).toEqual(before);
    expect(editor.canUndo).toBe(false);
    editor.redo();
    expect(editor.query.getBlock(id)?.props.level).toBe(2);
    expect(editor.commands.execute('delete-block', { id })).toMatchObject({
      success: true,
      removedBlocks: [id],
    });
  });
  it('reports net creations and deletions without enumerating the document', () => {
    const { editor, insert } = setup();
    const dump = vi.spyOn(editor.document, 'dump');
    const result = editor.commands.batch([
      insert,
      { command: 'delete-block', payload: { id: { $ref: 'heading.blockId' } } },
    ]);
    expect(result).toMatchObject({ success: true, createdBlocks: [], removedBlocks: [] });
    expect(dump).not.toHaveBeenCalled();
    dump.mockRestore();
  });

  it.each([
    { command: 'missing' },
    { command: 'insertText', payload: {} },
    { command: 'delete-block', payload: { id: 'missing' } },
    { command: 'delete-block', payload: { id: { $ref: 'heading.__proto__' } } },
    { command: 'delete-block', payload: { id: { $ref: 'notYet.id' } } },
    { command: 'delete-block', ref: 'heading', payload: { id: 'x' } },
  ])('rolls back a failed last step $command', (operation) => {
    const { editor, insert, update } = setup();
    const before = editor.serialize();
    const listener = vi.fn();
    editor.subscribeCommands(listener);
    const result = editor.commands.batch([insert, update, operation]);
    expect(result).toMatchObject({
      success: false,
      errors: expect.arrayContaining([expect.objectContaining({ step: 2 })]),
    });
    expect(editor.serialize()).toEqual(before);
    expect(editor.query.getRevision()).toBe('0');
    expect(editor.canUndo).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });
  it('enforces limits, nesting and editor guards', () => {
    const { editor, insert, update } = setup();
    expect(editor.commands.batch([insert, update], { maxOperations: 1 })).toMatchObject({
      success: false,
    });
    editor.batch(() => expect(editor.commands.batch([insert])).toMatchObject({ success: false }));
    editor.setReadOnly(true);
    expect(editor.commands.canExecute(insert.command, insert.payload)).toBe(false);
    expect(editor.commands.execute(insert.command, insert.payload)).toMatchObject({
      success: false,
    });
  });
  it('resumes sequential pages and still supports replaying an older cursor', () => {
    const { editor, insert, parentId } = setup();
    editor.commands.batch([insert]);
    editor.commands.batch([insert]);
    const expected = editor.document.getChildren(parentId).map((child) => child.id);
    const reads = vi.spyOn(editor.document, 'getChildren');
    const page = (cursor?: string) => editor.query.listBlocks({ parentId, cursor, limit: 1 });
    const first = page();
    const second = page(first.nextCursor);
    const third = page(second.nextCursor);
    expect([first, second, third].map((p) => p.items[0].id)).toEqual(expected);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(page(first.nextCursor)).toEqual(second);
    reads.mockRestore();
  });

  it('reads detached data, paginates, searches and invalidates cursors on edit', () => {
    const { editor, parentId, insert, update } = setup();
    const { query } = editor;
    editor.commands.batch([insert, update]);
    const before = editor.serialize();
    const [heading] = query.getOutline();
    expect(heading).toMatchObject({ level: 2, title: 'Architecture' });
    expect(query.getSectionText(heading.id)).toContain('Architecture');
    expect(query.getMarkdown()).toContain('## Architecture');
    expect(query.getHtml()).toContain('Architecture');
    expect(query.getText()).toContain('Architecture');
    expect(query.getPath(heading.id)).toEqual([editor.document.rootId, parentId, heading.id]);
    expect(
      query.search({ text: 'architecture', parentId, blockTypes: ['block:heading'] }),
    ).toMatchObject([{ blockId: heading.id }]);
    const page = query.listBlocks({ parentId, limit: 1, includeContent: false });
    expect(page.items[0]).not.toHaveProperty('content');
    expect(page.hasMore).toBe(true);
    expect(query.listBlocks({ parentId, cursor: page.nextCursor }).hasMore).toBe(false);
    query.getBlock(heading.id)!.props.level = 5;
    expect(editor.serialize()).toEqual(before);
    expect(query.getRevision()).toBe('1');
    editor.undo();
    expect(() => query.listBlocks({ parentId, cursor: page.nextCursor })).toThrow(/stale/);
  });
  it('exports a JSON manifest and inserts at an explicit position', () => {
    const { editor, parentId } = setup();
    const manifest = editor.describe();
    expect(JSON.parse(JSON.stringify(manifest))).toEqual(manifest);
    expect(manifest.commands.length).toBe(editor.dispatcher.commands.size);
    expect(manifest.queries).toContainEqual(expect.objectContaining({ id: 'getOutline' }));
    const result = editor.commands.execute('insertBlock', {
      flavour: 'block:heading',
      ...editor.commands.position({ type: 'lastChild', parentId }),
    });
    expect(result.success).toBe(true);
    expect(editor.query.getChildren(parentId).at(-1)?.flavour).toBe('block:heading');
  });
});
