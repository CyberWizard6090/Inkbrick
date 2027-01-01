import { useState } from 'react';
import { useSandboxI18n } from '../i18n';

export function ModeSwitch({
  readOnly,
  onChange,
}: {
  readOnly: boolean;
  onChange(readOnly: boolean): void;
}) {
  const { t } = useSandboxI18n();

  const [sheet, setSheet] = useState(() => localStorage.getItem('inkbrick.sheet') !== 'off');
  return (
    <>
      <span
        className="sandbox-nav__group"
        role="group"
        aria-label={t('nav.mode')}
        data-testid="mode-switch"
      >
        <button
          type="button"
          className={readOnly ? '' : 'is-active'}
          data-testid="mode-edit"
          aria-pressed={!readOnly}
          onClick={() => onChange(false)}
        >
          {t('nav.edit')}
        </button>
        <button
          type="button"
          className={readOnly ? 'is-active' : ''}
          data-testid="mode-read"
          aria-pressed={readOnly}
          onClick={() => onChange(true)}
        >
          {t('nav.read')}
        </button>
      </span>
      <button
        type="button"
        className="sheet-toggle"
        data-testid="sheet-toggle"
        role="switch"
        aria-checked={sheet}
        onClick={() => {
          localStorage.setItem('inkbrick.sheet', sheet ? 'off' : 'on');
          setSheet(!sheet);
        }}
      >
        {t('nav.sheet')}
        <span aria-hidden="true" />
      </button>
    </>
  );
}
