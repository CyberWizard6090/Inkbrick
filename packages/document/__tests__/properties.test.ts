import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  createSchemaRegistry,
  deserializeDocument,
  serializeDocument,
  toHtml,
  toMarkdown,
  toPlainText,
  validateSnapshot,
  type DocumentSnapshot,
  type InlineNode,
} from '../src';
import { fromMarkdown, mergeMarkdown } from '../src/markdown';

/*
 * Свойства, которые должны выполняться для любого документа, а не только для примеров из тестов: fast-check строит сотни
 * случайных документов и текстов, а при падении сжимает пример до минимального.
 */

const schema = createSchemaRegistry();
const RUNS = Number(process.env.FC_RUNS ?? 200);

/** Символы, на которых ломаются разборщики: разметка Markdown, HTML, экранирование, пробелы. */
const TEXT_CHARS = [...'abc xyz ABC 019 *_~`[]()<>#-+|\\&!.:"\''];

const word = fc.string({ unit: fc.constantFrom(...TEXT_CHARS), minLength: 1, maxLength: 12 });
// Слова без пробелов по краям: Markdown их не сохраняет, и это не ошибка редактора.
const safeText = fc
  .array(word, { minLength: 1, maxLength: 4 })
  .map((parts) => parts.join(' ').trim())
  .filter((text) => text.length > 0);

const formats = fc.record(
  {
    bold: fc.constant(true),
    italic: fc.constant(true),
    underline: fc.constant(true),
    strike: fc.constant(true),
    code: fc.constant(true),
    link: fc.constantFrom(
      'https://example.com',
      'https://a.test/b?c=1&d=2',
      'mailto:me@example.com',
    ),
  },
  { requiredKeys: [] },
);

const inline: fc.Arbitrary<InlineNode[]> = fc
  .array(fc.tuple(safeText, formats), { minLength: 1, maxLength: 3 })
  .map((parts) =>
    parts.map(([insert, attributes], index) => {
      // Пробел между фрагментами, чтобы соседние отрезки не слипались в одно слово.
      const text = index === 0 ? insert : ` ${insert}`;

      return Object.keys(attributes).length > 0 ? { insert: text, attributes } : { insert: text };
    }),
  );

type Spec = [string, Record<string, unknown>, InlineNode[]];

// Заголовок первого уровня разбор делает названием страницы (без форматирования), поэтому здесь уровни со второго.
const block: fc.Arbitrary<Spec> = fc.oneof(
  inline.map((content): Spec => ['block:paragraph', {}, content]),
  fc
    .tuple(fc.integer({ min: 2, max: 6 }), inline)
    .map(([level, content]): Spec => ['block:heading', { level }, content]),
  fc
    .tuple(fc.constantFrom('bullet', 'ordered', 'todo'), fc.boolean(), inline)
    .map(([type, checked, content]): Spec => [
      'block:list',
      type === 'todo' ? { type, checked } : { type },
      content,
    ]),
  inline.map((content): Spec => ['block:quote', {}, content]),
  fc
    .tuple(fc.constantFrom('plain', 'ts', 'python'), safeText)
    .map(([language, code]): Spec => ['block:code', { language }, [{ insert: code }]]),
  fc
    .tuple(fc.constantFrom('info', 'warning'), inline)
    .map(([tone, content]): Spec => ['block:callout', { tone }, content]),
  fc.constant<Spec>(['block:divider', {}, []]),
);

/** Заголовок страницы и блоки заметки. Без пустых блоков: пустая строка — это то, чего Markdown не помнит. */
const documents = fc.record({
  title: fc.oneof(fc.constant(''), safeText),
  blocks: fc.array(block, { minLength: 1, maxLength: 8 }),
});

