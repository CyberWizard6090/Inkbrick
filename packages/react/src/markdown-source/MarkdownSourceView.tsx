import { normalizeTokens } from '@inkbrick/view/internal';
import { useMemo, useSyncExternalStore, type ReactNode } from 'react';

import {
  isDefaultHighlighterLoaded,
  lazyHighlightCode,
  subscribeDefaultHighlighter,
} from '../code/lazyHighlight';
import { useT } from '../hooks/useT';

export interface MarkdownSourceViewProps {
  /** Текст Markdown (`useMarkdownSource().text`). */
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Только для чтения: текст можно выделять и копировать, но не менять. */
  readonly readOnly?: boolean;
  /** Подпись поля для чтения с экрана; по умолчанию «Исходный Markdown». */
  readonly label?: string;
  readonly autoFocus?: boolean;
  readonly className?: string;
}

/**
 * Поле исходного Markdown с подсветкой разметки: обычный `<textarea>` (своя отмена, ввод с телефона, программы чтения
 * с экрана работают как всегда), под ним слой с той же разметкой в цвете. Высота растёт вместе с текстом. Подсветчик
 * грузится отдельным чанком; пока его нет, текст виден без цвета.
 *
 * Вместе с `useMarkdownSource` — режим исходника: приложение показывает это поле вместо `DocumentView`.
 */
export function MarkdownSourceView({
  value,
  onChange,
  readOnly = false,
  label,
  autoFocus,
  className,
}: MarkdownSourceViewProps) {
  const t = useT();
  const loaded = useSyncExternalStore(
    subscribeDefaultHighlighter,
    isDefaultHighlighterLoaded,
    isDefaultHighlighterLoaded,
  );
  const highlighted = useMemo(() => {
    const tokens = normalizeTokens(lazyHighlightCode(value, 'markdown'), value.length);
    const out: ReactNode[] = [];
    let position = 0;

    for (const token of tokens) {
      if (token.from > position) out.push(value.slice(position, token.from));
      out.push(
        <span key={token.from} data-inkbrick-token={token.type}>
          {value.slice(token.from, token.to)}
        </span>,
      );
      position = token.to;
    }

    out.push(value.slice(position));

    return out;
    // `loaded` в зависимостях: когда подсветчик пришёл, текст раскрашивается заново.
  }, [value, loaded]);

  return (
    <div data-inkbrick-ui="markdown-source" className={className}>
      <pre data-inkbrick-part="highlight" aria-hidden="true">
        {highlighted}
        {/* Последняя пустая строка тоже должна занимать высоту. */}
        {'\n'}
      </pre>
      <textarea
        data-inkbrick-part="input"
        aria-label={label ?? t('markdownSource.label')}
        value={value}
        readOnly={readOnly}
        autoFocus={autoFocus}
        rows={1}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
