// Минимальный роутер на History API: маршрутов немного, отдельная библиотека не нужна.
import { useEffect, useState } from 'react';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/**
 * Охрана переходов (одна на страницу): редактор сохраняет изменения перед уходом или спрашивает, что делать.
 * Возвращает false — переход отменён. Действует и на ссылки приложения, и на «Назад/Вперёд» браузера.
 */
let guard: ((to: string) => Promise<boolean>) | null = null;
export function setNavGuard(g: typeof guard) { guard = g; return () => { if (guard === g) guard = null; }; }

// Номер записи истории в state: по нему «Назад/Вперёд» можно отменить, вернувшись ровно на ту же позицию.
const idxOf = (st: any): number => (typeof st?.vsIdx === 'number' ? st.vsIdx : 0);
if (typeof history.state?.vsIdx !== 'number') history.replaceState({ ...(history.state ?? {}), vsIdx: 0 }, '');
/** Путь и позиция, которые сейчас показывает приложение (до решения охраны URL может уже смениться). */
let shown = { path: location.pathname + location.search, idx: idxOf(history.state) };
let resolving = false;
let ignorePop = 0;

export async function navigate(to: string, replace = false) {
  if (guard && !(await guard(to))) return;
  const idx = replace ? shown.idx : shown.idx + 1;
  if (replace) history.replaceState({ vsIdx: idx }, '', to); else history.pushState({ vsIdx: idx }, '', to);
  shown = { path: location.pathname + location.search, idx };
  notify();
  window.scrollTo(0, 0);
}

window.addEventListener('popstate', async () => {
  if (ignorePop) { ignorePop--; return; }
  const path = location.pathname + location.search;
  // Тот же путь (например, «Назад» закрывает читалку) или охраны нет — просто показать.
  if (path === shown.path || !guard) { shown = { path, idx: idxOf(history.state) }; return notify(); }
  // Повторные «Назад/Вперёд», пока решается первый, ждут решения: итог считается по последней позиции.
  if (resolving) return;
  resolving = true;
  let ok = false;
  try { ok = await guard(path); } finally { resolving = false; }
  const now = location.pathname + location.search;
  if (ok) { shown = { path: now, idx: idxOf(history.state) }; return notify(); }
  // Отмена: вернуть адрес и позицию истории к тому, что на экране; страница не размонтируется.
  const delta = shown.idx - idxOf(history.state);
  if (delta) { ignorePop++; history.go(delta); }
});

export function usePath() {
  const [path, setPath] = useState(location.pathname + location.search);
  useEffect(() => {
    const l = () => setPath(location.pathname + location.search);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return path;
}

/** Заголовок вкладки для текущей страницы. */
export function useTitle(title: string | null | undefined) {
  useEffect(() => { if (title) document.title = `${title} · Встреча`; }, [title]);
}

/** Сопоставляет путь с шаблоном вида /edit/:id. */
export function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/'), b = path.split('?')[0].split('/');
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

export function Link({ to, children, className, ...rest }: { to: string; children: React.ReactNode; className?: string } & React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a href={to} className={className} {...rest} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0 || rest.target) return;
      e.preventDefault(); navigate(to);
    }}>{children}</a>
  );
}
