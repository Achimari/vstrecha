// Библиотека встреч: поиск, фильтры, действия, живые и завершённые сессии.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, download, storage } from '../lib/api.ts';
import { Link, navigate, useTitle } from '../lib/router.tsx';
import { blankMeeting, type Meeting } from '../../shared/schema.ts';
import { importText, exportMarkdown } from '../../shared/markdown.ts';
import { themeVars } from '../stage/Stage.tsx';
import { Topbar } from '../ui/Topbar.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, Dialog, PageState, confirmDialog, toast, toastError, fmtDate } from '../ui/kit.tsx';
import { plural } from '../activities/Results.tsx';

type Summary = Omit<Meeting, 'sections' | 'source'> & { sections: number; blocks: number; responses: number; reflections: number; visuals: number; live: string[] };
type SessionRow = { code: string; meetingId: string; title: string; status: string; createdAt: number; participants: number; online: number };

export async function startMeeting(meetingId: string, fresh = false) {
  try {
    const { code } = await api<{ code: string }>('/sessions', { body: { meetingId, fresh } });
    navigate(`/lead/${code}`);
  } catch (e) { toastError(e); }
}

type Filters = { q: string; topic: string; book: string; series: string; status: string; archived: boolean };
const NO_FILTERS: Filters = { q: '', topic: '', book: '', series: '', status: '', archived: false };
const FILTERS_KEY = 'vs:lib-filters';

