import { toMarkdown, toPlainText, toHtml, toHtmlBlocks, type BaseBlock } from '@inkbrick/document';
import { findMatches, type FindOptions } from '../find';
import type { Editor } from '../editor/Editor';

export interface BlockQueryOptions {
  parentId?: string;
  flavours?: readonly string[];
  recursive?: boolean;
  limit?: number;
  cursor?: string;
  includeContent?: boolean;
  includeProps?: boolean;
  includeChildren?: boolean;
}
export interface QueryResult<T> {
  items: T[];
  nextCursor?: string;
  hasMore: boolean;
  revision: string;
}
export type BlockView = Omit<BaseBlock, 'content' | 'props' | 'children'> &
  Partial<Pick<BaseBlock, 'content' | 'props' | 'children'>>;
export interface BlockTree extends Omit<BaseBlock, 'children'> {
  children: BlockTree[];
}
export interface Section {
  id: string;
  title: string;
  level: number;
  parentId: string | null;
  blockIds: string[];
}
export interface SearchQuery extends FindOptions {
  text: string;
  blockTypes?: readonly string[];
  parentId?: string;
  limit?: number;
}
const text = (block: BaseBlock) => block.content.map((node) => node.insert).join('');
function limitOf(value: number) {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new RangeError('Expected a positive integer limit');
  return value;
}

let nextQueryId = 0;
export class DocumentQuery {
  private readonly queryId = ++nextQueryId;
  // Keep one sequential scan. Replaying a cursor or switching filters can always restart it.
  private page?: { cursor: string; rest: Generator<BaseBlock, void>; next: BaseBlock };

  clearPagination() {
    this.page = undefined;
  }

