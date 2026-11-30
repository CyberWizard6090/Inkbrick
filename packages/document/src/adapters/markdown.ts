import type { Document } from '../document';
import type { BaseBlock, InlineNode } from '../model';
import { isFootnoteNode } from '../utils/footnote';
import { isFormulaNode } from '../utils/formula';
import { isSafeImageUrl, isSafeUrl } from '../utils/url';
import {
  buildExportTree,
  collectHeadings,
  isToc,
  tocOutline,
  type OutlineItem,
  exportTable,
  footnoteLabel,
  groupSiblings,
  headingLevel,
  isOrdered,
  isTodo,
  lastFootnoteNumbers,
  plainOf,
  stringProp,
  type ExportNode,
  type ExportOptions,
} from './tree';

const escapeText = (text: string) => text.replace(/[\\`*_[\]<>~|]/g, '\\$&');

/** Адрес для `(...)` в Markdown: пробелы и скобки кодируются, чтобы не обрывать ссылку. */
const encodeDestination = (url: string) =>
  url.replace(
    /[\s()<>]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );

const escapeLineStart = (line: string) => line.replace(/^(\s*)([#+\->]|\d+[.)])/, '$1\\$2');

/** Оборачивает только «ядро» текста: пробелы по краям ломают разметку (`** жирный **` не работает). */
function wrap(text: string, open: string, close = open): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;

  return match[2] === '' ? text : `${match[1]}${open}${match[2]}${close}${match[3]}`;
}

function inlineToMarkdown(nodes: readonly InlineNode[]): string {
  return nodes
    .map((node) => {
      const { insert, attributes } = node;

      if (insert === '') return '';

      if (isFootnoteNode(node)) {
        return `[^${footnoteLabel(String(attributes!.footnote))}]`.repeat(insert.length);
      }

      if (isFormulaNode(node)) {
        const latex = String(attributes!.formula).trim();
        const wrapped = latex.includes('$') ? `\\(${latex}\\)` : `$${latex}$`;

        return latex === '' ? '' : wrapped.repeat(insert.length);
      }

      let out: string;

      if (attributes?.code) {
        // Код не экранируется; обратные кавычки внутри — более длинным ограничителем.
        // Крайние пробелы wrap выносит наружу, поэтому ограничитель и отступ считаются по «ядру» без них.
        const core = insert.trim();
        const longest = Math.max(0, ...(core.match(/`+/g) ?? []).map((run) => run.length));
        const fence = '`'.repeat(longest + 1);

        // Пробелы внутри ограничителей нужны, только если код сам начинается/кончается обратной кавычкой.
        const pad = /^`|`$/.test(core) ? ' ' : '';

        out = wrap(insert, `${fence}${pad}`, `${pad}${fence}`);
      } else {
        out = escapeText(insert).replace(/\n/g, '  \n');
      }

      if (!attributes) return out;

      if (attributes.bold) out = wrap(out, '**');
      if (attributes.italic) out = wrap(out, '*');
      if (attributes.strike) out = wrap(out, '~~');
      if (attributes.underline) out = wrap(out, '<u>', '</u>');

      if (typeof attributes.link === 'string' && isSafeUrl(attributes.link)) {
        out = wrap(out, '[', `](${encodeDestination(attributes.link)})`);
      }

      return out;
    })
    .join('');
}

/** Ячейка таблицы GFM: одна строка. Перевод строки — `<br>`, вертикальная черта экранируется (в том числе в коде). */
const tableCell = (cell: BaseBlock | undefined) =>
  inlineToMarkdown(cell?.content ?? [])
    .replace(/ {2}\n/g, '<br>')
    .replace(/\\?\|/g, (match) => (match.length === 2 ? match : '\\|'));

const ALIGN_MARK: Record<string, string> = { left: ':---', center: ':---:', right: '---:' };

/**
 * Таблица GFM. У GFM нет таблицы без заголовка: если `header` выключен, первой строкой идёт пустой заголовок,
 * чтобы не потерять ни одной строки данных. Выравнивание столбца — по ячейкам первой строки.
 */
function renderTable(node: ExportNode): string {
  const { header, rows } = exportTable(node);

  if (rows.length === 0) return '';

  const columns = rows[0].length;
  const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  const head = header ? rows[0].map(tableCell) : Array.from({ length: columns }, () => ' ');
  const body = header ? rows.slice(1) : rows;
  const marks = rows[0].map((cell) => {
    const align = cell?.props.align;

    return (typeof align === 'string' && ALIGN_MARK[align]) || '---';
  });

  return [line(head), line(marks), ...body.map((row) => line(row.map(tableCell)))].join('\n');
}

