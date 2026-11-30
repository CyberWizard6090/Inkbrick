import { describe, expect, it } from 'vitest';

import { FORMULA_CHAR, type InlineNode } from '@inkbrick/document';

import { renderCode, renderCodeToString, renderInline, renderInlineToString } from '../src';

/**
 * Стили записываются по-разному (`color:#f00` и `color: rgb(255, 0, 0)`), а значат одно, и порядок атрибутов не значит
 * ничего: перед сравнением оба пути приводятся к одному виду.
 */
function normalized(root: HTMLElement): string {
  for (const element of root.querySelectorAll<HTMLElement>('*')) {
    if (element.hasAttribute('style')) element.setAttribute('style', element.style.cssText);

    // Порядок атрибутов ничего не значит: приводим к алфавитному.
    const attributes = [...element.attributes].map(({ name, value }) => [name, value] as const);

    for (const [name] of attributes) element.removeAttribute(name);
    for (const [name, value] of attributes.sort(([a], [b]) => a.localeCompare(b))) {
      element.setAttribute(name, value);
    }
  }

  return root.innerHTML;
}

/** То, что строит `renderInline` в DOM, строкой — для сравнения. */
function viaDom(nodes: readonly InlineNode[]): string {
  const root = document.createElement('div');

  renderInline(root, nodes);

  return normalized(root);
}

/** Строка сервера, прочитанная браузером и записанная обратно: так её видит гидратация. */
function viaString(nodes: readonly InlineNode[]): string {
  const root = document.createElement('div');

  root.innerHTML = renderInlineToString(nodes);

  return normalized(root);
}

const text = (insert: string, attributes?: InlineNode['attributes']): InlineNode =>
  attributes ? { insert, attributes } : { insert };

describe('renderInlineToString matches renderInline', () => {
  const cases: Array<[string, InlineNode[]]> = [
    ['plain text', [text('hello world')]],
    ['an empty block', []],
    ['an empty node', [text('')]],
    ['a trailing newline', [text('line\n')]],
    [
      'every format',
      [
        text('b', { bold: true }),
        text('i', { italic: true }),
        text('u', { underline: true }),
        text('s', { strike: true }),
        text('c', { code: true }),
      ],
    ],
    [
      'formats nest in the same order',
      [text('all', { bold: true, italic: true, underline: true, strike: true, code: true })],
    ],
    ['a link', [text('site', { link: 'https://example.com/a?b=1&c=2' })]],
    ['a link with formats', [text('site', { link: 'https://example.com', bold: true })]],
    ['named colours', [text('red', { color: 'red' }), text('on', { backgroundColor: 'yellow' })]],
    ['custom colours', [text('x', { color: '#ff0000', backgroundColor: '#12ab34' })]],
    ['a custom colour with alpha', [text('x', { backgroundColor: '#12ab3480' })]],
    ['text that needs escaping', [text('a < b && c > d "quoted" \'single\'')]],
    ['the same text in several nodes', [text('one '), text('two', { bold: true }), text(' three')]],
  ];

  for (const [name, nodes] of cases) {
    it(name, () => {
      expect(viaString(nodes)).toBe(viaDom(nodes));
    });
  }

  it('leaves out an unsafe link and an invalid colour, as the browser version does', () => {
    const nodes = [
      text('x', { link: 'javascript:alert(1)' }),
      text('y', { color: 'url(javascript:alert(2))' }),
      text('z', { link: 'data:text/html,<script>alert(3)</script>' }),
    ];

    expect(renderInlineToString(nodes)).not.toMatch(/javascript:|data:|<script|url\(/i);
    expect(viaString(nodes)).toBe(viaDom(nodes));
  });
});

describe('renderInlineToString: what only the server version does', () => {
  it('writes formulas and footnote references as atoms the CSS fills in', () => {
    const html = renderInlineToString([
      text('a '),
      text(FORMULA_CHAR, { formula: 'x^2 < 1' }),
      text(FORMULA_CHAR, { footnote: 'fn"1' }),
    ]);

    expect(html).toContain('data-inkbrick-formula=""');
    expect(html).toContain('data-latex="x^2 &lt; 1"');
    expect(html).toContain('data-inkbrick-footnote="fn&quot;1"');
    expect(html.match(/data-state="fallback"/g)).toHaveLength(2);
    // Объект в конце строки — после него <br>, как в `renderInline`.
    expect(html.endsWith('<br>')).toBe(true);
    // Каждый атом — один символ, как в модели: смещения курсора не меняются.
    expect(html.match(new RegExp(FORMULA_CHAR, 'g'))).toHaveLength(2);
  });

  it('writes one atom per character of a formula node', () => {
    expect(
      renderInlineToString([text(FORMULA_CHAR.repeat(3), { formula: 'a' })]).match(/<span /g),
    ).toHaveLength(3);
  });

  it('never lets the content break out of its element', () => {
    const html = renderInlineToString([
      text('</div><script>alert(1)</script>'),
      text('x', { link: 'https://e.com/"onmouseover="alert(2)' }),
    ]);

    expect(html).not.toContain('<script');
    expect(html).not.toMatch(/"onmouseover=/);
    expect(html).toContain('&lt;/div&gt;&lt;script&gt;');
  });
});

describe('renderCodeToString', () => {
  it('matches renderCode without tokens', () => {
    for (const code of ['', 'const x = 1;', 'a < b && c', 'ends with newline\n', 'two\nlines']) {
      const root = document.createElement('div');
      const server = document.createElement('div');

      renderCode(root, code, []);
      server.innerHTML = renderCodeToString(code);

      expect(server.innerHTML, JSON.stringify(code)).toBe(root.innerHTML);
    }
  });

  it('escapes the code', () => {
    expect(renderCodeToString('</code><script>')).toBe('&lt;/code&gt;&lt;script&gt;');
  });
});
