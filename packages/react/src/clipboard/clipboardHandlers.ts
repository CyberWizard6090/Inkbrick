import { normalizeLinkUrl } from '@inkbrick/document';
import {
  FRAGMENT_MIME,
  fragmentToHtml,
  fragmentToPlainText,
  locateTableCell,
  sanitizeFragment,
  tableFragment,
  type CaretResult,
  type Editor,
  type Fragment,
} from '@inkbrick/engine';
import { tabularText } from '@inkbrick/engine/internal';
import {
  createInputActions,
  readDocSelection,
  setLinkInSelection,
  type DocSelection,
  type EditorView,
} from '@inkbrick/view';

import { hasExternalImages, rehostExternalImages } from '../images/external';
import { insertImageFiles } from '../images/insertImages';
import { deleteBlocks, pickedFragment } from '../pick/actions';
import type { ImageOptions } from '../images/types';
import { isAcceptedImage } from '../images/upload';
import type { SlashMenuItem } from '../slash/types';
import { htmlParser } from './htmlParserModule';
import type { ClipboardSnapshot } from './snapshot';

const URL_ONLY = /^(https?:\/\/|mailto:)\S+$/i;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export interface ClipboardContext {
  readonly editor: Editor;
  readonly view: EditorView;
  readonly root: HTMLElement;
  readonly images: ImageOptions;
  readonly slashItems: readonly SlashMenuItem[];
  readonly readOnly: boolean;
}

/**
 * Копирование, вырезание и вставка — отдельный чанк (грузится сразу после монтирования редактора). Копирование кладёт в
 * буфер простой текст, семантический HTML и точный фрагмент Inkbrick; вставка выбирает лучший из доступных: фрагмент →
 * HTML → таблица из текста с табуляциями → простой текст. Всё из буфера считается недоверенным и проверяется.
 */