const TONE_LABEL: Record<string, string> = {
  info: 'NOTE',
  warning: 'WARNING',
  success: 'TIP',
  danger: 'CAUTION',
};

const prefixLines = (text: string, prefix: string) =>
  text
    .split('\n')
    .map((line) => (line === '' ? prefix.trimEnd() : `${prefix}${line}`))
    .join('\n');

const softBreaks = (text: string) => text.replace(/ {2}\n/g, '\n');

/**
 * Markdown (CommonMark + `~~зачёркнутое~~`, чекбоксы `- [ ]` и блоки-предупреждения `> [!NOTE]` как в GitHub).
 * Подчёркивание выводится тегом `<u>`, цвета отбрасываются, небезопасные ссылки и картинки — только текстом.
 * Таблица — таблица GFM (`| a | b |`).
 */
export function toMarkdown(document: Document, options: ExportOptions = {}): string {
  return layoutMarkdown(markdownParts(document, options)).text;
}

/** Часть вывода Markdown: блок верхнего уровня дерева экспорта (со всеми потомками) и его текст. */
export interface MarkdownPart {
  readonly node: ExportNode;
  readonly text: string;
  /** Пункт списка: соседние пункты разделяет перевод строки, а не пустая строка. */
  readonly list: boolean;
}

export interface MarkdownParts {
  /** Строка заголовка страницы (`# …`) или `undefined`, если его нет. */
  readonly title: string | undefined;
  readonly parts: readonly MarkdownPart[];
  /** Номера сносок вывода по их коду. */
  readonly footnotes: ReadonlyMap<string, number>;
}

/** Текст Markdown и строки, которые занимает каждая часть (`part: null` — заголовок страницы). */
export interface MarkdownLayout {
  readonly text: string;
  /** Полуинтервал строк `[start, end)`; пустая строка-разделитель после части входит в неё. */
  readonly spans: ReadonlyArray<{
    readonly part: MarkdownPart | null;
    readonly start: number;
    readonly end: number;
  }>;
}

/** Склеивает части в текст: блоки разделяет пустая строка, пункты одного списка — перевод строки. */
export function layoutMarkdown({ title, parts }: MarkdownParts): MarkdownLayout {
  const pieces: Array<{ part: MarkdownPart | null; text: string; list: boolean }> = [];

  if (title !== undefined) pieces.push({ part: null, text: title, list: false });
  for (const part of parts) if (part.text !== '') pieces.push({ part, ...part });

  const spans: Array<{ part: MarkdownPart | null; start: number; end: number }> = [];
  const texts: string[] = [];
  let line = 0;

  pieces.forEach((piece, index) => {
    const next = pieces[index + 1];
    const start = line;

    line += piece.text.split('\n').length;
    texts.push(piece.text);

    if (next) {
      const blank = !(piece.list && next.list);

      texts.push(blank ? '\n\n' : '\n');
      if (blank) line++;
    }

    spans.push({ part: piece.part, start, end: line });
  });

  const text = texts.join('');

  return { text: text === '' ? '' : `${text}\n`, spans };
}

