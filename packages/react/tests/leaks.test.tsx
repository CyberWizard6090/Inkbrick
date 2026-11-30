import { runInNewContext } from 'node:vm';
import { setFlagsFromString } from 'node:v8';

import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { columnsBlocks, tableBlocks, toggleBlocks } from '../src';
import { mountEditor } from './harness';

/*
 * Утечки: редактор, который смонтировали и убрали, не должен оставлять после себя обработчики на `window` и
 * `document` (они переживают размонтирование и копятся при каждом переходе между страницами) и должен освобождаться
 * сборщиком мусора (иначе документ и история остаются в памяти).
 */

afterEach(cleanup);

type Listener = EventListenerOrEventListenerObject;

/** Считает живые обработчики на `target`: добавленные минус снятые (по типу, функции и фазе). */
function trackListeners(target: EventTarget) {
  const live = new Map<string, number>();
  const add = target.addEventListener.bind(target);
  const remove = target.removeEventListener.bind(target);
  const ids = new WeakMap<object, number>();
  let nextId = 0;
  const keyOf = (type: string, listener: Listener, options?: boolean | AddEventListenerOptions) => {
    if (!ids.has(listener)) ids.set(listener, ++nextId);

    const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);

    return `${type}#${ids.get(listener)}#${capture}`;
  };

  target.addEventListener = ((
    type: string,
    listener: Listener | null,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (listener) {
      const key = keyOf(type, listener, options);

      // Повторное добавление той же пары браузер игнорирует.
      live.set(key, 1);
    }

    return add(type, listener, options);
  }) as typeof target.addEventListener;
  target.removeEventListener = ((
    type: string,
    listener: Listener | null,
    options?: boolean | EventListenerOptions,
  ) => {
    if (listener) live.delete(keyOf(type, listener, options));

    return remove(type, listener, options);
  }) as typeof target.removeEventListener;

  return {
    count: () => live.size,
    types: () => [...new Set([...live.keys()].map((key) => key.split('#')[0]))].sort(),
    restore() {
      target.addEventListener = add;
      target.removeEventListener = remove;
    },
  };
}

function collectGarbage() {
  setFlagsFromString('--expose-gc');

  const gc = runInNewContext('gc') as () => void;

  gc();
}

const BLOCKS = [...tableBlocks, ...columnsBlocks, ...toggleBlocks];

/** Используем редактор так, как его используют: ввод, выбор, контекстное меню, перетаскивание, поиск. */
function useIt(mounted: ReturnType<typeof mountEditor>) {
  const { editor, ids, root, caret, type, key } = mounted;

  caret(ids[0], 0);
  type('x');
  key('a', { ctrl: true });
  key('ArrowDown', { shift: true });
  fireEvent.contextMenu(root.querySelector('.editable')!);
  fireEvent.pointerDown(root, { button: 0, clientX: 5, clientY: 5 });
  fireEvent.pointerMove(window, { clientX: 20, clientY: 20 });
  fireEvent.pointerUp(window);
  fireEvent.keyDown(root, { key: 'Escape' });
  act(() => void editor.undo());
}

describe('a mounted and unmounted editor leaves nothing behind', () => {
  it('leaves no listeners on window and document, however many times it is mounted', () => {
    const win = trackListeners(window);
    const doc = trackListeners(document);

    try {
      // Один прогон до замера: одноразовые общие обработчики (подсказки, ленивые чанки) ставятся при первом показе
      // и живут всю страницу — это не утечка. Растущее с каждым монтированием — утечка.
      const warm = mountEditor(['one', 'two', 'three'], { blocks: BLOCKS });

      useIt(warm);
      warm.unmount();
      cleanup();

      const before = { win: win.count(), doc: doc.count() };

      for (let i = 0; i < 10; i++) {
        const mounted = mountEditor(['one', 'two', 'three'], { blocks: BLOCKS });

        useIt(mounted);
        mounted.unmount();
        cleanup();
      }

      expect({ win: win.count(), doc: doc.count() }).toEqual(before);
    } finally {
      win.restore();
      doc.restore();
    }
  });

  it('lets the garbage collector free the editor and its document after unmount', async () => {
    const refs: WeakRef<object>[] = [];

    // Каждый редактор живёт в своей функции: локальные переменные цикла не должны его удерживать.
    const mountOnce = () => {
      const mounted = mountEditor(['one', 'two'], { blocks: BLOCKS });

      useIt(mounted);
      refs.push(new WeakRef(mounted.editor), new WeakRef(mounted.editor.document));
      cleanup();
    };

    for (let i = 0; i < 5; i++) mountOnce();

    // Выделение окна — сам jsdom, а не редактор: оно держит узлы последнего документа, пока его не сбросят.
    window.getSelection()!.removeAllRanges();

    // Сборщик мусора работает не мгновенно: несколько проходов с паузами.
    for (let attempt = 0; attempt < 10 && refs.some((ref) => ref.deref()); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      collectGarbage();
    }

    expect(refs.map((ref, i) => (ref.deref() ? i : -1)).filter((i) => i >= 0)).toEqual([]);
  });
});
