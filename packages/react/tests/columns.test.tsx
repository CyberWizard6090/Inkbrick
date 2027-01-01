import { createTranslator, resolveMessages } from '@inkbrick/locales';
import { buildBlockActions } from '../src/block-handle/actions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';

import type { CaretResult } from '@inkbrick/engine';
import type { EditorView } from '@inkbrick/view';

import { columnsBlocks } from '../src';
import { getBlockDrag } from '../src/block-handle/blockDrag';
import { useEditorView } from '../src/hooks/useEditorView';
import { mountEditor } from './harness';

beforeEach(() => {
  document.elementFromPoint = () => null;
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'elementFromPoint');
  cleanup();
});

function mountColumns(props: Parameters<typeof mountEditor>[1] = {}) {
  let view!: EditorView;
  function Capture() {
    view = useEditorView();
    return null;
  }
  const mounted = mountEditor(['before'], { blocks: columnsBlocks, extra: <Capture />, ...props });
  const { editor, ids, root } = mounted;
  let caret!: CaretResult;

  act(() => {
    caret = editor.dispatch({
      type: 'insertBlock',
      payload: { flavour: 'block:columns', afterId: ids[0], props: { ratios: [1, 1, 1] } },
    }) as CaretResult;
  });

  const get = (id: string) => editor.document.getBlock(id)!;
  const columnsId = get(get(caret.blockId).parentId!).parentId!;
  const columns = root.querySelector<HTMLElement>('[data-inkbrick-block="columns"]')!;
  const columnIds = () => get(columnsId).children;
  const divider = (index: number) =>
    root.querySelectorAll<HTMLElement>('[data-inkbrick-part="divider"]')[index];
  const tool = (label: RegExp) =>
    buildBlockActions(
      editor,
      view,
      caret.blockId,
      [],
      createTranslator(resolveMessages({})),
    ).actions.find((action) => label.test(action.title))!;
  const ratios = () => get(columnsId).props.ratios;

  return { ...mounted, columnsId, columns, columnIds, divider, tool, ratios, get };
}

