import fc from 'fast-check';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { isSafeImageUrl, isSafeUrl } from '@inkbrick/document';

import { sanitizeFragment } from '../src/clipboard/sanitize';
import type { Fragment, FragmentBlock } from '../src/clipboard/types';
import { htmlToFragment } from '../src/html';

/*
 * Буфер обмена — чужой ввод. Что бы в нём ни лежало (случайная разметка, JSON с чем угодно), разбор не бросает,
 * а в результате нет ни одной небезопасной ссылки или картинки.
 */

const RUNS = Number(process.env.FC_RUNS ?? 200);
const parser = new new JSDOM('').window.DOMParser();

const URLS = [
  'https://example.com/a?b=1',
  'javascript:alert(1)',
  ' JaVaScRiPt:alert(1)',
  'data:text/html,<script>1</script>',
  'vbscript:x',
  'mailto:me@example.com',
  '//evil.test/x',
  'file:///etc/passwd',
  '',
];
const TAGS = [
  'p',
  'b',
  'i',
  'u',
  's',
  'a',
  'img',
  'ul',
  'ol',
  'li',
  'h1',
  'h3',
  'pre',
  'code',
  'div',
  'span',
  'table',
  'tr',
  'td',
  'script',
  'style',
  'svg',
  'iframe',
  'blockquote',
  'br',
];
const text = fc.string({ unit: fc.constantFrom(...'ab <>&"\'=/'), maxLength: 8 });
const url = fc.constantFrom(...URLS);
const attribute = fc.oneof(
  url.map((value) => ` href="${value}"`),
  url.map((value) => ` src="${value}"`),
  fc.constant(' onclick="alert(1)"'),
  fc.constant(' style="font-weight:700;color:red"'),
  fc.constant(' data-inkbrick-fragment="%7B%22blocks%22%3A%5B%5D%7D"'),
  fc.constant(''),
);

const html: fc.Arbitrary<string> = fc
  .array(
    fc.oneof(
      fc.tuple(fc.constantFrom(...TAGS), attribute).map(([tag, attrs]) => `<${tag}${attrs}>`),
      fc.constantFrom(...TAGS).map((tag) => `</${tag}>`),
      text,
    ),
    { maxLength: 40 },
  )
  .map((parts) => parts.join(''));

function walk(blocks: readonly FragmentBlock[], visit: (block: FragmentBlock) => void) {
  for (const block of blocks) {
    visit(block);
    walk(block.children, visit);
  }
}

/** Ссылки чистит и санитайзер; адрес картинки проверяет разбор HTML, а у JSON его проверяет схема блока при вставке. */
function expectSafe(fragment: Fragment | null, checkImages: boolean) {
  if (!fragment) return;

  walk(fragment.blocks, (block) => {
    expect(typeof block.flavour).toBe('string');
    expect(Array.isArray(block.content)).toBe(true);

    for (const node of block.content) {
      const link = node.attributes?.link;

      if (link !== undefined) expect(isSafeUrl(String(link))).toBe(true);
    }

    // Пустой `src` — пустой блок-картинка, ссылки в нём нет.
    if (checkImages && typeof block.props.src === 'string' && block.props.src !== '')
      expect(isSafeImageUrl(block.props.src)).toBe(true);
  });
}

describe('clipboard input', () => {
  it('htmlToFragment never throws on hostile markup and keeps only safe links and images', () => {
    fc.assert(
      fc.property(html, (input) => {
        expectSafe(htmlToFragment(input, { parser }), true);
      }),
      { numRuns: RUNS },
    );
  });

  it('sanitizeFragment takes any JSON without throwing and keeps only safe links and images', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (input) => {
        expectSafe(sanitizeFragment(input), false);
      }),
      { numRuns: RUNS },
    );
  });

  it('sanitizeFragment keeps a hostile link out of a well-shaped fragment', () => {
    const block = fc.tuple(url, url).map(([link, src]) => ({
      flavour: 'block:image',
      props: { src },
      content: [{ insert: 'x', attributes: { link } }],
      children: [],
    }));

    fc.assert(
      fc.property(fc.array(block, { minLength: 1, maxLength: 3 }), (blocks) => {
        expectSafe(sanitizeFragment({ blocks }), false);
      }),
      { numRuns: RUNS },
    );
  });
});