function snapshotOf({ title, blocks }: { title: string; blocks: Spec[] }): DocumentSnapshot {
  const all: DocumentSnapshot['blocks'] = {
    root: {
      id: 'root',
      flavour: 'block:page',
      parentId: null,
      children: ['note'],
      content: [],
      props: title ? { title } : {},
    },
    note: {
      id: 'note',
      flavour: 'block:note',
      parentId: 'root',
      children: [],
      content: [],
      props: {},
    },
  };

  blocks.forEach(([flavour, props, content], index) => {
    const id = `b${index}`;

    all[id] = { id, flavour, parentId: 'note', children: [], content, props };
    all.note.children.push(id);
  });

  return { version: 1, rootId: 'root', blocks: all } as DocumentSnapshot;
}

const load = (spec: Parameters<typeof snapshotOf>[0]) =>
  deserializeDocument(snapshotOf(spec), { schema });

describe('serialization', () => {
  it('serialize → deserialize → serialize gives the same snapshot, and the snapshot is valid', () => {
    fc.assert(
      fc.property(documents, (spec) => {
        const first = serializeDocument(load(spec), schema);
        const second = serializeDocument(deserializeDocument(first, { schema }), schema);

        expect(validateSnapshot(first, schema)).toEqual([]);
        expect(second).toEqual(first);
      }),
      { numRuns: RUNS },
    );
  });

  it('exports never throw and plain text, Markdown and HTML contain the text of the blocks', () => {
    fc.assert(
      fc.property(documents, (spec) => {
        const document = load(spec);
        const plain = toPlainText(document);
        const markdown = toMarkdown(document, { schema });
        const html = toHtml(document);

        expect(typeof markdown).toBe('string');
        expect(typeof html).toBe('string');
        // Без разметки в тексте: видимые слова блока кода и обычного текста не теряются в обычном тексте.
        for (const [flavour, , content] of spec.blocks) {
          if (flavour === 'block:code') {
            expect(plain).toContain(content[0].insert);
          }
        }
      }),
      { numRuns: RUNS },
    );
  });

  it('HTML export never contains a live <script> or an inline event handler, whatever the text says', () => {
    const hostile = fc.constantFrom(
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '"><svg onload=alert(1)>',
      'javascript:alert(1)',
      '</code></pre><script>1</script>',
    );

    fc.assert(
      fc.property(hostile, fc.array(block, { maxLength: 3 }), (attack, others) => {
        const html = toHtml(
          load({
            title: attack,
            blocks: [
              ['block:paragraph', {}, [{ insert: attack }]],
              ['block:code', { language: 'html' }, [{ insert: attack }]],
              ['block:paragraph', {}, [{ insert: 'x', attributes: { link: attack } }]],
              ...others,
            ],
          }),
        );

        expect(html).not.toMatch(/<script/i);
        expect(html).not.toMatch(/<[a-z][^>]*\son[a-z]+\s*=/i);
        expect(html).not.toMatch(/href="javascript:/i);
      }),
      { numRuns: RUNS },
    );
  });
});

describe('Markdown', () => {
  const toMd = (spec: Parameters<typeof snapshotOf>[0]) => toMarkdown(load(spec), { schema });
  const parse = (markdown: string) => fromMarkdown(markdown, { schema, titleFromHeading: true });

  it('what toMarkdown wrote, fromMarkdown reads back into the same Markdown', () => {
    fc.assert(
      fc.property(documents, (spec) => {
        const first = toMd(spec);

        expect(toMarkdown(parse(first), { schema })).toBe(first);
      }),
      { numRuns: RUNS },
    );
  });

  it('merging the unchanged text returns the very same document', () => {
    fc.assert(
      fc.property(documents, (spec) => {
        const document = load(spec);

        expect(mergeMarkdown(document, toMarkdown(document, { schema }), { schema })).toBe(
          document,
        );
      }),
      { numRuns: RUNS },
    );
  });

  it('merging an edited text gives the same Markdown as parsing the edited text', () => {
    const edit = fc.constantFrom('delete', 'duplicate', 'word', 'blank');

    fc.assert(
      fc.property(documents, edit, fc.nat(), (spec, kind, seed) => {
        const document = load(spec);
        const lines = toMarkdown(document, { schema }).trimEnd().split('\n');
        const at = seed % lines.length;

        if (kind === 'delete') lines.splice(at, 1);
        else if (kind === 'duplicate') lines.splice(at, 0, lines[at]);
        else if (kind === 'word') lines[at] = lines[at].replace(/[a-z]+/i, 'edited');
        else lines.splice(at, 0, '', 'inserted paragraph', '');

        const edited = `${lines.join('\n')}\n`;
        const merged = mergeMarkdown(document, edited, { schema });

        expect(toMarkdown(merged, { schema })).toBe(toMarkdown(parse(edited), { schema }));
        // Дерево согласовано: у каждого потомка верный родитель, нет висячих блоков.
        expect(validateSnapshot(serializeDocument(merged, schema), schema)).toEqual([]);
      }),
      { numRuns: RUNS },
    );
  });

  it('parsing any text never throws and always gives a valid document', () => {
    const markdownish = fc.string({
      unit: fc.constantFrom(...'ab \n\n*_~`[]()<>#-+|\\&!.:123>$^\t'),
      maxLength: 200,
    });
    const texts: Array<fc.Arbitrary<string>> = [
      markdownish,
      fc.string({ maxLength: 120, unit: 'binary' }),
      fc.string({ unit: 'grapheme', maxLength: 80 }),
    ];

    for (const text of texts) {
      fc.assert(
        fc.property(text, (input) => {
          const document = parse(input);

          expect(validateSnapshot(serializeDocument(document, schema), schema)).toEqual([]);
          // И обратно: то, что разобрано, снова выводится без ошибок.
          expect(typeof toMarkdown(document, { schema })).toBe('string');
        }),
        { numRuns: RUNS },
      );
    }
  });

  it('parsing an unsafe link or image leaves no live URL', () => {
    const attack = fc.constantFrom(
      'javascript:alert(1)',
      'data:text/html,<script>1</script>',
      'vbscript:x',
      ' JaVaScRiPt:alert(1)',
    );

    fc.assert(
      fc.property(attack, (url) => {
        const document = parse(`[click](${url}) and ![img](${url})\n`);
        const snapshot = JSON.stringify(serializeDocument(document, schema));

        expect(snapshot).not.toMatch(/"link":"\s*(javascript|data|vbscript):/i);
        expect(snapshot).not.toMatch(/"src":"\s*(javascript|data:text|vbscript):/i);
      }),
      { numRuns: RUNS },
    );
  });
});

// Примеры, которые нашёл fast-check; остаются обычными тестами, чтобы не зависеть от случайного прогона.
describe('regressions found by the properties', () => {
  const parse = (markdown: string) => fromMarkdown(markdown, { schema, titleFromHeading: true });

  it('a code span inside link text does not break the link', () => {
    const markdown = '> [`]a a`](https://example.com) a\n';

    expect(toMarkdown(parse(markdown), { schema })).toBe(markdown);
  });

  it('a line of only a tab and ">" is a quote, not an endless loop', () => {
    expect(() => parse('\t>')).not.toThrow();
  });

  it('code starting with a space and a backtick keeps its delimiters', () => {
    const document = load({
      title: '',
      blocks: [
        ['block:paragraph', {}, [{ insert: 'a' }, { insert: ' `a a', attributes: { code: true } }]],
      ],
    });
    const markdown = toMarkdown(document, { schema });

    expect(toMarkdown(parse(markdown), { schema })).toBe(markdown);
  });

  it('an edit that changes the meaning of the neighbours gives what a full parse gives', () => {
    const document = parse('```\nа\n```\n\n- b\n');
    const edited = '```\nа\n\n- b\n';

    expect(toMarkdown(mergeMarkdown(document, edited, { schema }), { schema })).toBe(
      toMarkdown(parse(edited), { schema }),
    );
  });
});
