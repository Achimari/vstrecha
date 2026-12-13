// Интерфейс участника: подключение без регистрации, экран ожидания, ответы, личные заметки, библейский текст.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, useLive, storage, ApiError } from '../lib/api.ts';
import { navigate } from '../lib/router.tsx';
import { compareState, type HistoryItem, type ItemInfo, type ParticipantView, type Passage, type ScriptureFocus, type SectionInfo } from '../../shared/session.ts';
import { ACTIVITY_LABELS, ONE_ITEM_TYPES, type Activity, type Block, type Theme } from '../../shared/schema.ts';
import { optionLabels } from '../../shared/activities.ts';
import { themeVars } from '../stage/Stage.tsx';
import { PhoneInput } from '../activities/PhoneInput.tsx';
import { Results } from '../activities/Results.tsx';
import { VISUALS } from '../visuals/index.ts';
import { Reader, type PassageState } from '../ui/Reader.tsx';
import { PhoneMedia } from '../ui/PhoneMedia.tsx';
import { Boundary } from '../ui/kit.tsx';

const DEFAULT_PHONE: Theme = { display: 'literata', motif: 'none', dark: { bg: '#121212', fg: '#f0eee8', muted: '#8e8c86', line: '#2c2b29', accent: '#ff6a3d', accent2: '#d9b26a', surface: '#1c1b19' } };

/** Честное описание приватности: что видит ведущий и где хранятся данные. Проверяется в tests/unit/privacy.test.ts. */
export const PRIVACY_NOTE = 'Регистрация не нужна. Ведущий видит ответы без имён и псевдонимов — только тексты и общие итоги. Ваш псевдоним виден только вам. Сервер встречи хранит связь ответов с этим телефоном (чтобы не принять ответ дважды), пока ведущий не удалит данные.';

export function Join() {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Подключиться · Встреча'; }, []);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const c = code.trim().toUpperCase();
    setBusy(true);
    try { await api(`/live/${c}/info`); navigate(`/j/${c}`); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="ph" style={themeVars(DEFAULT_PHONE, 'dark')}>
      <main className="ph-join">
        <form className="ph-join-form" onSubmit={go} noValidate>
          <span className="ph-kicker">Встреча</span>
          <h1>Подключиться</h1>
          <p className="ph-muted" id="join-help">Введите код, который ведущий показывает на экране.</p>
          <input className="ph-input code" value={code} onChange={(e) => { setCode(e.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6)); setErr(''); }}
            placeholder="КОД" autoCapitalize="characters" autoComplete="off" inputMode="text" aria-label="Код встречи"
            aria-describedby={err ? 'join-help join-err' : 'join-help'} aria-invalid={!!err || undefined} autoFocus />
          {err && <p className="ph-error" id="join-err" role="alert">{err}</p>}
          <button className="ph-btn primary" disabled={code.length < 4 || busy}>{busy ? 'Проверяем код…' : 'Продолжить'}</button>
        </form>
      </main>
    </div>
  );
}

type Info = { title: string; status: string; phones: boolean; theme: Theme };

export function Participant({ code }: { code: string }) {
  const tokenKey = `vs:p:${code}`;
  const [token, setToken] = useState<string | null>(() => storage.get(tokenKey, null));
  const [info, setInfo] = useState<Info | null>(null);
  const [infoErr, setInfoErr] = useState<ApiError | null>(null);
  const loadInfo = useCallback(() => { setInfoErr(null); api<Info>(`/live/${code}/info`).then(setInfo).catch((e) => setInfoErr(e)); }, [code]);
  useEffect(loadInfo, [loadInfo]);
  useEffect(() => { document.title = info ? `${info.title} · Встреча` : 'Встреча'; }, [info]);
  const theme = info?.theme ?? DEFAULT_PHONE;
  const onToken = useCallback((t: string) => { storage.set(tokenKey, t); setToken(t); }, [tokenKey]);

  if (infoErr) {
    const gone = infoErr.status === 404 || infoErr.status === 410;
    return (
      <Shell theme={theme}>
        <Center title={gone ? 'Встреча не найдена' : 'Не получилось подключиться'} text={infoErr.message}
          action={<div className="ph-actions">
            {!gone && <button className="ph-btn primary" onClick={loadInfo}>Повторить</button>}
            <a className="ph-btn" href="/join">Ввести другой код</a>
          </div>} />
      </Shell>
    );
  }
  if (!info) return <Shell theme={theme}><Center title="Подключаемся…" busy /></Shell>;
  if (!token) return <Shell theme={theme}><Welcome code={code} info={info} onJoined={onToken} /></Shell>;
  return <Live code={code} token={token} theme={theme} onToken={onToken} />;
}

