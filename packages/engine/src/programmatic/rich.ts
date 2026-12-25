import type { DocumentQuery } from './query';
import type { PageSettings } from './layout';
import { loadMathCss } from './mathStyles';

export interface RichBlock {
  id: string;
  html: string;
  heading: boolean;
  atomic: boolean;
}
export interface RichInput {
  settings: PageSettings;
  blocks: RichBlock[];
  css: string;
}

export const escapeMarkup = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const decode = (value: string) =>
  value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
const formula = /<(span|div) class="math (inline|display)">\\[([]([^<]*?)\\[)\]]<\/\1>/g;

export function styles(s: PageSettings) {
  return [
    ...s.fonts.map(
      (f) =>
        `@font-face{font-family:"${f.family}";font-weight:${f.weight ?? 400};font-style:${f.italic ? 'italic' : 'normal'};src:url("${f.data}") format("woff2")}`,
    ),
    '.ib{color:#17191e;font:' +
      s.fontSize +
      'px/' +
      s.lineHeight +
      'px ' +
      s.fontFamily +
      ';overflow-wrap:anywhere;white-space:normal;font-kerning:normal;font-variant-ligatures:normal;text-align:left;letter-spacing:normal;word-spacing:normal}',
    '.ib,.ib *{box-sizing:border-box}.ib{display:flow-root;min-height:' +
      s.lineHeight +
      'px}.ib :where(p,h1,h2,h3,h4,h5,h6,blockquote,pre,figure,aside,ul,ol,li){margin:0;white-space:pre-wrap}',
    '.ib :where(h1,h2,h3,h4,h5,h6){line-height:1.28;font-weight:700}.ib h1{font-size:2em}.ib h2{font-size:1.6em}.ib h3{font-size:1.35em}.ib h4{font-size:1.15em}.ib h5,.ib h6{font-size:1em}',
    '.ib :where(ol,ul){padding-inline-start:1.8em}.ib li{white-space:pre-wrap}.ib blockquote{border-inline-start:3px solid #8390a3;padding-inline-start:1em;color:#455065}',
    '.ib aside{padding:0.6em;background:#eef4fc}.ib aside[data-callout=warning]{background:#fff1cf}.ib aside[data-callout=danger]{background:#ffe5e5}.ib aside[data-callout=success]{background:#e2f6ec}',
    '.ib pre{padding:.6em;background:#f3f5f8;tab-size:4}.ib code{font:0.9em/1.4 monospace;background:#eff1f4;border-radius:3px}.ib a{color:#175bba;text-decoration:underline}',
    '.ib td:empty::after,.ib th:empty::after{content:"\\00a0"}.ib table{border-collapse:collapse;table-layout:fixed;width:100%;font:inherit;color:inherit}.ib td,.ib th{padding:.32em .5em;border:1px solid #aeb8c7;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere;text-align:start}',
    '.ib table[data-borders=none] :is(th,td){border:none}.ib th{background-color:#e6ebf2;font-weight:700}',
    '.ib img{display:block;width:100%;max-width:100%;height:auto}.ib figcaption{font-size:.875em;line-height:1.4;text-align:center;color:#515e72;white-space:pre-wrap}',
    '.ib .display{text-align:center}.ib .inline{display:inline-block;vertical-align:baseline;white-space:nowrap}.ib math{white-space:nowrap}.ib hr{border:0;border-top:1px solid #adb5c2}',
  ].join('\n');
}

export async function richInput(query: DocumentQuery, settings: PageSettings): Promise<RichInput> {
  const parts = query.getHtmlBlocks();
  const blocks: RichBlock[] = parts.map(({ id, html, depth }) => {
    const block = query.getBlock(id)!;
    if (block.flavour === 'block:image') {
      const width = Math.min(100, Math.max(10, Number(block.props.width) || 100));
      const margin =
        block.props.align === 'left'
          ? '0 auto 0 0'
          : block.props.align === 'right'
            ? '0 0 0 auto'
            : '0 auto';
      html = html.replace(
        '<figure>',
        '<figure style="width:' + width + '%;margin:' + margin + '">',
      );
    }
    const indent = depth ? ' style="padding-inline-start:' + Math.min(40, depth * 3) + '%"' : '';
    return {
      id,
      heading: block.flavour === 'block:heading',
      atomic: ['block:image', 'block:formula', 'block:divider', 'block:table'].includes(
        block.flavour,
      ),
      html:
        '<div class="ib" data-block="' + escapeMarkup(id) + '"' + indent + '>' + html + '</div>',
    };
  });
  let css = styles(settings);
  if (blocks.some((block) => block.html.includes('class="math '))) {
    const [{ default: temml }, sheet] = await Promise.all([import('temml'), loadMathCss()]);
    css += '\n' + sheet;
    for (const block of blocks)
      block.html = block.html.replace(formula, (_, tag: string, mode: string, value: string) => {
        const latex = decode(value);
        try {
          const math = temml.renderToString(latex, {
            displayMode: mode === 'display',
            xml: true,
            throwOnError: true,
            trust: false,
            maxExpand: 1000,
            strict: false,
          });
          return (
            '<' +
            tag +
            ' class="math ' +
            mode +
            '" aria-label="' +
            escapeMarkup(latex) +
            '">' +
            math +
            '</' +
            tag +
            '>'
          );
        } catch {
          return '<code data-formula-error="true">' + escapeMarkup(latex) + '</code>';
        }
      });
  }
  return { settings, blocks, css };
}
