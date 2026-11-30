import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { z, type BlockSchema } from '@inkbrick/document';
import type { CaretResult } from '@inkbrick/engine';

import { defineBlock, type CustomBlockViewProps } from '../src';
import { allowConsole, expectConsole } from '../../../tests/support/strictConsole';
import { preloadContextMenu } from '../src/context-menu/ContextMenuHost';
import { preloadFormulaPalette } from '../src/formula/LazyFormulaPalette';
import { mountEditor } from './harness';

// Другие ленивые чанки DocumentView грузит при монтировании: загружаем их заранее, чтобы не оборвать при завершении теста.
beforeAll(async () => {
  await Promise.all([preloadContextMenu(), preloadFormulaPalette()]);
});

afterEach(cleanup);

type FragileProps = { broken: boolean };

const schema: BlockSchema = {
  flavour: 'test:fragile',
  name: 'Fragile',
  icon: 'list',
  version: 1,
  propsSchema: z.object({ broken: z.boolean().default(false) }),
  allowedParents: ['block:note'],
  allowedChildren: [],
  commands: [],
  shortcuts: [],
  rendererHint: 'fragile',
};

function FragileView({ block }: CustomBlockViewProps<FragileProps>) {
  if (block.props.broken) throw new Error('Boom from a custom block');

  return <div data-fragile={block.id}>fine</div>;
}

const fragile = defineBlock<FragileProps>({ schema, component: FragileView });

describe('a block that throws while rendering', () => {
  it('shows a placeholder, leaves the other blocks working, and renders again once the block is fixed', () => {
    // React и сама библиотека сообщают об ошибке в консоль: это ожидаемо, а любое другое сообщение уронило бы тест.
    expectConsole(/Boom from a custom block|The above error occurred in the <FragileView>/);

    const mounted = mountEditor(['before', 'after'], { blocks: [fragile] });
    const { editor, ids, root, type, caret } = mounted;
    let blockId = '';

    act(() => {
      blockId = (
        editor.dispatch({
          type: 'insertBlock',
          payload: { flavour: 'test:fragile', afterId: ids[0], props: { broken: true } },
        }) as CaretResult
      ).blockId;
    });

    const placeholder = root.querySelector('[data-inkbrick-block="failed"]');

    expect(placeholder?.getAttribute('data-failed-flavour')).toBe('test:fragile');
    expect(root.querySelector('[data-fragile]')).toBeNull();
    // Остальные блоки на месте и работают.
    expect(root.textContent).toContain('before');
    expect(root.textContent).toContain('after');
    caret(ids[1], 5);
    type('!');
    expect(editor.engine.inline.toPlainText(editor.document.getBlock(ids[1])!.content)).toBe(
      'after!',
    );

    // Блок починили: на его месте снова настоящий компонент.
    act(() => {
      editor.dispatch({
        type: 'setBlockProps',
        payload: { blockId, props: { broken: false } },
      });
    });

    expect(root.querySelector('[data-inkbrick-block="failed"]')).toBeNull();
    expect(root.querySelector(`[data-fragile="${blockId}"]`)?.textContent).toBe('fine');
  });
});

describe('a code highlighter that fails', () => {
  it('shows the code as plain text and keeps editing alive when a custom highlighter throws', () => {
    expectConsole(/The code highlighter failed/);

    const { editor, ids, root } = mountEditor(['const x = 1;'], {
      highlighter: () => {
        throw new Error('highlighter exploded');
      },
    });

    act(() => {
      editor.dispatch({
        type: 'convertBlock',
        payload: { blockId: ids[0], flavour: 'block:code', props: { language: 'javascript' } },
      });
    });

    const code = root.querySelector<HTMLElement>(`.editable[data-id="${ids[0]}"]`)!;

    expect(code.textContent).toBe('const x = 1;');
    expect(code.querySelector('[data-inkbrick-token]')).toBeNull();
  });

  it('does not leave an unhandled rejection when the default highlighter chunk fails to load, and tries again', async () => {
    vi.resetModules();
    vi.doMock('@inkbrick/dom/code-highlight', () => {
      throw new Error('chunk failed');
    });

    const unhandled = vi.fn();

    process.on('unhandledRejection', unhandled);

    const { lazyHighlightCode, isDefaultHighlighterLoaded } =
      await import('../src/code/lazyHighlight');

    expect(lazyHighlightCode('const x', 'javascript')).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(unhandled).not.toHaveBeenCalled();
    expect(isDefaultHighlighterLoaded()).toBe(false);

    // Сеть вернулась: следующая попытка загружает чанк.
    vi.doUnmock('@inkbrick/dom/code-highlight');
    vi.resetModules();

    const again = await import('../src/code/lazyHighlight');

    await again.loadDefaultHighlighter();
    expect(again.isDefaultHighlighterLoaded()).toBe(true);
    process.off('unhandledRejection', unhandled);
  });
});

describe('a lazy chunk that fails to load', () => {
  it('gives no unhandled rejection to a caller that does not wait, and loads on the next try', async () => {
    const { lazyModule } = await import('../src/ui/lazy');
    const unhandled = vi.fn();
    let attempts = 0;
    const module = lazyModule(async () => {
      attempts++;

      if (attempts === 1) throw new Error('network down');

      return 'loaded';
    });

    process.on('unhandledRejection', unhandled);

    void module.preload();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(unhandled).not.toHaveBeenCalled();
    expect(module.get()).toBeUndefined();

    await expect(module.preload()).resolves.toBe('loaded');
    expect(module.get()).toBe('loaded');
    process.off('unhandledRejection', unhandled);
  });
});

describe('onError of the provider', () => {
  it('receives a block that threw and a highlighter that threw, instead of the console', () => {
    // Свой вывод библиотека заменяет на onError; ошибку, пойманную границей, всё равно печатает сам React.
    allowConsole(/Boom from a custom block|The above error occurred in the <FragileView>/);

    const calls: Array<[string, string, string]> = [];
    const onError = (error: unknown, info: { source: string; flavour: string }) =>
      calls.push([(error as Error).message, info.source, info.flavour]);

    const { editor, ids } = mountEditor(['const x = 1;'], {
      blocks: [fragile],
      onError,
      highlighter: () => {
        throw new Error('highlighter exploded');
      },
    });

    act(() => {
      editor.dispatch({
        type: 'convertBlock',
        payload: { blockId: ids[0], flavour: 'block:code', props: { language: 'javascript' } },
      });
      editor.dispatch({
        type: 'insertBlock',
        payload: { flavour: 'test:fragile', afterId: ids[0], props: { broken: true } },
      });
    });

    expect(calls).toContainEqual(['highlighter exploded', 'highlighter', 'block:code']);
    expect(calls).toContainEqual(['Boom from a custom block', 'block', 'test:fragile']);
  });
});
