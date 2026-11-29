// Окно проектора: кликер и навигация доступны только вошедшему ведущему.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, useLive } from '../lib/api.ts';
import type { ScreenView } from '../../shared/session.ts';
import { Stage } from '../stage/Stage.tsx';
import { Icon } from '../ui/icons.tsx';

export function Screen({ code }: { code: string }) {
  const key = new URLSearchParams(location.search).get('key') ?? '';
  const { data, conn, error } = useLive<ScreenView>(`/api/live/${code}/stream?role=screen&key=${encodeURIComponent(key)}`);
  const [idle, setIdle] = useState(false);
  const [leader, setLeader] = useState(false);
  const [controlError, setControlError] = useState('');
  const [fs, setFs] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const h = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const queue = useRef(Promise.resolve());
  const canControl = leader && conn === 'live' && !!data && data.status !== 'ended';

  useEffect(() => {
    let active = true;
    api<{ leader: boolean }>('/me').then((r) => { if (active) setLeader(r.leader); }).catch(() => {});
    return () => { active = false; };
  }, []);

  // Быстрые нажатия кликера выполняются по порядку, без повторной отправки при ошибке.
  const send = useCallback((cmd: object) => {
    queue.current = queue.current.then(() => api(`/live/${code}/cmd`, { body: cmd }))
      .then(() => setControlError(''), (e) => setControlError(e.message));
  }, [code]);
  const navigate = useCallback((delta: 1 | -1) => send({ type: 'navigate', delta }), [send]);

  const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  useEffect(() => {
    const wake = () => { setIdle(false); clearTimeout(timer.current); timer.current = setTimeout(() => setIdle(true), 2500); };
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || /INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable) return;
      if (['f', 'F', 'а', 'А'].includes(e.key)) { e.preventDefault(); toggleFs(); return; }
      if (!canControl || ([' ', 'Enter'].includes(e.key) && target.closest('button, a'))) return;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); navigate(1); }
      if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); navigate(-1); }
    };
    wake();
    window.addEventListener('mousemove', wake);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('mousemove', wake); window.removeEventListener('keydown', key); clearTimeout(timer.current); };
  }, [canControl, navigate]);
  useEffect(() => { if (data) document.title = `Экран — ${data.meta.title}`; }, [data?.meta.title]);

  return (
    <div className={`screen-page ${idle ? 'idle' : ''}`} onDoubleClick={toggleFs}>
      {data ? <Stage view={data} live /> : <div className="screen-wait">{error ?? 'Подключение к встрече…'}</div>}
      <div className="screen-hint" role="toolbar" aria-label="Управление презентацией" onDoubleClick={(e) => e.stopPropagation()}>
        {conn !== 'live' && data && <span className="screen-hint-status" role="status">Нет связи — переподключение…</span>}
        {leader && <>
          {canControl && data.status !== 'running' && (
            <button className="screen-hint-text primary" onClick={() => send({ type: data.status === 'paused' ? 'resume' : 'start' })}>
              <Icon name="play" size={14} />{data.status === 'paused' ? 'Продолжить' : 'Начать встречу'}
            </button>
          )}
          {canControl && data.next && <button className="screen-hint-text" onClick={() => send({ type: 'navigate', delta: 1, skip: true })} title="Сразу к следующему слайду">Пропустить</button>}
          <button disabled={!canControl} onClick={() => navigate(-1)} aria-label="Назад" title="Назад · ← / Page Up"><Icon name="left" size={22} /></button>
          {canControl && data.next && <span className="screen-hint-next" aria-live="polite">{data.next}</span>}
          <button disabled={!canControl} onClick={() => navigate(1)} aria-label="Дальше" title={`${data?.next ?? 'Дальше'} · → / Page Down / Пробел`}><Icon name="right" size={22} /></button>
          <span className="screen-hint-sep" aria-hidden />
        </>}
        <button onClick={toggleFs} aria-label={fs ? 'Выйти из полноэкранного режима' : 'Во весь экран'} title={`${fs ? 'Выйти из полноэкранного режима' : 'Во весь экран'} · F`}>
          <Icon name={fs ? 'shrink' : 'expand'} size={19} />
        </button>
      </div>
      {controlError && <p className="screen-control-error" role="alert">{controlError}</p>}
    </div>
  );
}
