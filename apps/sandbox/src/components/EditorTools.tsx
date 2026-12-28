import { PropertyNumber } from './PropertyControls';
import { Choice } from './Choice';
import { BlockProperties } from './BlockProperties';
import { Typography, TextColors } from './Typography';
import { useState, useRef, useLayoutEffect } from 'react';
import {
  useBlockTools,
  useEditor,
  Icon,
  Presence,
  useCommandPalette,
  useEditorTools,
  useTypography,
  useReadOnly,
  useT,
  type PaletteCommand,
} from '@inkbrick/react';
import { useSource } from './SourceMode';
import { useSandboxI18n } from '../i18n';
import { Spacing, useToolTarget, type ToolTarget } from './Spacing';

type Tab = 'home' | 'insert' | 'layout' | 'view' | 'image' | 'columns' | 'table';
interface Props {
  commands: readonly PaletteCommand[];
  showToc: boolean;
  toggleToc(): void;
  spellcheck: boolean;
  toggleSpellcheck(): void;
}

export function EditorTools(props: Props) {
  const { active } = useSource();
  const readOnly = useReadOnly();
  if (active || readOnly) return null;
  return <EditingTools {...props} />;
}

function EditingTools({ commands, showToc, toggleToc, spellcheck, toggleSpellcheck }: Props) {
  const editor = useEditor();
  const { t: label } = useSandboxI18n();
  const target = useToolTarget();

  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = bar.current;
    if (!node) return;
    const update = () =>
      document.body.style.setProperty('--sandbox-ribbon-height', node.offsetHeight + 'px');
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => {
      observer.disconnect();
      document.body.style.removeProperty('--sandbox-ribbon-height');
    };
  }, []);
  const [properties, setProperties] = useState(false);
  const [chosen, setChosen] = useState<Tab>('home');
  const tabs: Tab[] = ['home', 'insert'];
  if (!editor.markdown) tabs.push('layout');
  tabs.push('view');
  if (!editor.markdown) {
    if (target.image) tabs.push('image');
    if (target.table) tabs.push('table');
    if (target.columns) tabs.push('columns');
  }
  const tab = tabs.includes(chosen) ? chosen : 'home';
  const typography = useTypography(properties);
  const tools = useEditorTools(commands);
  const propertyTools = useEditorTools(commands, true);
  const t = useT();
  const { controller } = useCommandPalette();
  const groups = new Map<string, typeof tools>();
  for (const tool of tools) {
    const group = groups.get(tool.group) ?? [];
    group.push(tool);
    groups.set(tool.group, group);
  }
  return (
    <div
      ref={bar}
      className="spacing-bar"
      data-testid="editor-tools"
      data-inkbrick-ui="editor-tools"
    >
      <div className="ribbon-tabs" role="group" aria-label={label('nav.tools')}>
        {tabs.map((id) => (
          <button
            type="button"
            key={id}
            data-tab={id}
            aria-pressed={tab === id}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setChosen(id)}
          >
            {label(`ribbon.${id}`)}
          </button>
        ))}
        {!editor.markdown && (
          <button
            type="button"
            className="properties-toggle"
            aria-expanded={properties}
            aria-controls="block-properties"
            data-testid="properties-toggle"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setProperties(!properties)}
          >
            {label('props.title')}
          </button>
        )}
      </div>
      <Presence
        open={properties && !editor.markdown}
        render={() => (
          <aside
            id="block-properties"
            data-testid="block-properties"
            data-inkbrick-ui="properties"
            aria-label={label('props.title')}
          >
            <BlockProperties
              key={target.block?.id}
              typography={
                <>
                  {(target.table ||
                    [
                      'block:paragraph',
                      'block:heading',
                      'block:quote',
                      'block:list',
                      'block:callout',
                    ].includes(target.block?.flavour ?? '')) && (
                    <fieldset className="text-properties">
                      <legend>{label('props.text')}</legend>
                      {['text', 'align'].map((group) => (
                        <div key={group} className="property-actions">
                          {propertyTools
                            .filter((tool) => tool.group === group)
                            .map((tool) => (
                              <button
                                type="button"
                                key={tool.id}
                                data-property={tool.id}
                                aria-label={tool.title}
                                title={tool.title}
                                aria-pressed={tool.pressed}
                                disabled={!tool.enabled}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={tool.run}
                              >
                                {tool.icon ? <Icon name={tool.icon} /> : tool.title}
                              </button>
                            ))}
                        </div>
                      ))}
                      <Typography style={typography} />
                      <TextColors style={typography} />
                    </fieldset>
                  )}
                  {target.image && (
                    <fieldset className="object-properties">
                      <legend>{label('ribbon.image')}</legend>
                      <ObjectTools tab="image" target={target} />
                    </fieldset>
                  )}
                  {target.columns && (
                    <fieldset className="object-properties">
                      <legend>{label('ribbon.columns')}</legend>
                      <ObjectTools tab="columns" target={target} />
                    </fieldset>
                  )}
                </>
              }
              target={target}
              close={() => setProperties(false)}
            />
          </aside>
        )}
      />
      <div className="ribbon-row" key={tab}>
        <div className="editor-actions" onMouseDown={(event) => event.preventDefault()}>
          {Array.from(groups, ([group, items]) => (
            <div
              key={group}
              hidden={tab !== 'home' && group !== 'history'}
              className="editor-action-group"
              data-group={group}
            >
              {items.map((tool) => (
                <button
                  type="button"
                  key={tool.id}
                  data-tool={tool.id}
                  data-testid={tool.id.startsWith('history.') ? tool.id.slice(8) : undefined}
                  disabled={!tool.enabled}
                  aria-pressed={tool.pressed}
                  aria-label={tool.title}
                  title={tool.shortcut ? tool.title + ' (' + tool.shortcut + ')' : tool.title}
                  onClick={tool.run}
                >
                  {tool.icon ? <Icon name={tool.icon} /> : (tool.symbol ?? tool.title)}
                </button>
              ))}
            </div>
          ))}
          <button
            type="button"
            data-testid="open-commands"
            title={t('palette.label') + ' (Ctrl/Cmd+Shift+P)'}
            aria-label={t('palette.label')}
            onClick={() => controller.open()}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <circle cx="10" cy="10" r="7" />
              <path d="M15 15l6 6" />
            </svg>
          </button>
        </div>
        {tab === 'home' && !editor.markdown && !properties && <Typography style={typography} />}
        {tab === 'home' && !properties && target.columns && <Spacing block={target.columns} />}
        {tab === 'view' && (
          <>
            <button
              type="button"
              data-testid="toggle-toc"
              aria-pressed={showToc}
              onClick={toggleToc}
            >
              {label('ribbon.contents')}
            </button>
            <button type="button" aria-pressed={spellcheck} onClick={toggleSpellcheck}>
              {label('settings.spellcheck')}
            </button>
          </>
        )}
        {(tab === 'insert' || tab === 'table') && (
          <BlockActions kind={tab} commands={commands} target={target} />
        )}
        {(tab === 'layout' || (!properties && (tab === 'image' || tab === 'columns'))) && (
          <ObjectTools tab={tab} target={target} hideSpacing={properties} />
        )}
      </div>
    </div>
  );
}

