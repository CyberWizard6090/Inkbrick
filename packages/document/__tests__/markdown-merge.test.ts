import { describe, expect, it } from 'vitest';

import {
  columnsBlockSchemas,
  createDocument,
  createSchemaRegistry,
  footnoteBlockSchemas,
  tableBlockSchemas,
  tocBlockSchemas,
  toggleBlockSchemas,
  toMarkdown,
  type BaseBlock,
  type Document,
  type InlineNode,
} from '../src';
import { matchLines } from '../src/adapters/mergeMarkdown';
import { fromMarkdown, mergeMarkdown } from '../src/markdown';

const schema = createSchemaRegistry([
  ...tableBlockSchemas,
  ...toggleBlockSchemas,
  ...footnoteBlockSchemas,
  ...tocBlockSchemas,
  ...columnsBlockSchemas,
]);

/* [flavour, props, содержимое (текст или узлы), потомки, свой id] */
type Spec = [string, Record<string, unknown>?, (string | InlineNode[])?, Spec[]?, string?];

function build(specs: Spec[], title = ''): Document {
  const document = createDocument({ schema, title });
  const note = document.getBlock(document.rootId)!.children[0];
  let index = 0;

  for (const id of [...document.getBlock(note)!.children]) {
    document._removeChild(note, id);
    document._deleteBlock(id);
  }

  const add = (parentId: string, [flavour, props = {}, text = '', children = [], own]: Spec) => {
    const id = own ?? `b${index++}`;

    document._setBlock({
      id,
      flavour,
      parentId,
      children: [],
      content: typeof text === 'string' ? (text ? [{ insert: text }] : []) : text,
      props: schema.createProps(flavour, props),
    });
    document.getBlock(parentId)!.children.push(id);
    children.forEach((child) => add(id, child));
  };

  specs.forEach((spec) => add(note, spec));

  return document;
}

const md = (document: Document) => toMarkdown(document, { schema });
const merge = (document: Document, text: string) => mergeMarkdown(document, text, { schema });
const noteOf = (document: Document) => document.getBlock(document.rootId)!.children[0];
const kids = (document: Document, id = noteOf(document)) => document.getBlock(id)!.children;
const text = (block: BaseBlock | undefined) => block?.content.map((node) => node.insert).join('');

/** Дерево документа согласовано: у каждого ребёнка верный родитель, нет висячих блоков. */
function expectConsistent(document: Document) {
  const blocks = document.dump();
  const reached = new Set<string>();
  const walk = (id: string) => {
    reached.add(id);
    for (const child of blocks[id].children) {
      expect(blocks[child]?.parentId).toBe(id);
      walk(child);
    }
  };

  walk(document.rootId);
  expect([...reached].sort()).toEqual(Object.keys(blocks).sort());
}

