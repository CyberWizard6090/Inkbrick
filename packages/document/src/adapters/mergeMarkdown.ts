import { Document } from '../document';
import type { BaseBlock, BlockId, InlineNode } from '../model';
import type { SchemaRegistry } from '../schema';
import { createId } from '../utils/id';
import { fromMarkdown, type FromMarkdownOptions } from './fromMarkdown';
import { layoutMarkdown, markdownParts, toMarkdown, type MarkdownPart } from './markdown';

interface OldPart {
  readonly node: ExportNode;
  /** Строки части в старом тексте. */
  readonly start: number;
  readonly end: number;
}
import { buildExportTree, type ExportNode } from './tree';

export type MergeMarkdownOptions = Pick<FromMarkdownOptions, 'schema' | 'maxLength' | 'maxBlocks'>;

/**
 * Переносит в документ правки его текста Markdown (`toMarkdown(document, { schema })`), меняя только то, что правили.
 *
 * Markdown выражает не всё: цвета, фон, оглавление, колонки, свои блоки в нём теряются. Поэтому новый текст не
 * разбирается целиком: строки сравниваются со старым текстом, и блок, строки которого не трогали, остаётся как был —
 * со своим кодом, цветами и потомками. Заново разбираются только изменённые куски. Блок изменённого куска сохраняет код,
 * если на его месте остался блок того же типа, а то, что в его тексте не меняли (атрибуты, свойства), берётся из
 * старого блока, так что правка одного слова не стирает цвет абзаца.
 *
 * Возвращает новый документ (или тот же, если текст не менялся); исходный не меняется. Ограничения разбора — как у
 * `fromMarkdown`: слишком длинный текст или слишком много блоков отклоняются `RangeError`.
 */
export function mergeMarkdown(
  document: Document,
  markdown: string,
  options: MergeMarkdownOptions,
): Document {
  const { schema, maxLength = 1_000_000 } = options;

  if (markdown.length > maxLength)
    throw new RangeError(`Markdown is longer than ${maxLength} characters`);

  const parts = markdownParts(document, { schema });
  const layout = layoutMarkdown(parts);
  const oldLines = linesOf(layout.text);
  const newLines = linesOf(markdown);

  if (oldLines.length === newLines.length && oldLines.every((line, i) => line === newLines[i])) {
    return document;
  }

  const labels = new Map<string, string>();

  for (const [id, number] of parts.footnotes) labels.set(String(number), id);

  const match = matchLines(oldLines, newLines);
  const baseKept = layout.spans.map((span) => isKept(match, span.start, span.end));
  const broken = brokenBoundaries(layout.spans, baseKept, match, newLines.length);
  const parse = (lines: readonly string[], title: boolean) =>
    fromMarkdown(lines.join('\n'), {
      ...options,
      rootId: document.rootId,
      titleFromHeading: title,
    });
  const attempt = (level: number): Document => {
    const units = layout.spans.map((span, i) => ({
      ...span,
      kept: baseKept[i] && !nearBroken(broken, i, level),
    }));
    const merger = new Merger(document, schema, labels);
    // Куски между нетронутыми частями: старые части в них заменяются разбором новых строк на этом месте.
    let previous: (typeof units)[number] | undefined;
    let newStart = 0;

    for (let i = 0; i <= units.length; i++) {
      const unit = units[i];

      if (unit && !unit.kept) continue;

      const first = units.indexOf(previous!) + 1;
      const touched = units.slice(first, unit ? i : units.length);
      const newEnd = unit ? match[unit.start] : newLines.length;
      const lines = newLines.slice(newStart, newEnd);

      if (touched.length > 0 || lines.some((line) => line.trim() !== '')) {
        const withTitle = touched.some((span) => span.part === null);
        const parsed = parse(lines, withTitle);
        const old = touched.flatMap(({ part, start, end }) =>
          part ? [{ node: part.node, start, end }] : [],
        );

        // В документе без видимого текста (только пустые абзацы) его невидимые блоки заменяются тоже.
        if (!units.some((span) => span.part !== null)) {
          for (const part of parts.parts) old.push({ node: part.node, start: 0, end: 0 });
        }

        if (withTitle) merger.setTitle(parsed.getBlock(parsed.rootId)!.props.title);

        merger.replace(
          old,
          (part) => parse(oldLines.slice(part.start, part.end), false),
          withoutFallback(buildExportTree(parsed, { schema }).nodes),
          parsed,
          previous?.part ?? null,
          unit?.part ?? null,
        );
      }

      if (!unit) break;

      previous = unit;
      newStart = match[unit.end - 1] + 1;
    }

    return merger.build();
  };

  // Сверка с полным разбором: правка могла изменить смысл соседних нетронутых блоков (убрана закрывающая ограда кода,
  // пустая строка между абзацами, первая строка перед заголовком). Тогда «грязная» область расширяется на соседей,
  // а если и это не сходится — берётся полный разбор: он всегда соответствует тексту.
  let full: Document | undefined;
  const parseAll = () =>
    (full ??= fromMarkdown(markdown, {
      ...options,
      rootId: document.rootId,
      titleFromHeading: true,
    }));
  const expected = () => toMarkdown(parseAll(), { schema });

  for (let level = 0; level <= 2; level++) {
    const merged = attempt(level);

    if (toMarkdown(merged, { schema }) === expected()) return merged;
  }

  return parseAll();
}

