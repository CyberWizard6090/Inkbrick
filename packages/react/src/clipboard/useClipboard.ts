import { useEffect, type RefObject } from 'react';

import { isSafeImageUrl } from '@inkbrick/document';
import { FRAGMENT_MIME } from '@inkbrick/engine';
import { readDocSelection, type DocSelection } from '@inkbrick/view';

import { blockAtPoint, blockElement, probePoint, rowRect } from '../block-handle/geometry';
import { useEditor } from '../hooks/useEditor';
import { useEditorView } from '../hooks/useEditorView';
import { isExternalImageUrl } from '../images/external';
import { insertImageFiles, topLevelBlockId } from '../images/insertImages';
import { isAcceptedImage } from '../images/upload';
import { useEditorUI } from '../ui/EditorUIContext';
import { lazyModule } from '../ui/lazy';
import './htmlParserModule';
import type { ClipboardSnapshot } from './snapshot';

/** Перетаскивание картинок снаружи: место вставки и разбор картинок с сайтов — отдельный чанк (грузится при первом переносе). */
const externalDrop = lazyModule(() => import('../images/externalDrop'));

/**
 * Копирование и вставка — отдельный чанк, он грузится сразу после монтирования редактора. Копирование в первые мгновения
 * до его прихода делает браузер; вставка ждёт чанк и ложится на то же место.
 */
const clipboard = lazyModule(() => import('./clipboardHandlers'), { soon: true });

// Загрузка начинается уже при разборе основного бандла, параллельно с первой отрисовкой, а не после неё: копировать и
// вырезать можно, только когда чанк пришёл (данные в буфер пишутся прямо в событии), и окно до этого должно быть как
// можно короче. На сервере (SSR) чанк не нужен.
if (typeof window !== 'undefined') void clipboard.preload();

/**
 * Текстовое поле внутри пользовательского компонента (подпись картинки, свои input) работает с буфером как обычно.
 * Смотрим на сфокусированный элемент: у события copy цель может быть кнопкой, внутри которой начинается
 * выделение (значок callout, панель картинки), и это не повод отказываться от копирования блоков.
 */
function isForeignControl(_target: EventTarget | null): boolean {
  const active = document.activeElement;

  return (
    active instanceof Element &&
    active.closest('input, textarea, select, [data-inkbrick-ignore-input]') !== null
  );
}

/**
 * Копирование, вырезание и вставка.
 *
 * Копирование кладёт в буфер три формата: простой текст, семантический HTML (для Word, Docs, почты) и точный
 * фрагмент Inkbrick (типы, props, вложенность — для вставки в другой Inkbrick). Вставка выбирает лучший из доступных:
 * точный фрагмент → HTML → простой текст. `Ctrl/Cmd+Shift+V` вставляет только текст. Всё, что пришло из
 * буфера, считается недоверенным и проверяется. Копирование работает и в режиме только чтения.
 */
