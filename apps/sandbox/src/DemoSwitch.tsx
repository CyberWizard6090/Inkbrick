import { useState, type ReactNode } from 'react';
import { useSandboxI18n, type SandboxKey } from './i18n';

export type Demo = 'editor' | 'table';

const DEMOS: ReadonlyArray<{
  readonly id: Demo;
  readonly href: string;
  readonly label: SandboxKey;
}> = [
  { id: 'editor', href: '?', label: 'demo.editor' },
  { id: 'table', href: '?demo=table', label: 'demo.table' },
];

/** Адрес примера с сохранением языка: смена примера не должна сбрасывать выбранный язык. */
function hrefOf(base: string): string {
  const lang = new URLSearchParams(window.location.search).get('lang');
  const params = new URLSearchParams(base.slice(1));

  if (lang) params.set('lang', lang);

  const query = params.toString();

  return query ? `?${query}` : window.location.pathname;
}

/** Переключатель между примерами песочницы: обычный редактор документа и отдельный редактор таблицы. */
export function DemoSwitch({
  current,
  children,
}: {
  readonly current: Demo;
  children?: ReactNode;
}) {
  const { t } = useSandboxI18n();

  const [open, setOpen] = useState(() => {
    const saved = sessionStorage.getItem('inkbrick.sidebar');
    return saved === null ? window.innerWidth >= 960 : saved === 'true';
  });
  const toggle = () => {
    sessionStorage.setItem('inkbrick.sidebar', String(!open));
    setOpen(!open);
  };
  const label = t(open ? 'nav.hidePanel' : 'nav.showPanel');
  return (
    <>
      <button
        className="sidebar-toggle"
        type="button"
        aria-expanded={open}
        aria-controls="sandbox-sidebar"
        aria-label={label}
        title={label}
        data-testid="sidebar-toggle"
        onClick={toggle}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <rect x="2" y="3" width="16" height="14" rx="2" />
          <path d="M8 3v14" />
        </svg>
      </button>
      <aside id="sandbox-sidebar" hidden={!open}>
        <strong>Inkbrick</strong>
        <h2>{t('demo.label')}</h2>
        <nav className="demo-switch" aria-label={t('demo.label')}>
          {DEMOS.map(({ id, href, label }) => (
            <a
              key={id}
              href={hrefOf(href)}
              data-testid={`demo-${id}`}
              aria-current={id === current ? 'page' : undefined}
              className={id === current ? 'is-active' : undefined}
            >
              {t(label)}
            </a>
          ))}
        </nav>
        {children}
      </aside>
    </>
  );
}
