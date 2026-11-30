import { useEffect, useState } from 'react';
import { readDocSelection } from '@inkbrick/view';

import { useEditor } from '../hooks/useEditor';
import { useEditorView } from '../hooks/useEditorView';
import { useServerRendered } from '../hooks/useServerRendered';
import { documentStats, selectionStats, type StatsOptions, type TextStats } from '@inkbrick/engine';
import { EMPTY_STATS, countDocument } from '@inkbrick/engine/internal';

export interface WordCountOptions extends StatsOptions {
  /** Пауза после правки или выделения перед пересчётом, мс. На огромных документах не даёт считать на каждую букву. */
  readonly delay?: number;
}

export interface WordCountState {
  /** Весь документ. */
  readonly document: TextStats;
  /** Выделенное; `null`, когда выделения нет. */
  readonly selection: TextStats | null;
}

/**
 * Слова и символы документа и выделения; пересчитываются с задержкой (`delay`, по умолчанию 250 мс) после правок и
 * смены выделения.
 */
/** Сколько подряд считать документ, прежде чем отдать поток браузеру, мс. */
const SLICE_MS = 8;

export function useWordCount({ code, delay = 250 }: WordCountOptions = {}): WordCountState {
  const editor = useEditor();
  const view = useEditorView();
  const serverRendered = useServerRendered();
  // Первый кадр должен быть одним и тем же при каждом запуске: сервер выдаёт число в разметку, а гидратация сверяет его
  // с первым кадром клиента, иначе React выбрасывает серверный HTML. Поэтому на сервере и при гидратации документ
  // считается целиком (число не зависит от того, успел ли подсчёт за отведённое время). Обычный клиентский рендер ни с
  // чем не сверяется: там большой документ считается порциями в эффекте ниже, а пока счётчик показывает ноль.
  const [state, setState] = useState<WordCountState>(() => {
    if (serverRendered) return { document: documentStats(editor, { code }), selection: null };

    const until = performance.now() + SLICE_MS;

    return {
      document:
        countDocument(editor, { code }).next(() => performance.now() > until) ?? EMPTY_STATS,
      selection: null,
    };
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let documentStale = true;
    // Подсчёт документа идёт порциями (не дольше ~8 мс подряд), чтобы первый подсчёт большого документа не подвешивал
    // прокрутку и ввод; правка посреди подсчёта начинает его заново.
    let counting: ReturnType<typeof countDocument> | null = null;

    const publish = (document: TextStats | null) => {
      const root = view.getRoot();
      const range = root ? readDocSelection(root) : null;

      setState((previous) => {
        const next: WordCountState = {
          document: document ?? previous.document,
          selection: selectionStats(editor, range, { code }),
        };

        const same = (a: TextStats | null, b: TextStats | null) =>
          a === b ||
          (!!a &&
            !!b &&
            a.words === b.words &&
            a.characters === b.characters &&
            a.charactersNoSpaces === b.charactersNoSpaces);

        return same(previous.document, next.document) && same(previous.selection, next.selection)
          ? previous
          : next;
      });
    };

    const measure = () => {
      timer = undefined;

      if (documentStale) {
        counting = countDocument(editor, { code });
        documentStale = false;
      }

      if (!counting) {
        publish(null);
        return;
      }

      const until = performance.now() + SLICE_MS;
      const total = counting.next(() => performance.now() > until);

      if (total) {
        counting = null;
        publish(total);
      } else {
        timer = setTimeout(measure, 0);
      }
    };
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(measure, delay);
    };
    const onChange = () => {
      documentStale = true;
      later();
    };

    const unsubscribe = editor.store.subscribe(onChange);

    document.addEventListener('selectionchange', later);
    onChange();

    return () => {
      clearTimeout(timer);
      unsubscribe();
      document.removeEventListener('selectionchange', later);
    };
  }, [editor, view, code, delay]);

  return state;
}

export { EMPTY_STATS };
