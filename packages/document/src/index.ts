export { SNAPSHOT_VERSION } from './model';
export type {
  BaseBlock,
  BlockFlavour,
  BlockId,
  BlockMeta,
  BlockProps,
  DocumentSnapshot,
  InlineNode,
  TextAttributes,
} from './model';
export { Document } from './document';
export { toHtmlBlocks } from './adapters/html';
export { cloneDocument } from './document/Document';
export {
  builtinBlockSchemas,
  CALLOUT_TONES,
  calloutPropsSchema,
  CalloutSchema,
  codePropsSchema,
  CodeSchema,
  COLUMN,
  columnPropsSchema,
  COLUMNS,
  columnsBlockSchemas,
  ColumnSchema,
  columnsPropsSchema,
  ColumnsSchema,
  createSchemaRegistry,
  DEFAULT_COLUMNS,
  dividerPropsSchema,
  DividerSchema,
  FOOTNOTE,
  footnoteBlockSchemas,
  footnotePropsSchema,
  FootnoteSchema,
  formulaPropsSchema,
  FormulaSchema,
  headingPropsSchema,
  HeadingSchema,
  IMAGE_ASPECTS,
  imageAspectRatio,
  imagePropsSchema,
  ImageSchema,
  listPropsSchema,
  ListSchema,
  MAX_COLUMNS,
  notePropsSchema,
  NoteSchema,
  pagePropsSchema,
  PageSchema,
  paragraphPropsSchema,
  ParagraphSchema,
  quotePropsSchema,
  QuoteSchema,
  SchemaRegistry,
  TABLE,
  TABLE_BORDER_SIDES,
  TABLE_BORDER_STYLES,
  TABLE_BORDER_WIDTHS,
  TABLE_CELL,
  TABLE_COLUMN_TYPES,
  TABLE_DEFAULT_COLUMNS,
  TABLE_DEFAULT_ROWS,
  TABLE_ROW,
  TABLE_STYLES,
  tableBlockSchemas,
  tableCellPropsSchema,
  TableCellSchema,
  tableMergeSchema,
  tablePropsSchema,
  tableRowPropsSchema,
  TableRowSchema,
  TableSchema,
  tableTemplate,
  TOC,
  tocBlockSchemas,
  tocPropsSchema,
  TocSchema,
  TOGGLE,
  toggleBlockSchemas,
  togglePropsSchema,
  ToggleSchema,
} from './schema';
export type {
  BlockRole,
  BlockSchema,
  BlockTemplate,
  CalloutProps,
  CodeProps,
  ColumnsProps,
  EnterBehavior,
  FlavourConstraint,
  FootnoteProps,
  FormulaProps,
  HeadingProps,
  ImageAspect,
  ImageProps,
  InlineSchema,
  ListProps,
  RepairTree,
  TableBorderSide,
  TableBorderStyle,
  TableBorderWidth,
  TableColumnType,
  TableMerge,
  TableProps,
  TableStyle,
  TocProps,
  ToggleProps,
} from './schema';
export { createDocument } from './createDocument';
export {
  toPlainText,
  toMarkdown,
  toHtml,
  exportDocument,
  tableCellStyle,
  TABLE_CELL_COLORS,
} from './adapters';
export type { ExportOptions, ExportFormat } from './adapters';
export type { CreateDocumentOptions } from './createDocument';
export {
  CODE_EXCLUDED_ATTRIBUTES,
  normalizeInlineNodes,
  splitNodesAt,
  withoutCodeExcluded,
} from './utils/InlineNodeUtils';
export { createId } from './utils/id';
export {
  COLOR_NAMES,
  COLOR_HEX,
  BLOCK_BACKGROUNDS,
  isColorName,
  isBlockBackground,
  getBlockBackground,
  getBlockBackgroundColor,
  isHexColor,
  safeCssColor,
  exportColor,
} from './utils/colors';
export type { ColorName, BlockBackground } from './utils/colors';
export { ALIGNMENTS, isAlignment, isAlignable, getBlockAlign, alignProps } from './utils/align';
export type { Alignment } from './utils/align';
export { FORMULA_CHAR, MAX_FORMULA_LENGTH, isFormulaNode } from './utils/formula';
export { FOOTNOTE_ID, isFootnoteNode, footnoteNumbers } from './utils/footnote';
export { MAX_NESTING_DEPTH } from './utils/nesting';
export { normalizeMerges } from './utils/tableMerges';
export { serializeDelimited, parseDelimited, MAX_DELIMITED_CELLS } from './utils/delimited';
export { isSafeUrl, normalizeLinkUrl, isSafeImageUrl, MAX_DATA_IMAGE_LENGTH } from './utils/url';
export {
  serializeDocument,
  deserializeDocument,
  validateSnapshot,
  migrateSnapshot,
  DocumentValidationError,
} from './serialization/serialize';
export type { DeserializeOptions } from './serialization/serialize';
export { repairSnapshot } from './serialization/repair';
export type { RepairResult } from './serialization/repair';

/*
 * Единый экземпляр zod для авторов пользовательских блоков: не нужно добавлять свою зависимость
 * и следить за совпадением версий со схемами Inkbrick.
 */
// eslint-disable-next-line no-restricted-imports -- public re-export for custom schemas only
export { z } from 'zod';
export { withSchemaIntrospection } from './schema/introspection';
export type * from './schema/introspection';

export * from './utils/typography';

export { blockBoxStyle, blockBoxSchema, type BlockBox } from './utils/blockBox';