describe('mergeMarkdown', () => {
  it('возвращает тот же документ, если текст не менялся (и при CRLF, лишних переводах строк)', () => {
    const document = build([
      ['block:paragraph', {}, 'один'],
      ['block:heading', { level: 2 }, 'два'],
    ]);

    expect(merge(document, md(document))).toBe(document);
    expect(merge(document, md(document).replace(/\n/g, '\r\n') + '\n\n')).toBe(document);
  });

  it('правка одного блока не трогает остальные и сохраняет его код, фон и цвета', () => {
    const colored: InlineNode[] = [{ insert: 'красный', attributes: { color: 'red' } }];
    const document = build([
      ['block:paragraph', { background: 'yellow' }, 'старый текст'],
      ['block:paragraph', {}, colored],
      ['block:heading', { level: 2 }, 'заголовок'],
    ]);
    const next = merge(document, md(document).replace('старый текст', 'новый текст'));

    expect(kids(next)).toEqual(['b0', 'b1', 'b2']);
    expect(text(next.getBlock('b0'))).toBe('новый текст');
    expect(next.getBlock('b0')!.props.background).toBe('yellow');
    expect(next.getBlock('b1')).toBe(document.getBlock('b1'));
    expect(next.getBlock('b2')).toBe(document.getBlock('b2'));
    expectConsistent(next);
  });

  it('свойство, которое поменяли в тексте, меняется, а остальные остаются', () => {
    const document = build([['block:heading', { level: 2, background: 'blue' }, 'раздел']]);
    const next = merge(document, md(document).replace('## раздел', '# раздел'));

    expect(next.getBlock('b0')!.props).toMatchObject({ level: 1, background: 'blue' });
  });

  it('вставка нового блока между старыми ставит его на место, старые не меняются', () => {
    const document = build([
      ['block:paragraph', {}, 'первый'],
      ['block:paragraph', {}, 'второй'],
    ]);
    const next = merge(document, md(document).replace('первый\n\n', 'первый\n\n## вставка\n\n'));
    const [first, inserted, second] = kids(next);

    expect([first, second]).toEqual(['b0', 'b1']);
    expect(next.getBlock(inserted)).toMatchObject({
      flavour: 'block:heading',
      props: { level: 2 },
    });
    expect(text(next.getBlock(inserted))).toBe('вставка');
    expect(next.getBlock('b0')).toBe(document.getBlock('b0'));
    expectConsistent(next);
  });

  it('удалённый в тексте блок удаляется вместе с потомками', () => {
    const document = build([
      ['block:paragraph', {}, 'остаётся'],
      [
        'block:list',
        { style: 'bullet' },
        'пункт',
        [['block:list', { style: 'bullet' }, 'вложенный']],
      ],
      ['block:paragraph', {}, 'тоже'],
    ]);
    const next = merge(document, md(document).replace(/- пункт\n\s+- вложенный\n\n/, ''));

    expect(kids(next)).toEqual(['b0', 'b3']);
    expect(next.getBlock('b1')).toBeUndefined();
    expect(next.getBlock('b2')).toBeUndefined();
    expectConsistent(next);
  });

  it('правка вложенного пункта списка сохраняет коды пунктов', () => {
    const document = build([
      ['block:list', { style: 'bullet' }, 'верх', [['block:list', { style: 'bullet' }, 'низ']]],
      ['block:list', { style: 'bullet' }, 'сосед'],
    ]);
    const next = merge(document, md(document).replace('низ', 'дно'));

    expect(kids(next)).toEqual(['b0', 'b2']);
    expect(kids(next, 'b0')).toEqual(['b1']);
    expect(text(next.getBlock('b1'))).toBe('дно');
    expect(next.getBlock('b2')).toBe(document.getBlock('b2'));
  });

  it('смена типа блока создаёт новый блок на том же месте', () => {
    const document = build([
      ['block:paragraph', {}, 'а'],
      ['block:paragraph', {}, 'б'],
    ]);
    const next = merge(document, md(document).replace('а\n', '> а\n'));

    expect(kids(next)).toHaveLength(2);
    expect(next.getBlock(kids(next)[0])!.flavour).toBe('block:quote');
    expect(kids(next)[1]).toBe('b1');
  });

  it('оглавление и блоки без Markdown-аналога остаются, если их строки не трогали', () => {
    const document = build([
      ['block:toc', {}],
      ['block:heading', { level: 2 }, 'раздел'],
      ['block:paragraph', {}, 'текст'],
    ]);
    const next = merge(document, md(document).replace('текст', 'другой текст'));

    expect(next.getBlock('b0')).toBe(document.getBlock('b0'));
    expect(kids(next)).toEqual(['b0', 'b1', 'b2']);
  });

  it('блок в колонке остаётся в своей колонке', () => {
    const document = build([
      [
        'block:columns',
        {},
        '',
        [
          ['block:column', {}, '', [['block:paragraph', {}, 'левая']]],
          ['block:column', {}, '', [['block:paragraph', {}, 'правая']]],
        ],
      ],
    ]);
    const next = merge(document, md(document).replace('правая', 'правая колонка'));

    expect(kids(next, 'b3')).toEqual(['b4']);
    expect(text(next.getBlock('b4'))).toBe('правая колонка');
    expect(next.getBlock('b2')).toBe(document.getBlock('b2'));
    expectConsistent(next);
  });

  it('новый блок после блока колонки встаёт в ту же колонку', () => {
    const document = build([
      [
        'block:columns',
        {},
        '',
        [
          ['block:column', {}, '', [['block:paragraph', {}, 'левая']]],
          ['block:column', {}, '', [['block:paragraph', {}, 'правая']]],
        ],
      ],
    ]);
    const next = merge(document, md(document).replace('левая\n', 'левая\n\nещё\n'));

    expect(kids(next, 'b1')).toHaveLength(2);
    expect(text(next.getBlock(kids(next, 'b1')[1]))).toBe('ещё');
    expectConsistent(next);
  });

  it('сноски сохраняют свои коды, когда правят текст со ссылкой', () => {
    const reference: InlineNode[] = [
      { insert: 'текст' },
      { insert: '￼', attributes: { footnote: 'fn-x' } },
    ];
    const document = build([
      ['block:paragraph', {}, reference],
      ['block:footnote', { id: 'fn-x' }, 'пояснение'],
    ]);
    const next = merge(document, md(document).replace('текст[^1]', 'новый текст[^1]'));
    const content = next.getBlock('b0')!.content;

    expect(text(next.getBlock('b0'))).toBe('новый текст￼');
    expect(content.at(-1)!.attributes).toEqual({ footnote: 'fn-x' });
    expect(next.getBlock('b1')).toBe(document.getBlock('b1'));
  });

  it('первая строка `# …` — заголовок страницы', () => {
    const document = build([['block:paragraph', {}, 'текст']], 'Старый');
    const next = merge(document, md(document).replace('# Старый', '# Новый'));

    expect(next.getBlock(next.rootId)!.props.title).toBe('Новый');
    expect(next.getBlock('b0')).toBe(document.getBlock('b0'));
  });

  it('без заголовка страницы `# …` остаётся заголовком в тексте', () => {
    const document = build([['block:paragraph', {}, 'текст']]);
    const next = merge(document, '# Глава\n\nтекст\n');

    expect(next.getBlock(next.rootId)!.props.title).toBe('');
    expect(next.getBlock(kids(next)[0])).toMatchObject({
      flavour: 'block:heading',
      props: { level: 1 },
    });
  });

  it('пустой текст оставляет пустой абзац, а текст в пустом документе — его блоки', () => {
    const document = build([
      ['block:paragraph', {}, 'а'],
      ['block:paragraph', {}, 'б'],
    ]);
    const empty = merge(document, '');

    expect(kids(empty)).toHaveLength(1);
    expect(empty.getBlock(kids(empty)[0])!.flavour).toBe('block:paragraph');
    expectConsistent(empty);

    const filled = merge(empty, 'один\n\nдва\n');

    expect(kids(filled).map((id) => text(filled.getBlock(id)))).toEqual(['один', 'два']);
    expectConsistent(filled);
  });

  it('таблица: правка ячейки меняет только её', () => {
    const cell = (value: string): Spec => ['block:table-cell', {}, value];
    const document = build([
      [
        'block:table',
        { header: true },
        '',
        [
          ['block:table-row', {}, '', [cell('a'), cell('b')]],
          ['block:table-row', {}, '', [cell('1'), cell('2')]],
        ],
      ],
    ]);
    const next = merge(document, md(document).replace('| 1 |', '| 10 |'));

    expect(text(next.getBlock('b5'))).toBe('10');
    expect(next.getBlock('b6')).toEqual(document.getBlock('b6'));
    expect(kids(next)).toEqual(['b0']);
    expectConsistent(next);
  });

  it('слишком длинный текст отклоняется', () => {
    const document = build([['block:paragraph', {}, 'а']]);

    expect(() => mergeMarkdown(document, 'x'.repeat(11), { schema, maxLength: 10 })).toThrow(
      RangeError,
    );
  });
});

