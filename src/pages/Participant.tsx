// Интерфейс участника: подключение без регистрации, экран ожидания, ответы, личные заметки.
import { useEffect, useState } from 'react';
import { api, useLive, storage } from '../lib/api.ts';
import { navigate } from '../lib/router.tsx';
import type { HistoryItem, ParticipantView, ScreenView } from '../../shared/session.ts';
import { ACTIVITY_LABELS, ONE_ITEM_TYPES, type Activity, type Block, type Theme } from '../../shared/schema.ts';
import { optionLabels } from '../../shared/activities.ts';
import { Stage, themeVars } from '../stage/Stage.tsx';
import { PhoneInput } from '../activities/PhoneInput.tsx';
import { Results } from '../activities/Results.tsx';
import { VISUALS } from '../visuals/index.ts';

const DEFAULT_PHONE: Theme = { display: 'literata', motif: 'none', dark: { bg: '#121212', fg: '#f0eee8', muted: '#8e8c86', line: '#2c2b29', accent: '#ff6a3d', accent2: '#d9b26a', surface: '#1c1b19' } };

export function Join() {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    try { await api(`/live/${c}/info`); navigate(`/j/${c}`); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="ph" style={themeVars(DEFAULT_PHONE, 'dark')}>
      <form className="ph-join" onSubmit={go}>
        <span className="ph-kicker">Встреча</span>
        <h1>Подключиться</h1>
        <p className="ph-muted">Введите код, который ведущий показывает на экране.</p>
        <input className="ph-input code" value={code} onChange={(e) => { setCode(e.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6)); setErr(''); }}
          placeholder="КОД" autoCapitalize="characters" autoComplete="off" inputMode="text" aria-label="Код встречи" autoFocus />
        {err && <p className="ph-error">{err}</p>}
        <button className="ph-btn primary" disabled={code.length < 4}>Продолжить</button>
      </form>
    </div>
  );
}

export function Participant({ code }: { code: string }) {
  const tokenKey = `vs:p:${code}`;
  const [token, setToken] = useState<string | null>(() => storage.get(tokenKey, null));
  const [info, setInfo] = useState<{ title: string; status: string; phones: boolean; theme: Theme } | null>(null);
  const [infoErr, setInfoErr] = useState('');
  useEffect(() => { api(`/live/${code}/info`).then(setInfo).catch((e) => setInfoErr(e.message)); }, [code]);
  const theme = info?.theme ?? DEFAULT_PHONE;

  if (infoErr) return <Shell theme={theme}><Center title="Не получилось подключиться" text={infoErr} action={<a className="ph-btn" href="/join">Ввести другой код</a>} /></Shell>;
  if (!info) return <Shell theme={theme}><Center title="Подключение…" /></Shell>;
  if (!token) return <Shell theme={theme}><Welcome code={code} info={info} onJoined={(t) => { storage.set(tokenKey, t); setToken(t); }} /></Shell>;
  return <Live code={code} token={token} theme={theme} onToken={(t) => { storage.set(tokenKey, t); setToken(t); }} />;
}

function Shell({ theme, children }: { theme: Theme; children: React.ReactNode }) {
  return <div className="ph" style={themeVars(theme, 'dark')}>{children}</div>;
}

function Center({ title, text, action, kicker }: { title: string; text?: string; action?: React.ReactNode; kicker?: string }) {
  return (
    <div className="ph-center">
      {kicker && <span className="ph-kicker">{kicker}</span>}
      <h1>{title}</h1>
      {text && <p className="ph-muted">{text}</p>}
      {action}
    </div>
  );
}

