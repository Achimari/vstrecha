// Режим чтения конспекта (и печати) + исходный конспект без изменений.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.ts';
import { Link, navigate, useTitle } from '../lib/router.tsx';
import type { Meeting } from '../../shared/schema.ts';
import { passageOf } from '../../shared/session.ts';
import { Topbar } from '../ui/Topbar.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, PageState } from '../ui/kit.tsx';
import { Reader } from '../ui/Reader.tsx';
import { BlockContent, BlockMeta, MeetingHeader } from './conspect.tsx';
import { startMeeting } from './Library.tsx';

export function Outline({ id }: { id: string }) {
  const [m, setM] = useState<Meeting | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [tab, setTab] = useState<'plan' | 'source'>('plan');
  const [reading, setReading] = useState(false);
  const load = () => { setErr(null); api<Meeting>(`/meetings/${id}`).then(setM).catch(setErr); };
  useEffect(load, [id]);
  useTitle(m ? `Конспект: ${m.title}` : 'Конспект');
  // Читалка в конспекте — из сохранённой встречи (это не живая сессия).
  const passage = useMemo(() => ({ status: 'ready' as const, passage: m ? passageOf(m) : null }), [m]);
  if (!m) return <><Topbar title="Конспект" /><main id="main" tabIndex={-1} className="page"><PageState error={err} onRetry={load} what="конспект" /></main></>;
  return (
    <>
      <Topbar title={m.title}>
        <button className="btn btn-ghost tb-wide" onClick={() => window.print()}>Печать</button>
        <Link to={`/edit/${id}`} className="btn tb-wide"><Icon name="edit" size={14} />Редактировать</Link>
        <span className="tb-narrow">
          <Menu label="Действия конспекта" trigger={(open) => <button className="btn btn-ghost" onClick={open}><Icon name="more" size={14} />Ещё</button>}>
            {(close) => (
              <>
                <button onClick={() => { close(); navigate(`/edit/${id}`); }}><Icon name="edit" />Редактировать</button>
                <button onClick={() => { close(); window.print(); }}><Icon name="doc" />Печать</button>
              </>
            )}
          </Menu>
        </span>
        <button className="btn btn-primary" onClick={() => startMeeting(id)}><Icon name="play" size={12} />Начать встречу</button>
      </Topbar>
      <main id="main" tabIndex={-1} className="ws-center outline-page" style={{ overflow: 'visible' }}>
        <div className="ed-tabs" role="group" aria-label="Что показать">
          <button aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>Конспект встречи</button>
          <button aria-pressed={tab === 'source'} onClick={() => setTab('source')}>Исходный конспект</button>
        </div>
        {tab === 'source' ? (m.source ? <div className="source-text">{m.source}</div> : <p className="muted">Исходный конспект не сохранён.</p>) : (
          <>
            <MeetingHeader m={m} onRead={() => setReading(true)} />
            {m.sections.map((s, si) => (
              <section key={s.id} className="cs-sec">
                <h2 className="cs-sec-title"><span className="mono">{String(si + 1).padStart(2, '0')}</span>{s.title}{s.ref && <em>{s.ref}</em>}</h2>
                {s.blocks.map((b) => (
                  <article key={b.id} className={`cs-blk t-${b.type}`}>
                    <div className="cs-blk-head"><BlockMeta b={b} /></div>
                    <BlockContent b={b} />
                  </article>
                ))}
              </section>
            ))}
          </>
        )}
      </main>
      <Reader open={reading} onClose={() => setReading(false)} state={passage} variant="workspace" fallbackRef={m.ref} />
    </>
  );
}
