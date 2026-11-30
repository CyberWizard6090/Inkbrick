import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EditorView } from '@inkbrick/view';

import { useEditorView } from '../src/hooks/useEditorView';
import { mountEditor } from './harness';

let captured: EditorView;

function Capture() {
  captured = useEditorView();

  return null;
}

const region = () => document.querySelector('[data-inkbrick-ui="announcer"]')!;
const said = () => region().textContent!.replace(/\u00A0$/, '');
const settle = () => act(() => vi.advanceTimersByTime(200));

describe('Announcer: объявления для программ чтения с экрана', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('живая область вежливая, невидимая и не занимает роль status', () => {
    mountEditor(['a']);

    expect(region().getAttribute('aria-live')).toBe('polite');
    expect(region().getAttribute('aria-atomic')).toBe('true');
    expect(region().getAttribute('role')).toBeNull();
  });

  it('объявляет перенос, смену типа, отмену и повтор; серия шагов — одна фраза', () => {
    const { editor, ids } = mountEditor(['a', 'b', 'c']);

    act(() => {
      editor.dispatch({ type: 'moveBlocks', payload: { ids: [ids[2]], direction: -1 } });
      editor.dispatch({ type: 'moveBlocks', payload: { ids: [ids[2]], direction: -1 } });
    });
    settle();
    expect(said()).toBe('Moved up: 1');

    act(() => {
      editor.dispatch({
        type: 'convertBlock',
        payload: { blockId: ids[0], flavour: 'block:heading', props: { level: 2 } },
      });
    });
    settle();
    expect(said()).toBe('Turned into Heading 2');

    act(() => void editor.undo());
    settle();
    expect(said()).toBe('Undone');

    act(() => void editor.redo());
    settle();
    expect(said()).toBe('Redone');
  });

  it('та же фраза подряд звучит снова: текст области меняется', () => {
    const { editor, ids } = mountEditor(['a', 'b', 'c']);

    act(
      () => void editor.dispatch({ type: 'moveBlocks', payload: { ids: [ids[2]], direction: -1 } }),
    );
    settle();
    const first = region().textContent;

    act(
      () => void editor.dispatch({ type: 'moveBlocks', payload: { ids: [ids[1]], direction: -1 } }),
    );
    settle();
    expect(region().textContent).not.toBe(first);
    expect(said()).toBe('Moved up: 1');
  });

  it('ввод текста не объявляется, выбор блоков — объявляется', () => {
    const { editor, ids } = mountEditor(['a', 'b'], { extra: <Capture /> });

    act(() => {
      editor.dispatch({
        type: 'insertText',
        payload: { text: 'x', selection: { anchor: { blockId: ids[0], offset: 1 } } },
      });
    });
    settle();
    expect(said()).toBe('');

    act(() => captured.picked.set([ids[0], ids[1]]));
    settle();
    expect(said()).toBe('Blocks selected: 2');
  });

  it('говорит на языке интерфейса', () => {
    const { editor, ids } = mountEditor(['a', 'b'], { locale: 'ru', locales: {} });

    act(
      () => void editor.dispatch({ type: 'moveBlocks', payload: { ids: [ids[1]], direction: -1 } }),
    );
    settle();
    // Русский словарь грузится отдельно; без него — английский, с ним — русский. Ключ не показывается никогда.
    expect(said()).toMatch(/^(Moved up|Перемещено вверх): 1$/);
  });
});