function Shell({ theme, children }: { theme: Theme; children: React.ReactNode }) {
  return <div className="ph" style={themeVars(theme, 'dark')}><main className="ph-main">{children}</main></div>;
}

function Center({ title, text, action, kicker, busy }: { title: string; text?: string; action?: React.ReactNode; kicker?: string; busy?: boolean }) {
  return (
    <div className="ph-center" aria-busy={busy || undefined}>
      {kicker && <span className="ph-kicker">{kicker}</span>}
      <h1>{title}</h1>
      {text && <p className="ph-muted">{text}</p>}
      {action}
    </div>
  );
}

function Welcome({ code, info, onJoined }: { code: string; info: Info; onJoined: (t: string) => void }) {
  const [nick, setNick] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (info.status === 'ended') return <Center kicker={info.title} title="Встреча завершена" text="Спасибо, что были с нами." action={<a className="ph-btn" href="/join">Ввести другой код</a>} />;
  if (!info.phones) return <Center kicker={info.title} title="Встреча без телефонов" text="Ведущий проводит эту встречу без голосований с телефонов. Просто участвуйте в разговоре." />;
  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try { const r = await api<{ token: string }>(`/live/${code}/join`, { body: { nick: nick.trim() || undefined } }); onJoined(r.token); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <form className="ph-join" onSubmit={join}>
      <span className="ph-kicker">Код {code}</span>
      <h1>{info.title}</h1>
      <p className="ph-muted ph-privacy">{PRIVACY_NOTE}</p>
      <label className="ph-field"><span>Псевдоним (необязательно)</span>
        <input className="ph-input" value={nick} maxLength={24} onChange={(e) => setNick(e.target.value)} placeholder="Можно оставить пустым" autoComplete="off"
          aria-describedby="nick-help" />
        <small id="nick-help">Виден только на вашем телефоне.</small>
      </label>
      {err && <p className="ph-error" role="alert">{err}</p>}
      <button className="ph-btn primary" disabled={busy}>{busy ? 'Подключаемся…' : 'Подключиться'}</button>
    </form>
  );
}

/** Ключ того, что сейчас на экране телефона: от него зависит прокрутка. Новый вопрос подборки — новый ключ; голоса и счётчики его не меняют. */
const blockKey = (v: ParticipantView, b: Block) => `b:${b.id}:${v.run?.round ?? ''}:${v.itemInfo?.index ?? ''}`;

/** Подписи показа: текущий эфир (шаг, раздел, вопрос, страница Писания на экране) или запись истории. */
interface Shown { step: number; section?: SectionInfo | null; itemInfo?: ItemInfo | null; scripture?: ScriptureFocus | null }
const liveShown = (v: ParticipantView): Shown => ({ step: v.step, section: v.section, itemInfo: v.itemInfo, scripture: v.scripture });
const entryShown = (e: HistoryItem): Shown => ({ step: e.step, section: e.section, itemInfo: e.itemInfo });

