// Читалка основного библейского текста встречи. Локальное действие: ничего не отправляет и не двигает экран.
// Нативный модальный <dialog>: фон инертен, фокус внутри, Escape закрывает, фокус возвращается на кнопку.
// «Назад» в браузере закрывает читалку, а не уходит со страницы.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { verseCoverage, type Passage } from '../../shared/session.ts';
import { storage } from '../lib/api.ts';

export type PassageState = { status: 'idle' | 'loading' | 'error' | 'ready'; passage: Passage | null; error?: string };

const SIZE_KEY = 'vs:reader-size';
const SIZES = [17, 19, 21, 23, 25];

export function Reader({ open, onClose, state, onRetry, notice, variant = 'phone', fallbackRef }: {
  open: boolean; onClose: () => void; state: PassageState; onRetry?: () => void; notice?: ReactNode;
  variant?: 'phone' | 'workspace'; fallbackRef?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  const opener = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const [size, setSizeState] = useState<number>(() => { const v = storage.get(SIZE_KEY, 21); return SIZES.includes(v) ? v : 21; });
  const setSize = (d: number) => {
    const v = SIZES[Math.max(0, Math.min(SIZES.length - 1, SIZES.indexOf(size) + d))];
    setSizeState(v); storage.set(SIZE_KEY, v);
  };

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement as HTMLElement | null;
      const y = window.scrollY; // фокус внутри модального окна не должен прокручивать страницу под ним
      d.showModal();
      d.querySelector<HTMLElement>('.reader-close')?.focus({ preventScroll: true }); // React autoFocus не доходит до showModal
      if (window.scrollY !== y) window.scrollTo(0, y);
      if (body.current) body.current.scrollTop = scroll.current;
      history.pushState({ ...(history.state ?? {}), vsReader: true }, '');
    } else if (!open && d.open) {
      scroll.current = body.current?.scrollTop ?? 0;
      d.close();
      opener.current?.focus({ preventScroll: true });
      if (history.state?.vsReader) history.back();
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const pop = () => onClose();
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [open, onClose]);

  const p = state.passage;
  const cover = p ? verseCoverage(p.ref, p.verses) : { missing: [], notes: [] };
  return (
    <dialog ref={ref} className={`reader reader-${variant}`} aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header className="reader-head">
        <div className="reader-title">
          <span className="reader-kicker">Библейский текст</span>
          <h2 id={titleId}>{p?.ref || fallbackRef || 'Основной отрывок'}</h2>
          {p && <span className="reader-src">{p.provenance ?? 'Текст из материалов встречи'}</span>}
        </div>
        <div className="reader-tools">
          <div className="reader-size" role="group" aria-label="Размер текста">
            <button type="button" onClick={() => setSize(-1)} disabled={size <= SIZES[0]} aria-label="Уменьшить текст">A−</button>
            <button type="button" onClick={() => setSize(1)} disabled={size >= SIZES.at(-1)!} aria-label="Увеличить текст">A+</button>
          </div>
          <button type="button" className="reader-close" onClick={onClose}>Закрыть</button>
        </div>
      </header>
      {notice && <div className="reader-notice" role="status">{notice}</div>}
      <div className="reader-body" ref={body} tabIndex={-1} style={{ fontSize: size }}>
        {state.status === 'ready' && p && (
          <>
            <div className="reader-text">
              {p.verses.map((v, i) => <p key={i}><span className="reader-n">{v.n}</span>{v.text}</p>)}
            </div>
            {cover.missing.length > 0 && <p className="reader-note">В материалах встречи нет {cover.missing.length === 1 && !cover.missing[0].includes('–') ? 'стиха' : 'стихов'} {cover.missing.join(', ')} — {cover.missing.length === 1 && !cover.missing[0].includes('–') ? 'он не показан' : 'они не показаны'}. Откройте их в своей Библии.</p>}
            {cover.notes.map((n) => <p key={n} className="reader-note">{n}</p>)}
          </>
        )}
        {state.status === 'ready' && !p && (
          <div className="reader-empty">
            <p>Полный текст отрывка не добавлен в материалы этой встречи.</p>
            {fallbackRef && <p>Откройте <b>{fallbackRef}</b> в своей Библии.</p>}
          </div>
        )}
        {(state.status === 'loading' || state.status === 'idle') && <p className="reader-empty" role="status">Загружаем текст…</p>}
        {state.status === 'error' && (
          <div className="reader-empty" role="alert">
            <p>Не удалось загрузить текст. {state.error}</p>
            {onRetry && <button type="button" className="reader-retry" onClick={onRetry}>Повторить</button>}
          </div>
        )}
      </div>
    </dialog>
  );
}
