import type { ReactNode } from 'react';
import { Link, navigate } from '../lib/router.tsx';
import { api } from '../lib/api.ts';
import { Icon } from './icons.tsx';

export function Topbar({ children, title }: { children?: ReactNode; title?: ReactNode }) {
  return (
    <header className="topbar">
      <Link to="/" className="brand"><span className="brand-mark"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M4 8h16M4 16h16" /></svg></span>Встреча</Link>
      {title && <><span className="muted">/</span><div className="topbar-title">{title}</div></>}
      <div className="grow" />
      {children}
      <button className="btn btn-ghost btn-icon" title="Выйти" aria-label="Выйти" onClick={async () => { await api('/logout', { body: {} }); navigate('/login'); }}><Icon name="logout" /></button>
    </header>
  );
}
