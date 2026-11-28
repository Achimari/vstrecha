// Предпросмотр презентации без живой сессии: те же редьюсер и проекция, что на сервере.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.ts';
import { navigate } from '../lib/router.tsx';
import { allBlocks, onScreen, ONE_ITEM_TYPES, type Meeting } from '../../shared/schema.ts';
import { applyCommand, newSession, stepCount, toScreen, type SessionState } from '../../shared/session.ts';
import { Stage } from '../stage/Stage.tsx';
import { Icon } from '../ui/icons.tsx';
import { toastError } from '../ui/kit.tsx';

export function Preview({ id }: { id: string }) {
  const [m, setM] = useState<Meeting | null>(null);
  useEffect(() => { api<Meeting>(`/meetings/${id}`).then(setM).catch(toastError); }, [id]);
  return m ? <Walk m={m} /> : null;
}

function Walk({ m }: { m: Meeting }) {
  const blocks = useMemo(() => allBlocks(m).filter((b) => onScreen(b.visibility)), [m]);
  const [s, setS] = useState<SessionState>(() => { const x = newSession(m, 'ДЕМО', '', 0); x.phones = false; return x; });
  const cmd = (c: Parameters<typeof applyCommand>[1]) => setS((prev) => { const n = structuredClone(prev); applyCommand(n, c, Date.now()); return n; });
  const idx = s.stage.kind === 'block' ? blocks.findIndex((b) => b.id === s.stage.blockId) : -1;
  const cur = blocks[idx];

  const next = () => {
    if (cur && ONE_ITEM_TYPES.includes(cur.type) && (s.stage.item ?? 0) < (cur.items?.length ?? 0) - 1) return cmd({ type: 'item', index: (s.stage.item ?? 0) + 1 });
    if (cur && s.stage.step < stepCount(cur)) return cmd({ type: 'step', delta: 1 });
    if (blocks[idx + 1]) cmd({ type: 'show', blockId: blocks[idx + 1].id });
  };
  const prev = () => {
    if (cur && s.stage.step > 0) return cmd({ type: 'step', delta: -1 });
    if (idx > 0) cmd({ type: 'show', blockId: blocks[idx - 1].id });
    else cmd({ type: 'stage', kind: 'cover' });
  };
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
    <div className="screen-page" style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ flex: 1, minHeight: 0 }} onClick={next}><Stage view={toScreen(s, 0, { code: '—', url: '' })} /></div>
      <div className="topbar" style={{ position: 'static', borderTop: '1px solid var(--line)', borderBottom: 0 }}>
        <button className="btn btn-ghost" onClick={() => navigate('/')}><Icon name="left" />Библиотека</button>
        <span className="muted grow">Предпросмотр · {cur ? `${idx + 1} / ${blocks.length} · ${cur.title || cur.heading || ''}` : 'Обложка'} · активности показаны в исходном состоянии</span>
        <button className="btn btn-icon" onClick={prev} aria-label="Назад"><Icon name="left" /></button>
        <button className="btn btn-primary" onClick={next}>Дальше <Icon name="right" size={14} /></button>
      </div>
    </div>
  );
}