/** Границы между частями (0 — перед первой, `spans.length` — после последней), на которых текст менялся. */
function brokenBoundaries(
  spans: ReadonlyArray<{ start: number; end: number }>,
  kept: readonly boolean[],
  match: Int32Array,
  newLength: number,
): boolean[] {
  const result: boolean[] = [];

  for (let i = 0; i <= spans.length; i++) {
    const before = i > 0 ? spans[i - 1] : null;
    const after = i < spans.length ? spans[i] : null;
    const expectedStart = before ? match[before.end - 1] + 1 : 0;

    result.push(
      (before !== null && !kept[i - 1]) ||
        (after !== null && !kept[i]) ||
        (after ? match[after.start] !== expectedStart : newLength !== expectedStart),
    );
  }

  return result;
}

/** Часть лежит не дальше `level` частей от изменённой границы. */
function nearBroken(broken: readonly boolean[], index: number, level: number): boolean {
  if (level === 0) return false;

  for (
    let b = Math.max(0, index + 1 - level);
    b <= Math.min(broken.length - 1, index + level);
    b++
  ) {
    if (broken[b]) return true;
  }

  return false;
}

/** `fromMarkdown` ставит в пустой документ пустой абзац; в куске без блоков он не нужен. */
const withoutFallback = (nodes: ExportNode[]) =>
  nodes.length === 1 &&
  nodes[0].block.flavour === 'block:paragraph' &&
  nodes[0].block.content.length === 0
    ? []
    : nodes;

const linesOf = (text: string) =>
  text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n+$/, '')
    .split('\n');

/** Часть не трогали: все её строки нашлись в новом тексте и идут там подряд. */
function isKept(match: Int32Array, start: number, end: number): boolean {
  for (let line = start; line < end; line++) {
    if (match[line] < 0) return false;
    if (line > start && match[line] !== match[line - 1] + 1) return false;
  }

  return end > start;
}

/**
 * Сопоставление строк старого текста строкам нового (`-1` — строки нет): общие начало и конец, затем строки, которые
 * встречаются в обоих кусках ровно по одному разу, в возрастающем порядке (patience diff), и так же — между ними.
 * Почти линейно, без квадратичной таблицы на больших текстах.
 */
export function matchLines(a: readonly string[], b: readonly string[]): Int32Array {
  const out = new Int32Array(a.length).fill(-1);
  const stack: Array<[number, number, number, number]> = [[0, a.length, 0, b.length]];

  while (stack.length > 0) {
    let [aLo, aHi, bLo, bHi] = stack.pop()!;

    while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) out[aLo++] = bLo++;
    while (aLo < aHi && bLo < bHi && a[aHi - 1] === b[bHi - 1]) out[--aHi] = --bHi;

    if (aLo === aHi || bLo === bHi) continue;

    const counts = new Map<string, { a: number; b: number; ia: number; ib: number }>();

    for (let i = aLo; i < aHi; i++) {
      const entry = counts.get(a[i]) ?? { a: 0, b: 0, ia: i, ib: -1 };

      entry.a++;
      counts.set(a[i], entry);
    }

    for (let j = bLo; j < bHi; j++) {
      const entry = counts.get(b[j]);

      if (!entry) continue;
      entry.b++;
      entry.ib = j;
    }

    const unique: Array<[number, number]> = [];

    for (const entry of counts.values()) {
      if (entry.a === 1 && entry.b === 1) unique.push([entry.ia, entry.ib]);
    }

    unique.sort((x, y) => x[0] - y[0]);

    const anchors = increasing(unique);

    if (anchors.length === 0) continue;

    let lastA = aLo;
    let lastB = bLo;

    for (const [ia, ib] of anchors) {
      stack.push([lastA, ia, lastB, ib]);
      out[ia] = ib;
      lastA = ia + 1;
      lastB = ib + 1;
    }

    stack.push([lastA, aHi, lastB, bHi]);
  }

  return out;
}

