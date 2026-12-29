import type { DocumentSnapshot } from '@inkbrick/document';
import type { Diagnostic } from './diagnostics';
import type { DocumentQuery } from './query';
import type { MeasurementPage } from './measure';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface PageAnchor extends Rect {
  blockId: string;
  page: number;
  wrap?: boolean;
}
export interface PageSettings {
  fontFamily: string;
  /** Self-contained WOFF2 faces used both during measurement and in the output. */
  fonts: readonly { family: string; data: string; weight?: number; italic?: boolean }[];
  width: number;
  height: number;
  margins: { top: number; left: number; right: number; bottom: number };
  columns: number;
  gap: number;
  lineHeight: number;
  fontSize: number;
  header: string;
  footer: string;
  breakBefore: readonly string[];
  anchors: readonly PageAnchor[];
}
export interface BlockGeometry extends Rect {
  lineBoxes?: (Rect & { text: string })[];
  /** Measured XHTML, present only for the outer boxes of a browser layout. */
  html?: string;
  containerId?: string;
  blockId: string;
  pageId: string;
  column: number;
  lines: string[];
  fontSize: number;
  heading: boolean;
  anchored: boolean;
}
export interface LayoutPage {
  id: string;
  number: number;
  header: string;
  footer: string;
  blocks: BlockGeometry[];
}
export interface PageLayout {
  metrics?: 'browser' | 'estimated' | 'custom';
  settings: PageSettings;
  pages: LayoutPage[];
  diagnostics: Diagnostic[];
}
export type TextMeasure = (text: string, fontSize: number) => number;
export type LayoutOptions = Partial<Omit<PageSettings, 'margins'>> & {
  margins?: Partial<PageSettings['margins']>;
};
const defaults: PageSettings = {
  fonts: [],
  fontFamily: 'Arial, sans-serif',
  width: 794,
  height: 1123,
  margins: { top: 64, left: 64, right: 64, bottom: 64 },
  columns: 1,
  gap: 20,
  lineHeight: 24,
  fontSize: 16,
  header: '',
  footer: '{page}',
  breakBefore: [],
  anchors: [],
};
const approximate: TextMeasure = (text, size) =>
  Array.from(text).reduce((n, c) => n + (c.codePointAt(0)! >= 0x2e80 ? 1 : 0.57) * size, 0);