describe('mergeMarkdown: случайные правки', () => {
  const document = build(
    [
      ['block:heading', { level: 1 }, 'Обзор проекта'],
      ['block:paragraph', { background: 'yellow' }, 'первый абзац текста'],
      [
        'block:list',
        { style: 'bullet' },
        'пункт один',
        [['block:list', { style: 'bullet' }, 'вложенный пункт']],
      ],
      ['block:list', { style: 'bullet' }, 'пункт два'],
      ['block:quote', {}, 'цитата мудреца'],
      ['block:code', { language: 'ts' }, 'const answer = 42;'],
      ['block:paragraph', {}, 'последний абзац'],
    ],
    'Заголовок',
  );
  const base = md(document);
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
    return seed % n;
  };

  it('текст документа после слияния совпадает с правленым, дерево согласовано', () => {
    for (let round = 0; round < 200; round++) {
      const lines = base.trimEnd().split('\n');
      const edits = 1 + random(3);

      for (let e = 0; e < edits; e++) {
        const i = random(lines.length);
        const kind = random(3);

        if (kind === 0 && /[а-я]{3,}/.test(lines[i]))
          lines[i] = lines[i].replace(/[а-я]{3,}/, 'слово');
        else if (kind === 1 && i > 0 && lines[i] === '') lines.splice(i, 0, 'новая строка', '');
        else if (kind === 2 && lines[i] !== '' && !lines[i].startsWith('```') && i > 0) {
          lines.splice(i, 1);
        }
      }

      const edited = `${lines.join('\n')}\n`;
      const next = merge(document, edited);

      expectConsistent(next);
      expect(merge(next, md(next))).toBe(next);
      expect(md(next)).toBe(md(fromMarkdown(edited, { schema, titleFromHeading: true })));
    }
  });
});

describe('matchLines', () => {
  it('сопоставляет общие строки по порядку', () => {
    expect([...matchLines(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd', 'e'])]).toEqual([0, -1, 2, 3]);
    expect([...matchLines(['a', 'b'], ['b', 'a'])].filter((i) => i >= 0)).toHaveLength(1);
    expect([...matchLines([], ['a'])]).toEqual([]);
  });

  it('линейно на большом тексте', () => {
    const lines = Array.from({ length: 50_000 }, (_, i) => `line ${i}`);
    const edited = [...lines];

    edited[25_000] = 'changed';

    const started = performance.now();
    const match = matchLines(lines, edited);

    expect(match[25_000]).toBe(-1);
    expect(match[49_999]).toBe(49_999);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