export function createClipboardHandlers({
  editor,
  view,
  root,
  images,
  slashItems,
  readOnly,
}: ClipboardContext) {
  const { exec, run, deleteSelection, insertAt } = createInputActions(
    editor,
    view,
    root,
    slashItems,
  );

  const writeSelection = (event: ClipboardEvent, cut: boolean) => {
    const pickedIds = view.picked.getState().ids;
    const selection = pickedIds.length > 0 ? null : readDocSelection(root);

    if (!event.clipboardData) return;
    if (pickedIds.length === 0 && (!selection || selection.collapsed)) return;

    // Выбранные блоки копируются целиком, как при выделении от начала первого до конца последнего.
    const fragment = selection
      ? editor.copyFragment(selection.from, selection.to)
      : pickedFragment(editor, pickedIds);

    if (!fragment) return;

    if (fragment.blocks.length === 0) return;

    const json = JSON.stringify(fragment);

    event.clipboardData.setData('text/plain', fragmentToPlainText(fragment));
    event.clipboardData.setData('text/html', fragmentToHtml(fragment, encodeURIComponent(json)));
    event.clipboardData.setData(FRAGMENT_MIME, json);
    event.preventDefault();

    if (cut && !readOnly) {
      if (selection) run(() => editor.batch(() => deleteSelection(selection)));
      else deleteBlocks(editor, view, pickedIds);
    }
  };

  const pastePlain = (text: string, selection: DocSelection) => {
    const trimmed = text.trim();

    // Адрес поверх выделенного текста делает его ссылкой, а не заменяет.
    if (
      !selection.collapsed &&
      selection.from.blockId === selection.to.blockId &&
      URL_ONLY.test(trimmed) &&
      normalizeLinkUrl(trimmed) &&
      editor.store.getBlock(selection.from.blockId)?.flavour !== 'block:code' &&
      setLinkInSelection(editor, view, selection, trimmed)
    ) {
      return;
    }

    const lines = text.replace(/\r\n?/g, '\n').split('\n');

    run(() =>
      editor.batch(() => {
        let caret: CaretResult | undefined = selection.collapsed
          ? { blockId: selection.from.blockId, offset: selection.from.offset }
          : deleteSelection(selection, 'replace');

        if (!caret) return undefined;

        /*
         * Где Enter вставляет перевод строки (код), текст вставляется целиком: деление по строкам вывело бы
         * из блока на первой же пустой строке.
         */
        const flavour = editor.store.getBlock(caret.blockId)?.flavour ?? '';

        if (editor.schema.getBlockSchema(flavour)?.enter?.mode === 'newline') {
          return insertAt(caret.blockId, caret.offset, lines.join('\n'));
        }

        caret = insertAt(caret.blockId, caret.offset, lines[0]);

        for (const line of lines.slice(1)) {
          if (!caret) return undefined;

          const next: CaretResult | undefined = exec<CaretResult>({
            type: 'splitBlock',
            payload: { blockId: caret.blockId, offset: caret.offset },
          });

          if (!next) return caret;

          caret = insertAt(next.blockId, next.offset, line);
        }

        return caret;
      }),
    );
  };

  const pasteFragment = (input: Fragment, selection: DocSelection): boolean => {
    const file = editor.markdown;
    const fragment = file ? { blocks: input.blocks.map(file.clean) } : input;
    // Проверяем заранее: иначе после удаления выделения вставка могла бы отказать.
    if (!editor.can('pasteFragment', { at: selection.from, fragment })) return false;

    run(() =>
      editor.batch(() => {
        const caret: CaretResult | undefined = selection.collapsed
          ? { blockId: selection.from.blockId, offset: selection.from.offset }
          : deleteSelection(selection, 'replace');

        return caret
          ? exec<CaretResult>({ type: 'pasteFragment', payload: { at: caret, fragment } })
          : undefined;
      }),
    );

    return true;
  };

  // Вставка ждёт, пока `images.rehost` ответит для чужих картинок: до этого запросов к чужим серверам нет.
  const pasteRehosted = async (fragment: Fragment, selection: DocSelection, text: string) => {
    const resolved = await rehostExternalImages(fragment, images.rehost!);
    const target =
      readDocSelection(root) ?? (editor.store.getBlock(selection.from.blockId) ? selection : null);

    if (!target || editor.readOnly) return;

    if (resolved.blocks.length > 0 && pasteFragment(resolved, target)) return;
    if (text) pastePlain(text, target);
  };

  const parseHtml = (parser: typeof import('./htmlParser'), html: string): Fragment | null =>
    parser.embeddedFragment(html) ?? parser.htmlToFragment(html);

  /** Вставка разобранного HTML, когда чанк с разбором пришёл позже самого события: те же правила, что и в обычном пути. */
  const pasteParsed = (
    parser: typeof import('./htmlParser'),
    html: string,
    text: string,
    target: DocSelection,
    fallback: (target: DocSelection) => void,
  ) => {
    const fragment = parseHtml(parser, html);

    if (fragment && images.rehost && hasExternalImages(fragment)) {
      void pasteRehosted(fragment, target, text);
      return;
    }

    if (fragment && pasteFragment(fragment, target)) return;

    fallback(target);
  };

  const paste = (data: ClipboardSnapshot, selection: DocSelection, plainOnly: boolean) => {
    const { text } = data;

    /*
     * Картинка в буфере (снимок экрана, «копировать изображение»): загружаем файл. Если рядом есть текст — это
     * обычная вставка (например, из таблицы), и файлы игнорируются.
     */
    const files = data.files.filter((file) => isAcceptedImage(file, images));

    if (files.length > 0 && text.trim() === '') {
      insertImageFiles(editor, view, images, files, selection.to.blockId);
      return;
    }

    const inCode = editor.store.getBlock(selection.from.blockId)?.flavour === 'block:code';

    // Что делать, когда ни фрагмент, ни HTML не подошли: таблица из текста с табуляциями или просто текст.
    const fallback = (target: DocSelection) => {
      // Текст с табуляциями, похожий на таблицу (Excel, Sheets, терминал), — таблица; Ctrl+Shift+V вставляет текстом.
      // Внутри таблицы и одна строка с табуляциями ложится по ячейкам; вне таблицы нужно две строки и больше.
      const inTable = !!locateTableCell((id) => editor.store.getBlock(id), target.from.blockId);
      const rows =
        !plainOnly && !inCode && editor.schema.hasBlock('block:table')
          ? tabularText(text, { singleRow: inTable })
          : null;

      if (rows && pasteFragment(tableFragment(rows, { header: false }), target)) return;

      if (text) pastePlain(text, target);
    };

    if (!plainOnly && !inCode) {
      const { json, html } = data;

      // Свой формат буфера — копия из этого же редактора; HTML может прийти откуда угодно, и его картинки чужие.
      const own = json ? sanitizeFragment(parseJson(json)) : null;
      const parser = htmlParser.get();

      // Чужой HTML, а чанк с разбором ещё не пришёл (вставка в первые мгновения): ждём его и вставляем на то же место.
      if (!own && html && !parser) {
        void htmlParser.preload().then((loaded) => {
          const target =
            readDocSelection(root) ??
            (editor.store.getBlock(selection.from.blockId) ? selection : null);

          if (!target || editor.readOnly) return;

          pasteParsed(loaded, html, text, target, fallback);
        });
        return;
      }

      const fragment = own ?? (html && parser ? parseHtml(parser, html) : null);

      if (fragment && !own && images.rehost && hasExternalImages(fragment)) {
        void pasteRehosted(fragment, selection, text);
        return;
      }

      if (fragment && pasteFragment(fragment, selection)) return;
    }

    fallback(selection);
  };

  return { writeSelection, paste };
}
