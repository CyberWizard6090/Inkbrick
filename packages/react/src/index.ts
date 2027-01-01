export * from './context/EditorProvider';
export { definePresentation } from './ui/presentation';
export type { EditorPresentation } from './ui/presentation';
export type { Spellchecker } from '@inkbrick/view';

export * from './hooks/useEditor';
export { useEditorView } from './hooks/useEditorView';
export * from './hooks/useDocument';
export * from './hooks/useBlock';
export * from './hooks/useChildren';
export * from './hooks/useHistory';
export * from './hooks/useReadOnly';
export * from './hooks/useBlockController';
export { defineBlock } from './blocks/defineBlock';
export {
  tableBlocks,
  tableKeymap,
  TableBlock,
  TableRowBlock,
  TableCellBlock,
  TableEditor,
} from './table';
export type { TableEditorProps } from './table';
export { columnsBlocks, ColumnsBlock, ColumnBlock } from './columns';
export { tocBlocks, TocBlock, TocPanel, useHeadings } from './toc';
export {
  WordCount,
  useWordCount,
  countCharacters,
  countWords,
  documentStats,
  selectionStats,
  statsOf,
} from './stats';
export type {
  StatsOptions,
  TextStats,
  WordCountOptions,
  WordCountProps,
  WordCountState,
} from './stats';
export { TagHighlights, collectTags, findTags, blockTags } from './tags';
export type { TagHighlightsProps, TagCount, TagMatch } from './tags';
export {
  findReplace,
  FindReplacePanel,
  FindController,
  findMatches,
  replaceMatches,
  searchPattern,
  useFind,
} from './find';
export type { FindMatch, FindOptions, FindState } from './find';
export { CommandPalette, commandPalette, useCommandPalette } from './palette';
export * from './markdown-source';
export {
  footnoteBlocks,
  FootnoteBlock,
  FootnoteIndex,
  getFootnoteIndex,
  insertFootnote,
  createFootnote,
  canInsertFootnote,
  goToFootnote,
  goToReference,
} from './footnote';
export type { CommandPaletteProps, PaletteCommand, PaletteContext, PaletteState } from './palette';
export { toggleBlocks, ToggleBlock } from './toggle';
export type { HeadingEntry, TocPanelProps } from './toc';
export type {
  AnyReactBlockDefinition,
  ReactBlockDefinition,
  CustomBlockViewProps,
} from './blocks/defineBlock';
export { htmlToFragment, embeddedFragment } from '@inkbrick/engine/html';
export type { ImageOptions } from './images/types';
export { uploadImage, normalizeImageUrl } from './images/upload';

export * from './blocks/BlockProps';
export * from './blocks/BlockChildren';
export * from './blocks/UnknownBlockView';
export * from './blocks/backgroundAttrs';
export * from './blocks/Editable';
export * from './blocks/PageBlock';
export * from './blocks/NoteBlock';
export * from './blocks/ParagraphBlock';
export * from './blocks/HeadingBlock';
export {
  folding,
  listFolding,
  FoldableListBlock,
  headingFolding,
  FoldableHeadingBlock,
  computeFolds,
  useFoldTracking,
} from './fold';
export * from './blocks/ListBlock';
export * from './blocks/QuoteBlock';
export * from './blocks/CodeBlock';
export * from './blocks/DividerBlock';
export * from './blocks/CalloutBlock';
export * from './blocks/ImageBlock';

export * from './renderer/BlockRenderer';
export * from './renderer/DocumentView';
export { fullRenderer } from './renderer/DocumentRenderer';
export type { DocumentRenderer, ChildListProps } from './renderer/DocumentRenderer';
export { virtualRenderer } from './renderer/virtual/virtualRenderer';
export type { VirtualRendererOptions } from './renderer/virtual/virtualRenderer';
export { estimateBlockHeight } from './renderer/virtual/estimate';
export type { BlockHeightEstimate } from './renderer/virtual/estimate';

export { EditorView } from '@inkbrick/view';

export type {
  BlockViewProps,
  BlockComponent,
  BlockComponentRegistry,
  EditorSlots,
  EditorErrorInfo,
  EditorUIConfig,
  UnknownBlockViewProps,
} from './ui/types';
export { useEditorUI } from './ui/EditorUIContext';
export { preloadEditorUI } from './ui/lazy';
export { defaultBlockComponents } from './registry/defaultBlockComponents';

export { highlightCode, normalizeLanguage, HIGHLIGHT_LIMIT } from '@inkbrick/dom/code-highlight';
export type {
  CodeHighlighter,
  HighlightToken,
  HighlightTokenType,
} from '@inkbrick/dom/code-highlight';

export { temmlRenderer, mountFormula, ensureMathStyles } from '@inkbrick/view';
export type { FormulaRenderer, FormulaRenderOptions, FormulaState } from '@inkbrick/view';
export { FormulaView } from './math/FormulaView';

export { useT, useLocale } from './hooks/useT';
export {
  registerLocale,
  getLocales,
  resolveMessages,
  createTranslator,
  preloadLocale,
  isLocaleLoaded,
} from '@inkbrick/locales';
export type { TFunction, MessageParams } from '@inkbrick/locales';
export { en } from './i18n/en';
export type { MessageKey, Messages, PartialMessages } from './i18n/en';
export type { AppMessages } from '@inkbrick/locales';
// Русский словарь в бандл не попадает, пока им не пользуются: провайдер грузит его по требованию (`preloadLocale`).
export { ru } from '@inkbrick/locales/ru';

export { Icon, preloadIcons } from './icons/Icon';
export type { IconName, IconProps } from './icons/Icon';

export type { KeyBinding, KeymapContext } from './keymap/types';
export { defaultKeymap } from './keymap/defaultKeymap';
export { resolveKeymap, unbind } from './keymap/keymap';
export { matchesShortcut } from '@inkbrick/dom/keys';

export type { SlashMenuItem, SlashMenuProps } from './slash/types';
export { defaultSlashItems } from './slash/defaultSlashItems';
export { filterSlashItems } from '@inkbrick/view';
export { DefaultSlashMenu } from './slash/DefaultSlashMenu';
export type { ToolbarProps, InlineFormat } from './toolbar/types';
export { DefaultToolbar } from './toolbar/DefaultToolbar';
export type { ContextMenuProps, ContextMenuItem, FormattingMode } from './context-menu/types';
export { DefaultContextMenu } from './context-menu/DefaultContextMenu';
export type {
  BlockHandleProps,
  BlockMenuProps,
  BlockMenuAction,
  BlockMenuPanel,
  DropIndicatorProps,
  GripProps,
} from './block-handle/types';
export { DefaultBlockHandle } from './block-handle/DefaultBlockHandle';
export { DefaultDropIndicator } from './block-handle/DropIndicatorHost';
export { useBlockDrag, useBlockDragState } from './block-handle/useBlockDrag';
export type { BlockDragApi, BlockDropTarget, BlockRects } from './block-handle/blockDrag';
export type {
  DragState as BlockDragState,
  DropIndicatorRect,
  DropPosition,
  DropSide,
} from '@inkbrick/view';
export { DefaultBlockMenu } from './block-handle/DefaultBlockMenu';

export { useEditorTools, useBlockTools } from './palette/useEditorTools';

export { useTypography } from './toolbar/useTypography';

export { paletteColor } from './paletteColor';
export { ColorSwatches } from './ui/ColorSwatches';
export { CustomColorButton } from './ui/CustomColorSwatch';
export { Presence } from './ui/Presence';

export { tableDesignMenuItems } from './table/TableDesignPanels';
export { tableFormatActions } from './table/tableFormatActions';