describe('columns', () => {
  it('renders a grid of columns, each with its blocks, and a divider between neighbours only', () => {
    const t = mountColumns();

    expect(t.root.querySelectorAll('[data-inkbrick-block="column"]')).toHaveLength(3);
    expect(t.root.querySelectorAll('[data-inkbrick-part="divider"]')).toHaveLength(2);
    expect(t.columns.style.getPropertyValue('--inkbrick-columns')).toBe(
      `minmax(0, ${1 / 3}fr) minmax(0, ${1 / 3}fr) minmax(0, ${1 / 3}fr)`,
    );
  });

  it('gives every divider its width as a percentage for assistive technology', () => {
    const t = mountColumns();

    expect(t.divider(0).getAttribute('aria-valuenow')).toBe('33');
    expect(t.divider(0).getAttribute('aria-valuemin')).toBe('8');

    act(() => {
      t.editor.dispatch({
        type: 'setColumnRatios',
        payload: { blockId: t.columnsId, ratios: [1, 2, 1] },
      } as never);
    });

    expect(t.divider(0).getAttribute('aria-valuenow')).toBe('25');
    expect(t.divider(1).getAttribute('aria-valuenow')).toBe('50');
  });

  it('follows the ratios', () => {
    const t = mountColumns();

    act(() => {
      t.editor.dispatch({
        type: 'setColumnRatios',
        payload: { blockId: t.columnsId, ratios: [1, 2, 1] },
      } as never);
    });

    expect(t.columns.style.getPropertyValue('--inkbrick-columns')).toBe(
      'minmax(0, 0.25fr) minmax(0, 0.5fr) minmax(0, 0.25fr)',
    );
  });

  it('the block menu adds a column, removes the last one and turns the columns into plain blocks', () => {
    const t = mountColumns();

    act(() => void t.tool(/Add a column/).run());
    expect(t.columnIds()).toHaveLength(4);

    act(() => void t.tool(/Remove the last column/).run());
    expect(t.columnIds()).toHaveLength(3);

    act(() => void t.tool(/plain blocks/).run());
    expect(t.editor.document.getBlock(t.columnsId)).toBeUndefined();
    expect(t.root.querySelector('[data-inkbrick-block="columns"]')).toBeNull();
  });

  it('adding stops at six columns', () => {
    const t = mountColumns();

    for (let i = 0; i < 5; i++) {
      if (!t.tool(/Add a column/).disabled) act(() => void t.tool(/Add a column/).run());
    }

    expect(t.columnIds()).toHaveLength(6);
    expect(t.tool(/Add a column/).disabled).toBe(true);
  });

  it('dragging a divider previews the widths and writes them in one undo step', () => {
    const t = mountColumns();
    const widths = new Map<string, number>(t.columnIds().map((id) => [id, 300]));

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const width = widths.get(this.getAttribute('data-block-id') ?? '') ?? 0;

      return new DOMRect(0, 0, width, 20);
    });

    act(() => void fireEvent.pointerDown(t.divider(0), { button: 0, clientX: 300 }));
    act(
      () =>
        void document.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 390 })),
    );

    expect(t.columns.style.getPropertyValue('--inkbrick-columns')).toContain('0.4333');

    act(() => void document.dispatchEvent(new MouseEvent('pointerup', { bubbles: true })));

    expect(t.ratios()).toEqual([0.433, 0.233, 0.333]);

    act(() => void t.editor.undo());
    expect(t.ratios()).toEqual([1, 1, 1]);
  });

  it('a divider cannot squeeze a column away', () => {
    const t = mountColumns();
    const widths = new Map<string, number>(t.columnIds().map((id) => [id, 300]));

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return new DOMRect(0, 0, widths.get(this.getAttribute('data-block-id') ?? '') ?? 0, 20);
    });

    act(() => void fireEvent.pointerDown(t.divider(0), { button: 0, clientX: 300 }));
    act(
      () =>
        void document.dispatchEvent(
          new MouseEvent('pointermove', { bubbles: true, clientX: -9000 }),
        ),
    );
    act(() => void document.dispatchEvent(new MouseEvent('pointerup', { bubbles: true })));

    expect(Math.min(...(t.ratios() as number[]))).toBeGreaterThanOrEqual(0.08);
  });

  it('arrow keys on a divider move it', () => {
    const t = mountColumns();
    const widths = new Map<string, number>(t.columnIds().map((id) => [id, 300]));

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return new DOMRect(0, 0, widths.get(this.getAttribute('data-block-id') ?? '') ?? 0, 20);
    });

    act(() => void fireEvent.keyDown(t.divider(1), { key: 'ArrowRight' }));

    const [a, b, c] = t.ratios() as number[];

    expect(a).toBeCloseTo(1 / 3, 2);
    expect(b).toBeGreaterThan(c);
  });

  it('read-only: no dividers, no toolbar', () => {
    const t = mountColumns();

    act(() => t.editor.setReadOnly(true));

    expect(t.root.querySelector('[data-inkbrick-part="divider"]')).toBeNull();
    expect(t.root.querySelector('[data-inkbrick-part="toolbar"]')).toBeNull();
    expect(t.root.querySelectorAll('[data-inkbrick-block="column"]')).toHaveLength(3);
  });
});

describe('moving picked blocks into columns', () => {
  let captured: EditorView | null = null;

  function Capture() {
    captured = useEditorView();

    return null;
  }

  it('refuses a target that lies inside one of the moved blocks (it would land inside itself)', () => {
    const { editor, ids } = mountEditor(['a'], { blocks: columnsBlocks, extra: <Capture /> });
    let caret!: CaretResult;

    act(() => {
      caret = editor.dispatch({
        type: 'insertBlock',
        payload: { flavour: 'block:columns', afterId: ids[0], props: { ratios: [1, 1] } },
      }) as CaretResult;
    });

    const inside = caret.blockId;
    const columnsId = editor.document.getBlock(
      editor.document.getBlock(inside)!.parentId!,
    )!.parentId!;

    // Выбраны «a» и блок колонок; цель — абзац внутри этих колонок. Первый шаг (a в колонку) прошёл бы, а перенос
    // самих колонок внутрь себя движок молча отклонил бы: перенос наполовину.
    act(() => captured!.picked.set([ids[0], columnsId], ids[0], columnsId));

    const snapshot = JSON.stringify(editor.serialize());
    const drag = getBlockDrag(editor, captured!);

    expect(drag.moveToSide(ids[0], inside, 'right')).toBe(false);
    expect(JSON.stringify(editor.serialize())).toBe(snapshot);

    // Один «a» — можно: он встаёт в новую колонку рядом.
    act(() => captured!.picked.set([ids[0]], ids[0], ids[0]));

    let moved = false;

    act(() => {
      moved = drag.moveToSide(ids[0], inside, 'right');
    });
    expect(moved).toBe(true);
  });
});
