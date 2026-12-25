import { fromMarkdown } from '@inkbrick/document/markdown';
import type { ProgrammaticEditor } from './ProgrammaticEditor';
import type { BatchOperation, TextRange } from './operations';
import type { Fragment, FragmentBlock } from '../clipboard/types';
import type { InsertBlockPayload } from '../dispatcher/Intents';
import { findMatches } from '../find';

const fail = (message: string) => ({
  success: false as const,
  errors: [{ severity: 'error' as const, code: 'INVALID_RANGE', message }],
});
export function semantic(editor: ProgrammaticEditor) {
  const { commands, query, document } = editor;
  const defaultParent = () => document.getChildren(document.rootId)[0].id;
  const batch = (ops: BatchOperation[]) =>
    commands.batch(ops, { maxOperations: Math.max(100, ops.length) });
  const remove = (ids: string[]) => ids.map((id) => ({ command: 'delete-block', payload: { id } }));
  function group(ids: string[], flavour = 'block:toggle') {
    const first = document.getBlock(ids[0]);
    const parent = first?.parentId && document.getBlock(first.parentId);
    if (
      !parent ||
      !ids.length ||
      ids.some((id, i) => parent.children[parent.children.indexOf(ids[0]) + i] !== id)
    )
      return fail('Expected consecutive siblings');
    return batch([
      {
        command: 'insertBlock',
        ref: 'wrapper',
        payload: { flavour, ...commands.position({ type: 'before', blockId: ids[0] }) },
      },
      {
        command: 'insertBlock',
        ref: 'anchor',
        payload: { flavour: 'block:paragraph', parentId: { $ref: 'wrapper.blockId' } },
      },
      ...ids.map((blockId) => ({
        command: 'moveBlock',
        payload: { blockId, targetId: { $ref: 'anchor.blockId' }, position: 'before' },
      })),
      { command: 'delete-block', payload: { id: { $ref: 'anchor.blockId' } } },
    ]);
  }
  function unwrap(id: string) {
    const wrapper = document.getBlock(id);
    if (!wrapper?.children.length) return fail('Expected a non-empty container');
    return batch([
      ...wrapper.children.map((blockId) => ({
        command: 'moveBlock',
        payload: { blockId, targetId: id, position: 'before' },
      })),
      ...(wrapper.content.length
        ? [{ command: 'convertBlock', payload: { blockId: id, flavour: 'block:paragraph' } }]
        : remove([id])),
    ]);
  }
  function sectionIds(id: string) {
    const parent = document.getBlock(id)?.parentId;
    return (
      query.getSection(id)?.blockIds.filter((key) => document.getBlock(key)?.parentId === parent) ??
      []
    );
  }
  function insertFragment(fragment: Fragment, parentId = defaultParent(), afterId?: string) {
    return batch([
      {
        command: 'insertBlock',
        ref: 'anchor',
        payload: { flavour: 'block:paragraph', ...(afterId ? { afterId } : { parentId }) },
      },
      { command: 'pasteFragment', payload: { at: { $ref: 'anchor' }, fragment } },
    ]);
  }
  function insertMarkdown(markdown: string, parentId = defaultParent(), afterId?: string) {
    const source = fromMarkdown(markdown, { schema: editor.schema });
    function convert(id: string): FragmentBlock {
      const { flavour, props, content, children } = source.getBlock(id)!;
      return { flavour, props, content, children: children.map(convert), complete: true };
    }
    return insertFragment(
      { blocks: source.getChildren(source.rootId).flatMap((note) => note.children.map(convert)) },
      parentId,
      afterId,
    );
  }
  return {
    section: {
      create: ({
        title,
        level = 1,
        parentId = defaultParent(),
        afterId,
      }: {
        title: string;
        level?: number;
        parentId?: string;
        afterId?: string;
      }) =>
        commands.execute('insertBlock', {
          flavour: 'block:heading',
          props: { level },
          content: [{ insert: title }],
          ...(afterId ? { afterId } : commands.position({ type: 'lastChild', parentId })),
        }),
      extract: (id: string) => query.getSectionBlocks(id),
      move(id: string, targetId: string, position: 'before' | 'after' = 'before') {
        const ids = sectionIds(id);
        if (position === 'after') targetId = sectionIds(targetId).at(-1) ?? targetId;
        if (!ids.length || ids.includes(targetId)) return fail('Invalid section target');
        return batch(
          (position === 'after' ? ids.reverse() : ids).map((blockId) => ({
            command: 'moveBlock',
            payload: { blockId, targetId, position },
          })),
        );
      },
      remove(id: string) {
        const ids = sectionIds(id);
        return ids.length ? batch(remove(ids)) : fail('Section not found');
      },
      replace(id: string, fragment: Fragment) {
        const ids = sectionIds(id);
        if (!ids.length || !fragment.blocks.length)
          return fail('Expected a section and replacement content');
        return batch([
          {
            command: 'insertBlock',
            ref: 'anchor',
            payload: { flavour: 'block:paragraph', afterId: id },
          },
          { command: 'pasteFragment', payload: { at: { $ref: 'anchor' }, fragment } },
          ...remove(ids),
        ]);
      },
    },
    document: {
      append: (block: InsertBlockPayload, parentId = defaultParent()) =>
        commands.execute('insertBlock', {
          ...block,
          ...commands.position({ type: 'lastChild', parentId }),
        }),
      prepend: (block: InsertBlockPayload, parentId = defaultParent()) =>
        commands.execute('insertBlock', { ...block, parentId, afterId: undefined }),
      insertFragment,
      insertMarkdown,
      normalizeHeadings() {
        let level = 0;
        const ops: BatchOperation[] = [];
        for (const heading of query.getOutline()) {
          level = Math.min(level + 1, heading.level);
          if (level !== heading.level)
            ops.push({
              command: 'setBlockProps',
              payload: { blockId: heading.id, props: { level } },
            });
        }
        return batch(ops);
      },
    },
    block: {
      duplicate: (blockId: string) => commands.execute('duplicateBlock', { blockId }),
      group,
      ungroup: unwrap,
      wrap: (id: string, flavour?: string) => group([id], flavour),
      unwrap,
    },
    content: {
      extract: ({ start, end }: TextRange) => editor.copyFragment(start, end),
      replaceAll: (search: string, replacement: string) =>
        batch(
          findMatches(editor, search, {}, Infinity)
            .reverse()
            .map((match) => ({ command: 'replaceText', payload: { ...match, text: replacement } })),
        ),
      replaceRange({ start, end }: TextRange, text: string) {
        if (start.blockId === end.blockId)
          return batch([
            {
              command: 'replaceText',
              payload: { blockId: start.blockId, from: start.offset, to: end.offset, text },
            },
          ]);
        return batch([
          { command: 'deleteRange', ref: 'caret', payload: { from: start, to: end } },
          { command: 'insertText', payload: { text, selection: { anchor: { $ref: 'caret' } } } },
        ]);
      },
    },
  };
}