function Live({ code, token, theme, onToken }: { code: string; token: string; theme: Theme; onToken: (t: string) => void }) {
  // error — окончательный отказ (встреча удалена): повторы прекращены, показанное ранее больше не «в эфире».
  const { data, conn, error, status: errStatus, retry } = useLive<ParticipantView>(`/api/live/${code}/stream?role=participant&token=${encodeURIComponent(token)}`);
  const [asking, setAsking] = useState(false);
  // Ответ отправлен, но новое состояние ещё не пришло — не показываем форму повторно. Дальше истина — с сервера.
  const [sent, setSent] = useState<{ key: string; rev: number } | null>(null);
  // Связь потеряна: если сервер больше не знает этот токен (данные удалены), он выдаст новый.
  useEffect(() => {
    if (conn !== 'lost' || error) return;
    api<{ token: string }>(`/live/${code}/join`, { body: { token } }).then((r) => { if (r.token !== token) onToken(r.token); }).catch(() => {});
  }, [conn]);

  const v = data;
  const stale = !!v && (conn !== 'live' || !!error);
  const th = v?.meta.theme ?? theme;
  const roundKey = v?.block && v.run ? `${v.block.id}:${v.run.round}` : '';
  const draftKey = `vs:d:${code}:${token.slice(0, 8)}:${roundKey}`;

  // История: подгружается только когда сервер добавил или раскрыл запись (голоса и счётчики её не меняют).
  const [hist, setHist] = useState<HistoryItem[]>([]);
  const loadHistory = () => api<{ entries: HistoryItem[] }>(`/live/${code}/history?token=${encodeURIComponent(token)}`).then((r) => setHist(r.entries)).catch(() => {});
  useEffect(() => { if (v) loadHistory(); }, [v?.history.rev, token]);
  // Личная позиция просмотра: null — следим за эфиром. Ничего не отправляет на сервер и не двигает экран.
  const [pos, setPos] = useState<number | null>(null);
  const liveIdx = v?.history.live ? hist.findIndex((e) => e.key === v.history.live) : -1;
  const back = () => { const from = pos ?? (liveIdx >= 0 ? liveIdx : hist.length); if (from > 0) { setPos(from - 1); if (pos === null) loadHistory(); } };
  const fwd = () => { if (pos === null) return; const n = pos + 1; setPos(n === liveIdx || n >= hist.length ? null : n); };
  const review = pos !== null && hist[pos] ? hist[pos] : null;
  // «Сейчас на экране» (слайд только для презентации) — текущий вид с сервера, а не запись истории с максимумом раскрытого.
  // Из записи берутся только свой ответ и разрешённые итоги.
  const onScreen: HistoryItem | null = v?.screen
    ? { ...(liveIdx >= 0 ? hist[liveIdx] : { key: v.screen.id, blockId: v.screen.id, at: 0 }), step: v.step, block: v.screen }
    : null;

  // Библейский текст: загружается один раз из копии встречи в сессии и переживает переподключение.
  const [reading, setReading] = useState(false);
  const [passage, setPassage] = useState<PassageState>({ status: 'idle', passage: null });
  const loadPassage = useCallback(() => {
    setPassage((p) => (p.status === 'ready' ? p : { status: 'loading', passage: null }));
    api<{ passage: Passage | null }>(`/live/${code}/passage?token=${encodeURIComponent(token)}`)
      .then((r) => setPassage({ status: 'ready', passage: r.passage }))
      .catch((e) => setPassage((p) => (p.status === 'ready' ? p : { status: 'error', passage: null, error: (e as Error).message })));
  }, [code, token]);
  useEffect(() => { if (v && passage.status === 'idle') loadPassage(); }, [!!v]);
  const openReader = () => { if (passage.status === 'error') loadPassage(); setReading(true); };
  const closeReader = useCallback(() => setReading(false), []);

  const [alert, setAlert] = useState('');
  const alertTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const alertBox = (t: string) => { setAlert(t); clearTimeout(alertTimer.current); alertTimer.current = setTimeout(() => setAlert(''), 4000); };
  const submit = async (answer: unknown) => {
    try {
      await api(`/live/${code}/answer`, { body: { token, blockId: v!.block!.id, round: v!.run!.round, answer } });
      setSent({ key: roundKey, rev: v!.rev });
      storage.del(draftKey);
      setAnnounce('Ответ принят.');
      return true;
    } catch (e) {
      alertBox((e as Error).message);
      return false;
    }
  };

  const justSent = sent?.key === roundKey && sent.rev === v?.rev;
  const taskOpen = !!v?.run?.accepting && v.run.mine.length === 0 && !justSent;

  /* ---------- Прокрутка по смыслу: новый слайд или задание — с начала, возврат — туда, где были ---------- */
  const liveView = !v ? 'none' : v.status === 'ended' ? 'ended' : v.status === 'paused' ? 'paused' : v.block ? blockKey(v, v.block) : v.screen ? blockKey(v, v.screen) : 'wait';
  const viewKey = review ? `h:${review.key}` : liveView;
  const positions = useRef(new Map<string, number>());
  const lastY = useRef(0);
  const shownKey = useRef(viewKey);
  const shownLive = useRef(liveView);
  useEffect(() => {
    const onScroll = () => { lastY.current = window.scrollY; };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    // Ведущий показал другое — у нового эфира нет «прежней позиции», даже если этот слайд уже был.
    if (liveView !== shownLive.current) { positions.current.delete(liveView); shownLive.current = liveView; }
    if (viewKey === shownKey.current) return;
    positions.current.set(shownKey.current, lastY.current);
    shownKey.current = viewKey;
    const y = positions.current.get(viewKey) ?? 0;
    window.scrollTo(0, y);
    lastY.current = y;
  }, [viewKey, liveView]);

  // Объявления для экранного диктора: новое задание и смена связи — один раз, без счётчиков и голосов.
  const [announce, setAnnounce] = useState('');
  const taskKey = taskOpen ? roundKey : '';
  useEffect(() => { if (taskKey && v?.block) setAnnounce(`Открылось задание: ${v.block.activity?.prompt || v.block.heading || ''}`); }, [taskKey]);
  const wasLost = useRef(false);
  useEffect(() => { if (error) { wasLost.current = false; setAnnounce('Встреча больше недоступна.'); } }, [error]);
  useEffect(() => {
    if (error) return;
    if (conn === 'lost' && v) { wasLost.current = true; setAnnounce('Связь потеряна. Переподключаемся.'); }
    if (conn === 'live' && wasLost.current) { wasLost.current = false; setAnnounce('Связь восстановлена.'); }
  }, [conn]);
  // Прокруткой управляем сами: возврат по истории (закрытие читалки «Назад») не должен прыгать к старой позиции.
  useEffect(() => { const prev = history.scrollRestoration; history.scrollRestoration = 'manual'; return () => { history.scrollRestoration = prev; }; }, []);
  // Задание открылось, пока читают текст: спокойное уведомление в читалке, читалку не закрываем и фокус не забираем.
  // Ответить можно, только пока ведущий не закрыл приём: уведомление честно меняется, когда задание закрылось или сменилось.
  const [readNote, setReadNote] = useState<{ key: string; open: boolean } | null>(null);
  useEffect(() => {
    if (!reading) return;
    if (taskKey) setReadNote({ key: taskKey, open: true });
    else setReadNote((n) => n && { ...n, open: false });
  }, [taskKey]);
  useEffect(() => { if (!reading) setReadNote(null); }, [reading]);

  // Нижняя панель: её реальная высота (с переносами, зумом и safe area) — отступ для кнопки отправки и прокрутки к полям.
  const dock = useRef<HTMLDivElement>(null);
  const [dockH, setDockH] = useState(0);
  useLayoutEffect(() => {
    const el = dock.current;
    if (!el) { setDockH(0); return; }
    const ro = new ResizeObserver(() => setDockH(el.offsetHeight));
    ro.observe(el);
    setDockH(el.offsetHeight);
    return () => ro.disconnect();
  }, [hist.length > 0]);
  useEffect(() => {
    const root = document.documentElement;
    root.style.scrollPaddingBottom = `${dockH + 96}px`;
    return () => { root.style.scrollPaddingBottom = ''; };
  }, [dockH]);

  useEffect(() => { document.title = v ? `${v.meta.title} · Встреча` : 'Встреча'; }, [v?.meta.title]);

  let body: React.ReactNode;
  if (error) {
    // Встреча удалена или завершена навсегда: не делаем вид, что связь есть. Черновики и записи на телефоне не трогаем.
    body = <Center kicker={v?.meta.title} title={errStatus === 410 ? 'Встреча завершена' : 'Встреча больше недоступна'}
      text={`${error}. Новых слайдов и заданий не будет${v ? ' — показанное ранее больше не обновляется' : ''}.`}
      action={<div className="ph-actions">
        <button className="ph-btn primary" onClick={retry}>Проверить снова</button>
        {passage.status === 'ready' && passage.passage && <button className="ph-btn" onClick={openReader}>Открыть библейский текст</button>}
        <a className="ph-btn" href="/join">Ввести другой код</a>
      </div>} />;
  } else if (!v) {
    body = error ? <Center title="Встреча недоступна" text={error} action={<a className="ph-btn" href="/join">Ввести другой код</a>} />
      : conn === 'lost' ? <Center title="Не удаётся подключиться" text="Нет связи с сервером встречи. Проверьте Wi-Fi или мобильный интернет — мы продолжаем пробовать."
        action={<div className="ph-actions"><button className="ph-btn primary" onClick={retry}>Повторить сейчас</button><a className="ph-btn" href="/join">Ввести другой код</a></div>} />
      : <Center title="Подключаемся…" busy />;
  } else if (v.status === 'ended' && !review) {
    body = <Center kicker={v.meta.title} title="Встреча завершена" text="Спасибо, что были с нами! Библейский текст встречи остаётся доступен."
      action={<button className="ph-btn" onClick={openReader}>Открыть библейский текст</button>} />;
  } else if (review) body = <ReviewCard e={review} v={v} code={code} shown={entryShown(review)} />;
  else if (v.status === 'paused') body = <Center kicker={v.meta.title} title="Небольшая пауза" text="Скоро продолжим. Можно перечитать библейский текст." />;
  else if (v.block) body = <BlockView v={v} code={code} submit={submit} justSent={justSent} draftKey={draftKey} />;
  else if (onScreen) body = <ReviewCard e={onScreen} v={v} code={code} shown={liveShown(v)} live stale={stale} />;
  else body = <Waiting v={v} />;

  return (
    <div className="ph" style={{ ...themeVars(th, 'dark'), ['--dock-h' as string]: `${dockH}px` }}>
      <header className="ph-top">
        <span className="ph-title"><span className={`ph-conn ${error ? 'lost' : conn}`} aria-hidden />{v?.meta.title ?? 'Встреча'}</span>
        {v && !(error && !passage.passage) && <button className="ph-bible" onClick={openReader} aria-haspopup="dialog"><BookIcon />Библейский текст</button>}
      </header>
      {v && conn !== 'live' && !error && (
        <div className="ph-banner" role="status">
          <span>Связь потеряна. Переподключаемся… Показано последнее известное состояние.</span>
          <button className="ph-link" onClick={retry}>Повторить</button>
        </div>
      )}
      {review && (
        <div className={`ph-review-bar ${taskOpen ? 'task' : ''}`} role="status">
          <span>{taskOpen ? 'Открылось задание' : `Вы смотрите ранее показанное · ${pos! + 1} из ${hist.length}`}</span>
          {taskOpen && <button className="ph-link" onClick={() => setPos(null)}>Ответить</button>}
        </div>
      )}
      <main className="ph-main" key={viewKey}>{body}</main>
      <div className="sr-only" aria-live="polite">{announce}</div>
      {alert && <div className="ph-toast" role="alert">{alert}</div>}
      {v && v.status !== 'ended' && !error && (
        <footer className="ph-foot">
          {asking ? <Ask code={code} token={token} onDone={(ok) => { setAsking(false); if (ok) alertBox('Вопрос отправлен ведущему'); }} />
            : <button className="ph-link ph-ask-open" onClick={() => setAsking(true)}>Задать вопрос ведущему</button>}
        </footer>
      )}
      {v && hist.length > 0 && !error && (
        <div className="ph-dock" ref={dock}>
          <nav className="ph-histnav" aria-label="Показанные слайды">
            <button className="ph-btn" onClick={back} disabled={(pos ?? (liveIdx >= 0 ? liveIdx : hist.length)) <= 0}>← Назад</button>
            {review ? <button className="ph-btn primary" onClick={() => setPos(null)}>К текущему</button>
              : <span className={`ph-live-chip ${stale ? 'stale' : ''}`}><i />{stale ? 'Нет связи' : 'Прямой эфир'}</span>}
            <button className="ph-btn" onClick={fwd} disabled={!review}>Дальше →</button>
          </nav>
        </div>
      )}
      <Reader open={reading} onClose={closeReader} state={passage} onRetry={loadPassage} fallbackRef={v?.meta.ref}
        notice={readNote && (readNote.open
          ? <><span>Открыто задание. Ответить можно, пока ведущий не закроет приём.</span><button type="button" onClick={() => { setReading(false); setPos(null); }}>К заданию</button></>
          : <span>Приём ответов по заданию закрыт.</span>)} />
    </div>
  );
}

function BookIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 6.5C10.5 5.2 8.4 4.5 5 4.5v14c3.4 0 5.5.7 7 2 1.5-1.3 3.6-2 7-2v-14c-3.4 0-5.5.7-7 2Z" /><path d="M12 6.5v14" /></svg>;
}

function Waiting({ v }: { v: ParticipantView }) {
  return (
    <div className="ph-center ph-wait">
      <div className="ph-wait-mark" aria-hidden><i /><i /></div>
      <h1>{v.status === 'ready' ? 'Скоро начнём' : 'Слушаем и обсуждаем'}</h1>
      <p className="ph-muted">{v.status === 'ready' ? 'Вы подключены. Когда понадобится ваш ответ, задание появится здесь само.' : 'Сейчас ничего нажимать не нужно. Когда ведущий запустит задание, оно появится здесь.'}</p>
      {v.nick && <p className="ph-muted">Ваш псевдоним: {v.nick}</p>}
    </div>
  );
}

function ActivityHead({ b, a, roundLabel }: { b: Block; a: Activity; roundLabel?: string }) {
  return (
    <div className="ph-q">
      <span className="ph-kicker">{b.heading && b.heading !== a.prompt ? b.heading : ACTIVITY_LABELS[a.kind]}{roundLabel && ` · ${roundLabel}`}</span>
      {a.kind === 'dilemma' && a.situation && <p className="ph-situation">{a.situation}</p>}
      {a.kind === 'agree' ? <h1 className="ph-statement" id="task-q">{b.text ?? a.prompt}</h1> : <h1 id="task-q">{a.prompt}</h1>}
    </div>
  );
}