function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function resolvePageSettings(options: LayoutOptions): PageSettings {
  const settings = structuredClone({
    ...defaults,
    ...options,
    margins: { ...defaults.margins, ...options.margins },
  });
  const { width, height, margins: m, columns, gap, lineHeight, fontSize } = settings;
  const columnWidth = (width - m.left - m.right - gap * (columns - 1)) / columns;
  const bottom = height - m.bottom;
  if (
    ![width, height, lineHeight, fontSize, columnWidth].every((n) => Number.isFinite(n) && n > 0) ||
    ![gap, ...Object.values(m)].every((n) => Number.isFinite(n) && n >= 0) ||
    !Number.isSafeInteger(columns) ||
    columns < 1 ||
    columns > 100 ||
    bottom - m.top < lineHeight ||
    m.top + lineHeight === m.top ||
    bottom - lineHeight === bottom ||
    fontSize > lineHeight
  )
    throw new RangeError('Invalid page settings');
  if (!/^[\p{L}\p{N} ,_-]+$/u.test(settings.fontFamily))
    throw new RangeError('Invalid font family');
  for (const font of settings.fonts) {
    if (
      !/^[\p{L}\p{N} _-]+$/u.test(font.family) ||
      !/^data:font\/woff2;base64,[A-Za-z0-9+/]+=*$/.test(font.data) ||
      (font.weight !== undefined &&
        (!Number.isInteger(font.weight) || font.weight < 1 || font.weight > 1000))
    )
      throw new RangeError('Invalid embedded font');
  }
  return settings;
}
export function paginate(
  snapshot: DocumentSnapshot,
  options: LayoutOptions = {},
  measure: TextMeasure = approximate,
): PageLayout {
  const settings = resolvePageSettings(options);
  const { width, height, margins: m, columns, gap, lineHeight, fontSize, anchors } = settings;
  const columnWidth = (width - m.left - m.right - gap * (columns - 1)) / columns;
  const bottom = height - m.bottom;
  const pages: LayoutPage[] = [];
  const diagnostics: Diagnostic[] = [];
  function pageAt(number: number) {
    while (pages.length < number) {
      const n = pages.length + 1;
      pages.push({
        id: 'page-' + n,
        number: n,
        header: settings.header.replaceAll('{page}', String(n)),
        footer: settings.footer.replaceAll('{page}', String(n)),
        blocks: [],
      });
    }
    return pages[number - 1];
  }
  function issue(code: string, blockId: string, message: string) {
    diagnostics.push({ code, blockId, message, severity: 'warning' });
  }
  const anchored = new Set<string>();
  const textOf = (id: string) => {
    const block = snapshot.blocks[id];
    return (
      block.content.map((node) => node.insert).join('') ||
      String(block.props.alt ?? block.props.latex ?? '')
    );
  };
  function take(chars: string[], start: number, space: number, size: number) {
    let used = 0,
      end = start,
      word = start;
    while (end < chars.length) {
      const c = chars[end];
      if (c === '\n') return end + 1;
      const advance = measure(c, size);
      if (!Number.isFinite(advance) || advance < 0) throw new RangeError('Invalid character width');
      if (used + advance > space) return word > start ? word : Math.max(start + 1, end);
      used += advance;
      end++;
      if (/\s/u.test(c)) word = end;
    }
    return end;
  }
  pageAt(1);
  for (const a of anchors) {
    if (
      !Number.isSafeInteger(a.page) ||
      a.page < 1 ||
      a.page > 10000 ||
      ![a.x, a.y, a.width, a.height].every(Number.isFinite) ||
      a.width <= 0 ||
      a.height <= 0
    )
      throw new RangeError('Invalid anchor geometry');
    if (!Object.hasOwn(snapshot.blocks, a.blockId) || anchored.has(a.blockId)) {
      issue('BROKEN_REFERENCE', a.blockId, 'Unknown or duplicate anchor');
      continue;
    }
    anchored.add(a.blockId);
    const page = pageAt(a.page);
    if (a.x < 0 || a.y < 0 || a.x + a.width > width || a.y + a.height > height)
      issue('OVERFLOW', a.blockId, 'Anchor exceeds page bounds');
    const chars = Array.from(textOf(a.blockId)),
      lines: string[] = [];
    for (let i = 0; i < chars.length;) {
      const end = take(chars, i, a.width, fontSize);
      lines.push(chars.slice(i, end).join('').replace(/\n$/, ''));
      i = end;
    }
    if (lines.length * lineHeight > a.height)
      issue('OVERFLOW', a.blockId, 'Text exceeds anchor height');
    const box = {
      ...a,
      pageId: page.id,
      column: -1,
      lines,
      fontSize,
      heading: false,
      anchored: true,
    };
    if (page.blocks.some((other) => intersects(other, box)))
      issue('COLLISION', a.blockId, 'Anchors overlap');
    page.blocks.push(box);
  }
  let number = 1,
    column = 0,
    y = m.top;
  function advance(forcePage = false) {
    if (forcePage || ++column === columns) {
      number++;
      column = 0;
    }
    y = m.top;
  }
  const breaks = new Set(settings.breakBefore);
  const seen = new Set<string>();
  function visit(id: string) {
    if (seen.has(id) || !Object.hasOwn(snapshot.blocks, id))
      throw new Error('Invalid document tree');
    seen.add(id);
    const block = snapshot.blocks[id];
    if (breaks.has(id) && (column || y > m.top)) advance(true);
    if (
      !anchored.has(id) &&
      id !== snapshot.rootId &&
      block.flavour !== 'block:note' &&
      (block.content.length || !block.children.length)
    ) {
      const heading = block.flavour === 'block:heading';
      const size = heading ? Math.min(lineHeight, fontSize * 1.25) : fontSize;
      const chars = Array.from(textOf(id));
      let i = 0;
      do {
        if (y + lineHeight > bottom) advance();
        const page = pageAt(number);
        const left = m.left + column * (columnWidth + gap);
        let x = left,
          right = x + columnWidth;
        const obstacles = page.blocks.filter(
          (box) =>
            box.anchored && intersects(box, { x, y, width: columnWidth, height: lineHeight }),
        );
        for (const box of obstacles) {
          if (anchors.find((a) => a.blockId === box.blockId)?.wrap === false) continue;
          if (box.x - x > right - box.x - box.width) right = Math.min(right, box.x);
          else x = Math.max(x, box.x + box.width);
        }
        if (x >= right) {
          const end = Math.min(...obstacles.map((box) => box.y + box.height));
          y += Math.max(1, Math.ceil((end - y) / lineHeight)) * lineHeight;
          continue;
        }
        const end = take(chars, i, right - x, size);
        const line = chars.slice(i, end).join('').replace(/\n$/, '');
        if (measure(line, size) > right - x + 0.001)
          issue('OVERFLOW', id, 'Text exceeds column width');
        const box: BlockGeometry = {
          blockId: id,
          pageId: page.id,
          x,
          y,
          width: right - x,
          height: lineHeight,
          column,
          lines: [line],
          fontSize: size,
          heading,
          anchored: false,
        };
        if (obstacles.some((other) => intersects(other, box)))
          issue('COLLISION', id, 'Text intersects an anchor');
        const prev = page.blocks.at(-1);
        if (
          prev &&
          prev.blockId === id &&
          prev.x === x &&
          prev.width === box.width &&
          prev.y + prev.height === y
        ) {
          prev.lines.push(line);
          prev.height += lineHeight;
        } else page.blocks.push(box);
        i = end;
        y += lineHeight;
      } while (
        i < chars.length ||
        (!chars.length && !pageAt(number).blocks.some((box) => box.blockId === id))
      );
    }
    for (const child of block.children) visit(child);
  }
  visit(snapshot.rootId);
  return {
    settings,
    pages,
    diagnostics,
    metrics: measure === approximate ? 'estimated' : 'custom',
  };
}

