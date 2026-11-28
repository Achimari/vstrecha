import { StrictMode, useEffect, useState, type ReactNode } from 'react';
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
import { Toaster } from './ui/kit.tsx';
import { Library } from './pages/Library.tsx';
import { Login } from './pages/Login.tsx';
import { Editor } from './pages/Editor.tsx';
import { Outline } from './pages/Outline.tsx';
import { Preview } from './pages/Preview.tsx';
import { Leader } from './pages/Leader.tsx';
import { Screen } from './pages/Screen.tsx';
import { Join, Participant } from './pages/Participant.tsx';

/** Страницы ведущего открываются только после входа; проверка прав — на сервере, здесь только редирект. */
function LeaderOnly({ children }: { children: ReactNode }) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    api<{ leader: boolean }>('/me').then((r) => {
      if (r.leader) setOk(true);
      else navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, true);
    }).catch(() => setOk(true));
  }, []);
  return ok ? <>{children}</> : null;
}

function App() {
  const path = usePath();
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
  else page = <div className="center-screen"><div className="stack" style={{ alignItems: 'center' }}><h1 className="serif">Страница не найдена</h1><a href="/" className="btn">В библиотеку</a></div></div>;
  return <LeaderOnly>{page}</LeaderOnly>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <Toaster />
  </StrictMode>,
);
