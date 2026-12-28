import type { Document } from '../document';
import type { BaseBlock, InlineNode } from '../model';
import type { SchemaRegistry } from '../schema';
import { parseMarkdown } from './fromMarkdown';
import { interrupts, splitRow } from './fromMarkdown/blocks';
import { escapeText, inlineToMarkdown, markdownParts } from './markdown';

// Пробелы по краям и строки вроде "---" должны оставаться частью того же блока.
function fileText({ content, flavour }: BaseBlock) {
  const text = inlineToMarkdown(content, (value) =>
    escapeText(value).replace(/&(?=#(?:32|9);)/g, '\\&'),
  );
  const lines = text.split('  \n');
  const hardBreak =
    flavour === 'block:paragraph' &&
    lines.every(
      (line, i) =>
        line.trim() && (!i || (!interrupts(line.trim()) && !/^(?:=+|-+)$/.test(line.trim()))),
    );
  return lines
    .map((line) =>
      line.replace(/^[ \t]+|(?<![ \t])[ \t]+$/g, (spaces) =>
        spaces.replace(/ /g, '&#32;').replace(/\t/g, '&#9;'),
      ),
    )
    .join(hardBreak ? '  \n' : '<br>');
}

interface Piece {
  index: number;
  before: string;
  raw: string;
  rendered: string;
  flavour: string;
  literal?: boolean;
  last?: { rendered: string; text: string };
}

function patchRow(raw: string, before: string, after: string) {
  const cells = splitRow(raw);
  const old = splitRow(before);
  const next = splitRow(after);
  if (cells.length !== old.length || old.length !== next.length) return after;
  const body = cells.join('|');
  const start = raw.indexOf(body);
  if (start < 0) return after;
  const edited = cells.map((cell, i) => {
    if (old[i] === next[i]) return cell;
    const padding = cell.length - cell.trimStart().length;
    return (
      cell.slice(0, padding) + next[i].trim() + cell.slice(Math.max(padding, cell.trimEnd().length))
    );
  });
  return raw.slice(0, start) + edited.join('|') + raw.slice(start + body.length);
}

function patchLines(piece: Piece, rendered: string, eol: string) {
  const before = piece.rendered.split('\n');
  const after = rendered.split('\n');
  const raw = piece.raw.split(/\r\n?|\n/);
  if (raw.length !== before.length) return;
  let tail = 0;
  while (
    tail < Math.min(before.length, after.length) &&
    before.at(-tail - 1) === after.at(-tail - 1)
  )
    tail++;
  return after
    .map((line, i) => {
      if (i >= after.length - tail) return raw[i + before.length - after.length];
      if (line === before[i]) return raw[i];
      if (piece.flavour === 'block:table' && before[i] !== undefined && i !== 1)
        return patchRow(raw[i], before[i], line);
      return line;
    })
    .join(eol);
}

interface Original {
  pieces: Map<string, Piece>;
  prefix: string;
  suffix: string;
  eol: string;
}

/** A Markdown document and the source ranges belonging to its current revision. */
export function createMarkdownFile(source: string, schema: SchemaRegistry) {
  const originals = new WeakMap<Document, Original>();

  // Only the active document and undo/redo entries retain their source ranges.
  function revision(current: Document, next: Document) {
    const before = originals.get(current);
    const after = originals.get(next);
    if (!before || !after) throw new Error('Unknown Markdown revision');
    return {
      apply() {
        originals.set(current, after);
      },
      revert() {
        originals.set(current, before);
      },
      getAffectedBlocks: () => [current.rootId],
    };
  }

  function parse(text: string) {
    const literal = new Set<string>();
    const ranges = new Map<string, [number, number]>();
    const document = parseMarkdown(text, { schema }, (id, start, end, raw) => {
      ranges.set(id, [start, end]);
      if (raw) literal.add(id);
    });
    const pieces = new Map<string, Piece>();
    const eol = text.match(/\r\n?|\n/)?.[0] ?? '\n';
    const starts = [text.startsWith('\uFEFF') ? 1 : 0];
    for (const match of text.matchAll(/\r\n?|\n/g)) starts.push(match.index + match[0].length);
    let cursor = starts[0];
    let prefix = text.slice(0, cursor);
    for (const { node, text: rendered } of markdownParts(document, { schema, file: fileText })
      .parts) {
      const id = node.block.id;
      const range = ranges.get(id);
      if (!range) continue;
      const [first, end] = range;
      const start = starts[first];
      const stop =
        starts[end] === undefined
          ? text.length
          : starts[end] - (text.slice(starts[end] - 2, starts[end]) === '\r\n' ? 2 : 1);
      const before = text.slice(cursor, start);
      if (!pieces.size) prefix += before;
      pieces.set(id, {
        index: pieces.size,
        before,
        raw: text.slice(start, stop),
        rendered,
        literal: literal.has(id),
        flavour: node.block.flavour,
      });
      cursor = stop;
    }
    originals.set(document, { pieces, prefix, suffix: text.slice(cursor), eol });
    return document;
  }

  // Retain original emphasis, indentation and unknown syntax around a local text edit.
  // Only accept a splice if the parser confirms it produces the intended Markdown.
  function splice(piece: Piece, rendered: string) {
    const old = piece.rendered;
    const raw = piece.raw;
    let left = 0;
    while (left < old.length && old[left] === rendered[left]) left++;
    let right = 0;
    while (
      right < Math.min(old.length, rendered.length) - left &&
      old[old.length - right - 1] === rendered[rendered.length - right - 1]
    )
      right++;
    const removed = old.slice(left, old.length - right);
    const inserted = rendered.slice(left, rendered.length - right);
    if (/[\r\n]/.test(removed + inserted)) return;
    // Underscore emphasis and canonical asterisks have matching offsets even
    // when the same word appears more than once. Reparse before accepting.
    const sameOffsets = raw.replace(/_/g, '*') === old;
    let start = sameOffsets ? left : raw.indexOf(removed);
    if (!sameOffsets && (!removed || start < 0 || raw.lastIndexOf(removed) !== start)) {
      const anchor = old.slice(0, left).match(/[\p{L}\p{N}]+[ \t]*$/u)?.[0];
      if (!anchor) return;
      const needle = anchor + removed;
      const match = raw.indexOf(needle);
      if (match < 0 || raw.lastIndexOf(needle) !== match) return;
      start = match + anchor.length;
    }
    const candidate = raw.slice(0, start) + inserted + raw.slice(start + removed.length);
    if (matches(candidate, rendered)) return candidate;
  }

  function matches(candidate: string, rendered: string) {
    try {
      const parsed = parseMarkdown(candidate, { schema }, () => {});
      const parts = markdownParts(parsed, { schema, file: fileText }).parts;
      return parts.length === 1 && parts[0].text === rendered;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return false;
    }
  }

  // Positions for textarea selections use LF even for files saved with CRLF.
  function read(document: Document, visit?: (id: string, text: string, start: number) => void) {
    const original = originals.get(document);
    if (!original) throw new Error('Unknown Markdown revision');
    const { pieces, prefix, suffix, eol } = original;
    let out = prefix;
    let position = visit ? prefix.replace(/\r\n/g, '\n').length : 0;
    let previous: Piece | undefined;
    let list = false;
    let previousFlavour: string | undefined;
    let first = true;
    for (const part of markdownParts(document, { schema, file: fileText }).parts) {
      const piece = pieces.get(part.node.block.id);
      if (!first) {
        const separator =
          previous &&
          piece &&
          previous.index + 1 === piece.index &&
          previousFlavour === previous.flavour &&
          piece.flavour === part.node.block.flavour
            ? piece.before
            : list && part.list
              ? eol
              : eol + eol;
        out += separator;
        if (visit) position += separator.replace(/\r\n/g, '\n').length;
      }
      let text = part.text.replace(/\n/g, eol);
      if (piece?.rendered === part.text) text = piece.raw;
      else if (
        piece?.literal &&
        part.node.block.flavour === 'block:paragraph' &&
        !part.node.children.length &&
        part.node.block.content.every((n) => !n.attributes || !Object.keys(n.attributes).length)
      ) {
        text = part.node.block.content
          .map((n) => n.insert)
          .join('')
          .replace(/\n/g, eol);
      } else if (piece?.last?.rendered === part.text) text = piece.last.text;
      else if (piece) {
        const patched = splice(piece, part.text);
        if (patched !== undefined) text = patched;
        else if (
          piece.flavour === part.node.block.flavour &&
          (part.list || piece.flavour === 'block:table')
        ) {
          const candidate = patchLines(piece, part.text, eol);
          if (candidate !== undefined && matches(candidate, part.text)) text = candidate;
        }
        if (part.list) {
          const marker = /^([ \t]*)([-+*]|\d+[.)])([ \t]+)/;
          const old = marker.exec(piece.raw);
          const next = marker.exec(text);
          if (old && next && /^\d/.test(old[2]) === /^\d/.test(next[2])) {
            text = old[0] + text.slice(next[0].length);
          }
        }
        piece.last = { rendered: part.text, text };
      }
      previousFlavour = part.node.block.flavour;
      if (visit) {
        const normalized = text.replace(/\r\n?/g, '\n');
        visit(part.node.block.id, normalized, position);
        position += normalized.length;
      }
      out += text;
      first = false;
      previous = piece;
      list = part.list;
    }
    return out + suffix;
  }

  function guard({
    type,
    payload,
    transaction,
  }: {
    type: string;
    payload: unknown;
    transaction: { getBlock(id: string): BaseBlock | undefined };
  }) {
    if (type === 'alignTableCells') {
      const { blockId, range, align } = payload as {
        blockId: string;
        range: { top: number; bottom: number };
        align: string;
      };
      const table = transaction.getBlock(blockId);
      return (
        !!table &&
        range.top === 0 &&
        range.bottom === table.children.length - 1 &&
        align !== 'justify'
      );
    }
    if (type === 'indentBlock') {
      const { blockId } = payload as { blockId: string };
      const block = transaction.getBlock(blockId);
      if (block?.flavour !== 'block:list' || !block.parentId) return false;
      const siblings = transaction.getBlock(block.parentId)?.children ?? [];
      const index = siblings.indexOf(blockId);
      return index > 0 && transaction.getBlock(siblings[index - 1])?.flavour === 'block:list';
    }
    if (type === 'replaceDocument') {
      const next = (payload as { document?: Document })?.document;
      return !!next && originals.has(next);
    }
    return allowsCommand(type, payload);
  }
  return {
    document: parse(source),
    schema,
    parse,
    read,
    resolve(options: { document?: Document; schema?: SchemaRegistry }): {
      document: Document;
      schema: SchemaRegistry;
    } {
      if (options.document || (options.schema && options.schema !== schema))
        throw new Error('Markdown supplies its own document and schema');
      return this;
    },
    allowsShortcut(id: string) {
      return !(id.startsWith('align.') || id === 'format.underline' || id === 'formula.inline');
    },
    guard,
    clean,
    revision,
    allowsBlock,
    allowsCommand,
  };
}

interface FragmentBlock {
  flavour: string;
  props: Record<string, unknown>;
  content: InlineNode[];
  children: FragmentBlock[];
  complete?: boolean;
}

const clean = (block: FragmentBlock): FragmentBlock => ({
  ...block,
  props: Object.fromEntries(
    Object.entries(block.props).filter(([key, value]) =>
      allowsCommand('setBlockProps', { props: { [key]: value } }),
    ),
  ),
  content: block.content.map((node) => {
    if (!node.attributes || node.attributes.formula || node.attributes.footnote) return node;
    const attributes = Object.fromEntries(
      Object.entries(node.attributes).filter(([format]) =>
        allowsCommand('toggleFormat', { format }),
      ),
    );
    return Object.keys(attributes).length ? { ...node, attributes } : { insert: node.insert };
  }),
  children: block.children.map(clean),
});

const blocks = new Set(
  [
    'paragraph',
    'heading',
    'quote',
    'list',
    'code',
    'image',
    'divider',
    'table',
    'table-row',
    'table-cell',
  ].map((name) => 'block:' + name),
);
const formats = new Set(['bold', 'italic', 'code', 'strike', 'link']);
const blocked = new Set([
  'moveBlockToSide',
  'insertFormula',
  'setBlockBackgrounds',
  'setAlign',
  'setLineHeight',
  'setTableCellsColor',
  'setTableCellsBackground',
  'setTableCellsBorders',
  'resetTableColumnWidths',
  'setTableColumnWidth',
  'setTableColumnType',
  'mergeTableCells',
  'splitTableCell',
  'restoreDocument',
]);
const unsupportedProps = new Set([
  'background',
  'color',
  'backgroundColor',
  'lineHeight',
  'box',
  'spaceBefore',
  'columnGap',
  'width',
  'height',
  'caption',
  'merges',
  'cropX',
  'cropY',
  'cropWidth',
  'cropHeight',
  'aspect',
  'showCaption',
  'tableStyle',
  'widths',
  'headerColumn',
  'freezeRow',
  'freezeColumn',
  'striped',
  'borders',
  'columnWidths',
  'columnTypes',
  'design',
  'pinned',
]);
function allowsBlock(flavour: string) {
  return blocks.has(flavour);
}

interface Input {
  flavour?: string;
  format?: string;
  attributes?: Record<string, unknown>;
  props?: Record<string, unknown>;
  content?: { attributes?: Record<string, unknown> }[];
  fragment?: { blocks: Input[] };
  children?: Input[];
}

function compatible(input: Input): boolean {
  const { flavour, format, attributes, props, content, children } = input;
  if (flavour && !allowsBlock(flavour)) return false;
  if (format && !formats.has(format)) return false;
  if (
    attributes &&
    Object.entries(attributes).some(([key, value]) => value != null && !formats.has(key))
  )
    return false;
  if (
    props &&
    Object.entries(props).some(
      ([key, value]) =>
        value != null &&
        (unsupportedProps.has(key) ||
          (key === 'align' && value !== 'left') ||
          (key === 'header' && !value)),
    )
  )
    return false;
  return (
    !content?.some((node) => !compatible(node)) && !children?.some((child) => !compatible(child))
  );
}

function allowsCommand(type: string, payload: unknown) {
  if (blocked.has(type)) return false;
  const input = (payload ?? {}) as Input;
  return compatible(input) && !input.fragment?.blocks.some((block) => !compatible(block));
}
