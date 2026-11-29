import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { deserializeDocument, type DocumentSnapshot } from '@inkbrick/document';
import { Editor } from '@inkbrick/engine';
import type { SnapshotDiff, VersionHistory, VersionInfo } from '@inkbrick/engine/versions';

import { EditorProvider, type EditorProviderProps } from '../context/EditorProvider';
import { useEditor } from '../hooks/useEditor';
import { useEditorView } from '../hooks/useEditorView';
import { useLocale, useT } from '../hooks/useT';
import { DocumentView } from '../renderer/DocumentView';

export interface VersionHistoryPanelProps {
  /** История версий этого редактора (`new VersionHistory(editor, …)` из `@inkbrick/engine/versions`). */
  readonly history: VersionHistory;
  readonly onClose: () => void;
  /**
   * Настройки, с которыми рисуется просмотр версии: свои блоки, их компоненты, язык. Передайте те же, что у
   * `<EditorProvider>` документа, иначе свои блоки в просмотре покажутся как неизвестные.
   */
  readonly preview?: Omit<EditorProviderProps, 'editor' | 'children' | 'readOnly'>;
}

interface Selected {
  readonly id: string;
  readonly snapshot: DocumentSnapshot;
  readonly diff: SnapshotDiff;
}

/** CSS-селектор блоков по id внутри просмотра. */
const blocksSelector = (ids: readonly string[]) =>
  ids
    .map(
      (id) => `:where([data-inkbrick-ui='versions-preview'] [data-block-id="${CSS.escape(id)}"])`,
    )
    .join(',\n');

/**
 * Панель истории версий: список версий (новые сверху), сохранение версии с названием, просмотр выбранной версии только
 * для чтения с подсветкой того, что в ней добавили и изменили по сравнению с предыдущей, и восстановление — одной правкой,
 * которую можно отменить. Кладётся внутрь `<EditorProvider>` документа; открывать и закрывать её — дело приложения.
 */