export function Library() {
  const [list, setList] = useState<Summary[] | null>(null);
  const [loadErr, setLoadErr] = useState<unknown>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  // Поиск и фильтры переживают переход к встрече и обратно (в пределах вкладки).
  const [f, setF] = useState<Filters>(() => ({ ...NO_FILTERS, ...(() => { try { return JSON.parse(sessionStorage.getItem(FILTERS_KEY) ?? '{}'); } catch { return {}; } })() }));
  useEffect(() => { try { sessionStorage.setItem(FILTERS_KEY, JSON.stringify(f)); } catch { /* приватный режим */ } }, [f]);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((x) => ({ ...x, [k]: v }));
  const { q, topic, book, series, status, archived } = f;
  const active = [q, topic, book, series, status].filter(Boolean).length;
  const [filtersOpen, setFiltersOpen] = useState(() => storage.get('vs:lib-filters-open', false));
  const [creating, setCreating] = useState(false);
  useTitle('Библиотека встреч');

  const load = () => {
    setLoadErr(null);
    api<Summary[]>('/meetings').then(setList).catch((e) => { setList(null); setLoadErr(e); });
    api<SessionRow[]>('/sessions').then(setSessions).catch(() => {});
  };
  useEffect(load, []);

  const opts = useMemo(() => {
    const all = list ?? [];
    const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
    return { topics: uniq(all.flatMap((m) => m.topics)), books: uniq(all.flatMap((m) => m.books)), series: uniq(all.map((m) => m.series)) };
  }, [list]);

  const shown = (list ?? []).filter((m) =>
    m.archived === archived &&
    (!topic || m.topics.includes(topic)) && (!book || m.books.includes(book)) && (!series || m.series === series) && (!status || m.status === status) &&
    (!q || [m.title, m.ref, m.summary, m.bigIdea, m.series, ...m.topics].join(' ').toLowerCase().includes(q.toLowerCase())));

  const act = async (fn: () => Promise<unknown>, msg?: string) => { try { await fn(); if (msg) toast(msg); load(); } catch (e) { toastError(e); } };
  const reset = () => setF((x) => ({ ...NO_FILTERS, archived: x.archived }));
  const archivedTotal = (list ?? []).filter((m) => m.archived).length;
  const full = (id: string) => api<Meeting>(`/meetings/${id}`);

  const live = sessions.filter((s) => s.status !== 'ended');
  const ended = sessions.filter((s) => s.status === 'ended');

  return (
    <>
      <Topbar><button className="btn btn-primary" onClick={() => setCreating(true)}><Icon name="plus" />Создать<span className="tb-wide-inline"> встречу</span></button></Topbar>
      <main className="page" id="main" tabIndex={-1}>
        {live.length > 0 && (
          <section className="live-sessions" aria-label="Идущие встречи">
            {live.map((s) => (
              <div key={s.code} className="live-row">
                <span className="dot dot-live" />
                <b className="grow">{s.title}</b>
                <span className="muted">{s.status === 'paused' ? 'на паузе' : s.status === 'ready' ? 'не начата' : 'идёт'} · код <span className="mono">{s.code}</span> · {s.online} онлайн</span>
                <Link to={`/lead/${s.code}`} className="btn btn-sm btn-live"><Icon name="play" size={12} />Вернуться</Link>
              </div>
            ))}
          </section>
        )}

        <div className="page-head">
          <div className="stack" style={{ gap: 6 }}>
            <span className="muted mono" style={{ fontSize: 12, letterSpacing: '.12em', textTransform: 'uppercase' }}>Библиотека встреч</span>
            <h1>Подготовленные встречи</h1>
          </div>
          <div className="seg" role="group" aria-label="Архив">
            <button aria-pressed={!archived} onClick={() => set('archived', false)}>Активные</button>
            <button aria-pressed={archived} onClick={() => set('archived', true)}>Архив</button>
          </div>
        </div>

        <div className="lib-tools">
          <label className="search"><Icon name="search" /><input className="input" type="search" placeholder="Поиск по названию, отрывку, мысли" value={q} onChange={(e) => set('q', e.target.value)} aria-label="Поиск" /></label>
          <button className="btn lib-filters-toggle" aria-expanded={filtersOpen} aria-controls="lib-filters"
            onClick={() => { setFiltersOpen(!filtersOpen); storage.set('vs:lib-filters-open', !filtersOpen); }}>
            <Icon name={filtersOpen ? 'up' : 'down'} size={13} />Фильтры{active - (q ? 1 : 0) > 0 && <span className="tag tag-accent">{active - (q ? 1 : 0)}</span>}
          </button>
          <div className={`lib-filters ${filtersOpen ? 'open' : ''}`} id="lib-filters" role="group" aria-label="Фильтры">
            <select className="select" value={topic} onChange={(e) => set('topic', e.target.value)} aria-label="Тема"><option value="">Все темы</option>{opts.topics.map((t) => <option key={t}>{t}</option>)}</select>
            <select className="select" value={book} onChange={(e) => set('book', e.target.value)} aria-label="Книга Библии"><option value="">Все книги</option>{opts.books.map((t) => <option key={t}>{t}</option>)}</select>
            <select className="select" value={series} onChange={(e) => set('series', e.target.value)} aria-label="Серия"><option value="">Все серии</option>{opts.series.map((t) => <option key={t}>{t}</option>)}</select>
            <select className="select" value={status} onChange={(e) => set('status', e.target.value)} aria-label="Статус"><option value="">Любой статус</option><option value="ready">Готова</option><option value="draft">Черновик</option></select>
          </div>
          {active > 0 && <button className="btn btn-ghost" onClick={reset}><Icon name="x" size={13} />Сбросить фильтры</button>}
        </div>

        {!list && <PageState error={loadErr} onRetry={load} what="встречи" back={false} />}
        {list && shown.length === 0 && (
          <div className="empty" role="status">
            {list.length === 0 ? <>В библиотеке пока нет встреч.<br /><button className="btn btn-primary" style={{ marginTop: 16 }} onClick={() => setCreating(true)}>Создать первую встречу</button></>
              : active > 0 ? <>Ничего не найдено по поиску и фильтрам{archived ? ' в архиве' : ''}.<br /><button className="btn" style={{ marginTop: 16 }} onClick={reset}>Сбросить фильтры</button></>
              : archived ? (archivedTotal ? 'Ничего не найдено.' : 'В архиве пусто.') : 'Все встречи в архиве.'}
          </div>
        )}

        <h2 className="sr-only">{archived ? 'Встречи в архиве' : 'Активные встречи'}{list ? `: ${shown.length}` : ''}</h2>
        <div className="lib-grid">
          {shown.map((m) => (
            <article key={m.id} className={`mcard ${m.archived ? 'archived' : ''}`}>
              <CardArt meta={m} />
              <div className="mcard-body">
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <span className="ref">{m.ref || 'Отрывок не указан'}</span>
                  <span className={`tag ${m.status === 'ready' ? 'tag-ok' : 'tag-warn'}`}>{m.status === 'ready' ? 'Готова' : 'Черновик'}</span>
                </div>
                <h3>{m.title}</h3>
                {m.summary && <p className="summary">{m.summary}</p>}
                <div className="mcard-meta" title={`Изменена ${fmtDate(m.updatedAt)}`}>
                  <span><b>{m.durationMin}</b> мин</span>
                  <span><b>{m.sections}</b> {plural(m.sections, 'секция', 'секции', 'секций')}</span>
                  <span><b>{m.responses}</b> {plural(m.responses, 'задание', 'задания', 'заданий')} с ответами</span>
                </div>
              </div>
              <div className="mcard-actions">
                <button className="btn btn-primary btn-sm" onClick={() => startMeeting(m.id)}><Icon name="play" size={12} />{m.live.length ? 'Продолжить встречу' : 'Начать встречу'}</button>
                <div className="grow" />
                <Link to={`/m/${m.id}`} className="btn btn-sm btn-ghost btn-icon" aria-label="Конспект" title="Конспект: чтение и печать"><Icon name="doc" size={15} /></Link>
                <Link to={`/edit/${m.id}`} className="btn btn-sm btn-ghost btn-icon" aria-label="Редактировать" title="Редактировать"><Icon name="edit" size={15} /></Link>
                <Link to={`/preview/${m.id}`} className="btn btn-sm btn-ghost btn-icon" aria-label="Предпросмотр" title="Предпросмотр презентации"><Icon name="eye" size={15} /></Link>
                <Menu label={`Действия: ${m.title}`} trigger={(open) => <button className="btn btn-sm btn-ghost btn-icon" onClick={open} aria-label="Ещё действия"><Icon name="more" /></button>}>
                  {(close) => (
                    <>
                      <button onClick={() => { close(); act(() => api(`/meetings/${m.id}/duplicate`, { body: {} }), 'Копия создана'); }}><Icon name="copy" />Дублировать</button>
                      <button onClick={async () => { close(); const f = await full(m.id); download(`${m.id}.md`, exportMarkdown(f), 'text/markdown'); }}><Icon name="download" />Экспорт Markdown</button>
                      <button onClick={async () => { close(); const f = await full(m.id); download(`${m.id}.json`, JSON.stringify(f, null, 2), 'application/json'); }}><Icon name="download" />Экспорт JSON</button>
                      <hr />
                      <button onClick={async () => { close(); const f = await full(m.id); act(() => api(`/meetings/${m.id}`, { method: 'PUT', body: { ...f, archived: !f.archived } }), f.archived ? 'Встреча возвращена из архива' : 'Встреча в архиве'); }}><Icon name="archive" />{m.archived ? 'Вернуть из архива' : 'Архивировать'}</button>
                      <button className="btn-danger" onClick={async () => { close(); if (await confirmDialog('Удалить встречу?', `«${m.title}» будет удалена без возможности восстановления. Можно сначала экспортировать её в JSON.`)) act(() => api(`/meetings/${m.id}`, { method: 'DELETE' }), 'Встреча удалена'); }}><Icon name="trash" />Удалить</button>
                    </>
                  )}
                </Menu>
              </div>
            </article>
          ))}
        </div>

        {ended.length > 0 && (
          <section style={{ marginTop: 48 }}>
            <h2 style={{ fontSize: 15, marginBottom: 12 }} className="muted">Завершённые встречи</h2>
            <div className="live-sessions">
              {ended.map((s) => (
                <div key={s.code} className="live-row">
                  <span className="grow">{s.title}</span>
                  <span className="muted">{new Date(s.createdAt).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })} · {s.participants} {plural(s.participants, 'участник', 'участника', 'участников')}</span>
                  <Link to={`/lead/${s.code}`} className="btn btn-sm btn-ghost">Итоги</Link>
                  <button className="btn btn-sm btn-ghost btn-danger" onClick={async () => { if (await confirmDialog('Удалить данные встречи?', 'Будут удалены все ответы и вопросы участников этой сессии.')) act(() => api(`/live/${s.code}`, { method: 'DELETE' }), 'Данные удалены'); }}><Icon name="trash" size={14} />Удалить данные</button>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      <CreateDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

/** Статичная обложка карточки: фотография из meeting.cover или название в цветах темы встречи. */
function CardArt({ meta }: { meta: Summary }) {
  const [broken, setBroken] = useState(false);
  const cover = meta.cover?.url && !broken ? meta.cover : null;
  return (
    <div className="mcard-art" style={themeVars(meta.theme, 'dark')}>
      {cover ? <img src={cover.url} alt={cover.alt} width={458} height={200} loading="lazy" onError={() => setBroken(true)} />
        : <span className="mcard-art-title" aria-hidden>{meta.title}</span>}
    </div>
  );
}

function CreateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'blank' | 'import'>('blank');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const create = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const m = mode === 'blank' ? blankMeeting(title.trim() || 'Новая встреча') : importText(text);
      if (mode === 'import' && title.trim()) m.title = title.trim();
      const saved = await api<Meeting>('/meetings', { body: m });
      onClose(); setText(''); setTitle('');
      toast(mode === 'import' ? 'Конспект импортирован. Исходный текст сохранён во вкладке «Исходник».' : 'Встреча создана');
      navigate(`/edit/${saved.id}`);
    } catch (e) { setErr(e instanceof SyntaxError ? 'Не удалось разобрать JSON' : (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} wide label="Создать встречу">
      <div className="dialog-body">
        <h2 className="dialog-title">Создать встречу</h2>
        <div className="seg" role="group" aria-label="Способ создания">
          <button aria-pressed={mode === 'blank'} onClick={() => setMode('blank')}>Пустая встреча</button>
          <button aria-pressed={mode === 'import'} onClick={() => setMode('import')}>Импорт конспекта</button>
        </div>
        <label className="field"><span>Название {mode === 'import' && '(необязательно — возьмём из конспекта)'}</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></label>
        {mode === 'import' && (
          <>
            <label className="field"><span>Текст конспекта, Markdown или JSON встречи</span>
              <textarea className="textarea import-text" value={text} onChange={(e) => { setText(e.target.value); setErr(''); }} placeholder="Вставьте конспект…"
                aria-describedby="import-help" aria-invalid={!!err || undefined} />
            </label>
            <div className="import-file">
              <button className="btn btn-sm" onClick={() => file.current?.click()}><Icon name="upload" size={14} />Загрузить файл (.md, .txt, .json)</button>
              <input ref={file} type="file" accept=".md,.txt,.json,.markdown" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); e.target.value = ''; }} />
              <span className="muted" id="import-help">Исходный текст сохранится целиком, ничего не удаляется.</span>
            </div>
          </>
        )}
        {err && <p className="form-error" role="alert">{err}</p>}
      </div>
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={onClose}>Отмена</button>
        <button className="btn btn-primary" disabled={(mode === 'import' && !text.trim()) || busy} onClick={create}>{busy ? 'Создаём…' : mode === 'import' ? 'Импортировать' : 'Создать'}</button>
      </div>
    </Dialog>
  );
}