/** Самая длинная возрастающая по второму числу подпоследовательность пар (упорядоченных по первому). */
function increasing(pairs: ReadonlyArray<[number, number]>): Array<[number, number]> {
  const tails: number[] = [];
  const previous = new Int32Array(pairs.length);

  pairs.forEach(([, value], index) => {
    let lo = 0;
    let hi = tails.length;

    while (lo < hi) {
      const mid = (lo + hi) >> 1;

      if (pairs[tails[mid]][1] < value) lo = mid + 1;
      else hi = mid;
    }

    previous[index] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = index;
  });

  const out: Array<[number, number]> = [];

  for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index]) out.push(pairs[index]);

  return out.reverse();
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;

  if (Array.isArray(a)) {
    const other = b as unknown[];

    return a.length === other.length && a.every((value, index) => equal(value, other[index]));
  }

  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left).filter((key) => left[key] !== undefined);

  return (
    keys.length === Object.keys(right).filter((key) => right[key] !== undefined).length &&
    keys.every((key) => equal(left[key], right[key]))
  );
}

/** Блок можно обновить на месте: все его потомки в дереве экспорта — его прямые дети (нет контейнеров между ними). */
const direct = ({ block, children }: ExportNode) =>
  block.children.length === children.length &&
  children.every((child, index) => child.block.id === block.children[index]);

/**
 * Пары «старый блок → новый» в порядке новых: совпадающие по типу начало и конец, а в середине — по местам, если тип
 * тот же. Остальные новые блоки создаются заново, остальные старые удаляются.
 */
function pair<T extends { readonly node: ExportNode }>(
  old: readonly T[],
  next: readonly ExportNode[],
): Array<T | null> {
  const out: Array<T | null> = next.map(() => null);
  const same = (o: T, n: ExportNode) => o.node.block.flavour === n.block.flavour && direct(o.node);
  let head = 0;

  while (head < old.length && head < next.length && same(old[head], next[head])) {
    out[head] = old[head];
    head++;
  }

  let tail = 0;

  while (
    tail < old.length - head &&
    tail < next.length - head &&
    same(old[old.length - 1 - tail], next[next.length - 1 - tail])
  ) {
    out[next.length - 1 - tail] = old[old.length - 1 - tail];
    tail++;
  }

  if (old.length === next.length) {
    for (let i = head; i < next.length - tail; i++) if (same(old[i], next[i])) out[i] = old[i];
  }

  return out;
}

class Merger {
  private readonly blocks: Map<BlockId, BaseBlock>;

  constructor(
    private readonly document: Document,
    private readonly schema: SchemaRegistry,
    private readonly labels: ReadonlyMap<string, string>,
  ) {
    this.blocks = new Map(Object.entries(document.dump()));
  }

  setTitle(title: unknown): void {
    const root = this.blocks.get(this.document.rootId)!;

    this.blocks.set(root.id, { ...root, props: { ...root.props, title: title ?? '' } });
  }

  /**
   * Заменяет старые части `old` блоками `next` из разбора `source`. Новые блоки встают на место первой старой части, а
   * если старых нет — после части `after` или перед частью `before` (в того же родителя).
   */
  replace(
    old: readonly OldPart[],
    baseOf: (part: OldPart) => Document,
    next: readonly ExportNode[],
    source: Document,
    after: MarkdownPart | null,
    before: MarkdownPart | null,
  ): void {
    const anchor = old[0]?.node.block ?? after?.node.block ?? before?.node.block;
    const parentId = anchor ? this.blocks.get(anchor.id)!.parentId! : this.defaultParent();
    const removed = new Set(old.map((part) => part.node.block.id));
    let index = 0;

    if (anchor) {
      for (const id of this.blocks.get(parentId)!.children) {
        if (id === anchor.id) break;
        if (!removed.has(id)) index++;
      }

      if (old.length === 0 && anchor === after?.node.block) index++;
    }

    // Старые части уходят от своих родителей (они могут быть в разных колонках); оставшиеся в паре вернутся ниже.
    for (const part of old) {
      const { id } = part.node.block;
      const owner = this.blocks.get(this.blocks.get(id)!.parentId!)!;

      this.blocks.set(owner.id, { ...owner, children: owner.children.filter((c) => c !== id) });
    }

    const pairs = pair(old, next);
    const ids = next.map((node, i) => {
      const previous = pairs[i];

      if (!previous) return this.copy(source, node.block.id, parentId);

      const baseNodes = buildExportTree(baseOf(previous), { schema: this.schema }).nodes;
      const base =
        baseNodes.length === 1 && baseNodes[0].block.flavour === node.block.flavour
          ? baseNodes[0]
          : null;

      return this.merge(previous.node, base, node, source, parentId);
    });

    const paired = new Set(pairs.flatMap((part) => (part ? [part.node.block.id] : [])));

    for (const part of old) if (!paired.has(part.node.block.id)) this.remove(part.node.block.id);

    const target = this.blocks.get(parentId)!;
    const children = [...target.children];

    children.splice(index, 0, ...ids);
    this.blocks.set(parentId, { ...target, children });
  }

