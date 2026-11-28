// Небольшие общие компоненты: уведомления, всплывающее меню, диалог подтверждения.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

/* ---------- Уведомления ---------- */
type Toast = { id: number; text: string; error?: boolean };
let toasts: Toast[] = [];
const subs = new Set<(t: Toast[]) => void>();
export function toast(text: string, error = false) {
  const t = { id: Date.now() + Math.random(), text, error };
  toasts = [...toasts.slice(-2), t];
  subs.forEach((s) => s(toasts));
  setTimeout(() => { toasts = toasts.filter((x) => x !== t); subs.forEach((s) => s(toasts)); }, error ? 5000 : 2600);
}
export const toastError = (e: unknown) => toast(e instanceof Error ? e.message : String(e), true);

export function Toaster() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => { subs.add(setList); return () => { subs.delete(setList); }; }, []);
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {list.map((t) => <div key={t.id} className={`toast ${t.error ? 'toast-error' : ''}`}>{t.text}</div>)}
    </div>
  );
}

/* ---------- Меню ---------- */
export function Menu({ trigger, children, align = 'right' }: { trigger: (open: () => void, isOpen: boolean) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {trigger(() => setOpen((o) => !o), open)}
      {open && (
        <div className="menu" style={{ [align]: 0, top: 'calc(100% + 4px)', ['--origin' as string]: `top ${align}` }} role="menu">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/* ---------- Диалог ---------- */
export function Dialog({ open, onClose, children, wide, className = 'dialog', label }: { open: boolean; onClose: () => void; children: ReactNode; wide?: boolean; className?: string; label?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={className} aria-label={label} onClose={onClose} style={wide ? { width: 'min(860px, calc(100vw - 32px))' } : undefined}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && children}
    </dialog>
  );
}

/** Асинхронное подтверждение вместо window.confirm (не блокирует страницу). */
export function confirmDialog(title: string, text: string, okLabel = 'Удалить', danger = true): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (v: boolean) => { resolve(v); root.unmount(); host.remove(); };
    root.render(
      <Dialog open onClose={() => done(false)}>
        <div className="dialog-body"><h3>{title}</h3><p className="muted">{text}</p></div>
        <div className="dialog-actions">
          <button className="btn btn-ghost" onClick={() => done(false)}>Отмена</button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} autoFocus onClick={() => done(true)}>{okLabel}</button>
        </div>
      </Dialog>,
    );
  });
}

export function useNow(interval = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), interval); return () => clearInterval(t); }, [interval]);
  return now;
}

export const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`;
};

export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
