import type { DocumentSnapshot } from '@inkbrick/document';
import { paginate, type PageLayout, type LayoutOptions, type LayoutAPI } from './layout';
import type { DocumentQuery } from './query';

export type RenderFormat = 'html' | 'svg' | 'png' | 'pdf' | 'layout';
export interface RenderOptions {
  format: RenderFormat;
  pageId?: string;
  settings?: LayoutOptions;
}
export interface RenderResult {
  format: RenderFormat;
  mimeType: string;
  data: string | Uint8Array | PageLayout;
}
export interface DocumentRenderer {
  render(document: DocumentSnapshot, options: RenderOptions): Promise<RenderResult>;
}

/** A caller-owned, isolated browser page. Only generated SVG and fixed CSS are loaded. */
export interface PrintPage extends MeasurementPage {
  setContent(html: string): Promise<unknown>;
  screenshot(options: { type: 'png'; fullPage: true }): Promise<Uint8Array>;
  pdf(options: { printBackground: true; preferCSSPageSize: true }): Promise<Uint8Array>;
  setViewportSize(size: { width: number; height: number }): Promise<unknown>;
}

import type { MeasurementPage } from './measure';
import { escapeMarkup as escape, richInput, styles } from './rich';
import { loadMathCss } from './mathStyles';

function wrap(
  format: RenderFormat,
  layout: PageLayout,
  css: string,
  contents: string[],
): RenderResult {
  const { width, height, fontFamily } = layout.settings;
  if (format === 'svg') {
    const data = contents
      .map(
        (body, i) =>
          `<foreignObject x="0" y="${height * i}" width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${width}px;height:${height}px;background:white;font-family:${fontFamily};overflow:hidden">${body}</div></foreignObject>`,
      )
      .join('');
    return {
      format,
      mimeType: 'image/svg+xml',
      data: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height * contents.length}" viewBox="0 0 ${width} ${height * contents.length}"><style>${escape(css)}</style>${data}</svg>`,
    };
  }
  const pages = contents.map((body) => `<section class="ib-page">${body}</section>`).join('');
  return {
    format: 'html',
    mimeType: 'text/html',
    data: `<!doctype html><meta charset="utf-8"><style>@page{size:${width}px ${height}px;margin:0}body{margin:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}.ib-page{position:relative;width:${width}px;height:${height}px;overflow:hidden;background:white;font-family:${fontFamily};break-after:page}.ib-page:last-child{break-after:auto}${css}</style>${pages}`,
  };
}