export function VersionHistoryPanel({ history, onClose, preview }: VersionHistoryPanelProps) {
  const editor = useEditor();
  const view = useEditorView();
  const t = useT();
  const locale = useLocale();
  const [versions, setVersions] = useState<readonly VersionInfo[] | null>(null);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [label, setLabel] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null);
  const [readOnly, setReadOnly] = useState(editor.readOnly);

  useEffect(() => {
    let alive = true;
    const refresh = () =>
      void history.list().then((list) => {
        if (alive) setVersions(list);
      });

    refresh();

    const unsubscribe = history.subscribe(refresh);

    return () => {
      alive = false;
      unsubscribe();
    };
  }, [history]);

  useEffect(() => editor.subscribeReadOnly(() => setReadOnly(editor.readOnly)), [editor]);

  // Как у диалога: при закрытии фокус возвращается туда, где был до открытия.
  useEffect(() => {
    const before = document.activeElement;

    return () => {
      if (
        before instanceof HTMLElement &&
        before.isConnected &&
        !view.getRoot()?.contains(document.activeElement)
      )
        before.focus();
    };
  }, [view]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;

      event.preventDefault();
      onClose();
    };

    document.addEventListener('keydown', onKey);

    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Выбранную версию удалили — просмотр закрывается.
  useEffect(() => {
    if (selected && versions && !versions.some((version) => version.id === selected.id))
      setSelected(null);
  }, [versions, selected]);

  const select = async (id: string) => {
    const [snapshot, diff] = await Promise.all([history.load(id), history.changesIn(id)]);

    if (snapshot && diff) setSelected({ id, snapshot, diff });
  };

  const previewEditor = useMemo(() => {
    if (!selected) return null;

    try {
      const document = deserializeDocument(selected.snapshot, { schema: editor.schema });

      const view = new Editor({ schema: editor.schema, document });

      view.setReadOnly(true);

      return view;
    } catch {
      return null;
    }
  }, [selected, editor]);

  const format = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
    [locale],
  );

  const titleOf = (version: VersionInfo) =>
    version.label ?? (version.auto ? t('versions.auto') : t('versions.untitled'));

  const save = async () => {
    await history.save(label);
    setLabel('');
  };

  const restore = async () => {
    if (!selected || !(await history.restore(selected.id))) return;

    onClose();

    // Каретка — в начало документа: сразу можно продолжать писать или отменить восстановление (Ctrl+Z).
    const first = view.getRoot()?.querySelector<HTMLElement>('.editable[data-id]')?.dataset.id;

    if (first) view.placeCaret(first, 0);
  };

  const { added = [], changed = [], removed = [], reordered = [] } = selected?.diff ?? {};
  const highlight =
    (added.length > 0
      ? `${blocksSelector(added)} { --inkbrick-version-mark: var(--inkbrick-version-added); --inkbrick-version-marked: 1; }\n`
      : '') +
    (changed.length > 0
      ? `${blocksSelector(changed)} { --inkbrick-version-mark: var(--inkbrick-version-changed); --inkbrick-version-marked: 1; }\n`
      : '');

  let legend: ReactNode = null;

  if (selected) {
    legend =
      added.length + changed.length + removed.length === 0 ? (
        <span data-inkbrick-part="legend-item">
          {t(reordered.length > 0 ? 'versions.reordered' : 'versions.noChanges')}
        </span>
      ) : (
        <>
          {added.length > 0 && (
            <span data-inkbrick-part="legend-item" data-change="added">
              {t('versions.added', { count: added.length })}
            </span>
          )}
          {changed.length > 0 && (
            <span data-inkbrick-part="legend-item" data-change="changed">
              {t('versions.changed', { count: changed.length })}
            </span>
          )}
          {removed.length > 0 && (
            <span data-inkbrick-part="legend-item" data-change="removed">
              {t('versions.removed', { count: removed.length })}
            </span>
          )}
        </>
      );
  }

  return (
    <div
      data-inkbrick-ui="versions-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        data-inkbrick-ui="versions"
        data-testid="version-history"
        role="dialog"
        aria-modal="true"
        aria-label={t('versions.label')}
      >
        <div data-inkbrick-part="sidebar">
          <div data-inkbrick-part="header">
            <h2 data-inkbrick-part="title">{t('versions.label')}</h2>
            <button
              type="button"
              data-inkbrick-part="close"
              aria-label={t('versions.close')}
              title={t('versions.close')}
              onClick={onClose}
            >
              ×
            </button>
          </div>
          <form
            data-inkbrick-part="save"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <input
              data-inkbrick-part="name"
              type="text"
              value={label}
              placeholder={t('versions.name')}
              aria-label={t('versions.name')}
              maxLength={120}
              onChange={(event) => setLabel(event.target.value)}
            />
            <button type="submit" data-inkbrick-part="save-button">
              {t('versions.save')}
            </button>
          </form>
          {versions === null ? (
            <p data-inkbrick-part="empty">{t('versions.loading')}</p>
          ) : versions.length === 0 ? (
            <p data-inkbrick-part="empty">{t('versions.empty')}</p>
          ) : (
            <ul data-inkbrick-part="list" role="listbox" aria-label={t('versions.label')}>
              {versions.map((version) => (
                <li
                  key={version.id}
                  data-inkbrick-part="version"
                  data-auto={version.auto || undefined}
                  role="option"
                  aria-selected={selected?.id === version.id}
                >
                  {renaming?.id === version.id ? (
                    <form
                      data-inkbrick-part="rename"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void history.rename(version.id, renaming.label);
                        setRenaming(null);
                      }}
                    >
                      <input
                        data-inkbrick-part="name"
                        type="text"
                        value={renaming.label}
                        aria-label={t('versions.name')}
                        maxLength={120}
                        autoFocus
                        onChange={(event) =>
                          setRenaming({ id: version.id, label: event.target.value })
                        }
                        onBlur={() => setRenaming(null)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            event.stopPropagation();
                            setRenaming(null);
                          }
                        }}
                      />
                    </form>
                  ) : (
                    <button
                      type="button"
                      data-inkbrick-part="open"
                      onClick={() => void select(version.id)}
                    >
                      <span data-inkbrick-part="version-title">{titleOf(version)}</span>
                      <time
                        data-inkbrick-part="version-time"
                        dateTime={new Date(version.createdAt).toISOString()}
                      >
                        {format.format(version.createdAt)}
                      </time>
                    </button>
                  )}
                  <span data-inkbrick-part="actions">
                    <button
                      type="button"
                      data-inkbrick-part="rename-button"
                      aria-label={t('versions.rename')}
                      title={t('versions.rename')}
                      onClick={() => setRenaming({ id: version.id, label: version.label ?? '' })}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      data-inkbrick-part="delete-button"
                      data-danger=""
                      aria-label={t('versions.delete')}
                      title={t('versions.delete')}
                      onClick={() => void history.remove(version.id)}
                    >
                      🗑
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div data-inkbrick-part="preview">
          {selected && previewEditor ? (
            <>
              <div data-inkbrick-part="preview-bar">
                <span data-inkbrick-part="legend">{legend}</span>
                {!readOnly && (
                  <button type="button" data-inkbrick-part="restore" onClick={() => void restore()}>
                    {t('versions.restore')}
                  </button>
                )}
              </div>
              {highlight && <style>{highlight}</style>}
              <div data-inkbrick-ui="versions-preview" data-inkbrick-surface="">
                <EditorProvider key={selected.id} {...preview} editor={previewEditor} readOnly>
                  <DocumentView />
                </EditorProvider>
              </div>
            </>
          ) : (
            <p data-inkbrick-part="empty">{t('versions.select')}</p>
          )}
        </div>
      </div>
    </div>
  );
}
