import { useEffect, useRef, useState } from 'react';

import { useEditor } from '../hooks/useEditor';
import { useEditorView } from '../hooks/useEditorView';
import { useT } from '../hooks/useT';
import { describeCommand } from './describe';

/** Сообщения за этот промежуток сливаются в одно последнее: серия шагов (перетаскивание, повтор клавиши) — одна фраза. */
const SETTLE_MS = 150;

/**
 * Живая область редактора для программ чтения с экрана: невидимая, объявляет то, что иначе прошло бы молча, — перенос,
 * удаление, дублирование и смену типа блоков, отмену и повтор, выбор блоков, правки таблицы. Текст набирается как
 * обычно: о нём программа чтения говорит сама. Кладётся в `DocumentView`; выключается `announcements={false}`.
 */
export function Announcer() {
  const editor = useEditor();
  const view = useEditorView();
  const t = useT();
  const [message, setMessage] = useState('');
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Та же фраза подряд (дважды «Перемещено вниз») объявляется снова: к ней по очереди добавляется неразрывный пробел.
  const toggle = useRef(false);

  useEffect(() => {
    const say = (text: string | null) => {
      if (!text) return;

      pending.current = text;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        toggle.current = !toggle.current;
        setMessage(`${pending.current}${toggle.current ? ' ' : ''}`);
        pending.current = null;
      }, SETTLE_MS);
    };

    const offCommands = editor.subscribeCommands((event) => say(describeCommand(event, t)));
    const offChanges = editor.store.subscribeChanges((_ids, info) => {
      if (info.source === 'undo') say(t('announce.undo'));
      else if (info.source === 'redo') say(t('announce.redo'));
    });

    let picked = view.picked.getState().ids.length;
    const offPicked = view.picked.subscribe(() => {
      const now = view.picked.getState().ids.length;

      if (now === picked) return;

      picked = now;
      if (now > 0) say(t('announce.picked', { count: now }));
    });

    return () => {
      offCommands();
      offChanges();
      offPicked();
      clearTimeout(timer.current);
    };
  }, [editor, view, t]);

  return (
    <div data-inkbrick-ui="announcer" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}