async function output(
  format: RenderFormat,
  layout: PageLayout,
  pageId: string | undefined,
  query: DocumentQuery,
): Promise<RenderResult> {
  if (pageId !== undefined) {
    layout.pages = layout.pages.filter((page) => page.id === pageId);
    if (!layout.pages.length) throw new RangeError('Unknown page');
  }
  if (format === 'layout') return { format, mimeType: 'application/json', data: layout };
  if (format !== 'svg' && format !== 'html') throw new Error('No renderer installed for ' + format);
  const s = layout.settings;
  if (layout.metrics !== 'browser') {
    // Without a browser preserve semantic HTML and let the viewer shape the text.
    const input = await richInput(query, s);
    const ids = pageId ? new Set(layout.pages[0].blocks.map((b) => b.blockId)) : undefined;
    const tree = query.getDocument().blocks;
    const blocks = input.blocks.filter(
      (b) =>
        !ids ||
        ids.has(b.id) ||
        tree[b.id].children.some(
          (c) => ids.has(c) || tree[c].children.some((child) => ids.has(child)),
        ),
    );
    const body = blocks.map((b) => b.html).join('');
    const { width, height, margins: m, columns, gap } = s;
    const flow = `<div style="padding:${m.top}px ${m.right}px ${m.bottom}px ${m.left}px;column-count:${columns};column-gap:${gap}px">${body}</div>`;
    if (format === 'html')
      return {
        format,
        mimeType: 'text/html',
        data: `<!doctype html><meta charset="utf-8"><style>@page{size:${width}px ${height}px;margin:0}body{margin:0;width:${width}px}.ib tr,.ib figure{break-inside:avoid}${input.css}</style>${flow}`,
      };
    return wrap(format, layout, input.css, [
      flow
        .replace(/<(br|hr|img|col|input)\b([^>]*?)(?<!\/)>(?!<\/\1>)/g, '<$1$2/>')
        .replace(
          /<input type="checkbox" disabled( checked)?\/>/g,
          (_, checked) =>
            '<input type="checkbox" disabled="disabled"' +
            (checked ? ' checked="checked"' : '') +
            '/>',
        )
        .replace(/<table([^>]*) data-striped>/g, '<table$1 data-striped="">')
        .replace(/<details open>/g, '<details open="open">'),
    ]);
  }
  const pos = (x: number, y: number, w: number, body: string) =>
    `<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px">${body}</div>`;
  const { margins: m } = s;
  const contents = layout.pages.map((page) => {
    const label = (value: string, y: number) =>
      pos(
        m.left,
        y,
        s.width - m.left - m.right,
        `<div style="font-size:${s.fontSize}px;line-height:${s.lineHeight}px">${escape(value)}</div>`,
      );
    return (
      label(page.header, (m.top - s.lineHeight) / 2) +
      page.blocks
        .filter((box) => box.html)
        .map((box) => pos(box.x, box.y, box.width, box.html!))
        .join('') +
      label(page.footer, s.height - (m.bottom + s.lineHeight) / 2)
    );
  });
  const math = contents.some((body) => body.includes('<math')) ? await loadMathCss() : '';
  return wrap(format, layout, styles(s) + math, contents);
}
export class RenderAPI {
  private readonly renderers = new Map<RenderFormat, DocumentRenderer>();
  constructor(
    private readonly query: DocumentQuery,
    private readonly layout: LayoutAPI,
  ) {}
  register(format: RenderFormat, renderer: DocumentRenderer) {
    const old = this.renderers.get(format);
    this.renderers.set(format, renderer);
    return () => {
      if (this.renderers.get(format) === renderer) {
        if (old) this.renderers.set(format, old);
        else this.renderers.delete(format);
      }
    };
  }
  formats() {
    return [...new Set<RenderFormat>(['html', 'svg', 'layout', ...this.renderers.keys()])];
  }
  async render(options: RenderOptions, page?: MeasurementPage): Promise<RenderResult> {
    const { format, pageId } = options;
    const custom = this.renderers.get(format);
    if (custom)
      return custom.render(this.query.getDocument(), {
        ...options,
        settings: options.settings ?? this.layout.getPageSettings(),
      });
    const layout =
      page || typeof document !== 'undefined'
        ? await this.layout.measure(page, options.settings)
        : options.settings
          ? paginate(this.query.getDocument(), options.settings)
          : this.layout.snapshot();
    return output(format, layout, pageId, this.query);
  }
  async print(page: PrintPage, options: RenderOptions): Promise<RenderResult> {
    const { format } = options;
    if (format !== 'png' && format !== 'pdf') throw new Error('Expected PNG or PDF');
    const layout = await this.layout.measure(page, options.settings);
    const { width, height } = layout.settings;
    const html = await output('html', layout, options.pageId, this.query);
    if (typeof html.data !== 'string') throw new TypeError('Expected HTML');
    await page.setViewportSize({ width: Math.ceil(width), height: Math.ceil(height) });
    await page.setContent(html.data);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, (img) => img.decode().catch(() => undefined)));
    }, null);
    return format === 'png'
      ? {
          format,
          mimeType: 'image/png',
          data: await page.screenshot({ type: 'png', fullPage: true }),
        }
      : {
          format,
          mimeType: 'application/pdf',
          data: await page.pdf({ printBackground: true, preferCSSPageSize: true }),
        };
  }
}
