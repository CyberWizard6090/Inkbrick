import { PropertyNumber, PropertySwitch } from './PropertyControls';
import { TableProperties } from './TableProperties';
import { Choice } from './Choice';
import {
  BLOCK_BACKGROUNDS,
  isColorName,
  COLOR_HEX,
  COLOR_NAMES,
  CALLOUT_TONES,
} from '@inkbrick/document';
import { ColorSwatches, type MessageKey, useT } from '@inkbrick/react';
import { useState } from 'react';
import { useEditor, useEditorView } from '@inkbrick/react';
import type { BlockBox } from '@inkbrick/document';
import { useSandboxI18n, type SandboxKey } from '../i18n';
import type { ToolTarget } from './Spacing';

const pads = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;
type Numeric =
  | 'spaceBefore'
  | 'after'
  | 'left'
  | 'right'
  | 'radius'
  | 'thickness'
  | (typeof pads)[number]
  | 'all';

export function BlockProperties({
  target,
  close,
  typography,
}: {
  typography: React.ReactNode;
  target: ToolTarget;
  close(): void;
}) {
  const translate = useT();
  const { t } = useSandboxI18n();
  const editor = useEditor();
  const view = useEditorView();
  const [group, setGroup] = useState(false);
  const child = target.table ?? target.block;
  const columns = target.columns;
  const multi = !target.table && target.selected.length > 1;
  const block = multi
    ? target.selected[0]
    : (group && columns) || child?.flavour === 'block:column'
      ? columns
      : child;
  const topLevel =
    block?.parentId && editor.store.getBlock(block.parentId)?.flavour === 'block:note';
  const inset = topLevel ? (window.innerWidth <= 640 ? 6 : 56) : 0;
  const outer = topLevel ? (window.innerWidth <= 640 ? 4 : 10) : 0;
  const blocks = multi ? target.selected : block ? [block] : [];
  const ids = blocks.map((item) => item.id);
  const formula = blocks.some((item) => item.flavour === 'block:formula');
  const defaultValue = (key: string) =>
    key === 'paddingLeft' || key === 'paddingRight'
      ? inset
      : key === 'left' || key === 'right'
        ? outer
        : 0;

  const supportsFill = (flavour: string) =>
    ['formula', 'paragraph', 'heading', 'quote', 'list', 'toggle', 'callout'].includes(
      flavour.slice(6),
    );
  const canFill = blocks.some((item) => supportsFill(item.flavour));
  const box = (block?.props.box ?? {}) as BlockBox;
  const apply = (props: Record<string, unknown>) => {
    const run = () => {
      for (const item of blocks) {
        const changes = { ...props };
        if (!supportsFill(item.flavour)) delete changes.background;
        if (item.flavour !== 'block:formula') delete changes.color;
        if (changes.box) {
          const previous = (item.props.box ?? {}) as BlockBox;
          const patch = changes.box as BlockBox;
          changes.box = {
            ...previous,
            ...patch,
            ...(patch.line || patch.color ? { thickness: previous.thickness || 1 } : {}),
          };
        }
        if (Object.keys(changes).length)
          editor.dispatch({
            type: 'setBlockProps',
            payload: { blockId: item.id, props: changes as never },
          });
      }
    };
    if (multi) editor.batch(run);
    else run();
  };
  const patch = (changes: BlockBox) => apply({ box: changes });
  const update = (key: Numeric, n: number) => {
    if (key === 'spaceBefore') apply({ spaceBefore: n });
    else if (key === 'all') patch(Object.fromEntries(pads.map((p) => [p, n])));
    else patch({ [key]: n });
  };
  const field = (key: Numeric, label: SandboxKey) => {
    const value =
      key === 'spaceBefore'
        ? Number(block?.props.spaceBefore ?? 10)
        : key === 'all'
          ? (box.paddingTop ?? 0)
          : (box[key] ?? defaultValue(key));
    const mixed = blocks.some((item) => {
      const local = (item.props.box ?? {}) as BlockBox;
      if (key === 'spaceBefore') return (item.props.spaceBefore ?? 10) !== value;
      if (key === 'all') return pads.some((p) => (local[p] ?? defaultValue(p)) !== value);
      return (local[key] ?? defaultValue(key)) !== value;
    });
    const max = key === 'thickness' ? 12 : 80;
    return (
      <PropertyNumber
        key={key}
        id={'box-' + key}
        label={t(label)}
        value={value}
        mixed={mixed}
        max={max}
        presets={key === 'thickness' ? [0, 1, 2, 3, 4, 6, 8, 10, 12] : undefined}
        defaultValue={key === 'spaceBefore' ? 10 : key === 'all' ? undefined : defaultValue(key)}
        onChange={(n) => update(key, n)}
      />
    );
  };
  return (
    <>
      <header>
        <strong>
          {t('props.title')}
          {multi && ' · ' + blocks.length}
        </strong>
        <button type="button" onClick={close} aria-label={t('props.close')}>
          ×
        </button>
      </header>
      {!block ? (
        <p>{t('ribbon.select')}</p>
      ) : (
        <>
          {typography}
          {editor.properties.list(ids).map(({ field, value, mixed, disabled }) => (
            <fieldset key={field.id} disabled={disabled}>
              {field.control === 'number' ? (
                <PropertyNumber
                  id={field.id}
                  label={field.label}
                  min={field.min}
                  max={field.max}
                  unit={field.unit ?? ''}
                  value={Number(value)}
                  mixed={mixed}
                  defaultValue={field.defaultValue}
                  onChange={(next) => editor.properties.set(ids, field.id, next)}
                />
              ) : field.control === 'toggle' ? (
                <label>
                  <input
                    type="checkbox"
                    checked={!mixed && Boolean(value)}
                    ref={(input) => {
                      if (input) input.indeterminate = mixed;
                    }}
                    onChange={(event) => editor.properties.set(ids, field.id, event.target.checked)}
                  />
                  {field.label}
                </label>
              ) : (
                <label>
                  {field.label}
                  <select
                    value={mixed ? '' : String(value)}
                    onChange={(event) => editor.properties.set(ids, field.id, event.target.value)}
                  >
                    {mixed && (
                      <option disabled value="">
                        —
                      </option>
                    )}
                    {field.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </fieldset>
          ))}
          {target.table && block.id === target.table.id && (
            <TableProperties table={target.table} cellId={target.block?.id} />
          )}
          {!multi && columns && child?.id !== columns.id && child?.flavour !== 'block:column' && (
            <Choice
              label={t('props.target')}
              id="box-target"
              value={group ? 'columns' : 'block'}
              onChange={(v) => setGroup(v === 'columns')}
              items={[
                {
                  value: 'block',
                  label: t(
                    target.table ? 'ribbon.table' : target.image ? 'ribbon.image' : 'props.block',
                  ),
                },
                { value: 'columns', label: t('ribbon.columns') },
              ]}
            />
          )}
          {!multi && block.flavour === 'block:formula' && (
            <fieldset>
              <legend>LaTeX</legend>
              <code className="property-latex">{String(block.props.latex ?? '')}</code>
              <button
                type="button"
                onClick={() =>
                  view
                    .getRoot()
                    ?.querySelector<HTMLButtonElement>(
                      '[data-block-id="' +
                        CSS.escape(block.id) +
                        '"] :is(.formula-actions button:first-child,.formula-empty)',
                    )
                    ?.click()
                }
              >
                {translate('formula.edit')}
              </button>
            </fieldset>
          )}
          {!multi && block.flavour === 'block:heading' && (
            <fieldset>
              <legend>{t('props.level')}</legend>
              <Choice
                id="property-level"
                label={t('props.level')}
                value={String(block.props.level ?? 1)}
                items={[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: 'H' + n }))}
                onChange={(value) => apply({ level: Number(value) })}
              />
              <PropertySwitch
                label={t('props.fold')}
                checked={!!block.props.collapsed}
                onChange={(next) => apply({ collapsed: next })}
              />
            </fieldset>
          )}
          {!multi && block.flavour === 'block:list' && (
            <fieldset>
              <legend>{t('props.list')}</legend>
              <Choice
                id="property-list"
                label={t('props.list')}
                value={String(block.props.type ?? 'bullet')}
                items={(['bullet', 'ordered', 'todo'] as const).map((value) => ({
                  value,
                  label: translate(
                    `slash.item.${value === 'ordered' ? 'numbered' : value}-list.title`,
                  ),
                }))}
                onChange={(type) => apply({ type, checked: type === 'todo' ? false : undefined })}
              />
              {block.children.length > 0 && (
                <PropertySwitch
                  label={t('props.fold')}
                  checked={!!block.props.collapsed}
                  onChange={(next) => apply({ collapsed: next })}
                />
              )}
              {block.props.type === 'todo' && (
                <PropertySwitch
                  label={translate('block.list.done')}
                  checked={!!block.props.checked}
                  onChange={(next) => apply({ checked: next })}
                />
              )}
            </fieldset>
          )}
          {!multi && block.flavour === 'block:callout' && (
            <fieldset>
              <legend>{t('props.tone')}</legend>
              <label>
                {t('props.icon')}
                <input
                  maxLength={16}
                  value={String(block.props.icon ?? '')}
                  onChange={(e) => apply({ icon: e.target.value || undefined })}
                />
              </label>
              <Choice
                id="property-tone"
                label={t('props.tone')}
                value={String(block.props.tone ?? 'info')}
                items={CALLOUT_TONES.map((value) => ({
                  value,
                  label: translate(`block.callout.tone.${value}`),
                }))}
                onChange={(tone) => apply({ tone })}
              />
            </fieldset>
          )}
          {!multi && (block.flavour === 'block:code' || block.flavour === 'block:image') && (
            <fieldset>
              {block.flavour === 'block:code' ? (
                <PropertySwitch
                  label={translate('block.code.collapse')}
                  checked={!!block.props.collapsed}
                  onChange={(next) => apply({ collapsed: next })}
                />
              ) : (
                !!block.props.src && (
                  <button
                    type="button"
                    onClick={() =>
                      view
                        .getRoot()
                        ?.querySelector<HTMLButtonElement>(
                          '[data-block-id="' + CSS.escape(block.id) + '"] [data-tool="crop"]',
                        )
                        ?.click()
                    }
                  >
                    {translate('image.crop')}
                  </button>
                )
              )}
              {block.flavour === 'block:image' ? (
                <label>
                  {translate('image.alt')}
                  <input
                    maxLength={1000}
                    value={String(block.props.alt ?? '')}
                    onChange={(e) => apply({ alt: e.target.value })}
                  />
                </label>
              ) : (
                <label>
                  {translate('block.code.language')}
                  <input
                    value={String(block.props.language ?? '')}
                    onChange={(e) => apply({ language: e.target.value })}
                  />
                </label>
              )}
              <label>
                {translate('image.caption.label')}
                <input
                  maxLength={2000}
                  value={String(block.props.caption ?? '')}
                  onChange={(e) => apply({ caption: e.target.value })}
                />
              </label>
            </fieldset>
          )}
          {canFill &&
            (formula ? ['background', 'color'] : ['background']).map((key) => {
              const fill = String(block?.props[key] ?? '');
              const ink = key === 'color';
              return (
                <fieldset key={key} data-property={key}>
                  <legend>{t(ink ? 'props.ink' : 'props.fill')}</legend>
                  <PropertyPalette
                    fill={fill}
                    ink={ink}
                    onChange={(next) => apply({ [key]: next })}
                  />
                </fieldset>
              );
            })}
          <fieldset>
            <legend>{t('props.outer')} · px</legend>
            <small>
              {t('props.default')} · {t('props.top')} 10 px · {t('props.bottom')} 0 px ·{' '}
              {t('props.left')} / {t('props.right')} {outer} px
            </small>
            {field('spaceBefore', 'props.top')}
            {field('after', 'props.bottom')}
            {field('left', 'props.left')}
            {field('right', 'props.right')}
          </fieldset>
          <fieldset>
            <legend>{t('props.inner')} · px</legend>
            <small>
              {t('props.default')} · {t('props.top')} / {t('props.bottom')} 0 px · {t('props.left')}{' '}
              / {t('props.right')} {inset} px
            </small>
            {field('all', 'props.all')}
            {field('paddingTop', 'props.top')}
            {field('paddingBottom', 'props.bottom')}
            {field('paddingLeft', 'props.left')}
            {field('paddingRight', 'props.right')}
          </fieldset>
          <fieldset>
            <legend>{t('props.frame')} · px</legend>
            {field('thickness', 'props.width')}
            <label>
              {t('props.line')}
              <Choice
                id="box-line"
                label={t('props.line')}
                value={box.line ?? 'solid'}
                items={(['solid', 'dashed', 'dotted'] as const).map((value) => ({
                  value,
                  label: t(`props.${value}`),
                }))}
                onChange={(line) => patch({ line: line as BlockBox['line'] })}
              />
            </label>
            <div>
              <p>{t('props.color')}</p>
              <PropertyPalette
                frame
                fill={box.color?.toLowerCase() ?? ''}
                onChange={(color) => patch({ color })}
              />
            </div>
            {field('radius', 'props.radius')}
            <label>
              {t('props.shadow')}
              <Choice
                id="box-shadow"
                label={t('props.shadow')}
                value={box.shadow ?? 'none'}
                items={(['none', 'soft', 'medium', 'strong'] as const).map((value) => ({
                  value,
                  label: t(`props.${value}`),
                }))}
                onChange={(shadow) =>
                  patch({ shadow: shadow === 'none' ? undefined : (shadow as BlockBox['shadow']) })
                }
              />
            </label>
          </fieldset>
          <button
            type="button"
            data-testid="box-reset"
            onClick={() => {
              editor.sealHistory();
              apply({
                ...(formula ? { color: undefined } : {}),
                ...(canFill ? { background: undefined } : {}),
                box: undefined,
                spaceBefore: undefined,
              });
              editor.sealHistory();
            }}
          >
            {t('props.reset')}
          </button>
        </>
      )}
    </>
  );
}

function PropertyPalette({
  fill,
  ink = false,
  frame = false,
  onChange,
}: {
  fill: string;
  ink?: boolean;
  frame?: boolean;
  onChange: (color: string | undefined) => void;
}) {
  const translate = useT();
  const { t } = useSandboxI18n();
  // Frames store a literal HEX value, including after a theme switch.
  const value = (color: (typeof COLOR_NAMES)[number]) => (frame ? COLOR_HEX[color].text : color);
  const names = ink || frame ? COLOR_NAMES : BLOCK_BACKGROUNDS;
  const selected = frame ? names.find((name) => value(name) === fill) : undefined;
  return (
    <div className={frame ? 'frame-color' : 'box-fill'}>
      <ColorSwatches
        label={t(frame ? 'props.color' : ink ? 'props.ink' : 'props.fill')}
        names={names}
        current={selected ?? (fill || null)}
        tone={frame ? 'frame' : ink ? 'color' : 'block'}
        nameOf={(name) => translate(('color.' + name) as MessageKey)}
        resetLabel={t('props.none')}
        customLabel={translate('color.custom')}
        custom={{ fallback: frame ? '#818b9c' : '#ffffff', alpha: false }}
        onPick={(name) =>
          onChange(name === null ? undefined : frame && isColorName(name) ? value(name) : name)
        }
      />
    </div>
  );
}