function BlockActions({
  kind,
  target,
  commands,
}: {
  kind: 'insert' | 'table';
  target: ToolTarget;
  commands: Props['commands'];
}) {
  const { t } = useSandboxI18n();
  const tools = useBlockTools(kind, target.table?.id ?? target.block?.id, commands);
  const main =
    kind === 'table'
      ? tools
      : tools.filter((item) =>
          [
            'insert.image',
            'insert.table',
            'insert.divider',
            'insert.code',
            'insert.formula',
            'insert.columns2',
          ].includes(item.id),
        );
  const rest = tools.filter((item) => !main.includes(item));
  if (!tools.length) return <span>{t('ribbon.select')}</span>;
  return (
    <>
      {main.map((item) => (
        <button
          type="button"
          key={item.id}
          data-tool={item.id}
          onMouseDown={(event) => event.preventDefault()}
          onClick={item.run}
        >
          {item.title}
        </button>
      ))}
      {rest.length > 0 && (
        <Choice
          id="ribbon-more"
          label={t('ribbon.more')}
          value=""
          onChange={(id) => rest.find((i) => i.id === id)?.run()}
          items={rest.map((i) => ({ value: i.id, label: i.title }))}
        />
      )}
    </>
  );
}

function ObjectTools({
  tab,
  target,
  hideSpacing,
}: {
  hideSpacing?: boolean;
  tab: 'layout' | 'columns' | 'image';
  target: ToolTarget;
}) {
  const editor = useEditor();
  const { t } = useSandboxI18n();
  const translate = useT();
  const block = tab === 'layout' ? target.spacing : target[tab];
  if (!block) return <span>{t('ribbon.select')}</span>;
  const blockId = block.id;
  const update = (props: Record<string, unknown>) => {
    editor.sealHistory();
    editor.dispatch({ type: 'setBlockProps', payload: { blockId, props: props as never } });
    editor.sealHistory();
  };
  if (tab === 'image')
    return (
      <>
        <div className="property-actions image-alignment">
          {(['left', 'center', 'right'] as const).map((align) => (
            <button
              key={align}
              title={translate(`image.align.${align}`)}
              aria-label={translate(`image.align.${align}`)}
              type="button"
              data-tool={'image.' + align}
              aria-pressed={(block.props.align ?? 'center') === align}
              onClick={() => update({ align })}
            >
              <Icon name={`align-${align}`} />
            </button>
          ))}
        </div>
        <PropertyNumber
          id="image-width-value"
          sliderId="image-width"
          label={translate('image.width')}
          value={Number(block.props.width ?? 100)}
          min={10}
          max={100}
          defaultValue={100}
          unit="%"
          presets={[10, 25, 33, 50, 66, 75, 90, 100]}
          onChange={(width) =>
            editor.dispatch({ type: 'setBlockProps', payload: { blockId, props: { width } } })
          }
        />
      </>
    );
  const add = { blockId, index: block.children.length };
  return (
    <>
      {!hideSpacing && <Spacing block={block} />}
      {tab === 'layout' ? (
        <button
          type="button"
          data-tool="spacing.reset"
          onClick={() =>
            update({
              spaceBefore: 10,
              ...(block.flavour === 'block:columns' ? { columnGap: 10 } : {}),
            })
          }
        >
          {t('ribbon.reset')}
        </button>
      ) : (
        <>
          <button
            type="button"
            data-tool="columns.equal"
            onClick={() =>
              editor.dispatch({
                type: 'setColumnRatios',
                payload: { blockId, ratios: block.children.map(() => 1) },
              } as never)
            }
          >
            {t('ribbon.equal')}
          </button>
          <button
            type="button"
            data-tool="columns.add"
            disabled={!editor.can('addColumn', add)}
            onClick={() => editor.dispatch({ type: 'addColumn', payload: add } as never)}
          >
            {t('ribbon.add')}
          </button>
        </>
      )}
    </>
  );
}
