import { useCallback, useMemo, useRef, useState } from 'react';

import { lazyModule } from '../ui/lazy';
import { useEditor } from '../hooks/useEditor';

const sourceModule = lazyModule(() => import('./source'));

export interface MarkdownSource {
  /** Режим исходника включён. */
  readonly active: boolean;
  /** Текст Markdown, пока режим включён (иначе пустая строка). */
  readonly text: string;
  /** Текст меняли после открытия. */
  readonly dirty: boolean;
  /** Почему не удалось применить текст (`'too-large'` — больше пределов разбора, `'rejected'` — редактор отказал). */
  readonly error: 'too-large' | 'rejected' | null;
  readonly setText: (text: string) => void;
  /** Включает режим: текст документа в Markdown. */
  readonly open: () => Promise<void>;
  /**
   * Переносит правки в документ одной правкой (Ctrl+Z отменяет её целиком) и выключает режим. Блоки, строки которых не
   * трогали, остаются как были — с цветами, оглавлением, своими блоками. `false` — текст не применён, режим остаётся.
   */
  readonly close: () => Promise<boolean>;
  /** Выключает режим без изменений документа. */
  readonly cancel: () => void;
}

interface State {
  readonly version: number;
  readonly text: string;
  readonly initial: string;
  readonly error: MarkdownSource['error'];
}

/**
 * Режим исходного Markdown: документ показывается и правится как текст Markdown, а при возврате правки переносятся в
 * блоки. Разбор и слияние — отдельный чанк, он грузится при первом `open()`.
 *
 * ```tsx
 * const source = useMarkdownSource();
 *
 * <button onClick={() => (source.active ? source.close() : source.open())}>Markdown</button>
 * {source.active ? (
 *   <MarkdownSourceView value={source.text} onChange={source.setText} />
 * ) : (
 *   <DocumentView />
 * )}
 * ```
 */
export function useMarkdownSource(draft?: string): MarkdownSource {
  const editor = useEditor();
  const [state, setRendered] = useState<State | null>(() =>
    draft !== undefined && editor.markdown
      ? {
          initial: editor.markdown.read(editor.document),
          text: draft,
          version: editor.store.getVersion(),
          error: null,
        }
      : null,
  );
  // Состояние и ожидающее открытие — в ref: `close()` сразу после `open()` (чанк ещё грузится) должен дождаться
  // открытия и увидеть его текст, а не состояние того рендера, в котором его вызвали.
  const current = useRef<State | null>(state);
  const opening = useRef<Promise<void> | null>(null);
  const setState = useCallback((next: State | null) => {
    current.current = next;
    setRendered(next);
  }, []);

  const open = useCallback(
    () =>
      (opening.current ??= sourceModule
        .preload()
        .then(({ sourceOf }) => {
          const text = sourceOf(editor);

          setState({ text, initial: text, error: null, version: editor.store.getVersion() });
        })
        .finally(() => {
          opening.current = null;
        })),
    [editor, setState],
  );

  const close = useCallback(async () => {
    await opening.current;

    const state = current.current;

    if (!state) return true;

    if (
      state.text !== state.initial &&
      editor.markdown &&
      (editor.readOnly || editor.store.getVersion() !== state.version)
    ) {
      setState({ ...state, error: 'rejected' });
      return false;
    }
    if (state.text !== state.initial && !editor.readOnly) {
      const { applySource } = await sourceModule.preload();
      if (current.current !== state) return false;
      if (editor.markdown && editor.store.getVersion() !== state.version) {
        setState({ ...state, error: 'rejected' });
        return false;
      }
      let applied: boolean;

      try {
        applied = applySource(editor, state.text);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;

        setState({ ...state, error: 'too-large' });

        return false;
      }

      if (!applied) {
        setState({ ...state, error: 'rejected' });

        return false;
      }
    }

    setState(null);

    return true;
  }, [editor, setState]);

  const setText = useCallback(
    (text: string) => {
      const state = current.current;
      if (!state) return;
      // A textarea exposes LF even when the file uses CRLF.
      if (editor.markdown) {
        const eol = state.initial.match(/\r\n?|\n/)?.[0] ?? '\n';
        text = text.replace(/\r\n?|\n/g, eol);
      }
      setState({ ...state, text, error: null });
    },
    [editor, setState],
  );
  const cancel = useCallback(() => setState(null), [setState]);

  return useMemo(
    () => ({
      active: state !== null,
      text: state?.text ?? '',
      dirty: state !== null && state.text !== state.initial,
      error: state?.error ?? null,
      setText,
      open,
      close,
      cancel,
    }),
    [state, setText, open, close, cancel],
  );
}
