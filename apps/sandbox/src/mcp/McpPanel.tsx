import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ProgrammaticEditor } from '@inkbrick/engine';
import { useEditor, useReadOnly } from '@inkbrick/react';
import { useSource } from '../components/SourceMode';
import { useSandboxI18n } from '../i18n';
import { connect, type Review } from './bridge';
import './mcp.css';

export { ProgrammaticEditor };

export function McpPanel() {
  const editor = useEditor();
  const readOnly = useReadOnly();
  const source = useSource();
  const { locale } = useSandboxI18n();
  const t = (ru: string, en: string) => (locale.startsWith('ru') ? ru : en);
  const [state, setState] = useState<'off' | 'opening' | 'connected' | 'closed'>('off');
  const [write, setWrite] = useState(false);
  const [events, setEvents] = useState<string[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const stop = useRef<() => void>(undefined);
  const panel = useRef<HTMLDialogElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);
  const busy = state === 'opening' || state === 'connected';
  const blocked = source.active || source.dirty;
  useLayoutEffect(() => () => stop.current?.(), [editor, blocked, readOnly]);
  useLayoutEffect(() => {
    if (review) confirm.current?.showModal();
    else confirm.current?.close();
  }, [review]);
  if (!(editor instanceof ProgrammaticEditor)) return null;
  const status =
    state === 'connected'
      ? write
        ? t('Правки с подтверждением', 'Review edits')
        : t('Только чтение', 'Read only')
      : state === 'opening'
        ? t('Подключение…', 'Connecting…')
        : state === 'closed'
          ? t('Соединение закрыто', 'Disconnected')
          : t('Выключен', 'Off');
  return (
    <>
      <button type="button" data-testid="mcp-panel" onClick={() => panel.current?.showModal()}>
        MCP · {status}
      </button>
      {createPortal(
        <>
          <dialog ref={panel} className="mcp-dialog" aria-labelledby="mcp-title">
            <header>
              <h2 id="mcp-title">Inkbrick MCP</h2>
              <button type="button" onClick={() => panel.current?.close()}>
                {t('Закрыть', 'Close')}
              </button>
            </header>
            <p role="status">{status}</p>
            {blocked ? (
              <p>
                {t(
                  'Вернитесь к блокам и сохраните исходный текст.',
                  'Save source edits and return to blocks.',
                )}
              </p>
            ) : busy ? (
              <button type="button" onClick={() => stop.current?.()}>
                {t('Отключить', 'Disconnect')}
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  setState('opening');
                  stop.current = connect({
                    editor,
                    review: setReview,
                    write: write && !readOnly,
                    key: String(data.get('key')),
                    port: Number(data.get('port')),
                    label: String(data.get('label')),
                    status: (on) => setState(on ? 'connected' : 'closed'),
                    log: (message) =>
                      setEvents((prev) =>
                        [new Date().toLocaleTimeString() + ' ' + message, ...prev].slice(0, 30),
                      ),
                  });
                }}
              >
                <p>
                  {t(
                    'Клиент получит доступ ко всему документу и выделению. Используйте ключ из локальной настройки MCP.',
                    'The client can read the entire document and selection. Use the key from your local MCP configuration.',
                  )}
                </p>
                <label>
                  {t('Название вкладки', 'Tab label')}
                  <input required name="label" maxLength={64} defaultValue="Sandbox" />
                </label>
                <label>
                  {t('Порт', 'Port')}
                  <input
                    required
                    type="number"
                    name="port"
                    min={1024}
                    max={65535}
                    defaultValue="18794"
                  />
                </label>
                <label>
                  INKBRICK_KEY
                  <input
                    name="key"
                    required
                    type="password"
                    autoComplete="off"
                    pattern="[a-f0-9]{64}"
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    name="write"
                    checked={write && !readOnly}
                    disabled={readOnly}
                    onChange={(e) => setWrite(e.target.checked)}
                  />{' '}
                  {t('Разрешить запросы на правку', 'Allow edit requests')}
                </label>
                <button type="submit">{t('Подключить', 'Connect')}</button>
              </form>
            )}
            <h3>{t('Последние вызовы', 'Recent calls')}</h3>
            <ol>
              {events.map((event, index) => (
                <li key={index}>{event}</li>
              ))}
            </ol>
          </dialog>
          <dialog
            className="mcp-dialog"
            ref={confirm}
            aria-labelledby="mcp-review"
            onCancel={() => review?.decide(false)}
          >
            <h2 id="mcp-review">MCP · {review?.name}</h2>
            <p>
              {review?.name === 'changes_apply'
                ? t('Проверьте изменения перед применением.', 'Check the changes before applying.')
                : t(
                    'Изменится последний шаг истории, включая ваши ручные правки.',
                    'This affects the last history step, including your manual edits.',
                  )}
            </p>
            <p>
              {t('Версия', 'Revision')} {review?.revision} ·{' '}
              {t('Время на решение — 40 секунд', '40 seconds to decide')}
            </p>
            {review?.changes && (
              <div className="mcp-changes">
                {review.changes.map((change, i) => {
                  const before = change.before?.content.map((n) => n.insert).join('');
                  const after = change.after?.content.map((n) => n.insert).join('');
                  return (
                    <article key={i}>
                      <strong>{change.type}</strong> · <bdi>{change.blockId}</bdi>
                      {before !== after && (
                        <>
                          {before && <del dir="auto">{before}</del>}
                          {after && <ins dir="auto">{after}</ins>}
                        </>
                      )}
                      <details open={before === after}>
                        <summary>{t('Данные блока', 'Block data')}</summary>
                        <pre dir="ltr">{JSON.stringify(change, null, 2)}</pre>
                      </details>
                    </article>
                  );
                })}
              </div>
            )}
            <footer>
              <button type="button" data-testid="mcp-reject" onClick={() => review?.decide(false)}>
                {t('Отклонить', 'Reject')}
              </button>
              <button type="button" data-testid="mcp-approve" onClick={() => review?.decide(true)}>
                {t('Подтвердить', 'Approve')}
              </button>
            </footer>
          </dialog>
        </>,
        document.body,
      )}
    </>
  );
}