/**
 * Визуальный компонент на телефоне: своя вёрстка из реестра по раскрытым параметрам и шагу.
 * Нет вида для телефона, параметры пусты (запись старой сессии) или компонент упал — понятная подсказка, а не пустота.
 */
function PhoneVisual({ b, step, run, v }: { b: Block; step: number; run: ParticipantView['run']; v: ParticipantView }) {
  const def = b.visual && VISUALS[b.visual.key];
  if (!def) return null;
  const hint = b.activity ? null : <p className="ph-muted">Схема раскрывается на экране по шагам — следите за проектором.</p>;
  if (!def.Phone || !Object.keys(b.visual!.props).length) return hint;
  return (
    <Boundary resetKey={`${b.id}:${step}`} fallback={<p className="ph-muted">Схему не удалось показать на телефоне — смотрите на экран.</p>}>
      <def.Phone block={b} props={b.visual!.props} step={step} run={run} meta={v.meta} />
    </Boundary>
  );
}

function BlockView({ v, code, submit, justSent, draftKey }: { v: ParticipantView; code: string; submit: (a: unknown) => Promise<boolean>; justSent: boolean; draftKey: string }) {
  const b = v.block!;
  const a = b.activity;
  const run = v.run;
  const visual = b.visual ? <PhoneVisual b={b} step={v.step} run={run} v={v} /> : null;

  const shown = liveShown(v);
  if (a?.kind === 'reflection') return <ReflectionBlock b={b} code={code} shown={shown} />;

  if (!a || a.kind === 'discussion' || !run) {
    return (
      <div className="ph-content">
        <PublicContent b={b} shown={shown} skipHeading={!!b.visual && !!VISUALS[b.visual.key]?.phoneHeading} />
        <DiscussionPrompt b={b} />
        {visual}
        {(a?.kind === 'discussion' || ONE_ITEM_TYPES.includes(b.type)) && <p className="ph-muted">Обсуждаем вслух.</p>}
      </div>
    );
  }

  const answered = run.mine.length > 0 && (a.kind !== 'board' || run.mine.length >= (a.perPerson ?? 1));
  const head = <ActivityHead b={b} a={a} roundLabel={run.rounds.length > 1 ? run.rounds[run.round] ?? `Раунд ${run.round + 1}` : undefined} />;
  const live = run.results && run.results.some((r) => r.total > 0) && <div className="ph-results" aria-live="off"><Results results={run.results} rounds={run.rounds} compact /></div>;

  if (run.accepting && !answered && !justSent) {
    return (
      <div className="ph-content">
        {head}{visual}
        <PhoneInput key={draftKey} draftKey={draftKey} a={a} submit={submit} prev={run.prev} mine={run.mine} node={a.kind === 'branch' ? a.start : undefined} />
        {live && <details className="ph-live-res"><summary>Как отвечают другие</summary>{live}</details>}
      </div>
    );
  }
  return (
    <div className="ph-content">
      {head}
      {visual}
      {run.extraShown && a.extra && <p className="ph-extra">{a.extra}</p>}
      <div className="ph-done">
        {(answered || justSent) && <span className="ph-check" aria-hidden>✓</span>}
        {run.phase === 'ready' || (run.phase === 'open' && !run.accepting) ? <p>Задание откроется, когда ведущий начнёт приём ответов.</p>
          : run.phase === 'open' ? <p>Ответ принят. Дождитесь продолжения обсуждения.</p>
          : <p>{answered ? 'Ответ принят. ' : ''}Приём ответов завершён.</p>}
      </div>
      {live}
      {live && <p className="ph-muted">Голоса — начало разговора, а не ответ.</p>}
    </div>
  );
}

