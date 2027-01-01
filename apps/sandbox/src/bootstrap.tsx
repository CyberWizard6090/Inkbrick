import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@inkbrick/styles';

import { preloadLocale } from '@inkbrick/react';

import { App, publish } from './App';
import './index.css';
import { initialLocale } from './locales';
import { restoreEditor } from './persistence';
import { applyTheme, initialTheme } from './theme';
import { setSandboxEngine } from './sandboxEditor';

applyTheme(initialTheme());

void start();

async function start() {
  let McpPanel: React.ComponentType | undefined;
  if (
    location.hostname === '127.0.0.1' &&
    new URLSearchParams(location.search).get('mcp') === '1'
  ) {
    const extension = await import('./mcp/McpPanel');
    setSandboxEngine(extension.ProgrammaticEditor);
    McpPanel = extension.McpPanel;
  }
  // Документ из памяти браузера читается до первой отрисовки: страница сразу открывается с ним, без мигания пустым.
  void Promise.all([restoreEditor(), preloadLocale(initialLocale())]).then(([initial]) => {
    publish(initial.editor);

    createRoot(document.getElementById('root') as HTMLElement).render(
      <StrictMode>
        <App initial={initial} McpPanel={McpPanel} />
      </StrictMode>,
    );
  });
}
