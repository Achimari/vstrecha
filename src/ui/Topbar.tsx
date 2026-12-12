import type { ReactNode } from 'react';
import { Link, navigate } from '../lib/router.tsx';
import { api } from '../lib/api.ts';
import { Icon } from './icons.tsx';

/**
 * Верхняя панель рабочих страниц. На узком экране — две строки: бренд, название и выход; ниже — действия
 * (главное справа, второстепенные — в меню «Ещё» на странице). Ничего не уезжает за край экрана.
 */
export function Topbar({ children, title }: { children?: ReactNode; title?: ReactNode }) {
  return (
    <header className="topbar">
      <a className="skip-link" href="#main">Перейти к содержимому</a>
      <Link to="/" className="brand"><span className="brand-mark"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><path d="M4 8h16M4 16h16" /></svg></span>Встреча</Link>
      {title && <><span className="muted topbar-sep" aria-hidden>/</span><div className="topbar-title">{title}</div></>}
      <div className="grow" />
      {children && <div className="topbar-actions">{children}</div>}
      <button className="btn btn-ghost btn-icon topbar-logout" title="Выйти" aria-label="Выйти" onClick={async () => { await api('/logout', { body: {} }).catch(() => {}); navigate('/login'); }}><Icon name="logout" /></button>
    </header>
  );
}
