import { useHistory, useT } from '@inkbrick/react';

import { useSource } from './SourceMode';
export function HistoryButtons() {
  const { active } = useSource();
  const { canUndo, canRedo, undo, redo } = useHistory();
  const t = useT();

  return (
    <div className="history-buttons">
      <button type="button" data-testid="undo" disabled={active || !canUndo} onClick={undo}>
        ↶ {t('history.undo')}
      </button>
      <button type="button" data-testid="redo" disabled={active || !canRedo} onClick={redo}>
        ↷ {t('history.redo')}
      </button>
    </div>
  );
}