  build(): Document {
    const parentId = this.defaultParent();
    const parent = this.blocks.get(parentId)!;

    // Документ без блоков: как и `fromMarkdown`, оставляет один пустой абзац, чтобы было куда ставить курсор.
    if (parent.flavour === 'block:note' && parent.children.length === 0) {
      const id = `paragraph-${createId()}`;

      this.blocks.set(id, {
        id,
        flavour: 'block:paragraph',
        parentId,
        children: [],
        content: [],
        props: this.schema.createProps('block:paragraph'),
      });
      this.blocks.set(parentId, { ...parent, children: [id] });
    }

    const document = new Document(this.document.rootId);

    for (const block of this.blocks.values()) document._setBlock(block);

    return document;
  }

  /** Куда вставлять в пустом документе: в первую заметку страницы или в саму страницу. */
  private defaultParent(): BlockId {
    const root = this.blocks.get(this.document.rootId)!;
    const note = root.children.find((id) => this.blocks.get(id)?.flavour === 'block:note');

    return note ?? root.id;
  }

  /** Обновляет старый блок по новому, оставляя то, чего в новом тексте не меняли (сравнение с разбором старого). */
  private merge(
    old: ExportNode,
    base: ExportNode | null,
    next: ExportNode,
    source: Document,
    parentId: BlockId,
  ): BlockId {
    const previous = old.block;
    const props: Record<string, unknown> = { ...previous.props };

    for (const [key, value] of Object.entries(next.block.props)) {
      if (!base || !equal(value, base.block.props[key]))
        props[key] = this.relabel(key, value, next);
    }

    const content =
      base && equal(next.block.content, base.block.content)
        ? previous.content
        : this.relabelContent(next.block.content);

    const baseChildren =
      base && base.children.length === old.children.length ? base.children : null;
    const pairs = pair(
      old.children.map((node, index) => ({ node, base: baseChildren?.[index] ?? null })),
      next.children,
    );
    const children = next.children.map((child, index) => {
      const match = pairs[index];

      if (!match) return this.copy(source, child.block.id, previous.id);

      const childBase =
        match.base && match.base.block.flavour === child.block.flavour ? match.base : null;

      return this.merge(match.node, childBase, child, source, previous.id);
    });

    const kept = new Set(pairs.flatMap((match) => (match ? [match.node.block.id] : [])));

    for (const child of old.children) if (!kept.has(child.block.id)) this.remove(child.block.id);

    this.blocks.set(previous.id, {
      ...previous,
      parentId,
      content,
      props: props as BaseBlock['props'],
      children,
    });

    return previous.id;
  }

  /** Копирует блок разбора с потомками; сноски получают коды старых сносок с теми же номерами. */
  private copy(source: Document, id: BlockId, parentId: BlockId): BlockId {
    const block = source.getBlock(id)!;
    const props = { ...block.props };

    if (block.flavour === 'block:footnote' && typeof props.id === 'string') {
      props.id = this.labels.get(props.id) ?? props.id;
    }

    this.blocks.set(id, {
      ...block,
      parentId,
      props,
      content: this.relabelContent(block.content),
      children: block.children.map((child) => this.copy(source, child, id)),
    });

    return id;
  }

  private relabel(key: string, value: unknown, node: ExportNode): unknown {
    return node.block.flavour === 'block:footnote' && key === 'id' && typeof value === 'string'
      ? (this.labels.get(value) ?? value)
      : value;
  }

  private relabelContent(content: readonly InlineNode[]): InlineNode[] {
    return content.map((node) => {
      const footnote = node.attributes?.footnote;

      if (typeof footnote !== 'string' || !this.labels.has(footnote)) return node;

      return { ...node, attributes: { ...node.attributes, footnote: this.labels.get(footnote)! } };
    });
  }

  private remove(id: BlockId): void {
    const block = this.blocks.get(id);

    if (!block) return;

    this.blocks.delete(id);
    for (const child of block.children) this.remove(child);
  }
}