export class LayoutAPI {
  private options: LayoutOptions = {};
  private textMeasure?: TextMeasure;
  private generation = 0;
  private cache?: { revision: string; value: PageLayout };
  constructor(private readonly query: DocumentQuery) {}
  configure(options: LayoutOptions, measure?: TextMeasure) {
    const value = paginate(this.query.getDocument(), options, measure);
    this.options = structuredClone(options);
    this.textMeasure = measure;
    this.generation++;
    this.cache = { revision: this.query.getRevision(), value };
  }
  private read() {
    const revision = this.query.getRevision();
    if (this.cache?.revision !== revision)
      this.cache = {
        revision,
        value: paginate(this.query.getDocument(), this.options, this.textMeasure),
      };
    return this.cache.value;
  }
  snapshot() {
    return structuredClone(this.read());
  }
  async measure(page?: MeasurementPage, options?: LayoutOptions): Promise<PageLayout> {
    if (!page && typeof document === 'undefined')
      throw new Error('Exact layout requires a browser document or a measurement page');
    const revision = this.query.getRevision(),
      generation = this.generation;
    const [{ measureDocument }, { richInput }] = await Promise.all([
      import('./measure'),
      import('./rich'),
    ]);
    const input = await richInput(this.query, resolvePageSettings(options ?? this.options));
    const value = page ? await page.evaluate(measureDocument, input) : await measureDocument(input);
    if (revision !== this.query.getRevision() || generation !== this.generation)
      throw new Error('Document or page settings changed during measurement');
    if (!options) this.cache = { revision, value };
    return structuredClone(value);
  }
  getPages() {
    return structuredClone(this.read().pages);
  }
  getPage(id: string) {
    return structuredClone(this.read().pages.find((page) => page.id === id));
  }
  getBlockGeometry(id: string) {
    return structuredClone(
      this.read().pages.flatMap((page) => page.blocks.filter((box) => box.blockId === id)),
    );
  }
  getPageSettings() {
    return structuredClone(this.read().settings);
  }
  getAnchors() {
    return structuredClone(this.read().settings.anchors);
  }
  getOverflows() {
    return this.validate().filter((d) => d.code === 'OVERFLOW');
  }
  validate() {
    return structuredClone(this.read().diagnostics);
  }
}