function Welcome({ code, info, onJoined }: { code: string; info: { title: string; status: string; phones: boolean }; onJoined: (t: string) => void }) {
  const [nick, setNick] = useState('');
  const [err, setErr] = useState('');
  if (info.status === 'ended') return <Center kicker={info.title} title="Встреча завершена" text="Спасибо, что были с нами." />;
  if (!info.phones) return <Center kicker={info.title} title="Встреча без телефонов" text="Ведущий проводит эту встречу без голосований с телефонов. Просто участвуйте в разговоре." />;
  const join = async () => {
    try { const r = await api<{ token: string }>(`/live/${code}/join`, { body: { nick: nick.trim() || undefined } }); onJoined(r.token); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="ph-join">
      <span className="ph-kicker">Код {code}</span>
      <h1>{info.title}</h1>
      <p className="ph-muted">Регистрация не нужна. Ответы анонимны: ведущий не видит, кто что ответил.</p>
      <label className="ph-field"><span>Псевдоним (необязательно)</span>
        <input className="ph-input" value={nick} maxLength={24} onChange={(e) => setNick(e.target.value)} placeholder="Можно оставить пустым" autoComplete="off" />
      </label>
      {err && <p className="ph-error">{err}</p>}
      <button className="ph-btn primary" onClick={join}>Подключиться</button>
    </div>
  );
}

function Live({ code, token, theme, onToken }: { code: string; token: string; theme: Theme; onToken: (t: string) => void }) {
  const { data, conn } = useLive<ParticipantView>(`/api/live/${code}/stream?role=participant&token=${encodeURIComponent(token)}`);
  const [asking, setAsking] = useState(false);
  // Ответ отправлен, но новое состояние ещё не пришло — не показываем форму повторно. Дальше истина — с сервера.
  const [sent, setSent] = useState<{ key: string; rev: number } | null>(null);
  // Связь потеряна: если сервер больше не знает этот токен (данные удалены), он выдаст новый.
  useEffect(() => {
    if (conn !== 'lost') return;
    api<{ token: string }>(`/live/${code}/join`, { body: { token } }).then((r) => { if (r.token !== token) onToken(r.token); }).catch(() => {});
  }, [conn]);

  const v = data;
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

  const submit = async (answer: unknown) => {
    try {
      await api(`/live/${code}/answer`, { body: { token, blockId: v!.block!.id, round: v!.run!.round, answer } });
      setSent({ key: roundKey, rev: v!.rev });
      storage.del(draftKey);
      return true;
    } catch (e) {
      alertBox((e as Error).message);
      return false;
    }
  };
  const [alert, setAlert] = useState('');
  const alertBox = (t: string) => { setAlert(t); setTimeout(() => setAlert(''), 4000); };

  const justSent = sent?.key === roundKey && sent.rev === v?.rev;
  const taskOpen = !!v?.run?.accepting && v.run.mine.length === 0 && !justSent;
  let body: React.ReactNode;
  if (!v) body = <Center title="Подключение…" />;
  else if (v.status === 'ended' && !review) body = <Center kicker={v.meta.title} title="Встреча завершена" text="Спасибо, что были с нами!" />;
  else if (review) body = <ReviewCard e={review} v={v} code={code} />;
  else if (v.status === 'paused') body = <Center kicker={v.meta.title} title="Небольшая пауза" text="Скоро продолжим." />;
  else if (v.block) body = <BlockView v={v} code={code} submit={submit} justSent={justSent} draftKey={draftKey} />;
  else if (liveIdx >= 0) body = <ReviewCard e={hist[liveIdx]} v={v} code={code} live />;
  else body = <Waiting v={v} />;

  return (
    <div className="ph" style={themeVars(th, 'dark')}>
      <header className="ph-top">
        <span className="ph-title">{v?.meta.title}</span>
        <span className={`ph-conn ${conn}`}>{conn === 'live' ? (v?.nick ?? 'В сети') : 'Нет связи…'}</span>
      </header>
      {review && (
        <div className={`ph-review-bar ${taskOpen ? 'task' : ''}`} role="status">
          <span>{taskOpen ? 'Открылось задание' : `Вы смотрите ранее показанное · ${pos! + 1} из ${hist.length}`}</span>
          {taskOpen && <button className="ph-link" onClick={() => setPos(null)}>Ответить</button>}
        </div>
      )}
      <main className="ph-main" key={review ? `r:${review.key}` : v?.block?.id ?? `live:${v?.history.live ?? ''}`}>{body}</main>
      {alert && <div className="ph-toast" role="alert">{alert}</div>}
      {v && hist.length > 0 && (
        <nav className="ph-histnav" aria-label="Показанные слайды">
          <button className="ph-btn" onClick={back} disabled={(pos ?? (liveIdx >= 0 ? liveIdx : hist.length)) <= 0}>← Назад</button>
          {review ? <button className="ph-btn primary" onClick={() => setPos(null)} title="К прямому эфиру">К текущему</button> : <span className="ph-live-chip"><i />Прямой эфир</span>}
          <button className="ph-btn" onClick={fwd} disabled={!review}>Дальше →</button>
        </nav>
      )}
      {v && v.status !== 'ended' && (
        <footer className="ph-foot">
          {asking ? <Ask code={code} token={token} onDone={(ok) => { setAsking(false); if (ok) alertBox('Вопрос отправлен ведущему'); }} />
            : <button className="ph-link" onClick={() => setAsking(true)}>Задать вопрос ведущему</button>}
        </footer>
      )}
    </div>
  );
}

function Waiting({ v }: { v: ParticipantView }) {
  return (
    <div className="ph-center ph-wait">
      <div className="ph-wait-mark"><i /><i /></div>
      <h1>{v.status === 'ready' ? 'Скоро начнём' : 'Слушаем и обсуждаем'}</h1>
      <p className="ph-muted">{v.status === 'ready' ? 'Вы подключены. Когда понадобится ваш ответ, задание появится здесь само.' : 'Сейчас ничего нажимать не нужно. Когда ведущий запустит задание, оно появится здесь.'}</p>
    </div>
  );
}

function ActivityHead({ b, a, roundLabel }: { b: Block; a: Activity; roundLabel?: string }) {
  return (
    <div className="ph-q">
      <span className="ph-kicker">{b.heading && b.heading !== a.prompt ? b.heading : ACTIVITY_LABELS[a.kind]}{roundLabel && ` · ${roundLabel}`}</span>
      {a.kind === 'dilemma' && a.situation && <p className="ph-situation">{a.situation}</p>}
      {a.kind === 'agree' ? <h1 className="ph-statement">{b.text ?? a.prompt}</h1> : <h1>{a.prompt}</h1>}
    </div>
  );
}

function BlockView({ v, code, submit, justSent, draftKey }: { v: ParticipantView; code: string; submit: (a: unknown) => Promise<boolean>; justSent: boolean; draftKey: string }) {
  const b = v.block!;
  const a = b.activity;
  const run = v.run;
  const Phone = b.visual && VISUALS[b.visual.key]?.Phone;
  const visual = Phone ? <Phone block={b} props={b.visual!.props} step={0} state={{}} run={run} meta={{ ...v.meta, subtitle: '', outline: [] }} /> : null;

  if (a?.kind === 'reflection') return <Reflection code={code} id={b.id} heading={b.heading} prompt={a.prompt || b.text || ''} />;

  if (!a || a.kind === 'discussion' || !run) {
    return (
      <div className="ph-content">
        <PublicContent b={b} />
        {a?.kind === 'discussion' && <p className="ph-text">{a.prompt}</p>}
        {visual}
        {(a?.kind === 'discussion' || !b.verses) && <p className="ph-muted">Обсуждаем вслух.</p>}
      </div>
    );
  }

  const answered = run.mine.length > 0 && (a.kind !== 'board' || run.mine.length >= (a.perPerson ?? 1));
  const head = <ActivityHead b={b} a={a} roundLabel={run.rounds.length > 1 ? run.rounds[run.round] ?? `Раунд ${run.round + 1}` : undefined} />;
  const live = run.results && run.results.some((r) => r.total > 0) && <div className="ph-results"><Results results={run.results} rounds={run.rounds} compact /></div>;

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

/** Публичное содержимое блока (то, что было на экране): заголовок, Писание, вопрос, картинка, мысль. */
function PublicContent({ b }: { b: Block }) {
  const q = ONE_ITEM_TYPES.includes(b.type) ? b.items?.[0] : undefined;
  return (
    <>
      {b.heading && <span className="ph-kicker">{b.heading}</span>}
      {b.ref && <span className="ph-ref">{b.ref}</span>}
      {q && <h1 className="ph-question">{q}</h1>}
      {b.media?.kind === 'image' && <img className="ph-img" src={b.media.url} alt={b.media.alt ?? ''} />}
      {b.verses && <div className="ph-scripture">{b.verses.map((x) => <p key={x.n}><sup>{x.n}</sup>{x.text}</p>)}</div>}
      {!q && !!b.items?.length && <ul className="ph-items">{b.items.map((it, i) => <li key={i}>{it}</li>)}</ul>}
      {b.text && <p className={b.type === 'big-idea' || b.type === 'conclusion' ? 'ph-idea' : 'ph-text'}>{b.text}</p>}
      {b.compare && <div className="ph-compare">{[b.compare.left, b.compare.right].map((c) => <div key={c.title}><b>{c.title}</b>{c.text && <p>{c.text}</p>}{c.items && <ul>{c.items.map((x) => <li key={x}>{x}</li>)}</ul>}</div>)}</div>}
    </>
  );
}

/** Ранее показанный слайд или текущий слайд «только для экрана». Только чтение: отсюда нельзя ответить или изменить ответ. */
function ReviewCard({ e, v, code, live }: { e: HistoryItem; v: ParticipantView; code: string; live?: boolean }) {
  const b = e.block;
  const a = b.activity;
  const kicker = live ? <span className="ph-badge live">Сейчас на экране</span> : <span className="ph-badge">Было на экране</span>;
  if (a?.kind === 'reflection') return <div className="ph-review">{kicker}<Reflection code={code} id={b.id} heading={b.heading} prompt={a.prompt || b.text || ''} /></div>;
  const Phone = b.visual && VISUALS[b.visual.key]?.Phone;
  const visual = Phone ? <Phone block={b} props={b.visual!.props} step={e.step} state={{}} run={null} meta={{ ...v.meta, subtitle: '', outline: [] }} />
    : b.visual && VISUALS[b.visual.key] && Object.keys(b.visual.props).length ? <div className="ph-mini-stage"><Stage view={miniView(v, e)} /></div> : null;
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
      {b.visual ? (b.heading && <h1 className="ph-question">{b.heading}</h1>) : <PublicContent b={b} />}
      {visual}
      {a?.kind === 'discussion' && <p className="ph-text">{a.prompt}</p>}
    </div>
  );
}

/** Схема в миниатюре — тем же компонентом, что на проекторе, в раскрытом на момент показа виде. */
function miniView(v: ParticipantView, e: HistoryItem): ScreenView {
  return {
    code: '', status: 'running', mode: 'dark', blackout: false, phones: false,
    meta: { title: v.meta.title, subtitle: '', ref: v.meta.ref, theme: v.meta.theme, outline: [] },
    stage: { kind: 'block', blockId: e.blockId, item: null, step: e.step, visual: {} },
    block: e.block, run: null, section: null, online: 0, join: { code: '', url: '' }, question: null, rev: 0, itemInfo: null,
  };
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

/** Личное размышление: текст хранится только в этом браузере и никуда не отправляется. */
function Reflection({ code, id, heading, prompt }: { code: string; id: string; heading?: string; prompt: string }) {
  const key = `vs:r:${code}:${id}`;
  const [text, setText] = useState(() => storage.get(key, ''));
  useEffect(() => { storage.set(key, text); }, [text]);
  return (
    <div className="ph-content">
      <span className="ph-kicker">{heading ?? 'Личное размышление'}</span>
      <h1 className="ph-reflect">{prompt}</h1>
      <textarea className="ph-textarea" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Можно записать мысли для себя" />
      <p className="ph-private">Это видите только вы. Запись остаётся на этом телефоне и никуда не отправляется.</p>
    </div>
  );
}

function Ask({ code, token, onDone }: { code: string; token: string; onDone: (ok: boolean) => void }) {
  const [t, setT] = useState('');
  const [err, setErr] = useState('');
  return (
    <div className="ph-ask">
      <textarea className="ph-textarea" rows={3} maxLength={280} autoFocus value={t} onChange={(e) => setT(e.target.value)} placeholder="Ваш вопрос (анонимно)" />
      {err && <p className="ph-error">{err}</p>}
      <div className="row">
        <button className="ph-btn" onClick={() => onDone(false)}>Отмена</button>
        <button className="ph-btn primary" disabled={!t.trim()} onClick={async () => {
          try { await api(`/live/${code}/ask`, { body: { token, text: t } }); onDone(true); } catch (e) { setErr((e as Error).message); }
        }}>Отправить</button>
      </div>
    </div>
  );
}
