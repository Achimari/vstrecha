import { StrictMode, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/onest';
import '@fontsource-variable/literata';
import '@fontsource-variable/literata/wght-italic.css';
import '@fontsource-variable/jetbrains-mono';
import './styles/app.css';
import './styles/stage.css';
import './styles/workspace.css';
import './styles/phone.css';
import { usePath, match, navigate } from './lib/router.tsx';
import { api } from './lib/api.ts';
import { Toaster, PageState } from './ui/kit.tsx';
import { Library } from './pages/Library.tsx';
import { Login } from './pages/Login.tsx';
import { Editor } from './pages/Editor.tsx';
import { Outline } from './pages/Outline.tsx';
import { Preview } from './pages/Preview.tsx';
import { Leader } from './pages/Leader.tsx';
import { Screen } from './pages/Screen.tsx';
import { Join, Participant } from './pages/Participant.tsx';

/**
 * Страницы ведущего открываются только после входа; права проверяет сервер, здесь — только редирект.
 * Пока проверка идёт — «Проверяем вход…»; если сервер недоступен — ошибка с повтором, а не пустая страница.
 */
function LeaderOnly({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'ok' | Error>('checking');
  const check = () => {
    setState('checking');
    api<{ leader: boolean }>('/me').then((r) => {
      if (r.leader) setState('ok');
      else navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, true);
    }).catch((e) => setState(e));
  };
  useEffect(check, []);
  if (state === 'ok') return <>{children}</>;
  return <main id="main" className="center-screen">{state === 'checking' ? <PageState what="доступ" /> : <PageState error={state} onRetry={check} back={false} />}</main>;
}

/**
 * После перехода внутри приложения фокус — на основное содержимое новой страницы (без прокрутки).
 * Если страница сначала показывает «Загрузка…», а потом заменяет её настоящим содержимым, фокус переносится
 * на новый #main — но только если он потерялся (остался на body): поле, в котором уже пишут, не трогаем.
 * Передача заканчивается при первом касании/клике или через 15 с (клавиатурный «Повторить» в это окно попадает);
 * обновления SSE и сохранения фокус не трогают — фокус переносится только с body.
 */
function useRouteFocus(path: string) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const lost = () => !document.activeElement || document.activeElement === document.body;
    const focusMain = () => document.getElementById('main')?.focus({ preventScroll: true });
    const raf = requestAnimationFrame(focusMain);
    const mo = new MutationObserver(() => { if (lost()) focusMain(); });
    mo.observe(document.getElementById('root')!, { childList: true, subtree: true });
    const stop = () => { mo.disconnect(); clearTimeout(t); window.removeEventListener('pointerdown', stop, true); };
    const t = setTimeout(stop, 15_000);
    window.addEventListener('pointerdown', stop, true);
    return () => { cancelAnimationFrame(raf); stop(); };
  }, [path.split('?')[0]]);
}

function App() {
  const path = usePath();
  useRouteFocus(path);
  const p = path.split('?')[0];
  let m: Record<string, string> | null;
  if (p === '/login') return <Login />;
  if (p === '/join') return <Join />;
  if ((m = match('/j/:code', p))) return <Participant code={m.code.toUpperCase()} />;
  if ((m = match('/screen/:code', p))) return <Screen code={m.code} />;
  let page: ReactNode = null;
  if (p === '/') page = <Library />;
  else if ((m = match('/edit/:id', p))) page = <Editor key={m.id} id={m.id} />;
  else if ((m = match('/m/:id', p))) page = <Outline id={m.id} />;
  else if ((m = match('/preview/:id', p))) page = <Preview id={m.id} />;
  else if ((m = match('/lead/:code', p))) page = <Leader key={m.code} code={m.code} />;
  else page = <main id="main" className="center-screen"><div className="stack" style={{ alignItems: 'center' }}><h1 className="serif">Страница не найдена</h1><a href="/" className="btn">В библиотеку</a></div></main>;
  return <LeaderOnly>{page}</LeaderOnly>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <Toaster />
  </StrictMode>,
);
