import {
  ALIGNMENTS,
  Document,
  z,
  TABLE_BORDER_WIDTHS,
  TABLE_BORDER_STYLES,
  TABLE_COLUMN_TYPES,
} from '@inkbrick/document';
import { TABLE_BORDER_MODES, TABLE_TEXT_FORMATS } from '../table/tableFormat';
import { tableCommands } from '../table/tableCommands';
import { columnsCommands } from '../columns/columnsCommands';
import { builtinCommands, type AnyCommand } from '../commands';
import { MoveBlockToSideCommand } from '../columns/moveToSide';
import { ReplaceDocumentCommand } from '../commands/ReplaceDocumentCommand';
import { RestoreDocumentCommand } from '../commands/RestoreDocumentCommand';
import type { FragmentBlock } from '../clipboard/types';
import type { CommandMetadata } from './CommandRegistry';
import type { CommandName, CommandPayload } from './Intents';

function createCatalog() {
  const id = z.string().min(1);
  const offset = z.int().nonnegative();
  const props = z.record(z.string(), z.unknown());
  const attributes = z.record(z.string(), z.union([z.boolean(), z.string()]).optional());
  const content = z.array(z.object({ insert: z.string(), attributes: attributes.optional() }));
  const fragmentBlock: z.ZodType<FragmentBlock> = z.lazy(() =>
    z.object({
      flavour: id,
      props,
      content,
      children: z.array(fragmentBlock),
      complete: z.boolean().optional(),
    }),
  );
  const block = z.object({
    id,
    flavour: id,
    parentId: id.nullable(),
    children: z.array(id),
    content,
    props,
    version: z.int().optional(),
  });
  const target = { blockId: id };
  const point = z.object({ ...target, offset });
  const range = { from: point, to: point };
  const span = { ...target, from: offset, to: offset };
  const group = { ids: z.array(id) };
  const conversion = { flavour: id, props: props.optional() };
  const text = z.string();
  const format = id;
  const schemas = {
    insertText: z.object({ text, selection: z.object({ anchor: point }) }),
    deleteText: z.object(span),
    deleteBackward: point,
    deleteForward: z.object(target),
    restoreDocument: z.object({
      snapshot: z.object({
        version: z.int().optional(),
        rootId: id,
        blocks: z.record(id, block),
        schemaVersions: z.record(id, z.int()).optional(),
      }),
    }),
    replaceDocument: z.object({
      document: z
        .instanceof(Document)
        .meta({ type: 'object', description: 'Live Inkbrick Document instance (in-process only)' }),
    }),
    splitBlock: point,
    morphBlock: z.object({ ...target, ...conversion, clearFromOffset: offset.optional() }),
    replaceText: z.object({ ...span, text, plain: z.boolean().optional() }),
    toggleFormat: z.object({ ...span, format }),
    setBlockProps: z.object({ ...target, props, mergeKey: text.optional() }),
    insertBlock: z.object({
      ...conversion,
      afterId: id.optional(),
      parentId: id.optional(),
      content: content.optional(),
    }),
    convertBlock: z.object({ ...target, ...conversion, offset: offset.optional() }),
    pasteFragment: z.object({ at: point, fragment: z.object({ blocks: z.array(fragmentBlock) }) }),
    moveBlock: z.object({ ...target, targetId: id, position: z.enum(['before', 'after']) }),
    moveBlockToSide: z.object({ ...target, targetId: id, side: z.enum(['left', 'right']) }),
    duplicateBlock: z.object(target),
    deleteRange: z.object(range),
    toggleFormatRange: z.object({ ...range, format }),
    setInlineAttributes: z.object({ ...range, attributes }),
    insertFormula: z.object({ ...span, latex: text }),
    setLineHeight: z.object({ ...range, lineHeight: z.number().min(1).max(3).nullable() }),
    setAlign: z.object({ ...range, align: z.enum(ALIGNMENTS) }),
    indentBlock: z.object(target),
    outdentBlock: z.object(target),
    'insert-paragraph': z.object({ targetId: id }),
    'delete-block': z.object({ id }),
    'delete-blocks': z.object(group),
    duplicateBlocks: z.object(group),
    moveBlocks: z.object({ ...group, direction: z.literal([-1, 1]) }),
    convertBlocks: z.object({ ...group, ...conversion }),
    setBlockBackgrounds: z.object({ ...group, background: text.nullable() }),
    'toggle-heading': z.object({ id, level: z.literal([1, 2, 3, 4, 5, 6]).optional() }),
  } satisfies Partial<{ [K in CommandName]: z.ZodType<CommandPayload<K>> }>;

  // Category, description, follows caret, potentially destructive.
  const info: Record<keyof typeof schemas, [string, string, boolean?, boolean?]> = {
    insertText: ['text', 'Insert text at the supplied anchor', true],
    deleteText: ['text', 'Delete a span within one block', true, true],
    deleteBackward: ['text', 'Delete backwards at the caret', true, true],
    deleteForward: ['text', 'Join the next block at the end of this block', true, true],
    restoreDocument: ['document', 'Restore a validated snapshot', false, true],
    replaceDocument: ['document', 'Replace content from a live document', false, true],
    splitBlock: ['block', 'Split a block at the supplied offset', true],
    morphBlock: ['block', 'Change block type and remove a shortcut prefix', true, true],
    replaceText: ['text', 'Replace a span within one block', true, true],
    toggleFormat: ['format', 'Toggle a mark within one block'],
    setBlockProps: ['block', 'Update block properties'],
    insertBlock: ['block', 'Insert a block into a parent or after a sibling', true],
    convertBlock: ['block', 'Convert a block to another type', true, true],
    pasteFragment: ['text', 'Paste a tree of blocks at a caret', true],
    moveBlock: ['block', 'Move a block before or after a target', true],
    moveBlockToSide: ['columns', 'Place a block alongside another in columns', true],
    duplicateBlock: ['block', 'Copy a block and its descendants', true],
    deleteRange: ['text', 'Remove content between two positions', true, true],
    toggleFormatRange: ['format', 'Toggle a mark across a range'],
    setInlineAttributes: ['format', 'Set or clear inline attributes across a range'],
    insertFormula: ['text', 'Insert a LaTeX formula in place of a span', true, true],
    setLineHeight: ['format', 'Set paragraph line spacing'],
    setAlign: ['format', 'Align blocks in a range'],
    indentBlock: ['block', 'Increase indentation of a block'],
    outdentBlock: ['block', 'Decrease indentation of a block'],
    'insert-paragraph': ['block', 'Add a paragraph after a target'],
    'delete-block': ['block', 'Remove a block', false, true],
    'delete-blocks': ['block', 'Remove a group of blocks', true, true],
    duplicateBlocks: ['block', 'Copy a group of blocks'],
    moveBlocks: ['block', 'Move blocks one sibling position'],
    convertBlocks: ['block', 'Change the type of several blocks', false, true],
    setBlockBackgrounds: ['format', 'Set or clear backgrounds of several blocks'],
    'toggle-heading': ['block', 'Switch between heading and paragraph'],
  };
  const catalog = new Map<object, CommandMetadata>();
  for (const command of [
    ...builtinCommands,
    MoveBlockToSideCommand,
    ReplaceDocumentCommand,
    RestoreDocumentCommand,
  ]) {
    const key = command.type as keyof typeof schemas;
    const [category, description, mutatesSelection = false, destructive = false] = info[key];
    catalog.set(command, {
      version: 1,
      title: key
        .replace(/([A-Z])/g, ' $1')
        .replaceAll('-', ' ')
        .toLowerCase(),
      description,
      category,
      input: schemas[key],
      capabilities: {
        mutatesDocument: true,
        mutatesSelection,
        requiresSelection: key === 'insertText',
        requiresDOM: false,
        supportsHeadless: true,
        supportsPreview: key !== 'replaceDocument',
        supportsBatch: true,
        destructive,
        reversible: true,
      },
    });
  }
  const index = { index: offset };
  const move = { from: offset, to: offset };
  const cells = { range: z.object({ top: offset, left: offset, bottom: offset, right: offset }) };
  const extra: Record<string, [z.ZodRawShape, string, boolean?, boolean?]> = {
    addColumn: [index, 'Insert a column in a layout', true],
    removeColumn: [index, 'Remove a layout column', true, true],
    unwrapColumns: [{}, 'Move column contents back into the parent', true],
    setColumnRatios: [{ ratios: z.array(z.number()) }, 'Adjust relative column widths'],
    insertTableRow: [index, 'Insert a table row', true],
    deleteTableRow: [index, 'Remove a table row', true, true],
    moveTableRow: [move, 'Reorder table rows'],
    insertTableColumn: [index, 'Insert a table column', true],
    deleteTableColumn: [index, 'Remove a table column', true, true],
    moveTableColumn: [move, 'Reorder table columns'],
    setTableColumnWidth: [
      { ...index, width: z.number().nullable() },
      'Set or reset a column width',
    ],
    setTableColumnType: [
      { ...index, type: z.enum(TABLE_COLUMN_TYPES) },
      'Change the data type of a column',
    ],
    sortTableRows: [
      {
        column: offset,
        direction: z.enum(['asc', 'desc']),
        decimal: z.enum([',', '.']).optional(),
      },
      'Sort rows by a column',
    ],
    mergeTableCells: [cells, 'Merge a rectangle of cells', true, true],
    splitTableCell: [{ row: offset, column: offset }, 'Split a merged cell'],
    formatTableCells: [
      { ...cells, format: z.enum(TABLE_TEXT_FORMATS) },
      'Toggle a text mark in cells',
    ],
    setTableCellsColor: [
      {
        ...cells,
        attributes: z.object({ color: text.optional(), backgroundColor: text.optional() }),
      },
      'Change cell text colors',
    ],
    clearTableCellsFormat: [cells, 'Clear text formatting in cells', false, true],
    clearTableCellsText: [cells, 'Clear cell contents', false, true],
    alignTableCells: [{ ...cells, align: z.enum(ALIGNMENTS) }, 'Align cell contents'],
    setTableCellsBackground: [
      { ...cells, background: text.nullable() },
      'Set or clear cell backgrounds',
    ],
    resetTableColumnWidths: [{}, 'Reset widths of all table columns'],
    setTableCellsBorders: [
      {
        ...cells,
        mode: z.enum([...TABLE_BORDER_MODES, 'keep']),
        width: z.literal(TABLE_BORDER_WIDTHS).optional(),
        color: text.nullable().optional(),
        style: z.enum(TABLE_BORDER_STYLES).optional(),
      },
      'Update cell borders',
    ],
  };
  for (const [category, commands] of [
    ['table', tableCommands],
    ['columns', columnsCommands],
  ] as const) {
    for (const command of commands) {
      const [shape, description, mutatesSelection = false, destructive = false] =
        extra[command.type];
      catalog.set(command, {
        version: 1,
        title: command.type.replace(/([A-Z])/g, ' $1').toLowerCase(),
        description,
        category,
        input: z.object({ ...target, ...shape }),
        capabilities: {
          mutatesDocument: true,
          mutatesSelection,
          requiresSelection: false,
          requiresDOM: false,
          supportsHeadless: true,
          supportsPreview: true,
          supportsBatch: true,
          destructive,
          reversible: true,
        },
      });
    }
  }
  return catalog;
}

let catalog: ReturnType<typeof createCatalog> | undefined;
export function builtinMetadata(command: AnyCommand) {
  return (catalog ??= createCatalog()).get(command.blockCommand ?? command);
}
