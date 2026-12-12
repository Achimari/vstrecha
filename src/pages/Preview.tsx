// Предпросмотр презентации без живой сессии: те же редьюсер и проекция, что на сервере.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.ts';
import { navigate, useTitle } from '../lib/router.tsx';
import { allBlocks, onScreen, type Meeting } from '../../shared/schema.ts';
import { applyCommand, newSession, toScreen, type SessionState } from '../../shared/session.ts';
import { Stage } from '../stage/Stage.tsx';
import { Icon } from '../ui/icons.tsx';
import { PageState } from '../ui/kit.tsx';

export function Preview({ id }: { id: string }) {
  const [m, setM] = useState<Meeting | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const load = () => { setErr(null); api<Meeting>(`/meetings/${id}`).then(setM).catch(setErr); };
  useEffect(load, [id]);
  useTitle(m ? `Предпросмотр: ${m.title}` : 'Предпросмотр');
  return m ? <Walk m={m} /> : <main id="main" tabIndex={-1} className="page"><PageState error={err} onRetry={load} what="встречу" /></main>;
}

function Walk({ m }: { m: Meeting }) {
  const blocks = useMemo(() => allBlocks(m).filter((b) => onScreen(b.visibility)), [m]);
  const [s, setS] = useState<SessionState>(() => { const x = newSession(m, 'ДЕМО', '', 0); x.phones = false; return x; });
  const cmd = (c: Parameters<typeof applyCommand>[1]) => setS((prev) => { const n = structuredClone(prev); applyCommand(n, c, Date.now()); return n; });
  const idx = s.stage.kind === 'block' ? blocks.findIndex((b) => b.id === s.stage.blockId) : -1;
  const cur = blocks[idx];

  // Тот же переход, что у кликера на живой встрече (предпросмотр — встреча не начата, голосований нет).
  const next = () => cmd({ type: 'navigate', delta: 1 });
  const prev = () => cmd({ type: 'navigate', delta: -1 });
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (['ArrowRight', ' ', 'PageDown'].includes(e.key)) { e.preventDefault(); next(); }
      if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); prev(); }
      if (e.key === 'Escape') history.back();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  return (
    <div className="screen-page pv-page">
      {/* Холст проектора в превью может быть с полями — это не экран участника. Щелчок — то же, что «Дальше». */}
      <main id="main" tabIndex={-1} className="pv-page-stage" onClick={next} aria-label="Слайд предпросмотра"><Stage view={toScreen(s, 0, { code: '—', url: '' })} /></main>
      <nav className="pv-bar" aria-label="Предпросмотр">
        <button className="btn btn-ghost" onClick={() => navigate('/')} aria-label="В библиотеку"><Icon name="left" /><span className="pv-bar-wide">Библиотека</span></button>
        <div className="pv-bar-status" role="status">
          <b>{cur ? `${idx + 1} / ${blocks.length}` : 'Обложка'}</b>
          {cur && <span className="pv-bar-title">{cur.title || cur.heading || ''}</span>}
          <span className="pv-bar-note">Предпросмотр · активности в исходном состоянии</span>
        </div>
        <button className="btn btn-icon" onClick={prev} aria-label="Назад"><Icon name="left" /></button>
        <button className="btn btn-primary" onClick={next}>Дальше <Icon name="right" size={14} /></button>
      </nav>
    </div>
  );
}