/**
 * Публичное содержимое блока (то, что на экране): заголовок, Писание, вопрос, медиа, мысль, сравнение.
 * Раскрытие — только из публичной проекции и shared-правил (compareState, scriptureFocus), без своих порогов.
 */
function PublicContent({ b, shown, skipHeading }: { b: Block; shown: Shown; skipHeading?: boolean }) {
  const q = ONE_ITEM_TYPES.includes(b.type) ? b.items?.[0] : undefined;
  // Заголовок раздела и заключение до финального вопроса — главный заголовок, как на экране; остальное — подпись.
  const title = b.type === 'heading' || (b.type === 'conclusion' && !b.text);
  const kicker = [b.type === 'heading' && shown.section ? `Раздел ${shown.section.index + 1} из ${shown.section.total}` : title ? '' : b.heading,
    q && shown.itemInfo ? `Вопрос ${shown.itemInfo.index + 1} из ${shown.itemInfo.total}` : ''].filter(Boolean).join(' · ');
  const cmp = b.compare && compareState(b, shown.step);
  return (
    <>
      {kicker && !skipHeading && <span className="ph-kicker">{kicker}</span>}
      {title && b.heading && !skipHeading && <h1 className="ph-heading">{b.heading}</h1>}
      {b.ref && !skipHeading && <span className="ph-ref">{b.ref}</span>}
      {q && <h1 className="ph-question">{q}</h1>}
      {b.media?.url && !skipHeading && <PhoneMedia media={b.media} heading={b.heading} />}
      {b.verses && <Verses b={b} focus={shown.scripture} />}
      {!q && !!b.items?.length && <ul className="ph-items">{b.items.map((it, i) => <li key={i}>{it}</li>)}</ul>}
      {b.text && <p className={b.type === 'big-idea' || b.type === 'conclusion' ? 'ph-idea' : 'ph-text'}>{b.text}</p>}
      {b.compare && cmp && (
        <div className="ph-compare">
          {([[b.compare.left, cmp.left], [b.compare.right, cmp.right]] as const).map(([c, on], i) => (
            <div key={i} className={on ? 'on' : 'next'} data-side={i ? 'right' : 'left'}>
              {!on && <small className="ph-next">Следом на экране</small>}
              <b>{c.title}</b>{c.text && <p>{c.text}</p>}{c.items && <ul>{c.items.map((x) => <li key={x}>{x}</li>)}</ul>}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Весь отрывок для чтения на телефоне; стихи, которые сейчас на экране, отмечены.
 * Прокрутка к ним — только по кнопке: читающего не уводим с места.
 */
function Verses({ b, focus }: { b: Block; focus?: ScriptureFocus | null }) {
  const box = useRef<HTMLDivElement>(null);
  const on = new Set(focus?.on ?? []);
  const vs = b.verses!;
  const first = vs[focus?.on[0] ?? -1], last = vs[focus?.on.at(-1) ?? -1];
  const where = !first ? '' : focus!.focus != null ? `ст. ${first.n}`
    : `${first === last ? `ст. ${first.n}` : `ст. ${first.n}–${last.n}`}${focus!.pages > 1 ? ` · страница ${focus!.page + 1} из ${focus!.pages}` : ''}`;
  return (
    <div className="ph-scripture" ref={box}>
      {where && (
        <p className="ph-onscreen" role="status">
          <span>На экране: {where}</span>
          <button type="button" className="ph-link" onClick={() => box.current?.querySelector('.on')?.scrollIntoView({ block: 'center', behavior: 'smooth' })}>Показать</button>
        </p>
      )}
      {vs.map((x, i) => <p key={x.n} className={on.has(i) ? 'on' : undefined}><sup>{x.n}</sup>{x.text}</p>)}
      {b.provenance && <p className="ph-src">{b.provenance}</p>}
    </div>
  );
}

/** Вопрос обсуждения — если он не повторяет уже показанный текст блока. */
const DiscussionPrompt = ({ b }: { b: Block }) =>
  b.activity?.kind === 'discussion' && b.activity.prompt && b.activity.prompt !== b.text ? <p className="ph-text">{b.activity.prompt}</p> : null;

/**
 * Блок с личным размышлением: раскрытое вступление (пункты) сохраняется, вопрос и поле появляются на его шаге.
 * Без вопроса (ещё не раскрыт) — только показанное на экране.
 */
function ReflectionBlock({ b, code, shown }: { b: Block; code: string; shown: Shown }) {
  const prompt = b.activity?.prompt || b.text || '';
  if (!prompt) return <div className="ph-content"><PublicContent b={b} shown={shown} /></div>;
  return (
    <Reflection code={code} id={b.id} heading={b.heading} prompt={prompt}>
      {!!b.items?.length && <ul className="ph-items">{b.items.map((it, i) => <li key={i}>{it}</li>)}</ul>}
      {b.text && b.text !== prompt && <p className="ph-text">{b.text}</p>}
    </Reflection>
  );
}

/** Ранее показанный слайд или текущий слайд «только для экрана». Только чтение: отсюда нельзя ответить или изменить ответ. */
function ReviewCard({ e, v, code, shown, live, stale }: { e: HistoryItem; v: ParticipantView; code: string; shown: Shown; live?: boolean; stale?: boolean }) {
  const b = e.block;
  const a = b.activity;
  const kicker = live ? <span className={`ph-badge live ${stale ? 'stale' : ''}`}>{stale ? 'Последнее известное · нет связи' : 'Сейчас на экране'}</span> : <span className="ph-badge">Было на экране</span>;
  if (a?.kind === 'reflection') return <div className="ph-review">{kicker}<ReflectionBlock b={b} code={code} shown={shown} /></div>;
  const def = b.visual && VISUALS[b.visual.key];
  // Текущий слайд — в нынешнем виде с сервера (шаг назад тоже виден); запись истории — как была раскрыта.
  const visual = b.visual ? <PhoneVisual b={b} step={shown.step} run={null} v={v} /> : null;
  if (a && a.kind !== 'discussion') {
    return (
      <div className="ph-content ph-review">
        {kicker}
        <ActivityHead b={b} a={a} roundLabel={e.round ? `раунд ${e.round + 1}` : undefined} />
        {visual}
        {a.extra && <p className="ph-extra">{a.extra}</p>}
        {e.mine && e.mine.length > 0 ? <div className="ph-mine"><span>Ваш ответ</span>{e.mine.map((m, i) => <p key={i}>{answerText(a, m)}</p>)}</div>
          : <p className="ph-muted">{e.phase === 'open' && live ? 'Приём ответов идёт.' : 'Вы не отвечали на это задание.'}</p>}
        {e.results && e.results.some((r) => r.total > 0) && <div className="ph-results"><Results results={e.results} rounds={e.labels ?? []} compact /></div>}
      </div>
    );
  }
  return (
    <div className="ph-content ph-review">
      {kicker}
      {b.visual ? (b.heading && !def?.phoneHeading && <h1 className="ph-question">{b.heading}</h1>) : <PublicContent b={b} shown={shown} />}
      {visual}
      <DiscussionPrompt b={b} />
    </div>
  );
}

function answerText(a: Activity, m: any): string {
  const labels = optionLabels(a);
  if (Array.isArray(m.choice)) return m.choice.map((i: number) => labels[i]).join(', ');
  if (typeof m.choice === 'number') return labels[m.choice] ?? '';
  if (m.value != null) return String(m.value);
  if (m.text) return m.text;
  if (m.words) return m.words.join(', ');
  if (m.order && a.kind === 'rank') return m.order.map((i: number, n: number) => `${n + 1}. ${a.items[i]}`).join('  ');
  if (m.placement && a.kind === 'sort') return a.cards.map((c) => `${c.text} — ${a.categories[m.placement[c.id]]}`).join('; ');
  return '';
}

/**
 * Личное размышление: текст хранится только в этом браузере и никуда не отправляется.
 * «Сохранено на этом телефоне» — только если запись в память браузера удалась; иначе честно говорим,
 * что текст живёт лишь в открытой вкладке, и даём его скопировать.
 */
function Reflection({ code, id, heading, prompt, children }: { code: string; id: string; heading?: string; prompt: string; children?: React.ReactNode }) {
  const key = `vs:r:${code}:${id}`;
  const [text, setText] = useState(() => storage.get(key, ''));
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved' | 'memory'>('idle');
  const [copied, setCopied] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!storage.set(key, text)) { setSaved('memory'); return; }
    setSaved('saving');
    const t = setTimeout(() => setSaved('saved'), 600);
    return () => clearTimeout(t);
  }, [text]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied('Текст скопирован.'); }
    catch { area.current?.select(); setCopied('Текст выделен — скопируйте его вручную.'); }
  };
  const fid = `refl-${id}`;
  return (
    <div className="ph-content">
      <span className="ph-kicker">{heading ?? 'Личное размышление'}</span>
      {children}
      <h1 className="ph-reflect" id={`${fid}-q`}>{prompt}</h1>
      <label className="ph-field" htmlFor={fid}><span>Ваши мысли (только для вас)</span></label>
      <textarea ref={area} id={fid} className="ph-textarea" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Можно записать мысли для себя"
        aria-describedby={`${fid}-q ${fid}-p`} />
      <p className="ph-private" id={`${fid}-p`}>Это видите только вы. Запись остаётся на этом телефоне и никуда не отправляется.</p>
      {saved === 'memory' ? (
        <div className="ph-store-fail" role="alert">
          <p>Не удалось сохранить на телефоне: память браузера недоступна или заполнена. Текст останется, пока открыта эта страница — скопируйте его, чтобы не потерять.</p>
          <button type="button" className="ph-btn" onClick={copy}>Скопировать текст</button>
          {copied && <p className="ph-muted" aria-live="polite">{copied}</p>}
        </div>
      ) : <p className="ph-saved" aria-live="polite">{saved === 'saved' && text.trim() ? 'Сохранено на этом телефоне' : saved === 'saving' && text.trim() ? 'Сохраняем…' : ''}</p>}
    </div>
  );
}

function Ask({ code, token, onDone }: { code: string; token: string; onDone: (ok: boolean) => void }) {
  const [t, setT] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !t.trim()) return;
    setBusy(true); setErr('');
    try { await api(`/live/${code}/ask`, { body: { token, text: t } }); onDone(true); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <form className="ph-ask" onSubmit={send}>
      <label className="ph-field" htmlFor="ask-text"><span>Вопрос ведущему</span></label>
      <textarea id="ask-text" className="ph-textarea" rows={3} maxLength={280} autoFocus value={t} onChange={(e) => setT(e.target.value)} placeholder="Ваш вопрос (без имени)"
        aria-describedby={err ? 'ask-help ask-err' : 'ask-help'} aria-invalid={!!err || undefined} />
      <small id="ask-help" className="ph-hint">{t.length} / 280 · ведущий увидит вопрос без вашего имени и псевдонима</small>
      {err && <p className="ph-error" id="ask-err" role="alert">{err}</p>}
      <div className="row">
        <button type="button" className="ph-btn" onClick={() => onDone(false)}>Отмена</button>
        <button className="ph-btn primary" disabled={!t.trim() || busy}>{busy ? 'Отправляем…' : 'Отправить'}</button>
      </div>
    </form>
  );
}
