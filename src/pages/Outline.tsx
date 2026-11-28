// Режим чтения конспекта (и печати) + исходный конспект без изменений.
import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { Link } from '../lib/router.tsx';
import type { Meeting } from '../../shared/schema.ts';
import { Topbar } from '../ui/Topbar.tsx';
import { Icon } from '../ui/icons.tsx';
import { toastError } from '../ui/kit.tsx';
import { BlockContent, BlockMeta, MeetingHeader } from './conspect.tsx';
import { startMeeting } from './Library.tsx';

export function Outline({ id }: { id: string }) {
  const [m, setM] = useState<Meeting | null>(null);
  const [tab, setTab] = useState<'plan' | 'source'>('plan');
  useEffect(() => { api<Meeting>(`/meetings/${id}`).then(setM).catch(toastError); }, [id]);
  if (!m) return null;
  return (
    <>
      <Topbar title={m.title}>
        <button className="btn btn-ghost" onClick={() => window.print()}>Печать</button>
        <Link to={`/edit/${id}`} className="btn"><Icon name="edit" size={14} />Редактировать</Link>
        <button className="btn btn-primary" onClick={() => startMeeting(id)}><Icon name="play" size={12} />Начать встречу</button>
      </Topbar>
      <main className="ws-center outline-page" style={{ overflow: 'visible' }}>
        <div className="ed-tabs">
          <button aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>Конспект встречи</button>
          <button aria-pressed={tab === 'source'} onClick={() => setTab('source')}>Исходный конспект</button>
        </div>
        {tab === 'source' ? (m.source ? <div className="source-text">{m.source}</div> : <p className="muted">Исходный конспект не сохранён.</p>) : (
          <>
            <MeetingHeader m={m} />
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
    </>
  );
}
