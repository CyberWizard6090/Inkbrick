import {
  DocumentView,
  MarkdownSourceView,
  useEditorView,
  useMarkdownSource,
  useReadOnly,
  type DocumentRenderer,
  type MarkdownSource,
} from '@inkbrick/react';
import { createContext, useContext, type ReactNode } from 'react';

import { useSandboxI18n } from '../i18n';

const SourceContext = createContext<MarkdownSource | null>(null);

const useSource = () => useContext(SourceContext)!;

/** Режим исходного Markdown песочницы: состояние общее у переключателя в панели и у области документа. */
export function SourceModeProvider({ children }: { children: ReactNode }) {
  const source = useMarkdownSource();

  return <SourceContext.Provider value={source}>{children}</SourceContext.Provider>;
}

/** Переключатель «Блоки / Markdown». При возврате к блокам правки текста переносятся в документ. */
export function SourceSwitch() {
  const { t } = useSandboxI18n();
  const source = useSource();
  const view = useEditorView();

  const showBlocks = async () => {
    if (!(await source.close())) return;

    // Каретка — в начало документа: можно сразу писать дальше или отменить правки текста (Ctrl+Z).
    requestAnimationFrame(() => {
      const first = view.getRoot()?.querySelector<HTMLElement>('.editable[data-id]')?.dataset.id;

      if (first) view.placeCaret(first, 0);
    });
  };

  return (
    <span
      className="sandbox-nav__group"
      role="group"
      aria-label={t('nav.view')}
      data-testid="view-switch"
    >
      <button
        type="button"
        className={source.active ? '' : 'is-active'}
        data-testid="view-blocks"
        aria-pressed={!source.active}
        onClick={() => void showBlocks()}
      >
        {t('nav.blocks')}
      </button>
      <button
        type="button"
        className={source.active ? 'is-active' : ''}
        data-testid="view-source"
        aria-pressed={source.active}
        onClick={() => void (source.active || source.open())}
      >
        {t('nav.markdown')}
      </button>
    </span>
  );
}

/** Документ блоками или его исходный текст — в зависимости от режима. */
export function SourceArea({ renderer }: { renderer: DocumentRenderer }) {
  const { t } = useSandboxI18n();
  const source = useSource();
  const readOnly = useReadOnly();

  if (!source.active) return <DocumentView renderer={renderer} />;

  return (
    <>
      {source.error && (
        <p className="source-error" role="alert" data-testid="source-error">
          {t(source.error === 'too-large' ? 'source.tooLarge' : 'source.rejected')}{' '}
          <button type="button" onClick={source.cancel}>
            {t('source.discard')}
          </button>
        </p>
      )}
      <MarkdownSourceView
        value={source.text}
        onChange={source.setText}
        readOnly={readOnly}
        autoFocus
      />
    </>
  );
}
