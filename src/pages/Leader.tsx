// Рабочее пространство ведущего: содержание слева, конспект в центре, экран и активность справа.
// Всё состояние встречи живёт на сервере; здесь только локальный курсор и отправка команд.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, useLive, storage } from '../lib/api.ts';
import { Link, navigate, useTitle } from '../lib/router.tsx';
import { allBlocks, onScreen, onPhones, ONE_ITEM_TYPES, BLOCK_LABELS, type Block, type Meeting } from '../../shared/schema.ts';
import { toScreen, elapsed, stepCount, plan, passageOf, PHASE_LABELS, type Command, type SessionState, type Run } from '../../shared/session.ts';
import { MODERATED, NO_SUBMIT, nodeOf, type Results as R } from '../../shared/activities.ts';
import { Stage } from '../stage/Stage.tsx';
import { Results } from '../activities/Results.tsx';
import { VISUALS } from '../visuals/index.ts';
import { visualIssues } from '../../shared/visuals.ts';
import { BlockContent, BlockMeta, FocusContent, MeetingHeader, PassageRef, type QuestionPick } from './conspect.tsx';
import { Reader } from '../ui/Reader.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, Dialog, PageState, confirmDialog, toastError, useNow, fmtTime } from '../ui/kit.tsx';

type LeaderState = Omit<SessionState, 'meeting' | 'participants'> & {
  results: Record<string, R[]>; online: number; join: { code: string; url: string }; now: number;
};

export function Leader({ code }: { code: string }) {
  const [init, setInit] = useState<{ meeting: Meeting; screenKey: string; state: LeaderState; urls: string[] } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const load = () => { setErr(null); api(`/live/${code}`).then(setInit).catch(setErr); };
  useEffect(load, [code]);
  const { data, conn, error, status, retry } = useLive<LeaderState>(init ? `/api/live/${code}/stream?role=leader` : null, leaderProbe(code));
  useTitle(init ? `Ведение: ${init.meeting.title}` : 'Ведение встречи');
  if (!init) return <main id="main" tabIndex={-1} className="page"><PageState error={err} onRetry={load} what="встречу" /></main>;
  return (
    <>
      {error && (
        // Окончательный отказ: вход истёк или сессию удалили. Повторы остановлены, управление экраном недоступно.
        <div className="ed-alert ws-terminal" role="alert">
          <div className="grow"><b>{status === 401 ? 'Вход ведущего истёк.' : 'Сессия недоступна.'}</b> {error}. Показано последнее известное состояние, команды не отправляются.</div>
          <div className="row wrap">
            {status === 401 && <a className="btn btn-sm btn-primary" href={`/login?next=${encodeURIComponent(location.pathname)}`}>Войти снова</a>}
            <button className="btn btn-sm" onClick={retry}>Проверить снова</button>
            <Link to="/" className="btn btn-sm btn-ghost">В библиотеку</Link>
          </div>
        </div>
      )}
      <Workspace code={code} meeting={init.meeting} screenKey={init.screenKey} urls={init.urls} state={data ?? init.state} conn={error ? 'lost' : conn} retry={retry} />
    </>
  );
}

/** Почему оборвался поток ведущего: истёк вход (401) или сессия удалена (404) — окончательно; иначе — временный сбой. */
const leaderProbe = (code: string) => async () => {
  const me = await api<{ leader: boolean }>('/me');
  if (!me.leader) return { status: 401, message: 'Войдите снова, чтобы продолжить вести встречу' };
  const r = await fetch(`/api/live/${encodeURIComponent(code)}/info`);
  if (r.status === 404) return { status: 404, message: 'Сессия с этим кодом удалена' };
  return null;
};

type Mode = 'focus' | 'full';
const MODE_KEY = 'vs:leader-mode';
const readMode = (): Mode => { try { return localStorage.getItem(MODE_KEY) === 'full' ? 'full' : 'focus'; } catch { return 'focus'; } };
const blockLabel = (b: Block) => b.title || b.heading || BLOCK_LABELS[b.type];
type Size = 's' | 'm' | 'l';
const SIZE_KEY = 'vs:leader-size';
const SIZES: [Size, string][] = [['s', 'Мелкий текст'], ['m', 'Обычный текст'], ['l', 'Крупный текст']];

