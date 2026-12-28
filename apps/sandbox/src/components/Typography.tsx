import { Choice } from './Choice';
import { useState } from 'react';
import { FONT_FAMILIES, COLOR_NAMES } from '@inkbrick/document';
import { useTypography, Icon, ColorSwatches, useT, type MessageKey } from '@inkbrick/react';
import { useSandboxI18n } from '../i18n';

const sizes = [
  6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 44, 48, 54, 60, 64,
  72, 80, 96, 120,
];
const heights = [1, 1.15, 1.2, 1.25, 1.5, 1.75, 2, 2.5, 3];

export function Typography({ style }: { style: ReturnType<typeof useTypography> }) {
  const { t } = useSandboxI18n();

  const { formats } = style;
  function choices(
    id: string,
    label: string,
    items: readonly (string | number)[],
    value: string | number | undefined,
    disabled: boolean,
    apply: (v: string) => void,
    suffix = '',
  ) {
    return (
      <Choice
        id={id}
        label={label}
        disabled={disabled}
        value={String(value ?? '')}
        onChange={apply}
        onOpenChange={(open) => (open ? style.onFocus() : style.onBlur())}
        items={['', ...items].map((v) => ({
          value: String(v),
          label: v ? v + suffix : label,
          font: id === 'font-family' && v ? String(v) : undefined,
        }))}
      />
    );
  }
  return (
    <div className="typography-tools">
      {choices(
        'font-family',
        t('font.family'),
        FONT_FAMILIES,
        formats?.fontFamily,
        !style.canText,
        (v) => style.setFont(v || undefined),
      )}
      {choices(
        'font-size',
        t('font.size'),
        sizes,
        formats?.fontSize,
        !style.canText,
        (v) => style.setSize(v || undefined),
        ' pt',
      )}
      {choices(
        'line-height',
        t('font.height'),
        heights,
        formats?.lineHeight,
        !style.canSpace,
        (v) => style.setSpacing(Number(v) || null),
        ' ×',
      )}
      <button
        type="button"
        data-testid="copy-format"
        disabled={!style.canText}
        onMouseDown={(e) => e.preventDefault()}
        onClick={style.copy}
        title={t('font.copy')}
      >
        {t('font.copy')}
      </button>
      <button
        type="button"
        data-testid="paste-format"
        disabled={!style.canText || !style.hasSample}
        onMouseDown={(e) => e.preventDefault()}
        onClick={style.paste}
        title={t('font.paste')}
      >
        {t('font.paste')}
      </button>
    </div>
  );
}

export function TextColors({ style }: { style: ReturnType<typeof useTypography> }) {
  const t = useT();
  const [open, setOpen] = useState<'color' | 'highlight'>();
  if (!style.canText) return null;
  const key = open === 'color' ? 'color' : 'backgroundColor';
  return (
    <div
      className="property-colors"
      onMouseDown={(event) => {
        if (event.target instanceof Element && event.target.closest('button'))
          event.preventDefault();
      }}
    >
      {(['color', 'highlight'] as const).map((kind) => (
        <button
          type="button"
          key={kind}
          aria-expanded={open === kind}
          title={t(`toolbar.${kind}.label`)}
          onClick={() => {
            style.onFocus();
            setOpen(open === kind ? undefined : kind);
          }}
        >
          <Icon name={kind === 'color' ? 'baseline' : 'highlighter'} />
          {t(`toolbar.${kind}.label`)}
        </button>
      ))}
      {open && (
        <ColorSwatches
          label={t(`toolbar.${open}.label`)}
          names={COLOR_NAMES}
          current={style.formats?.[key]}
          tone={open}
          nameOf={(name) => t(('color.' + name) as MessageKey)}
          sample={open === 'color' ? 'text' : 'fill'}
          resetLabel={t(open === 'color' ? 'toolbar.color.default' : 'toolbar.highlight.none')}
          customLabel={t('color.custom')}
          custom={{
            fallback: open === 'color' ? '#1473e6' : '#ffe74a59',
            alphaHex: open === 'color' ? 'auto' : 'always',
          }}
          onPick={(value) => style.setColor(key, value)}
        />
      )}
    </div>
  );
}
