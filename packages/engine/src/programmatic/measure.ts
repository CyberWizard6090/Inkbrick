import type { RichInput, RichBlock } from './rich';
import type { PageLayout, LayoutPage, BlockGeometry } from './layout';

export interface MeasurementPage {
  evaluate<R, A>(fn: (input: A) => Promise<R>, arg: A): Promise<R>;
}

/** Runs in the host DOM or as a standalone Playwright evaluate callback. Keep dependencies local. */
export async function measureDocument({ blocks, settings, css }: RichInput): Promise<PageLayout> {
  const host = document.createElement('div');
  host.style.cssText =
    'all:initial;position:fixed;left:0;top:0;opacity:0;pointer-events:none;z-index:-1;overflow:hidden;width:1px;height:1px';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = css;
  const stage = document.createElement('div');
  const faces: FontFace[] = [];
  root.append(style, stage);
  document.body.append(host);
  try {
    for (const f of settings.fonts) {
      const face = new FontFace(f.family, 'url("' + f.data + '")', {
        weight: String(f.weight ?? 400),
        style: f.italic ? 'italic' : 'normal',
      });
      await face.load();
      document.fonts.add(face);
      faces.push(face);
    }
    const { width, height, margins: m, lineHeight, fontSize, columns, gap, anchors } = settings;
    const col = (width - m.left - m.right - gap * (columns - 1)) / columns;
    const bottom = height - m.bottom;
    const available = bottom - m.top;
    const pages: LayoutPage[] = [];
    const diagnostics: PageLayout['diagnostics'] = [];
    function issue(blockId: string, code: string, message: string) {
      diagnostics.push({ severity: 'warning', blockId, code, message });
    }
    function get(n: number) {
      while (pages.length < n) {
        const number = pages.length + 1;
        pages.push({
          number,
          id: 'page-' + number,
          blocks: [],
          header: settings.header.replaceAll('{page}', String(number)),
          footer: settings.footer.replaceAll('{page}', String(number)),
        });
      }
      return pages[n - 1];
    }
    stage.style.width = col + 'px';
    stage.innerHTML = blocks.map((b) => b.html).join('');
    const nodes = Array.from(stage.children) as HTMLElement[];
    const images = Array.from(stage.querySelectorAll('img'));
    stage.getBoundingClientRect();
    await Promise.all(
      images.map(async (img) => {
        try {
          await img.decode();
        } catch {
          issue(
            img.closest<HTMLElement>('[data-block]')!.dataset.block!,
            'IMAGE_LOAD_FAILED',
            'Image could not be decoded',
          );
        }
      }),
    );
    await document.fonts.ready;
    const measure = document.createElement('div');
    measure.style.cssText = 'display:flow-root;position:absolute;top:0;left:0';
    root.append(measure);
    const serializer = new XMLSerializer();
    const anchorsById = new Map<string, (typeof anchors)[number]>();
    let number = 1,
      column = 0,
      y = m.top;
    get(1);
    function advance(force = false) {
      if (force || ++column >= columns) {
        column = 0;
        number++;
      }
      y = m.top;
    }
    function position() {
      if (y + lineHeight > bottom + 0.001) advance();
      const page = get(number);
      let x = m.left + column * (col + gap),
        right = x + col,
        limit = bottom;
      for (const a of page.blocks) {
        if (
          !a.anchored ||
          a.containerId ||
          anchorsById.get(a.blockId)?.wrap === false ||
          a.x >= right ||
          a.x + a.width <= x ||
          a.y + a.height <= y
        )
          continue;
        if (a.y >= y + lineHeight) {
          limit = Math.min(limit, a.y);
          continue;
        }
        if (a.x - x > right - a.x - a.width) right = Math.min(right, a.x);
        else x = Math.max(x, a.x + a.width);
        limit = Math.min(limit, a.y + a.height);
      }
      return { page, x, width: right - x, limit };
    }
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    // Measure graphemes in the shaped DOM run, retaining kerning, fallback glyphs and bidi.
    function measureLines(element: HTMLElement, dx: number, dy: number) {
      const lines: NonNullable<BlockGeometry['lineBoxes']> = [];
      const range = document.createRange();
      function add(rect: DOMRect, text: string) {
        if (!rect.height) return;
        const x = rect.left + dx,
          y = rect.top + dy;
        const prev = lines.at(-1);
        const overlap =
          prev && Math.min(prev.y + prev.height, y + rect.height) - Math.max(prev.y, y);
        if (prev && overlap && overlap > Math.min(rect.height, prev.height) * 0.5) {
          const right = Math.max(x + rect.width, prev.x + prev.width);
          const bottom = Math.max(y + rect.height, prev.y + prev.height);
          prev.x = Math.min(prev.x, x);
          prev.y = Math.min(prev.y, y);
          prev.width = right - prev.x;
          prev.height = bottom - prev.y;
          prev.text += text;
        } else lines.push({ x, y, width: rect.width, height: rect.height, text });
      }
      function visit(n: Node) {
        if (n.nodeType === Node.TEXT_NODE) {
          for (const part of segmenter.segment(n.textContent ?? '')) {
            range.setStart(n, part.index);
            range.setEnd(n, part.index + part.segment.length);
            add(range.getBoundingClientRect(), part.segment);
          }
        } else if (n instanceof Element && n.matches('.math,img,input,sup')) {
          add(n.getBoundingClientRect(), '\ufffc');
        } else n.childNodes.forEach(visit);
      }
      visit(element);
      return lines;
    }
    function emit(
      block: RichBlock,
      element: HTMLElement,
      page: LayoutPage,
      x: number,
      top: number,
      w: number,
      c: number,
      h?: number,
    ) {
      const rect = element.getBoundingClientRect();
      const lineBoxes = element.querySelector('table')
        ? []
        : measureLines(element, x - rect.left, top - rect.top);
      const box: BlockGeometry = {
        blockId: block.id,
        pageId: page.id,
        column: c,
        x,
        y: top,
        width: w,
        height: h ?? rect.height,
        lineBoxes,
        lines: lineBoxes.length
          ? lineBoxes.map((line) => line.text)
          : element.innerText.split('\n'),
        fontSize:
          parseFloat(getComputedStyle(element.firstElementChild ?? element).fontSize) || fontSize,
        heading: block.heading,
        anchored: c < 0,
        html: serializer.serializeToString(element),
      };
      if (
        rect.height > box.height + 0.1 ||
        element.scrollWidth > element.clientWidth + 1 ||
        top < 0 ||
        x < 0 ||
        top + box.height > height + 0.1 ||
        x + w > width + 0.1
      )
        issue(block.id, 'OVERFLOW', 'Content exceeds its bounds');
      if (
        page.blocks.some(
          (a) =>
            a.anchored &&
            !a.containerId &&
            a.x < x + w &&
            a.x + a.width > x &&
            a.y < top + box.height &&
            a.y + a.height > top,
        )
      )
        issue(block.id, 'COLLISION', 'Content overlaps an anchor');
      page.blocks.push(box);
      for (const child of element.querySelectorAll<HTMLElement>('[data-cell],[data-row]')) {
        const r = child.getBoundingClientRect();
        const cellLines = child.dataset.cell
          ? measureLines(child, x - rect.left, top - rect.top)
          : [];
        page.blocks.push({
          ...box,
          blockId: (child.dataset.cell ?? child.dataset.row)!,
          containerId: block.id,
          html: undefined,
          lineBoxes: cellLines,
          lines: cellLines.length
            ? cellLines.map((line) => line.text)
            : child.innerText.split('\n'),
          x: x + r.left - rect.left,
          y: top + r.top - rect.top,
          width: r.width,
          height: r.height,
        });
      }
      return box.height;
    }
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
      const index = blocks.findIndex((block) => block.id === a.blockId);
      if (index < 0 || anchorsById.has(a.blockId)) {
        issue(a.blockId, 'BROKEN_REFERENCE', 'Unknown or duplicate anchor');
        continue;
      }
      anchorsById.set(a.blockId, a);
      measure.style.width = a.width + 'px';
      measure.replaceChildren(nodes[index]);
      emit(blocks[index], nodes[index], get(a.page), a.x, a.y, a.width, -1, a.height);
    }

    // Range boundaries keep nested marks and links intact. A formula is one indivisible run.
    function splitText(node: HTMLElement, room: number) {
      const points: { node: Node; offset: number; word: boolean }[] = [];
      function walk(parent: Node) {
        Array.from(parent.childNodes).forEach((child, index) => {
          if (child.nodeType === Node.TEXT_NODE) {
            for (const part of segmenter.segment(child.textContent ?? ''))
              points.push({
                node: child,
                offset: part.index + part.segment.length,
                word: /\s/u.test(part.segment),
              });
          } else if (child instanceof Element && child.matches('br,.math,img,input,sup'))
            points.push({ node: parent, offset: index + 1, word: true });
          else walk(child);
        });
      }
      walk(node);
      if (points.length < 2) return;
      function slice(n: number, rest = false) {
        const p = points[n - 1],
          r = document.createRange();
        r.selectNodeContents(node);
        if (rest) r.setStart(p.node, p.offset);
        else r.setEnd(p.node, p.offset);
        const copy = node.cloneNode(false) as HTMLElement;
        copy.append(r.cloneContents());
        return copy;
      }
      let lo = 0,
        hi = points.length;
      while (lo + 1 < hi) {
        const mid = Math.floor((lo + hi) / 2);
        const candidate = slice(mid);
        measure.replaceChildren(candidate);
        if (candidate.getBoundingClientRect().height <= room + 0.001) lo = mid;
        else hi = mid;
      }
      if (!lo) return;
      let boundary = lo;
      while (boundary > 0 && !points[boundary - 1].word) boundary--;
      if (boundary > lo * 0.65) lo = boundary;
      return [slice(lo), slice(lo, true)];
    }

    // Only split between row groups. A rowspan can connect several consecutive rows.
    function splitTable(node: HTMLElement, room: number) {
      const body = node.querySelector('tbody')!;
      const rows = Array.from(body.rows);
      const start = node.getBoundingClientRect().top;
      let last = 0,
        end = 0;
      for (const [index, row] of rows.entries()) {
        for (const cell of Array.from(row.cells)) end = Math.max(end, index + cell.rowSpan);
        if (row.getBoundingClientRect().bottom - start + 0.5 > room) break;
        if (index + 1 >= end) last = index + 1;
      }
      if (!last || last === rows.length) return;
      const tail = node.cloneNode(true) as HTMLElement;
      tail.querySelector('tbody')!.replaceChildren(...rows.slice(last));
      return [node, tail];
    }
    const breaks = new Set(settings.breakBefore);
    for (const [index, block] of blocks.entries()) {
      if (anchorsById.has(block.id)) continue;
      if (breaks.has(block.id) && (column || y > m.top)) advance(true);
      let node: HTMLElement | undefined = nodes[index];
      while (node) {
        const pos = position();
        const room = pos.limit - y;
        if (pos.width <= 0 || room < lineHeight - 0.001) {
          y = pos.limit;
          if (y >= bottom - 0.001) advance();
          continue;
        }
        measure.style.width = pos.width + 'px';
        measure.replaceChildren(node);
        const table: HTMLTableElement | null = node.querySelector('table');
        if (table) {
          const cols = Array.from(table.querySelectorAll('col'));
          const total = cols.reduce(
            (sum, c) => sum + (parseFloat(c.style.width) || pos.width / cols.length),
            0,
          );
          if (total > pos.width)
            for (const c of cols)
              if (c.style.width) c.style.width = (parseFloat(c.style.width) * 100) / total + '%';
        }
        const img = node.querySelector('img');
        if (img && img.naturalWidth && !img.style.aspectRatio) {
          const cap = node.querySelector('figcaption')?.getBoundingClientRect().height ?? 0;
          img.style.maxHeight = Math.max(lineHeight, available - cap) + 'px';
          img.style.objectFit = 'contain';
        }
        const size = node.getBoundingClientRect();
        let remainder: HTMLElement | undefined;
        if (size.height > room + 0.001) {
          const parts: HTMLElement[] | undefined = table
            ? splitTable(node, room)
            : block.atomic
              ? undefined
              : splitText(node, room);
          if (parts) {
            node = parts[0];
            remainder = parts[1];
            measure.replaceChildren(node);
          } else if (y > m.top || pos.limit < bottom || pos.width < col - 0.01) {
            y = pos.limit;
            if (y >= bottom - 0.001) advance();
            continue;
          } else {
            measure.replaceChildren(node);
            issue(block.id, 'OVERFLOW', 'Indivisible content scaled to fit page');
            node.style.zoom = String(room / size.height);
          }
        }
        y += emit(block, node, pos.page, pos.x, y, pos.width, column);
        node = remainder;
        if (node) {
          y = pos.limit;
          if (y >= bottom - 0.001) advance();
        }
      }
    }
    return { settings, pages, diagnostics, metrics: 'browser' };
  } finally {
    for (const face of faces) document.fonts.delete(face);
    host.remove();
  }
}
