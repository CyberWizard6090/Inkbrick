import type { Editor } from '@inkbrick/engine';

type Point = { blockId: string; offset: number };
type Span = { id: string; start: number; offsets: number[]; ends: number[] };

const editable = new Set([
  'block:paragraph',
  'block:heading',
  'block:list',
  'block:quote',
  'block:code',
  'block:table-cell',
]);

// The textarea counts LF and UTF-16 offsets. Bound each search to the actual
// serialized block so repeated paragraphs and front matter stay distinct.
export function markdownPositions(editor: Editor) {
  const spans: Span[] = [];
  editor.markdown!.read(editor.document, (id, normalized, base) => {
    let cursor = 0;
    function collect(blockId: string) {
      const block = editor.document.getBlock(blockId);
      if (!block) return;
      if (block.content.length || editable.has(block.flavour)) {
        const offsets: number[] = [];
        const ends: number[] = [];
        if (block.flavour === 'block:list') {
          const marker = /^\s*(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/.exec(
            normalized.slice(cursor),
          );
          if (marker) cursor += marker[0].length;
        }
        for (const node of block.content) {
          const value = node.insert;
          const exact = normalized.indexOf(value, cursor);
          if (exact >= 0 && !/&#(?:32|9);|<br>/.test(normalized.slice(cursor, exact))) {
            for (let i = 0; i < value.length; i++) {
              offsets.push(exact + i);
              ends.push(exact + i + 1);
            }
            cursor = exact + value.length;
          } else {
            for (let i = 0; i < value.length; i++) {
              const char = value[i];
              const entity =
                char === ' ' ? '&#32;' : char === '\t' ? '&#9;' : char === '\n' ? '<br>' : '';
              if (entity && normalized.startsWith(entity, cursor)) {
                offsets.push(cursor);
                cursor += entity.length;
              } else {
                const found = normalized.slice(cursor, cursor + 128).indexOf(char);
                if (found >= 0) cursor += found;
                offsets.push(cursor);
                cursor = Math.min(normalized.length, cursor + 1);
              }
              ends.push(cursor);
            }
          }
          if (node.attributes?.link && normalized.startsWith('](', cursor)) {
            const end = normalized.indexOf(')', cursor + 2);
            if (end >= 0) cursor = end + 1;
          }
        }
        offsets.push(ends.at(-1) ?? cursor);
        spans.push({ id: blockId, start: base, offsets, ends });
      }
      for (const child of block.children) collect(child);
    }
    collect(id);
  });
  function offset(point: Point, end: boolean) {
    const span = spans.find((item) => item.id === point.blockId);
    if (!span) return 0;
    const pos = Math.min(span.offsets.length - 1, point.offset);
    return span.start + (end && pos > 0 ? span.ends[pos - 1] : span.offsets[pos]);
  }
  function point(index: number) {
    let best: Point | undefined;
    let distance = Infinity;
    for (const span of spans) {
      const relative = index - span.start;
      const last = span.offsets.length - 1;
      const gap = Math.max(0, span.offsets[0] - relative, relative - span.offsets[last]);
      if (gap >= distance) continue;
      distance = gap;
      const found =
        relative >= span.offsets[last]
          ? last
          : span.offsets.findIndex((value) => value >= relative);
      best = { blockId: span.id, offset: found };
      if (!gap) break;
    }
    return best;
  }
  return { offset, point };
}