/** Части Markdown документа по блокам верхнего уровня: из них `toMarkdown` склеивает текст. */
export function markdownParts(document: Document, options: ExportOptions = {}): MarkdownParts {
  const { nodes, title } = buildExportTree(document, options);
  const footnotes = lastFootnoteNumbers();

  const headings = collectHeadings(nodes);
  const renderOutline = (items: readonly OutlineItem[], depth: number): string[] =>
    items.flatMap(({ block, children }) => [
      `${'  '.repeat(depth)}- ${inlineToMarkdown(block.content).replace(/\s*\n\s*/g, ' ')}`,
      ...renderOutline(children, depth + 1),
    ]);

  const renderBlock = (block: BaseBlock): string => {
    if (isToc(block)) return renderOutline(tocOutline(headings, block), 0).join('\n');

    const text = inlineToMarkdown(block.content);

    switch (block.flavour) {
      case 'block:heading':
        return `${'#'.repeat(headingLevel(block))} ${text.replace(/\s*\n\s*/g, ' ')}`;
      case 'block:quote':
        return prefixLines(softBreaks(text), '> ');
      case 'block:callout': {
        const label = TONE_LABEL[stringProp(block, 'tone', 'info')] ?? 'NOTE';

        return prefixLines(`[!${label}]\n${softBreaks(text)}`, '> ');
      }
      case 'block:code': {
        const code = plainOf(block.content);
        const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
        const fence = '`'.repeat(longest + 1);
        const language = stringProp(block, 'language', 'plain');
        const info = language === 'plain' ? '' : language.replace(/[^\w+#.-]/g, '');

        const caption = escapeText(stringProp(block, 'caption'));
        const fenced = `${fence}${info}\n${code}\n${fence}`;

        return caption ? `${fenced}\n\n*${caption}*` : fenced;
      }
      case 'block:divider':
        return '---';
      case 'block:footnote':
        return `[^${footnoteLabel(stringProp(block, 'id'))}]: ${text.replace(/\s*\n\s*/g, ' ')}`;
      case 'block:formula': {
        const latex = stringProp(block, 'latex').trim();

        return latex === '' ? '' : `$$\n${latex}\n$$`;
      }
      case 'block:image': {
        const src = stringProp(block, 'src');
        const alt = escapeText(stringProp(block, 'alt'));
        const caption = escapeText(stringProp(block, 'caption'));
        const image = isSafeImageUrl(src) ? `![${alt}](${encodeDestination(src)})` : alt;

        return caption ? `${image}\n\n*${caption}*` : image;
      }
      default:
        return text
          .split('\n')
          .map((line, index) => (index === 0 ? escapeLineStart(line) : line))
          .join('\n');
    }
  };

  // Строки каждого пункта по отдельности: нумерация идёт сквозь весь список.
  const renderItems = (items: readonly ExportNode[], depth: number): string[][] => {
    const out: string[][] = [];
    let ordinal = 0;

    for (const { block, children } of items) {
      const lines: string[] = [];

      out.push(lines);
      ordinal = isOrdered(block) ? ordinal + 1 : 0;

      const marker = isTodo(block)
        ? `- [${block.props.checked === true ? 'x' : ' '}] `
        : isOrdered(block)
          ? `${ordinal}. `
          : '- ';
      const indent = '   '.repeat(depth);
      const [first = '', ...rest] = inlineToMarkdown(block.content).split('\n');

      lines.push(`${indent}${marker}${first}`);
      for (const line of rest) lines.push(`${indent}${' '.repeat(marker.length)}${line}`);

      for (const group of groupSiblings(children)) {
        lines.push(
          group.list
            ? renderList(group.nodes, depth + 1)
            : prefixLines(renderBlock(group.nodes[0].block), '   '.repeat(depth + 1)),
        );
      }
    }

    return out;
  };

  const renderList = (items: readonly ExportNode[], depth: number): string =>
    renderItems(items, depth)
      .map((lines) => lines.join('\n'))
      .join('\n');

  // Переключатель — `<details>`: Markdown в нём начинается после пустой строки, поэтому вложенные блоки пишутся как обычно.
  const renderNodes = (items: readonly ExportNode[]): string[] => {
    const out: string[] = [];

    for (const group of groupSiblings(items)) {
      if (group.list) {
        out.push(renderList(group.nodes, 0));
        continue;
      }

      const node = group.nodes[0];

      if (node.block.flavour === 'block:toggle') {
        const open = node.block.props.open === false ? '' : ' open';
        const summary = inlineToMarkdown(node.block.content).replace(/\s*\n\s*/g, ' ');

        out.push(
          [
            `<details${open}>`,
            `<summary>${summary}</summary>`,
            ...renderNodes(node.children),
            '</details>',
          ]
            .filter((chunk) => chunk !== '')
            .join('\n\n'),
        );
        continue;
      }

      out.push(node.block.flavour === 'block:table' ? renderTable(node) : renderBlock(node.block));

      if (node.block.flavour !== 'block:table') {
        for (const child of node.children) {
          out.push(
            child.block.flavour === 'block:table' ? renderTable(child) : renderBlock(child.block),
          );
        }
      }
    }

    return out;
  };

  const parts: MarkdownPart[] = [];

  for (const group of groupSiblings(nodes)) {
    if (group.list) {
      renderItems(group.nodes, 0).forEach((lines, index) =>
        parts.push({ node: group.nodes[index], text: lines.join('\n'), list: true }),
      );
      continue;
    }

    const node = group.nodes[0];

    parts.push({
      node,
      text: renderNodes([node])
        .filter((chunk) => chunk !== '')
        .join('\n\n'),
      list: false,
    });
  }

  return {
    title: title ? `# ${escapeText(title).replace(/\s*\n\s*/g, ' ')}` : undefined,
    parts,
    footnotes,
  };
}