export function useClipboard(ref: RefObject<HTMLElement | null>, readOnly: boolean) {
  const editor = useEditor();
  const view = useEditorView();
  const { images, slashItems } = useEditorUI();

  useEffect(() => {
    const root = ref.current;

    if (!root) return;

    let plainNext = false;
    let plainTimer: ReturnType<typeof setTimeout> | undefined;

    const context = { editor, view, root, images, slashItems, readOnly };
    let handlers:
      ReturnType<typeof import('./clipboardHandlers').createClipboardHandlers> | undefined;
    const ready = () => {
      const module = clipboard.get();

      if (module) handlers ??= module.createClipboardHandlers(context);

      return handlers;
    };

    const onPaste = (event: ClipboardEvent) => {
      if (isForeignControl(event.target)) return;

      event.preventDefault();

      const data = event.clipboardData;
      const selection = readDocSelection(root);
      const plainOnly = plainNext;

      plainNext = false;

      if (readOnly || !data || !selection) return;

      // Что в буфере, читается сразу: после события браузер его не отдаёт.
      const snapshot: ClipboardSnapshot = {
        text: data.getData('text/plain'),
        html: data.getData('text/html'),
        json: data.getData(FRAGMENT_MIME),
        files: [...data.files],
      };
      const now = ready();

      if (now) {
        now.paste(snapshot, selection, plainOnly);
        return;
      }

      // Чанк ещё не пришёл (вставка в первые мгновения): вставка ложится туда же, куда легла бы сразу.
      void clipboard.preload().then(() => {
        const target: DocSelection | null =
          readDocSelection(root) ??
          (editor.store.getBlock(selection.from.blockId) ? selection : null);

        if (target && !editor.readOnly) ready()!.paste(snapshot, target, plainOnly);
      });
    };

    const onKeyDown = (event: KeyboardEvent) => {
      // В режиме чтения Backspace на документе ничего не делает (в WebKit он иначе уходит назад по истории).
      if (readOnly && event.key === 'Backspace' && !isForeignControl(event.target)) {
        event.preventDefault();
        return;
      }

      if (
        readOnly &&
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'a'
      ) {
        const selection = globalThis.getSelection();

        event.preventDefault();
        selection?.removeAllRanges();

        const range = document.createRange();
        range.selectNodeContents(root);
        selection?.addRange(range);
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'v') {
        plainNext = true;
        clearTimeout(plainTimer);
        plainTimer = setTimeout(() => {
          plainNext = false;
        }, 1000);
      }
    };

    // Перетаскивание картинок снаружи: файлы из файлового менеджера и картинки с сайтов. Пока картинку несут над
    // документом, линия вставки показывает, куда она встанет (как у переноса блока). Без обработки браузер открыл бы
    // файл вместо редактора.
    // Перетаскивание картинок снаружи: файлы и картинки с сайтов. Пока картинку несут над документом, линия вставки
    // показывает, куда она встанет (как у переноса блока); вся работа — в отдельном чанке. Без обработки браузер
    // открыл бы файл вместо редактора.
    const dropContext = {
      editor,
      view,
      root,
      images,
      readOnly,
      geometry: { probePoint, blockAtPoint, rowRect, blockElement, topLevelBlockId },
      insert: insertImageFiles,
      isAccepted: isAcceptedImage,
      isSafe: isSafeImageUrl,
      isExternal: isExternalImageUrl,
      caretBlock: () => readDocSelection(root)?.to.blockId,
    };

    const onDragOver = (event: DragEvent) => {
      const types = event.dataTransfer?.types ?? [];

      if (!types.includes('Files') && !types.includes('text/uri-list')) return;

      event.preventDefault();
      event.dataTransfer!.dropEffect = readOnly ? 'none' : 'copy';

      const drop = externalDrop.get();

      if (drop) drop.over(dropContext, event.clientX, event.clientY);
      else void externalDrop.preload();
    };

    const onDragLeave = (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node && root.contains(event.relatedTarget))) {
        externalDrop.get()?.leave(dropContext);
      }
    };

    const onDrop = (event: DragEvent) => {
      const data = event.dataTransfer;

      if (!data || (!data.types.includes('Files') && !data.types.includes('text/uri-list'))) return;

      event.preventDefault();

      // Что принесли, читается сразу: потом браузер этого не отдаёт.
      const dropped = {
        files: [...data.files],
        html: data.getData('text/html'),
        uriList: data.getData('text/uri-list'),
        x: event.clientX,
        y: event.clientY,
      };

      void externalDrop.preload().then((drop) => drop.drop(dropContext, dropped));
    };

    const onCopy = (event: ClipboardEvent) => {
      if (!isForeignControl(event.target)) ready()?.writeSelection(event, false);
    };
    const onCut = (event: ClipboardEvent) => {
      if (!isForeignControl(event.target)) ready()?.writeSelection(event, true);
    };

    // Блоки выбраны, выделения текста нет: браузер отправляет copy и cut не в корень, а в body. Берём их, пока фокус в корне.
    const outside = (handler: (event: ClipboardEvent) => void) => (event: ClipboardEvent) => {
      if (
        !event.defaultPrevented &&
        view.picked.size > 0 &&
        globalThis.document.activeElement === root &&
        !(event.target instanceof Node && root.contains(event.target))
      )
        handler(event);
    };
    const onPageCopy = outside(onCopy);
    const onPageCut = outside(onCut);

    globalThis.document.addEventListener('copy', onPageCopy);
    globalThis.document.addEventListener('cut', onPageCut);
    root.addEventListener('copy', onCopy);
    root.addEventListener('cut', onCut);
    root.addEventListener('paste', onPaste);
    root.addEventListener('keydown', onKeyDown);
    root.addEventListener('dragover', onDragOver);
    root.addEventListener('dragleave', onDragLeave);
    root.addEventListener('drop', onDrop);

    return () => {
      clearTimeout(plainTimer);
      globalThis.document.removeEventListener('copy', onPageCopy);
      globalThis.document.removeEventListener('cut', onPageCut);
      root.removeEventListener('copy', onCopy);
      root.removeEventListener('cut', onCut);
      root.removeEventListener('paste', onPaste);
      root.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('dragover', onDragOver);
      root.removeEventListener('dragleave', onDragLeave);
      root.removeEventListener('drop', onDrop);
      externalDrop.get()?.leave(dropContext);
    };
  }, [editor, view, ref, readOnly, images, slashItems]);
}
