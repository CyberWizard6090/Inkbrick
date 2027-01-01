import { useEditor } from '@inkbrick/react';
import { useSource } from './SourceMode';
import { useSandboxI18n, type SandboxKey } from '../i18n';
import { Dropdown } from './Dropdown';

interface ToolsMenuProps {
  onLoadSample(): void;
  onLoadLarge(): void;
  onAddUnknown(): void;
  debug: boolean;
  onToggleDebug(): void;
  onShowShortcuts(): void;
  onShowVersions(): void;
  onExportJson(draft?: string): void;
  onNewMarkdown(): void;
  onImportJson(): void;
  onResetData(): void;
}

export function ToolsMenu({
  onLoadSample,
  onLoadLarge,
  onAddUnknown,
  debug,
  onToggleDebug,
  onShowShortcuts,
  onShowVersions,
  onExportJson,
  onNewMarkdown,
  onImportJson,
  onResetData,
}: ToolsMenuProps) {
  const { t } = useSandboxI18n();
  const { markdown } = useEditor();
  const source = useSource();

  return (
    <Dropdown testId="tools-menu" label={t('nav.tools')}>
      {(close) => {
        const item = (id: string, label: SandboxKey, hint: SandboxKey, action: () => void) => (
          <button
            type="button"
            role="menuitem"
            data-testid={id}
            onClick={() => {
              close();
              action();
            }}
          >
            <span>{t(label)}</span>
            <small>{t(hint)}</small>
          </button>
        );

        return (
          <>
            <strong className="tools-section">{t('tools.document')}</strong>
            {item('show-shortcuts', 'tools.shortcuts', 'tools.shortcutsHint', onShowShortcuts)}
            {!markdown &&
              item('show-versions', 'tools.versions', 'tools.versionsHint', onShowVersions)}
            <hr />
            {item('new-markdown', 'tools.newMarkdown', 'tools.newMarkdownHint', onNewMarkdown)}
            {markdown
              ? item('export-markdown', 'tools.exportMarkdown', 'tools.exportMarkdownHint', () =>
                  onExportJson(source.active ? source.text : undefined),
                )
              : item('export-json', 'tools.export', 'tools.exportHint', onExportJson)}
            {item('import-json', 'tools.import', 'tools.importHint', onImportJson)}
            <hr />
            <strong className="tools-section">{t('tools.developer')}</strong>
            {!markdown && item('load-sample', 'tools.sample', 'tools.sampleHint', onLoadSample)}
            {!markdown && item('load-large', 'tools.large', 'tools.largeHint', onLoadLarge)}
            {!markdown && item('add-unknown', 'tools.unknown', 'tools.unknownHint', onAddUnknown)}
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={debug}
              className={debug ? 'is-active' : ''}
              data-testid="toggle-debug"
              onClick={() => {
                close();
                onToggleDebug();
              }}
            >
              <span>{t('tools.debug')}</span>
              <small>{t('tools.debugHint')}</small>
            </button>
            <hr />
            {item('reset-data', 'tools.reset', 'tools.resetHint', onResetData)}
          </>
        );
      }}
    </Dropdown>
  );
}
