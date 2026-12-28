import { useState } from 'react';
import { useEditor } from '@inkbrick/react';
import { useSandboxI18n } from '../i18n';
import { Choice } from './Choice';

export function PropertySwitch({
  label,
  checked,
  disabled,
  onChange,
  property,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  property?: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="property-switch"
      data-property={property}
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      {label}
      <span aria-hidden="true" />
    </button>
  );
}

const distances = [0, 4, 8, 10, 12, 16, 20, 24, 32, 40, 48, 56, 64, 80];
export function PropertyNumber({
  id,
  label,
  value,
  min = 0,
  max,
  mixed,
  unit = 'px',
  presets = distances,
  defaultValue,
  onChange,
  onAuto,
  placeholder = '—',
  sliderId,
}: {
  id: string;
  label: string;
  value: number | undefined;
  min?: number;
  max?: number;
  mixed?: boolean;
  unit?: string;
  presets?: readonly number[];
  defaultValue?: number;
  onChange: (n: number) => void;
  onAuto?: () => void;
  placeholder?: string;
  sliderId?: string;
}) {
  const editor = useEditor();
  const { t } = useSandboxI18n();
  const seal = () => editor.sealHistory();
  const set = (n: number) => {
    if (Number.isFinite(n)) onChange(Math.min(max ?? Infinity, Math.max(min, Math.round(n))));
  };
  // Keep a partial input such as the first digit of 75% until it is in range.
  const [draft, setDraft] = useState<string>();
  const current = mixed ? '' : (value ?? '');
  return (
    <div className="spacing-setting box-field">
      <label htmlFor={id}>
        {label}
        {unit === '%' ? ' · %' : ''}
      </label>
      {max !== undefined && (
        <input
          type="range"
          min={min}
          max={max}
          value={value ?? min}
          data-testid={sliderId}
          aria-label={label}
          onPointerDown={seal}
          onPointerUp={seal}
          onPointerCancel={seal}
          onChange={(event) => set(event.currentTarget.valueAsNumber)}
        />
      )}
      <input
        id={id}
        data-testid={id}
        type="number"
        min={min}
        max={max}
        placeholder={placeholder}
        value={draft ?? current}
        onFocus={(event) => {
          seal();
          event.target.select();
        }}
        onBlur={() => {
          if (draft) set(Number(draft));
          setDraft(undefined);
          seal();
        }}
        onChange={(event) => {
          const { value: raw, valueAsNumber: n } = event.currentTarget;
          if (!raw) {
            setDraft('');
            onAuto?.();
            return;
          }
          if (n < min) {
            setDraft(raw);
            return;
          }
          setDraft(undefined);
          set(n);
        }}
      />
      <Choice
        compact
        id={id + '-presets'}
        label={label + ' · ' + t('props.presets')}
        value={String(current)}
        items={[
          ...(onAuto ? [{ value: '', label: placeholder }] : []),
          ...presets
            .filter((n) => n >= min && n <= (max ?? Infinity))
            .map((n) => ({
              value: String(n),
              label: n + ' ' + unit + (n === defaultValue ? ' · ' + t('props.default') : ''),
            })),
        ]}
        onChange={(next) => {
          seal();
          if (next === '') onAuto?.();
          else set(Number(next));
          seal();
        }}
      />
    </div>
  );
}
