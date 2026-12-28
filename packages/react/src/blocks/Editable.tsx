import type { CSSProperties as InlineStyle } from 'react';
import { useRef, useState, useSyncExternalStore } from 'react';
import { useIsomorphicLayoutEffect } from '../hooks/useIsomorphicLayoutEffect';

import type { BaseBlock } from '@inkbrick/document';

import {
  readDocSelection,
  renderCode,
  renderCodeToString,
  renderInline,
  renderInlineToString,
} from '@inkbrick/view';
import { useEditor } from '../hooks/useEditor';
import { useEditorView } from '../hooks/useEditorView';
import { useServerRendered } from '../hooks/useServerRendered';
import { useReadOnly } from '../hooks/useReadOnly';
import { useT } from '../hooks/useT';
import { isDefaultHighlighterLoaded, subscribeDefaultHighlighter } from '../code/lazyHighlight';
import { getFootnoteIndex } from '@inkbrick/engine/internal';
import { useEditorUI } from '../ui/EditorUIContext';

export interface EditableProps {
  readonly block: BaseBlock;
  /**
   * Собственная подсказка пустого блока (показывается всегда, пока блок пуст). Не нужна: по умолчанию редактор
   * сам показывает одну общую подсказку («Нажмите / …») в пустом блоке, где стоит каретка.
   */
  readonly placeholder?: string;
}

/**
 * Текст блока. Сам по себе не является contenteditable: редактируемым элементом
 * служит корень `<DocumentView>`, благодаря чему выделение может охватывать несколько блоков.
 * Содержимое рисуется из `block.content`, а ввод обрабатывается корнем через движок.
 *
 * Атрибуты для стилизации: `data-empty`, `data-focused` (каретка в этом блоке), `data-hint` (текст общей
 * подсказки; есть только там, где работает slash-меню), `data-placeholder` (своя подсказка, если задана).
 */
export function Editable({ block, placeholder }: EditableProps) {
  const ref = useRef<HTMLDivElement>(null);
  const view = useEditorView();
  const editor = useEditor();
  const t = useT();
  const readOnly = useReadOnly();
  const { slashItems, highlighter, formulaRenderer, onError } = useEditorUI();
  const focused = useSyncExternalStore(
    view.caret.subscribe,
    () => view.caret.has(block.id),
    () => false,
  );

  useIsomorphicLayoutEffect(() => view.register(block.id, ref.current!), [view, block.id]);

  const isCode = block.flavour === 'block:code';

  // Серверный рендер и гидратация: сервер выводит текст блока в разметку, а не оставляет пустой `<div>` до эффекта (на
  // сервере эффекты не выполняются). `true` и на сервере, и в первом кадре гидратации; в обычном клиентском рендере —
  // `false`, и этот путь ничего не стоит.
  const serverRendered = useServerRendered();
  // Разметка запоминается при первом рендере и дальше не меняется: React не трогает `innerHTML`, пока она та же, а
  // содержимое перерисовывает `renderInline` в эффекте ниже, как и раньше.
  const [initialHtml] = useState(() =>
    serverRendered
      ? isCode
        ? renderCodeToString(block.content.map((node) => node.insert).join(''))
        : renderInlineToString(block.content)
      : undefined,
  );
  // Встроенный подсветчик грузится отдельным чанком: когда он появится, блок кода перерисуется с раскраской.
  const highlighterReady = useSyncExternalStore(
    subscribeDefaultHighlighter,
    isDefaultHighlighterLoaded,
    isDefaultHighlighterLoaded,
  );
  const language = typeof block.props.language === 'string' ? block.props.language : 'plain';

  // Текст, который нарисован сейчас: перерисовка без изменения текста (пришёл подсветчик или формульный движок) не должна
  // сбрасывать каретку, которую иначе никто бы не вернул на место.
  const drawn = useRef<BaseBlock['content'] | null>(null);

  useIsomorphicLayoutEffect(() => {
    const plain = block.content.every((node) => !node.attributes);
    const root = view.getRoot();
    const kept =
      drawn.current === block.content && root && globalThis.document.activeElement === root
        ? readDocSelection(root)
        : null;
    const mine =
      kept && kept.from.blockId === block.id && kept.to.blockId === block.id ? kept : null;

    drawn.current = block.content;

    // Код — простой текст: подсветка только оборачивает его в <span data-inkbrick-token>, не меняя символов.
    if (isCode && highlighter && plain) {
      const text = block.content.map((node) => node.insert).join('');
      let tokens: ReturnType<typeof highlighter> = [];

      try {
        tokens = highlighter(text, language);
      } catch (error) {
        // Ошибка подсветчика (в том числе чужого) не должна ронять редактор: показываем текст без подсветки.
        if (onError) onError(error, { source: 'highlighter', flavour: block.flavour });
        else console.error('[@inkbrick/react] The code highlighter failed:', error);
      }

      renderCode(ref.current!, text, tokens);
    } else {
      // Индекс сносок нужен, только когда в тексте есть ссылки на них.
      const footnotes = block.content.some((node) => node.attributes?.footnote !== undefined)
        ? getFootnoteIndex(editor)
        : undefined;

      renderInline(ref.current!, block.content, { formulaRenderer, footnotes });
    }

    if (mine) view.placeSelection(mine.from, mine.to);
  }, [
    editor,
    view,
    block.content,
    isCode,
    language,
    highlighter,
    onError,
    formulaRenderer,
    highlighterReady,
  ]);

  const isEmpty = block.content.every((node) => node.insert.length === 0);

  // Подсказка про «/» уместна там, где меню открывается: не в режиме чтения, не в коде и если меню не отключено.
  const hinted =
    !readOnly &&
    slashItems.length > 0 &&
    block.flavour !== 'block:code' &&
    editor.schema.getBlockSchema(block.flavour)?.isolating !== true;

  return (
    <div
      ref={ref}
      className="editable"
      style={
        typeof block.props.lineHeight === 'number'
          ? ({
              lineHeight: block.props.lineHeight,
              '--inkbrick-leading': block.props.lineHeight,
            } as InlineStyle)
          : undefined
      }
      data-inkbrick-part="content"
      data-id={block.id}
      data-empty={isEmpty}
      data-focused={focused || undefined}
      data-hint={hinted ? t('editor.hint') : undefined}
      data-placeholder={placeholder}
      // Код не проверяется на орфографию: подчёркивание имён и ключевых слов только мешало бы.
      spellCheck={isCode ? false : undefined}
      dangerouslySetInnerHTML={initialHtml === undefined ? undefined : { __html: initialHtml }}
    />
  );
}
