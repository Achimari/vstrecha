// Небольшие общие компоненты: уведомления, всплывающее меню, диалог подтверждения.
import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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

/* ---------- Граница ошибок ---------- */
/**
 * Ошибка внутри одного компонента (например, визуала с повреждёнными параметрами) заменяет только его,
 * а не всё приложение: навигация, кнопки ведущего и телефон остаются рабочими. Ошибка пишется в консоль.
 * resetKey — сменился слайд или шаг: пробуем отрисовать заново.
 */
export class Boundary extends Component<{ fallback: ReactNode; resetKey?: unknown; children: ReactNode }, { failed: unknown }> {
  state = { failed: null as unknown };
  static getDerivedStateFromError(failed: unknown) { return { failed: failed ?? true }; }
  componentDidCatch(e: unknown) { console.error('Ошибка отрисовки компонента:', e); }
  componentDidUpdate(prev: { resetKey?: unknown }) { if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: null }); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/* ---------- Меню ---------- */
/**
 * Меню действий по шаблону WAI-ARIA menu button: у кнопки aria-haspopup/aria-expanded, при открытии фокус
 * на первом пункте, ↑/↓/Home/End — по пунктам, Escape и Tab закрывают, Escape возвращает фокус на кнопку.
 * Пункты — обычные <button>, роль menuitem выставляется здесь, чтобы не повторять её в каждом меню.
 * Меню рисуется поверх страницы (портал, position: fixed) — прокручиваемые контейнеры его не обрезают;
 * открывается вниз или вверх — где больше места, высота ограничена видимой областью, лишнее прокручивается внутри.
 */
export function Menu({ trigger, children, align = 'right', label }: { trigger: (open: () => void, isOpen: boolean) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const btn = () => ref.current?.querySelector<HTMLElement>(':scope > button, :scope > a');
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]') ?? [])];
  const close = (focusTrigger = false) => { setOpen(false); if (focusTrigger) btn()?.focus(); };
  useLayoutEffect(() => {
    const b = btn();
    if (b) { b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', String(open)); }
    if (!open) return;
    for (const el of items()) { el.setAttribute('role', 'menuitem'); el.tabIndex = -1; }
    const place = () => {
      const m = menu.current, t = btn();
      if (!m || !t) return;
      const vw = window.visualViewport?.width ?? innerWidth, vh = window.visualViewport?.height ?? innerHeight;
      const r = t.getBoundingClientRect();
      m.style.maxHeight = '';
      const h = m.scrollHeight, w = m.offsetWidth;
      const below = vh - r.bottom - 12, above = r.top - 12;
      const up = h > below && above > below;
      const room = Math.max(96, up ? above : below);
      m.style.maxHeight = `${room}px`;
      m.style.top = `${up ? Math.max(8, r.top - 4 - Math.min(h, room)) : r.bottom + 4}px`;
      m.style.left = `${Math.max(8, Math.min(align === 'right' ? r.right - w : r.left, vw - 8 - w))}px`;
      m.style.setProperty('--origin', `${up ? 'bottom' : 'top'} ${align}`);
    };
    place();
    items()[0]?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node)) setOpen(false); };
    // Прокрутка страницы или окна — меню остаётся у своей кнопки.
    const onMove = (e: Event) => { if (!menu.current?.contains(e.target as Node)) place(); };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onMove, true);
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('resize', place); window.removeEventListener('scroll', onMove, true); };
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    if (!open) return;
    // Клавиши внутри открытого меню принадлежат меню: стрелки, Пробел, Enter и буквы не доходят до горячих клавиш
    // страницы (например, кликера ведущего). Enter/Пробел по-прежнему нажимают выбранный пункт — это действие браузера.
    e.stopPropagation();
    const list = items(), i = list.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Escape') { e.preventDefault(); close(true); }
    else if (e.key === 'Tab') { e.preventDefault(); close(true); }
  };
  return (
    <div ref={ref} style={{ position: 'relative' }} onKeyDown={onKey}>
      {trigger(() => setOpen((o) => !o), open)}
      {open && createPortal(
        <div ref={menu} className="menu" style={{ position: 'fixed', top: 0, left: 0, overflowY: 'auto', overscrollBehavior: 'contain' }} role="menu" aria-label={label}>
          {children(() => close(true))}
        </div>,
        document.body,
      )}
    </div>
  );
}

/* ---------- Диалог ---------- */
/** Нативный модальный диалог. Без label имя берётся из первого заголовка внутри (aria-labelledby). */
export function Dialog({ open, onClose, children, wide, className = 'dialog', label }: { open: boolean; onClose: () => void; children: ReactNode; wide?: boolean; className?: string; label?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    if (open && !label) {
      const h = d.querySelector('h1, h2, h3');
      if (h) { h.id ||= `dlg-${Math.random().toString(36).slice(2, 8)}`; d.setAttribute('aria-labelledby', h.id); }
    }
  }, [open]);
  return (
    <dialog ref={ref} className={className} aria-label={label} onClose={onClose} style={wide ? { width: 'min(860px, calc(100vw - 32px))' } : undefined}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && children}
    </dialog>
  );
}

/** Загрузка, ошибка с повтором или «не найдено» — вместо пустой страницы и исчезающего уведомления. */
export function PageState({ error, onRetry, what = 'данные', back = true }: { error?: unknown; onRetry?: () => void; what?: string; back?: boolean }) {
  useEffect(() => { if (!error) document.title = 'Загрузка… · Встреча'; }, [error]);
  if (!error) return <div className="page-state" role="status" aria-live="polite"><span className="page-spinner" aria-hidden />Загружаем {what}…</div>;
  const status = (error as { status?: number }).status;
  const missing = status === 404;
  return (
    <div className="page-state error" role="alert">
      <h1>{missing ? 'Не найдено' : status === 0 ? 'Нет связи с сервером' : 'Не удалось загрузить'}</h1>
      <p className="muted">{(error as Error).message}</p>
      <div className="row wrap">
        {!missing && onRetry && <button className="btn btn-primary" onClick={onRetry}>Повторить</button>}
        {back && <a className="btn" href="/">В библиотеку</a>}
      </div>
    </div>
  );
}

/** Асинхронное подтверждение вместо window.confirm (не блокирует страницу). */
export async function confirmDialog(title: string, text: string, okLabel = 'Удалить', danger = true): Promise<boolean> {
  return (await choiceDialog(title, text, [{ label: okLabel, danger, primary: !danger }])) === 0;
}

/**
 * Выбор из нескольких действий. Возвращает номер выбранного или -1 (Отмена, Escape, клик мимо).
 * Фокус — на первом действии; после закрытия возвращается туда, где был.
 */
export function choiceDialog(title: string, text: string, actions: { label: string; danger?: boolean; primary?: boolean }[], cancelLabel = 'Отмена'): Promise<number> {
  return new Promise((resolve) => {
    const back = document.activeElement as HTMLElement | null;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (v: number) => { resolve(v); root.unmount(); host.remove(); back?.focus?.({ preventScroll: true }); };
    root.render(
      <Dialog open onClose={() => done(-1)}>
        <div className="dialog-body"><h2 className="dialog-title">{title}</h2><p className="muted">{text}</p></div>
        <div className="dialog-actions">
          <button className="btn btn-ghost" onClick={() => done(-1)}>{cancelLabel}</button>
          {actions.map((a, i) => (
            <button key={i} className={`btn ${a.danger ? 'btn-danger' : a.primary ? 'btn-primary' : ''}`} autoFocus={i === 0} onClick={() => done(i)}>{a.label}</button>
          ))}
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