function Workspace({ code, meeting, screenKey, urls, state, conn, retry }: { code: string; meeting: Meeting; screenKey: string; urls: string[]; state: LeaderState; conn: string; retry: () => void }) {
  const blocks = useMemo(() => allBlocks(meeting), [meeting]);
  const secOf = useMemo(() => new Map(meeting.sections.flatMap((s) => s.blocks.map((b) => [b.id, s.id] as const))), [meeting]);
  const [cursor, setCursorLocal] = useState<string>(state.cursor ?? blocks[0]?.id);
  // Переключение с кликера в окне проектора обновляет и текущий блок конспекта.
  useEffect(() => { if (state.cursor) setCursorLocal(state.cursor); }, [state.cursor]);
  const [help, setHelp] = useState(false);
  const [mode, setModeState] = useState<Mode>(readMode);
  const setMode = (m: Mode) => { setModeState(m); try { localStorage.setItem(MODE_KEY, m); } catch { /* приватный режим — просто не запоминаем */ } };
  // Размер текста конспекта — как масштаб заметок в режиме докладчика: читать с ноутбука на расстоянии.
  const [size, setSizeState] = useState<Size>(() => storage.get<Size>(SIZE_KEY, 'm'));
  const setSize = (v: Size) => { setSizeState(v); storage.set(SIZE_KEY, v); };
  const [about, setAbout] = useState(false);
  // На узком экране конспект и пульт — две вкладки; «Дальше» и этап активности — всегда в нижней панели.
  const [pane, setPane] = useState<'notes' | 'controls'>('notes');
  // Читалка основного текста — из копии встречи в сессии; только локально, на экран ничего не уходит.
  const [reading, setReading] = useState(false);
  const passage = useMemo(() => ({ status: 'ready' as const, passage: passageOf(meeting) }), [meeting]);
  const [navOpen, setNavOpen] = useState(false);
  // Секции содержания: открыта секция выбранного блока; явный выбор ведущего (открыть/закрыть) запоминается.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // Выбранный вопрос в подборке — только у ведущего; на экран уходит по «На экран» / Enter.
  const [qSel, setQSel] = useState<Record<string, number>>({});
  const centerRef = useRef<HTMLElement>(null);
  const offset = useRef(0);
  useEffect(() => { offset.current = state.now - Date.now(); }, [state.now]);
  const now = useNow(1000);

  const send = useCallback(async (cmd: Command) => {
    try { await api(`/live/${code}/cmd`, { body: cmd }); } catch (e) {
      toastError(e);
      // Вход истёк или сессию удалили: переподключение потока выяснит причину и покажет понятное состояние.
      if ((e as { status?: number }).status === 401 || (e as { status?: number }).status === 404) retry();
    }
  }, [code, retry]);

  const setCursor = useCallback((id: string) => {
    setCursorLocal(id);
    const sid = secOf.get(id);
    setToggled((t) => (sid && t[sid] === false ? { ...t, [sid]: true } : t));
    send({ type: 'cursor', blockId: id });
  }, [send, secOf]);

  // Показ выбранного блока после смены курсора. Эффект идёт после рендера, поэтому нужный элемент уже смонтирован:
  // в «Ведении» центр рендерит только выбранный блок — прокручиваем центр к началу; в полном конспекте — к блоку.
  useEffect(() => {
    if (mode === 'focus') centerRef.current?.scrollTo({ top: 0 });
    else document.getElementById(`blk-${cursor}`)?.scrollIntoView({ block: 'nearest' });
    document.querySelector(`.ws-left .toc-item[data-id="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor, mode]);

  useEffect(() => {
    if (navOpen) requestAnimationFrame(() => (document.querySelector<HTMLElement>('.drawer .toc-item.cur') ?? document.querySelector<HTMLElement>('.drawer .toc-sec-title'))?.focus());
  }, [navOpen]);

  const idx = Math.max(0, blocks.findIndex((b) => b.id === cursor));
  const cur = blocks[idx];
  const curSec = secOf.get(cur?.id);
  const isOpen = (sid: string) => toggled[sid] ?? sid === curSec;
  const toggle = (sid: string) => setToggled((t) => ({ ...t, [sid]: !isOpen(sid) }));
  const stageBlock = state.stage.kind === 'block' ? blocks.find((b) => b.id === state.stage.blockId) : undefined;
  // Правая панель управляет активностью выбранного блока, иначе — той, что на экране. Панель подписывает, какой именно.
  const ctxBlock = cur?.activity ? cur : stageBlock?.activity ? stageBlock : undefined;
  const screenView = useMemo(() => toScreen({ ...state, meeting, participants: {} } as SessionState, state.online, state.join), [state, meeting]);
  // «Следующий слайд» докладчика: как выбранный блок будет выглядеть на экране, до нажатия «На экран».
  const curOnStage = state.stage.kind === 'block' && state.stage.blockId === cur?.id;
  const nextView = useMemo(() => {
    if (!cur || curOnStage || !onScreen(cur.visibility)) return null;
    const item = ONE_ITEM_TYPES.includes(cur.type) && cur.items?.length ? (mode === 'focus' ? qSel[cur.id] ?? 0 : 0) : null;
    return toScreen({ ...state, meeting, participants: {}, blackout: false, questions: [], stage: { kind: 'block', blockId: cur.id, item, step: 0, visual: {} } } as SessionState, state.online, state.join);
  }, [cur, curOnStage, state, meeting, mode, qSel]);
  const liveItem = (b: Block) => (state.stage.kind === 'block' && state.stage.blockId === b.id ? state.stage.item : null);
  const selQ = (b: Block) => qSel[b.id] ?? liveItem(b) ?? 0;
  const showCur = () => {
    if (!cur || !canShow(cur)) return;
    const q = mode === 'focus' && ONE_ITEM_TYPES.includes(cur.type) && cur.items?.length;
    send({ type: 'show', blockId: cur.id, ...(q ? { item: selQ(cur) } : {}) });
  };

  const openScreen = () => window.open(`/screen/${code}?key=${screenKey}`, `vstrecha-${code}`, 'popup,width=1280,height=720');

  /* ---------- Горячие клавиши ---------- */
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    // Событие уже обработано (меню, поле, компонент) — не превращать его в команду экрана.
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) return;
    // Открытая читалка, содержание, диалог или меню действий — горячие клавиши не управляют экраном.
    // Исключение — Enter на выбранном пункте содержания в выдвижной панели: как и в боковой, показывает блок.
    const tocEnter = e.key === 'Enter' && !!t.closest('dialog.drawer') && t.classList.contains('toc-item') && t.dataset.id === cursor;
    if (reading || (t.closest('dialog, [role="menu"]') && !tocEnter) || document.querySelector('.menu[role="menu"]')) return;
    const k = e.key;
    // Enter/Пробел на кнопке, выбранной с клавиатуры (Tab), нажимают саму кнопку: выбор пункта не должен менять экран.
    // Исключение — выбранный пункт содержания: Enter на нём показывает блок, как и раньше.
    const ctl = t.closest<HTMLElement>('button, a, summary');
    if ((k === 'Enter' || k === ' ') && ctl?.matches(':focus-visible') && !(ctl.classList.contains('toc-item') && ctl.dataset.id === cursor)) return;
    const run = ctxBlock && state.runs[ctxBlock.id];
    const stepOrItem = (d: 1 | -1) => {
      if (stageBlock && ONE_ITEM_TYPES.includes(stageBlock.type) && stageBlock.items?.length) {
        const next = Math.max(0, Math.min(stageBlock.items.length - 1, (state.stage.item ?? -1) + d));
        setQSel((q) => ({ ...q, [stageBlock.id]: next }));
        send({ type: 'item', index: next });
      } else send({ type: 'step', delta: d });
    };
    const map: Record<string, () => void> = {
      ArrowDown: () => idx < blocks.length - 1 && setCursor(blocks[idx + 1].id), j: () => map.ArrowDown(),
      ArrowUp: () => idx > 0 && setCursor(blocks[idx - 1].id), k: () => map.ArrowUp(),
      Enter: showCur,
      ArrowRight: () => stepOrItem(1), ' ': () => stepOrItem(1), ArrowLeft: () => stepOrItem(-1),
      b: () => send({ type: 'blackout', on: !state.blackout }),
      c: () => send({ type: 'stage', kind: 'cover' }),
      q: () => send({ type: 'stage', kind: 'join' }),
      n: () => send({ type: 'stage', kind: 'neutral' }),
      p: () => send({ type: state.status === 'running' ? 'pause' : state.status === 'paused' ? 'resume' : 'start' }),
      f: openScreen,
      o: () => ctxBlock?.activity && !NO_SUBMIT.has(ctxBlock.activity.kind) && send({ type: 'activity', blockId: ctxBlock.id, action: run?.phase === 'open' ? 'close' : 'open' }),
      e: () => ctxBlock?.activity?.extra && send({ type: 'activity', blockId: ctxBlock.id, action: 'extra' }),
      '?': () => setHelp((h) => !h),
    };
    const lower = k.length === 1 ? k.toLowerCase() : k;
    // Русская раскладка: те же физические клавиши.
    const ru: Record<string, string> = { о: 'j', л: 'k', и: 'b', с: 'c', й: 'q', т: 'n', з: 'p', а: 'f', щ: 'o', у: 'e', ',': '?' };
    const fn = map[lower] ?? map[ru[lower]];
    if (/^[1-9]$/.test(k)) {
      const s = meeting.sections[+k - 1];
      if (s?.blocks[0]) { e.preventDefault(); setCursor(s.blocks[0].id); }
      return;
    }
    if (fn) { e.preventDefault(); fn(); }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const ended = state.status === 'ended';
  const time = elapsed(state, now + offset.current);
  const agenda = (pick: (id: string) => void) => <Agenda meeting={meeting} state={state} cursor={cursor} isOpen={isOpen} toggle={toggle} pick={pick} />;

  return (
    <div className="ws">
      <header className="ws-top">
        <Link to="/" className="btn btn-ghost btn-icon" aria-label="В библиотеку"><Icon name="left" /></Link>
        <button className="btn btn-ghost ws-nav-btn" aria-haspopup="dialog" aria-expanded={navOpen} onClick={() => setNavOpen(true)}><Icon name="layers" size={15} />Содержание</button>
        <div className="ws-title">
          <h1>{meeting.title}</h1>
          <span className="muted">{meeting.ref}</span>
        </div>
        <StatusPill status={state.status} conn={conn} />
        <TimeBudget time={time} plan={meeting.durationMin} />
        <div className="grow" />
        {state.phones && !ended && (
          <button className="ws-code" onClick={() => send({ type: 'stage', kind: 'join' })} title="Показать экран подключения (Q)">
            <Icon name="qr" size={14} /><span className="mono">{code}</span><span className="muted"><Icon name="users" size={13} /> {state.online}</span>
          </button>
        )}
        {state.status === 'ready' && <button className="btn btn-primary" onClick={() => send({ type: 'start' })}><Icon name="play" size={12} />Начать встречу</button>}
        {state.status === 'running' && <button className="btn" onClick={() => send({ type: 'pause' })}><Icon name="pause" size={14} />Пауза <span className="kbd">P</span></button>}
        {state.status === 'paused' && <button className="btn btn-primary" onClick={() => send({ type: 'resume' })}><Icon name="play" size={12} />Продолжить</button>}
        <button className="btn" onClick={openScreen}><Icon name="external" size={14} />Презентация <span className="kbd">F</span></button>
        <Menu trigger={(open) => <button className="btn btn-ghost btn-icon" onClick={open} aria-label="Меню встречи"><Icon name="more" /></button>}>
          {(close) => (
            <>
              <button onClick={() => { close(); send({ type: 'phones', on: !state.phones }); }}><Icon name="phone" />{state.phones ? 'Провести без телефонов' : 'Включить телефоны участников'}</button>
              <button onClick={() => { close(); send({ type: 'mode', mode: state.mode === 'dark' ? 'light' : 'dark' }); }}><Icon name={state.mode === 'dark' ? 'sun' : 'moon'} />{state.mode === 'dark' ? 'Светлый экран (светлый зал)' : 'Тёмный экран'}</button>
              <button onClick={() => { close(); setHelp(true); }}><Icon name="keyboard" />Горячие клавиши</button>
              {urls.length > 1 && <><hr /><span className="menu-label">Адрес в QR-коде</span>
                {urls.map((u) => <button key={u} onClick={() => { close(); send({ type: 'join-base', url: u }); }}><Icon name={state.join.url.startsWith(u) ? 'check' : 'link'} />{u.replace(/^https?:\/\//, '')}</button>)}</>}
              <hr />
              <button onClick={async () => { close(); if (await confirmDialog('Удалить все ответы?', 'Ответы, вопросы и список участников этой сессии будут удалены. Встреча продолжится.', 'Удалить ответы')) send({ type: 'clear-data' }); }}><Icon name="trash" />Удалить ответы участников</button>
              {!ended && <button onClick={async () => { close(); if (await confirmDialog('Начать встречу заново?', 'Будет создана новая сессия с новым кодом. Текущая будет завершена.', 'Начать заново', false)) { const r = await api<{ code: string }>('/sessions', { body: { meetingId: meeting.id, fresh: true } }); navigate(`/lead/${r.code}`); } }}><Icon name="restart" />Начать заново</button>}
              {!ended && <button className="btn-danger" onClick={async () => { close(); if (await confirmDialog('Завершить встречу?', 'Приём ответов закроется, на экране появится обложка. Результаты останутся доступны.', 'Завершить')) send({ type: 'end' }); }}><Icon name="stop" />Завершить встречу</button>}
            </>
          )}
        </Menu>
      </header>

      {ended && <div className="ws-banner">Встреча завершена. Результаты сохранены — их можно просмотреть или удалить. <Link to="/" className="btn btn-sm">В библиотеку</Link></div>}
      {conn === 'lost' && <div className="ws-banner warn" role="status">Связь с сервером потеряна — переподключаемся… Данные на экране могут быть устаревшими. <button className="btn btn-sm" onClick={retry}>Повторить</button></div>}

      <div className="ws-panes" role="group" aria-label="Что показать">
        <button aria-pressed={pane === 'notes'} onClick={() => setPane('notes')}>Конспект</button>
        <button aria-pressed={pane === 'controls'} onClick={() => setPane('controls')}>Экран и ответы{ctxBlock && state.runs[ctxBlock.id]?.phase === 'open' && <span className="dot dot-live" aria-label="идёт приём" />}</button>
      </div>
      <div className={`ws-body pane-${pane}`}>
        <nav className="ws-left" aria-label="Содержание встречи">{agenda(setCursor)}</nav>

        <main className={`ws-center mode-${mode} size-${size}`} ref={centerRef} id="main" tabIndex={-1}>
          <div className="fx-top">
            <PassageRef m={meeting} onRead={() => setReading(true)} />
            <span className="muted small">{meeting.durationMin} мин</span>
            <button className="btn btn-sm btn-ghost" aria-expanded={about} onClick={() => setAbout((a) => !a)}><Icon name={about ? 'up' : 'down'} size={13} />О встрече</button>
            <div className="grow" />
            <div className="seg seg-size" role="group" aria-label="Размер текста конспекта">
              {SIZES.map(([v, label]) => <button key={v} aria-pressed={size === v} onClick={() => setSize(v)} aria-label={label} title={label} className={`sz-${v}`}>А</button>)}
            </div>
            <div className="seg" role="group" aria-label="Вид конспекта">
              <button aria-pressed={mode === 'focus'} onClick={() => setMode('focus')}>Ведение</button>
              <button aria-pressed={mode === 'full'} onClick={() => setMode('full')}>Полный конспект</button>
            </div>
          </div>
          {about && <MeetingHeader m={meeting} compact />}
          {mode === 'focus' && cur ? (
            <FocusBlock b={cur} idx={idx} blocks={blocks} meeting={meeting} state={state} send={send} setCursor={setCursor}
              q={cur.items?.length && ONE_ITEM_TYPES.includes(cur.type) ? { sel: selQ(cur), setSel: (i) => setQSel((q) => ({ ...q, [cur.id]: i })), live: liveItem(cur), show: (i) => { setQSel((q) => ({ ...q, [cur.id]: i })); send({ type: 'show', blockId: cur.id, item: i }); } } : undefined} />
          ) : (
            <>
              <MeetingHeader m={meeting} level={2} />
              {meeting.sections.map((s, si) => (
                <section key={s.id} className="cs-sec">
                  <h2 className="cs-sec-title"><span className="mono">{String(si + 1).padStart(2, '0')}</span>{s.title}{s.ref && <em>{s.ref}</em>}</h2>
                  {s.blocks.map((b) => (
                    <ConspectBlock key={b.id} b={b} state={state} cursor={cursor} send={send} setCursor={setCursor} />
                  ))}
                </section>
              ))}
              <div style={{ height: '40vh' }} />
            </>
          )}
        </main>

        <aside className="ws-right" aria-label="Экран и активность">
          <div className="pv">
            <div className="pv-head">
              <span>Сейчас на экране</span>
              {state.blackout ? <span className="tag tag-warn">Затемнён</span>
                : stageBlock && stageBlock.id !== cur?.id ? <button className="tag tag-accent pv-goto" onClick={() => setCursor(stageBlock.id)} title="Перейти к блоку на экране">{stageLabel(state, stageBlock)}<Icon name="right" size={11} /></button>
                : <span className={`tag ${stageBlock ? 'tag-accent' : ''}`}>{stageLabel(state, stageBlock)}</span>}
            </div>
            <div className="pv-frame" role="button" tabIndex={0} aria-label="Открыть окно презентации" onClick={openScreen} title="Открыть презентацию"
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openScreen(); } }}><Stage view={screenView} /></div>
            <div className="pv-controls">
              <button className="btn btn-sm" onClick={() => send({ type: 'stage', kind: 'cover' })} title="Обложка (C)">Обложка</button>
              {state.phones && <button className="btn btn-sm" onClick={() => send({ type: 'stage', kind: 'join' })} title="QR-код (Q)"><Icon name="qr" size={13} />QR</button>}
              <button className="btn btn-sm" onClick={() => send({ type: 'stage', kind: 'neutral' })} title="Нейтральный экран (N)">Нейтральный</button>
              <button className="btn btn-sm" aria-pressed={state.blackout} onClick={() => send({ type: 'blackout', on: !state.blackout })} title="Затемнить (B)"><Icon name="eyeOff" size={13} />Скрыть</button>
            </div>
            {stageBlock && <StepControls b={stageBlock} state={state} send={send} />}
            <NextControl state={state} meeting={meeting} send={send} />
            {stageBlock?.visual && VISUALS[stageBlock.visual.key]?.Controls && !visualIssues(stageBlock.visual).length && (() => {
              const C = VISUALS[stageBlock.visual!.key].Controls!;
              return <C props={stageBlock.visual!.props} state={state.stage.visual} send={(patch) => send({ type: 'visual', patch })} />;
            })()}
          </div>

          {nextView && cur && (
            <div className="pv-next">
              <div className="pv-next-frame" aria-hidden><Stage view={nextView} /></div>
              <div className="pv-next-info">
                <span className="pv-next-label">Выбран · так будет на экране</span>
                <b title={blockLabel(cur)}>{blockLabel(cur)}</b>
                <button className="btn btn-sm" onClick={showCur}><Icon name="monitor" size={13} />На экран<span className="kbd">⏎</span></button>
              </div>
            </div>
          )}

          {ctxBlock?.activity && <ActivityPanel b={ctxBlock} run={state.runs[ctxBlock.id]} results={state.results[ctxBlock.id]} state={state} send={send} />}

          {state.questions.filter((q) => q.status !== 'done').length > 0 && (
            <div className="panel">
              <div className="panel-head"><Icon name="message" size={14} />Вопросы участников</div>
              {state.questions.filter((q) => q.status !== 'done').map((q) => (
                <div key={q.id} className={`qrow ${q.status === 'shown' ? 'shown' : ''}`}>
                  <p>{q.text}</p>
                  <div className="row">
                    {q.status === 'shown' ? <button className="btn btn-sm" onClick={() => send({ type: 'question', id: q.id, action: 'hide' })}>Убрать с экрана</button>
                      : <button className="btn btn-sm" onClick={() => send({ type: 'question', id: q.id, action: 'show' })}><Icon name="monitor" size={13} />На экран</button>}
                    <button className="btn btn-sm btn-ghost" onClick={() => send({ type: 'question', id: q.id, action: 'done' })}>Скрыть</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
      {!ended && (
        <div className="ws-mobilebar">
          <span className="ws-mobilebar-now"><span className="muted">На экране:</span> {state.blackout ? 'затемнён' : stageLabel(state, stageBlock)}</span>
          <NextControl state={state} meeting={meeting} send={send} />
        </div>
      )}
      <Dialog open={navOpen} onClose={() => setNavOpen(false)} className="drawer" label="Содержание встречи">
        <div className="drawer-head"><b>Содержание</b><button className="btn btn-ghost btn-icon" onClick={() => setNavOpen(false)} aria-label="Закрыть содержание"><Icon name="x" /></button></div>
        <nav className="drawer-body" aria-label="Содержание встречи">{agenda((id) => { setCursor(id); setNavOpen(false); })}</nav>
      </Dialog>
      <ShortcutsDialog open={help} onClose={() => setHelp(false)} />
      <Reader open={reading} onClose={() => setReading(false)} state={passage} variant="workspace" fallbackRef={meeting.ref} />
    </div>
  );
}

/* ---------- Содержание: секции сворачиваются, состояние видно и у закрытой секции ---------- */

function Agenda({ meeting, state, cursor, isOpen, toggle, pick }: {
  meeting: Meeting; state: LeaderState; cursor: string; isOpen: (sid: string) => boolean; toggle: (sid: string) => void; pick: (id: string) => void;
}) {
  const liveId = state.stage.kind === 'block' ? state.stage.blockId : undefined;
  return meeting.sections.map((s, si) => {
    const open = isOpen(s.id);
    const hasCur = s.blocks.some((b) => b.id === cursor);
    const hasLive = s.blocks.some((b) => b.id === liveId);
    const done = s.blocks.filter((b) => state.done.includes(b.id)).length;
    return (
      <div key={s.id} className={`toc-sec ${hasCur ? 'has-cur' : ''}`}>
        <button className="toc-sec-title" aria-expanded={open} onClick={() => toggle(s.id)} title={s.title}>
          <Icon name={open ? 'down' : 'right'} size={12} className="toc-chev" />
          <span className="mono">{si + 1}</span>
          <span className="toc-sec-label">{s.title}</span>
          {hasLive && <span className="toc-sec-live" title="Здесь блок, который сейчас на экране"><Icon name="monitor" size={12} /><span className="sr-only">на экране</span></span>}
          {hasCur && !open && <span className="toc-sec-cur" title="Здесь выбранный блок"><span className="sr-only">выбранный блок</span></span>}
          <span className="toc-sec-done mono" title={`Показано ${done} из ${s.blocks.length}`}>{done}/{s.blocks.length}</span>
        </button>
        {open && s.blocks.map((b) => {
          const run = state.runs[b.id];
          const live = b.id === liveId;
          const label = blockLabel(b);
          return (
            <button key={b.id} data-id={b.id} aria-current={b.id === cursor ? 'true' : undefined} title={label}
              className={`toc-item ${b.id === cursor ? 'cur' : ''} ${live ? 'live' : ''} ${state.skipped.includes(b.id) ? 'skipped' : ''} ${state.done.includes(b.id) ? 'done' : ''}`}
              onClick={() => pick(b.id)}>
              <span className="toc-mark">{live ? <Icon name="monitor" size={12} /> : state.done.includes(b.id) ? <Icon name="check" size={12} /> : null}</span>
              <span className="toc-label">{label}</span>
              {live && <span className="sr-only">, на экране</span>}
              {(b.activity && !NO_SUBMIT.has(b.activity.kind)) || b.visual ? <span className={`toc-act ${run?.phase === 'open' ? 'open' : run && run.phase !== 'ready' ? 'used' : ''}`} /> : null}
            </button>
          );
        })}
      </div>
    );
  });
}

/* ---------- «Ведение»: один выбранный блок ---------- */

function FocusBlock({ b, idx, blocks, meeting, state, send, setCursor, q }: {
  b: Block; idx: number; blocks: Block[]; meeting: Meeting; state: LeaderState; send: (c: Command) => void; setCursor: (id: string) => void; q?: QuestionPick;
}) {
  const si = meeting.sections.findIndex((s) => s.blocks.some((x) => x.id === b.id));
  const sec = meeting.sections[si];
  const pos = sec.blocks.findIndex((x) => x.id === b.id);
  const prev = blocks[idx - 1], next = blocks[idx + 1];
  const onStage = state.stage.kind === 'block' && state.stage.blockId === b.id;
  const skipped = state.skipped.includes(b.id);
  const show = (extra?: Partial<Extract<Command, { type: 'show' }>>) => send({ type: 'show', blockId: b.id, ...extra });
  return (
    <>
      <nav className="fx-nav" aria-label="Соседние блоки">
        <button className="btn btn-sm btn-ghost" disabled={!prev} onClick={() => prev && setCursor(prev.id)} title="Предыдущий блок (↑)">
          <Icon name="up" size={13} /><span className="fx-nav-label">{prev ? blockLabel(prev) : 'Начало встречи'}</span>
        </button>
        <span className="fx-pos mono" title="Номер блока во встрече">{idx + 1} / {blocks.length}</span>
        <button className="btn btn-sm btn-ghost" disabled={!next} onClick={() => next && setCursor(next.id)} title="Следующий блок (↓)">
          <span className="fx-nav-label">{next ? blockLabel(next) : 'Конец встречи'}</span><Icon name="down" size={13} />
        </button>
      </nav>
      <article id={`blk-${b.id}`} className={`cs-blk fx-blk cur t-${b.type} ${onStage ? 'on-stage' : ''} ${skipped ? 'skipped' : ''}`}>
        <div className="fx-ctx">
          <span className="mono">{String(si + 1).padStart(2, '0')}</span><span className="grow">{sec.title}</span>
          <span className="mono">блок {pos + 1} из {sec.blocks.length}{sec.ref && ` · ${sec.ref}`}</span>
        </div>
        <div className="cs-blk-head">
          <BlockMeta b={b} />
          <div className="grow" />
          {skipped && <span className="tag">Пропущен</span>}
          {onStage ? <span className="tag tag-accent"><Icon name="monitor" size={12} />Выбран · {onScreen(b.visibility) ? 'на экране' : 'у участников'}</span>
            : <span className="tag tag-sel">Выбран · не на экране</span>}
        </div>
        <div className="fx-actions">
          {canShow(b) && !onStage && (
            <button className="btn btn-primary cs-show" onClick={() => show(q ? { item: q.sel } : undefined)}>
              <Icon name="monitor" size={14} />{onScreen(b.visibility) ? 'На экран' : 'Участникам'}{q && ` · вопрос ${q.sel + 1}`}<span className="kbd">⏎</span>
            </button>
          )}
          {!canShow(b) && <span className="muted small">Только для ведущего — на экран не выводится</span>}
          <div className="grow" />
          <button className="btn btn-sm btn-ghost" onClick={() => send({ type: 'skip', blockId: b.id, on: !skipped })}><Icon name="skip" size={13} />{skipped ? 'Вернуть' : 'Пропустить'}</button>
        </div>
        <FocusContent b={b} q={q}
          activeItem={onStage ? state.stage.item : undefined}
          onVerse={b.type === 'scripture' ? (i) => show({ item: i }) : undefined} />
      </article>
    </>
  );
}

const canShow = (b: Block) => onScreen(b.visibility) || onPhones(b.visibility);

function stageLabel(state: LeaderState, b?: Block) {
  if (state.stage.kind === 'cover') return 'Обложка';
  if (state.stage.kind === 'join') return 'Подключение';
  if (state.stage.kind === 'neutral') return 'Нейтральный';
  return b ? (b.title || BLOCK_LABELS[b.type]) : '—';
}

/** Время встречи против плана, как обратный отсчёт в программах ведения служения: сколько осталось и не вышли ли за рамки. */
function TimeBudget({ time, plan }: { time: number; plan: number }) {
  const min = time / 60000;
  const over = plan > 0 && min > plan;
  const left = Math.ceil(plan - min), extra = Math.ceil(min - plan);
  return (
    <span className={`ws-timer ${over ? 'over' : ''}`} title={!plan ? 'Время встречи' : over ? `Дольше плана на ${extra} мин` : `Осталось около ${left} мин из ${plan}`}>
      <span className="mono">{fmtTime(time)}</span>
      {plan > 0 && <>
        <span className="ws-timer-plan">{over ? `+${extra} мин` : `из ${plan} мин`}</span>
        <span className="ws-timer-bar" aria-hidden><span style={{ width: `${Math.min(100, (min / plan) * 100)}%` }} /></span>
      </>}
    </span>
  );
}

function StatusPill({ status, conn }: { status: SessionState['status']; conn: string }) {
  const map = { ready: ['Не начата', ''], running: ['Идёт', 'tag-ok'], paused: ['Пауза', 'tag-warn'], ended: ['Завершена', ''] } as const;
  const [label, cls] = map[status];
  return <span className={`tag ${cls}`}>{status === 'running' && conn === 'live' && <span className="dot" />}{label}{conn === 'connecting' ? ' · подключаемся' : conn !== 'live' ? ' · нет связи' : ''}</span>;
}

/* ---------- Блок конспекта ---------- */

function ConspectBlock({ b, state, cursor, send, setCursor }: { b: Block; state: LeaderState; cursor: string; send: (c: Command) => void; setCursor: (id: string) => void }) {
  const onStage = state.stage.kind === 'block' && state.stage.blockId === b.id;
  const skipped = state.skipped.includes(b.id);
  const show = (extra?: Partial<Extract<Command, { type: 'show' }>>) => { setCursor(b.id); send({ type: 'show', blockId: b.id, ...extra }); };
  return (
    <article id={`blk-${b.id}`} className={`cs-blk t-${b.type} ${b.id === cursor ? 'cur' : ''} ${onStage ? 'on-stage' : ''} ${skipped ? 'skipped' : ''}`}
      onClick={(e) => { if (b.id !== cursor && !(e.target as HTMLElement).closest('button, a, .verse')) setCursor(b.id); }}>
      <div className="cs-blk-head">
        <BlockMeta b={b} />
        <div className="grow" />
        {skipped && <span className="tag">Пропущен</span>}
        {b.id === cursor && (
          <button className="btn btn-sm btn-ghost" onClick={() => send({ type: 'skip', blockId: b.id, on: !skipped })}><Icon name="skip" size={13} />{skipped ? 'Вернуть' : 'Пропустить'}</button>
        )}
        {canShow(b) && (onStage
          ? <span className="tag tag-accent"><Icon name="monitor" size={12} />{onScreen(b.visibility) ? 'На экране' : 'У участников'}</span>
          : <button className="btn btn-sm cs-show" onClick={() => show()}><Icon name="monitor" size={13} />{onScreen(b.visibility) ? 'На экран' : 'Участникам'}{b.id === cursor && <span className="kbd">⏎</span>}</button>)}
      </div>
      <BlockContent b={b}
        activeItem={onStage ? state.stage.item : undefined}
        onItem={ONE_ITEM_TYPES.includes(b.type) ? (i) => show({ item: i }) : undefined}
        onVerse={b.type === 'scripture' ? (i) => show({ item: i }) : undefined} />
    </article>
  );
}

/* ---------- Шаги раскрытия ---------- */

function StepControls({ b, state, send }: { b: Block; state: LeaderState; send: (c: Command) => void }) {
  const total = stepCount(b);
  if (ONE_ITEM_TYPES.includes(b.type) && b.items?.length) {
    const i = state.stage.item ?? 0;
    return (
      <div className="pv-step">
        <button className="btn btn-sm btn-icon" disabled={i <= 0} onClick={() => send({ type: 'item', index: i - 1 })} aria-label="Предыдущий вопрос"><Icon name="left" /></button>
        <span>Вопрос {i + 1} из {b.items.length}</span>
        <button className="btn btn-sm btn-icon" disabled={i >= b.items.length - 1} onClick={() => send({ type: 'item', index: i + 1 })} aria-label="Следующий вопрос"><Icon name="right" /></button>
      </div>
    );
  }
  if (!total) return null;
  const step = state.stage.step;
  return (
    <div className="pv-step">
      <button className="btn btn-sm btn-icon" disabled={step <= 0} onClick={() => send({ type: 'step', delta: -1 })} aria-label="Шаг назад"><Icon name="left" /></button>
      <span>{b.type === 'scripture' ? `Страница ${step + 1} из ${total + 1}` : `Раскрыто ${step} из ${total}`}</span>
      <button className={`btn btn-sm ${step < total ? 'btn-primary' : ''}`} disabled={step >= total} onClick={() => send({ type: 'step', delta: 1 })}>
        {b.type === 'scripture' ? 'Дальше' : 'Раскрыть'}<Icon name="right" size={13} />
      </button>
    </div>
  );
}

/** То же действие, что у кликера в окне презентации: подпись берётся из общего правила plan(). */
function NextControl({ state, meeting, send }: { state: LeaderState; meeting: Meeting; send: (c: Command) => void }) {
  const s = { ...state, meeting, participants: {} } as SessionState;
  const p = plan(s, 1);
  if (!p || state.status === 'ended') return null;
  const isAct = p.cmd.type === 'activity';
  return (
    <div className="pv-next-step">
      <button className="btn btn-sm" onClick={() => send({ type: 'navigate', delta: -1 })} aria-label="Назад, как кликер"><Icon name="left" size={13} /></button>
      <button className={`btn btn-sm grow ${isAct ? 'btn-primary' : ''}`} onClick={() => send({ type: 'navigate', delta: 1 })} title="То же, что → / кликер в окне презентации">
        {isAct ? p.label : 'Дальше'}<Icon name="right" size={13} />
      </button>
      {isAct && <button className="btn btn-sm btn-ghost" onClick={() => send({ type: 'navigate', delta: 1, skip: true })} title="Сразу к следующему слайду">Пропустить</button>}
    </div>
  );
}

/* ---------- Активность ---------- */

function ActivityPanel({ b, run, results, state, send }: { b: Block; run?: Run; results?: R[]; state: LeaderState; send: (c: Command) => void }) {
  const a = b.activity!;
  const act = (action: Extract<Command, { type: 'activity' }>['action'], node?: string) => send({ type: 'activity', blockId: b.id, action, node, round: run?.round });
  // Сброс и перезапуск удаляют собранные ответы безвозвратно — при наличии ответов только после подтверждения.
  const wipe = async (action: 'reset-round' | 'restart') => {
    const n = action === 'reset-round' ? run?.rounds[run.round]?.responses.length ?? 0 : run?.rounds.reduce((k, r) => k + r.responses.length, 0) ?? 0;
    if (n && !(await confirmDialog(
      action === 'reset-round' ? 'Сбросить ответы раунда?' : 'Перезапустить активность?',
      `${action === 'reset-round' ? 'Ответы этого раунда' : 'Ответы всех раундов'} (${n}) будут удалены без возможности вернуть${action === 'restart' ? ', активность начнётся с подготовки' : ''}.`,
      action === 'reset-round' ? 'Сбросить ответы' : 'Перезапустить'))) return;
    act(action);
  };
  const phase = run?.phase ?? 'ready';
  const onStage = state.stage.kind === 'block' && state.stage.blockId === b.id;
  if (NO_SUBMIT.has(a.kind)) {
    return (
      <div className="panel">
        <div className="panel-head">{a.kind === 'reflection' ? 'Личное размышление' : 'Обсуждение вслух'}</div>
        <Target b={b} onStage={onStage} />
        <p className="muted small">{a.kind === 'reflection' ? 'Участники видят вопрос и личное поле для записи. Ответы не отправляются на сервер.' : 'Телефоны не нужны — вопрос на экране, обсуждение вслух.'}</p>
        {!onStage && <button className="btn btn-sm" onClick={() => send({ type: 'show', blockId: b.id })}><Icon name="monitor" size={13} />Показать</button>}
      </div>
    );
  }
  const round = run?.rounds[run.round];
  const count = round ? new Set(round.responses.map((r) => r.pid)).size : 0;
  const moreRounds = (a.rounds?.length ?? 1) > (run?.round ?? 0) + 1;
  const res = results?.[results.length - 1];
  const branchNode = a.kind === 'branch' ? nodeOf(a, round?.node) : null;
  return (
    <div className="panel act-panel">
      <div className="panel-head">
        <span className={`dot ${phase === 'open' ? 'dot-live' : ''}`} style={{ color: phase === 'open' ? undefined : 'var(--fg-4)' }} />
        <span className="grow">Активность</span>
        <Menu trigger={(open) => <button className="btn btn-sm btn-ghost btn-icon" onClick={open} aria-label="Действия активности"><Icon name="more" /></button>}>
          {(close) => (
            <>
              <button onClick={() => { close(); wipe('reset-round'); }}><Icon name="restart" />Сбросить ответы раунда…</button>
              <button onClick={() => { close(); wipe('restart'); }}><Icon name="restart" />Перезапустить активность…</button>
              {a.kind !== 'branch' && <button onClick={() => { close(); act('next-round'); }}><Icon name="layers" />Новый раунд</button>}
              <button onClick={() => { close(); send({ type: 'skip', blockId: b.id, on: true }); act('done'); }}><Icon name="skip" />Пропустить</button>
            </>
          )}
        </Menu>
      </div>
      <Target b={b} onStage={onStage} />
      <div className="act-status">
        <span>{PHASE_LABELS[phase]}{run && run.rounds.length > 1 && ` · ${round?.label ?? `Раунд ${run.round + 1}`}`}</span>
        {state.phones && b.visibility !== 'screen' && <span className="mono"><b>{count}</b> / {state.online} ответили</span>}
      </div>
      {state.phones && b.visibility !== 'screen' && state.online > 0 && phase !== 'ready' && <div className="act-meter" aria-hidden><span style={{ width: `${Math.min(100, (count / state.online) * 100)}%` }} /></div>}
      {!state.phones || b.visibility === 'screen' ? <p className="muted small">Без телефонов: проведите голосование поднятием рук, экран покажет вопрос и варианты.</p> : null}
      <div className="act-actions">
        {phase === 'ready' && (state.status === 'running' || !onStage
          ? <button className="btn btn-primary" onClick={() => act('open')}><Icon name="play" size={12} />Запустить активность <span className="kbd">O</span></button>
          : <p className="muted small">Приём ответов откроется сам, когда вы начнёте встречу.</p>)}
        {phase === 'open' && <button className="btn btn-primary" onClick={() => act('close')}>Закрыть приём ответов <span className="kbd">O</span></button>}
        {(phase === 'closed' || phase === 'results' || phase === 'extra') && <>
          {a.extra && !run?.extraShown && <button className="btn btn-primary" onClick={() => act('extra')}>{a.extraLabel ?? 'Раскрыть доп. информацию'} <span className="kbd">E</span></button>}
          {moreRounds && run?.extraShown !== false && a.kind !== 'branch' && <button className={`btn ${!a.extra || run?.extraShown ? 'btn-primary' : ''}`} onClick={() => act('next-round')}>Следующий раунд: {a.rounds?.[(run?.round ?? 0) + 1]}</button>}
          {branchNode?.choices.filter((c) => c.next).map((c) => <button key={c.label} className="btn" onClick={() => act('next-round', c.next)}>→ {c.label}</button>)}
          <button className="btn btn-ghost" onClick={() => act('open')}>Возобновить приём</button>
          <button className="btn btn-ghost" onClick={() => act('done')}>Завершить</button>
        </>}
        {phase === 'done' && <button className="btn" onClick={() => wipe('restart')}><Icon name="restart" size={13} />Провести заново</button>}
        {a.kind === 'agree' && (phase === 'open' || phase === 'results' || phase === 'closed') && count > 0 && <button className="btn btn-ghost" onClick={() => wipe('reset-round')}>Сбросить ответы…</button>}
      </div>
      {phase !== 'ready' && res && res.total > 0 && (
        <div className="act-results">
          <span className="muted small">{MODERATED.has(a.kind) ? 'На экране — только одобренные ответы' : 'Итоги на экране обновляются вживую'}</span>
          {MODERATED.has(a.kind) ? <Moderation b={b} run={run!} send={send} /> : <Results results={results!} rounds={run!.rounds.map((r) => r.label)} compact />}
        </div>
      )}
    </div>
  );
}

/** Какому блоку принадлежат кнопки панели — особенно когда выбранный блок не совпадает с тем, что на экране. */
function Target({ b, onStage }: { b: Block; onStage: boolean }) {
  return (
    <div className={`act-target ${onStage ? 'live' : ''}`}>
      <span className="act-target-state">{onStage ? <><Icon name="monitor" size={12} />На экране</> : 'Выбран · не на экране'}</span>
      <b title={blockLabel(b)}>{blockLabel(b)}</b>
    </div>
  );
}

function Moderation({ b, run, send }: { b: Block; run: Run; send: (c: Command) => void }) {
  const round = run.rounds[run.round];
  const pending = round.responses.filter((r) => r.status === 'pending').length;
  const text = (ans: any) => ans.text ?? ans.words?.join(', ');
  return (
    <div className="mod">
      <div className="row"><span className="muted small grow">Публикуются только одобренные ответы</span>
        {pending > 0 && <button className="btn btn-sm" onClick={() => send({ type: 'moderate', blockId: b.id, round: run.round, status: 'approved' })}>Одобрить все ({pending})</button>}
      </div>
      {round.responses.map((r) => (
        <div key={r.id} className={`mod-row st-${r.status}`}>
          <p>{text(r.answer)}</p>
          <div className="row">
            <button className="btn btn-sm btn-icon" aria-pressed={r.status === 'approved'} title="Одобрить" onClick={() => send({ type: 'moderate', blockId: b.id, round: run.round, respId: r.id, status: r.status === 'approved' ? 'pending' : 'approved' })}><Icon name="check" size={13} /></button>
            <button className="btn btn-sm btn-icon" aria-pressed={r.status === 'hidden'} title="Скрыть" onClick={() => send({ type: 'moderate', blockId: b.id, round: run.round, respId: r.id, status: r.status === 'hidden' ? 'pending' : 'hidden' })}><Icon name="eyeOff" size={13} /></button>
            <button className="btn btn-sm btn-icon btn-danger" title="Удалить" onClick={() => send({ type: 'delete-response', blockId: b.id, round: run.round, respId: r.id })}><Icon name="trash" size={13} /></button>
          </div>
        </div>
      ))}
    </div>
  );
}

function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows: [string, string][] = [
    ['↓ / J', 'Следующий блок конспекта'], ['↑ / K', 'Предыдущий блок'], ['Enter', 'Показать текущий блок на экране'],
    ['→ / Пробел', 'Раскрыть следующий шаг, вопрос или страницу'], ['←', 'Шаг назад'], ['1–9', 'Перейти к секции'],
    ['O', 'Открыть / закрыть приём ответов'], ['E', 'Раскрыть доп. информацию'],
    ['B', 'Затемнить экран'], ['C', 'Обложка'], ['Q', 'Экран подключения (QR)'], ['N', 'Нейтральный экран'],
    ['P', 'Начать / пауза / продолжить'], ['F', 'Открыть окно презентации'], ['?', 'Эта подсказка'],
  ];
  return (
    <Dialog open={open} onClose={onClose}>
      <div className="dialog-body">
        <h2 className="dialog-title">Горячие клавиши</h2>
        <table className="keys">{rows.map(([k, d]) => <tr key={k}><td><span className="kbd">{k}</span></td><td>{d}</td></tr>)}</table>
        <p className="muted small">Работают и в русской раскладке. В окне презентации: F — полноэкранный режим.</p>
      </div>
      <div className="dialog-actions"><button className="btn" onClick={onClose}>Закрыть</button></div>
    </Dialog>
  );
}

