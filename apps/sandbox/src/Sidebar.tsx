import { useState, type ReactNode } from 'react';
import { useSandboxI18n } from './i18n';

export function Sidebar({ children }: { children: ReactNode }) {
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
      <aside id="sandbox-sidebar" hidden={!open} inert={!open}>
        <strong>Inkbrick</strong>
        {children}
      </aside>
    </>
  );
}