  constructor(private readonly editor: Editor) {}
  getRevision() {
    return String(this.editor.store.getVersion());
  }
  getBlock(id: string) {
    return structuredClone(this.editor.document.getBlock(id));
  }
  getBlocks(ids: readonly string[]): BaseBlock[] {
    return ids.flatMap((id) => this.getBlock(id) ?? []);
  }
  getChildren(id: string) {
    return structuredClone(this.editor.document.getChildren(id));
  }
  getParent(id: string) {
    const parent = this.editor.document.getBlock(id)?.parentId;
    return parent ? this.getBlock(parent) : undefined;
  }
  getAncestors(id: string) {
    const result: BaseBlock[] = [];
    for (let parent = this.getParent(id); parent; parent = this.getParent(parent.id))
      result.push(parent);
    return result;
  }
  getSiblings(id: string) {
    const parent = this.getParent(id);
    return parent ? this.getChildren(parent.id).filter((item) => item.id !== id) : [];
  }
  getPath(id: string) {
    return this.editor.document.hasBlock(id)
      ? [
          ...this.getAncestors(id)
            .reverse()
            .map((block) => block.id),
          id,
        ]
      : [];
  }
  private *walk(parent: string, recursive = true): Generator<BaseBlock, void> {
    const stack = this.editor.document.getChildren(parent).reverse();
    while (stack.length) {
      const block = stack.pop()!;
      yield block;
      if (recursive)
        for (let i = block.children.length - 1; i >= 0; i--) {
          const child = this.editor.document.getBlock(block.children[i]);
          if (child) stack.push(child);
        }
    }
  }
  getDescendants(id: string) {
    return structuredClone([...this.walk(id)]);
  }
  getBlocksByType(flavour: string) {
    return structuredClone(
      [...this.walk(this.editor.document.rootId)].filter((block) => block.flavour === flavour),
    );
  }
  listBlocks(options: BlockQueryOptions = {}): QueryResult<BlockView> {
    const { parentId = this.editor.document.rootId, recursive = true, flavours, cursor } = options;
    const limit = limitOf(options.limit ?? 100);
    const revision = this.getRevision();
    const prefix =
      JSON.stringify([
        this.queryId,
        this.editor.document.rootId,
        revision,
        parentId,
        recursive,
        flavours,
      ]) + ':';
    const start = cursor === undefined ? 0 : Number(cursor.slice(prefix.length));
    if (
      cursor !== undefined &&
      (!Number.isSafeInteger(start) || start < 0 || prefix + start !== cursor)
    )
      throw new Error('Invalid or stale block cursor');
    const items: BlockView[] = [];
    const cacheable = !this.editor.dispatcher.inBatch;
    const saved = cacheable && this.page?.cursor === cursor ? this.page : undefined;
    this.clearPagination();
    const rest = saved?.rest ?? this.walk(parentId, recursive);
    let skipped = saved ? start : 0;
    let pending = saved?.next;
    while (true) {
      const block = pending ?? rest.next().value;
      if (!block) break;
      pending = undefined;
      if (flavours && !flavours.includes(block.flavour)) continue;
      if (skipped++ < start) continue;
      if (items.length === limit) {
        const nextCursor = prefix + (start + limit);
        if (cacheable) this.page = { cursor: nextCursor, rest, next: block };
        return { items, revision, hasMore: true, nextCursor };
      }
      const view: BlockView = { ...block };
      if (options.includeContent === false) delete view.content;
      if (options.includeProps === false) delete view.props;
      if (options.includeChildren === false) delete view.children;
      items.push(structuredClone(view));
    }
    return { items, revision, hasMore: false };
  }
  getDocument() {
    // serializeDocument already returns a detached snapshot.
    return this.editor.serialize();
  }
  getText() {
    return toPlainText(this.editor.document, { schema: this.editor.schema });
  }
  getMarkdown() {
    return toMarkdown(this.editor.document, { schema: this.editor.schema });
  }
  getHtml() {
    return toHtml(this.editor.document, { schema: this.editor.schema });
  }
  getHtmlBlocks() {
    return toHtmlBlocks(this.editor.document);
  }
  getTree(id = this.editor.document.rootId): BlockTree | undefined {
    const block = this.getBlock(id);
    if (!block) return undefined;
    return { ...block, children: block.children.flatMap((child) => this.getTree(child) ?? []) };
  }
  getMetadata() {
    const root = this.editor.document.getBlock(this.editor.document.rootId)!;
    return structuredClone({ rootId: root.id, props: root.props, meta: root.meta });
  }
  getStatistics() {
    const value = this.getText();
    let blocks = 0;
    for (const _block of this.walk(this.editor.document.rootId)) blocks++;
    return { blocks, characters: value.length, words: value.match(/\S+/gu)?.length ?? 0 };
  }
  getSections() {
    const sections: Section[] = [];
    const stack: Section[] = [];
    for (const block of this.walk(this.editor.document.rootId)) {
      if (block.flavour === 'block:heading') {
        const level = Number(block.props.level ?? 1);
        while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
        const section: Section = {
          id: block.id,
          title: text(block),
          level,
          parentId: stack.at(-1)?.id ?? null,
          blockIds: [],
        };
        sections.push(section);
        stack.push(section);
      }
      for (const section of stack) section.blockIds.push(block.id);
    }
    return sections;
  }
  getOutline() {
    return this.getSections().map(({ id, title, level, parentId }) => ({
      id,
      title,
      level,
      parentId,
    }));
  }
  getSection(id: string) {
    return this.getSections().find((section) => section.id === id);
  }
  getSectionBlocks(id: string) {
    return this.getBlocks(this.getSection(id)?.blockIds ?? []);
  }
  getSectionText(id: string) {
    return this.getSectionBlocks(id).map(text).join('\n');
  }
  search({ text, blockTypes, parentId, limit = 100, ...options }: SearchQuery) {
    const allowed = parentId
      ? new Set(Array.from(this.walk(parentId), (block) => block.id))
      : undefined;
    return findMatches(
      this.editor,
      text,
      options,
      allowed || blockTypes ? Infinity : limitOf(limit),
    )
      .filter(({ blockId }) => {
        const block = this.editor.document.getBlock(blockId);
        return (
          block &&
          (!allowed || allowed.has(blockId)) &&
          (!blockTypes || blockTypes.includes(block.flavour))
        );
      })
      .slice(0, limitOf(limit));
  }
}
