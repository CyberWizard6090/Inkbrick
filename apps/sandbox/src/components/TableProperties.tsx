import { PropertyNumber, PropertySwitch } from './PropertyControls';
import { useReducer, useSyncExternalStore } from 'react';
import { TABLE_COLUMN_TYPES, type BaseBlock, type TableProps } from '@inkbrick/document';
import { locateTableCell } from '@inkbrick/engine';
import {
  useEditor,
  useEditorView,
  useT,
  tableDesignMenuItems,
  tableFormatActions,
  type ContextMenuItem,
} from '@inkbrick/react';
import { useSandboxI18n } from '../i18n';
import { Choice } from './Choice';

function Design({ items }: { items: readonly ContextMenuItem[] }) {
  return (
    <div className="design-options">
      {items.map((item) =>
        item.submenu || item.flyout ? (
          <details
            key={item.id}
            data-property={item.id}
            open={item.id === 'table-cell-background' || item.id === 'table-style'}
          >
            <summary>{item.title}</summary>
            {item.submenu ? <Design items={item.submenu} /> : item.flyout}
          </details>
        ) : (
          <button
            type="button"
            key={item.id}
            data-property={item.id}
            disabled={item.disabled}
            aria-pressed={item.checked}
            onClick={item.run}
          >
            {item.icon}
            {item.title}
          </button>
        ),
      )}
    </div>
  );
}

export function TableProperties({ table, cellId }: { table: BaseBlock; cellId?: string }) {
  const editor = useEditor();
  const view = useEditorView();
  const t = useT();
  const { t: label } = useSandboxI18n();
  const [, refresh] = useReducer((n) => n + 1, 0);
  const picked = useSyncExternalStore(view.cells.subscribe, view.cells.get, view.cells.get);
  const cell = cellId ? locateTableCell((id) => editor.store.getBlock(id), cellId) : undefined;
  const selection =
    picked?.tableId === table.id
      ? picked
      : cell && cellId && cell.tableId === table.id
        ? {
            tableId: table.id,
            anchor: cell,
            head: cell,
            range: { top: cell.row, bottom: cell.row, left: cell.column, right: cell.column },
            ids: new Set([cellId]),
          }
        : null;
  const run = (action: () => void) => {
    editor.sealHistory();
    action();
    editor.sealHistory();
    refresh();
  };
  const design = tableDesignMenuItems(editor, table, t, selection, run);
  const toggles = tableFormatActions(editor, table, t, run);
  const join =
    selection && selection.ids.size > 1
      ? {
          type: 'mergeTableCells',
          payload: { blockId: table.id, range: selection.range },
        }
      : selection
        ? {
            type: 'splitTableCell',
            payload: { blockId: table.id, row: selection.head.row, column: selection.head.column },
          }
        : null;
  const props = table.props as TableProps;
  const index = selection?.head.column;
  const setWidth = (width: number | null) => {
    if (index !== undefined)
      editor.dispatch({
        type: 'setTableColumnWidth',
        payload: { blockId: table.id, index, width },
      } as never);
  };
  const width = index === undefined ? null : props.widths?.[index];
  return (
    <div
      className="table-properties"
      onMouseDown={(e) => {
        if (e.target instanceof Element && e.target.closest('button')) e.preventDefault();
      }}
    >
      <fieldset>
        <legend>
          {label('props.cell')}
          {selection && ' · ' + selection.ids.size}
        </legend>
        {join && editor.can(join.type, join.payload) && (
          <button
            type="button"
            data-property={join.type}
            onClick={() =>
              run(() => {
                const first = selection?.ids.values().next().value;
                view.cells.clear();
                editor.dispatch(join as never);
                if (first) view.placeCaret(first, 0);
              })
            }
          >
            {t(join.type === 'mergeTableCells' ? 'table.cells.merge' : 'table.cells.split')}
          </button>
        )}
        <Design items={design.filter((item) => item.id !== 'table-style')} />
      </fieldset>
      {index !== undefined && (
        <fieldset>
          <legend>
            {label('props.column')} {index + 1}
          </legend>
          <label>
            {t('table.group.type')}
            <Choice
              id="property-column-type"
              label={t('table.group.type')}
              value={props.columnTypes?.[index] ?? 'text'}
              items={TABLE_COLUMN_TYPES.map((type) => ({
                value: type,
                label: t(`table.column.type.${type}`),
              }))}
              onChange={(type) =>
                run(() =>
                  editor.dispatch({
                    type: 'setTableColumnType',
                    payload: { blockId: table.id, index, type },
                  } as never),
                )
              }
            />
          </label>
          <PropertyNumber
            id="property-column-width"
            label={label('props.columnWidth')}
            value={width ?? undefined}
            min={1}
            placeholder={t('table.width.auto')}
            presets={[48, 80, 100, 120, 160, 200, 240, 320, 480]}
            onAuto={() => setWidth(null)}
            onChange={setWidth}
          />
        </fieldset>
      )}
      <fieldset>
        <legend>{label('ribbon.table')}</legend>
        <Design items={design.filter((item) => item.id === 'table-style')} />
        {toggles.map((item) =>
          item.toggle !== undefined ? (
            <PropertySwitch
              key={item.id}
              property={item.id}
              label={item.title}
              checked={item.toggle}
              disabled={item.disabled}
              onChange={() => item.run()}
            />
          ) : (
            <button
              type="button"
              data-property={item.id}
              key={item.id}
              disabled={item.disabled}
              onClick={item.run}
            >
              {item.title}
            </button>
          ),
        )}
      </fieldset>
    </div>
  );
}
