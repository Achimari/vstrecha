// Блочный редактор: Встреча → Секции → Блоки. Автосохранение, drag-and-drop, предпросмотр экрана.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { api, download, type ApiError } from '../lib/api.ts';
import { Link, navigate, setNavGuard, useTitle } from '../lib/router.tsx';
import {
  Meeting, BLOCK_TYPES, BLOCK_LABELS, VISIBILITY, VISIBILITY_LABELS, ACTIVITY_KINDS, ACTIVITY_LABELS, Activity as ActivitySchema,
  newBlock, uid, onScreen, type Activity, type Block, type Section, type BlockType, type Palette,
} from '../../shared/schema.ts';
import { exportMarkdown, importText } from '../../shared/markdown.ts';
import { stepCount, mainPassageBlock, readablePassage } from '../../shared/session.ts';
import { Stage, previewView } from '../stage/Stage.tsx';
import { VISUALS } from '../visuals/index.ts';
import { Topbar } from '../ui/Topbar.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, PageState, choiceDialog, confirmDialog, toast, toastError } from '../ui/kit.tsx';
import { meetingIssues, scaleIssue } from '../../shared/activities.ts';
import { visualIssues } from '../../shared/visuals.ts';
import { startMeeting } from './Library.tsx';

type Save = 'saved' | 'dirty' | 'saving' | 'error';
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export function Editor({ id }: { id: string }) {
  const [m, setM] = useState<Meeting | null>(null);
  const [loadErr, setLoadErr] = useState<unknown>(null);
  const [save, setSave] = useState<Save>('saved');
  const [saveErr, setSaveErr] = useState<{ message: string; conflict: boolean } | null>(null);
  const [tab, setTab] = useState<'structure' | 'meta' | 'source'>('structure');
  const [sel, setSel] = useState<string | null>(null);
  // Последний удалённый блок: «Вернуть» восстанавливает его целиком на прежнее место (обычной правкой с автосохранением).
  const [undo, setUndo] = useState<{ block: Block; sid: string; index: number } | null>(null);
  const base = useRef<string>('');
  useTitle(m ? `Редактор: ${m.title}` : 'Редактор');

  const load = () => {
    setLoadErr(null);
    api<Meeting>(`/meetings/${id}`).then((x) => {
      base.current = x.updatedAt; mRef.current = x; ver.current = savedVer.current;
      setM(x); setSave('saved'); setSaveErr(null); setSel((s) => s ?? x.sections[0]?.blocks[0]?.id ?? null);
    }).catch(setLoadErr);
  };
  useEffect(load, [id]);

  /*
   * Сохранение. ver — номер последней правки, savedVer — последней, которую подтвердил сервер.
   * «Сохранено» показывается только когда сервер принял текущее содержимое. Конкурентность — baseUpdatedAt (409).
   * Все сохранения идут по одной очереди (chain): никогда два PUT одновременно, у каждого — актуальный baseUpdatedAt.
   * flush() возвращает true, только когда сервер подтвердил именно последнюю правку (дожимает новые, набранные во время записи).
   */
  const mRef = useRef<Meeting | null>(null);
  const ver = useRef(0), savedVer = useRef(0);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const drain = async (): Promise<boolean> => {
    while (savedVer.current !== ver.current) {
      const v = ver.current, data = mRef.current!;
      const check = Meeting.safeParse(data);
      const issues = check.success ? meetingIssues(check.data) : [];
      if (!check.success || issues.length) {
        setSave('error');
        setSaveErr({ message: check.success ? `Ошибка в данных: ${issues[0]}` : `Ошибка в данных: ${check.error.issues[0]?.path.join('.')} — ${check.error.issues[0]?.message ?? ''}`, conflict: false });
        return false;
      }
      setSave('saving');
      try {
        const r = await api<Meeting>(`/meetings/${id}`, { method: 'PUT', body: { ...data, baseUpdatedAt: base.current } });
        base.current = r.updatedAt; savedVer.current = v; setSaveErr(null);
        setSave(ver.current === v ? 'saved' : 'dirty');
      } catch (e) {
        setSave('error'); setSaveErr({ message: (e as ApiError).message, conflict: (e as ApiError).status === 409 });
        return false;
      }
    }
    return true;
  };
  const flush = (): Promise<boolean> => (chain.current = chain.current.then(drain, drain));
  const flushRef = useRef(flush); flushRef.current = flush;

  // Автосохранение через 800 мс после последней правки. После ошибки — только по явному «Повторить» или новой правке.
  useEffect(() => {
    if (save !== 'dirty') return;
    const t = setTimeout(() => flushRef.current(), 800);
    return () => clearTimeout(t);
  }, [m, save]);

  // Передача (запуск, предпросмотр, уход): пока сервер не подтвердил последнюю версию, правка заблокирована (inert),
  // чтобы запустилось ровно то, что видно в редакторе.
  const [handoff, setHandoff] = useState<string | null>(null);
  const handoffRef = useRef(handoff); handoffRef.current = handoff;
  const finalSave = async (what: string) => {
    setHandoff(what);
    try { return await flushRef.current(); } finally { setHandoff(null); }
  };

  const unsaved = () => savedVer.current !== ver.current;
  // Переход внутри приложения и «Назад/Вперёд» браузера: сначала сохранить; если не вышло — спросить, а не терять молча.
  const discarded = useRef(false);
  useEffect(() => setNavGuard(async () => {
    if (!unsaved()) return true;
    if (await finalSave('Сохраняем перед переходом…')) return true;
    const conflict = !!saveErrRef.current?.conflict;
    const pick = await choiceDialog('Изменения не сохранены',
      conflict ? 'Встречу изменили в другой вкладке, ваши последние правки не записаны. Если уйти, они пропадут — можно остаться и решить, чью версию сохранить, или скачать свою.'
        : 'Сервер не принял последние правки. Если уйти сейчас, они пропадут. Можно остаться и повторить сохранение или скачать свою версию в JSON.',
      [{ label: 'Скачать мою версию' }, { label: 'Уйти без сохранения', danger: true }], 'Остаться');
    if (pick === 0) { downloadMine(); return false; }
    return discarded.current = pick === 1;
  }), []);
  const downloadMine = () => mRef.current && download(`${mRef.current.id}-несохранённое.json`, JSON.stringify(mRef.current, null, 2), 'application/json');
  // Перезагрузка и закрытие вкладки: браузер спросит сам. Запрос при размонтировании — лишь попытка, не гарантия:
  // данные защищает охрана переходов выше (она не даёт уйти, пока правка не подтверждена или явно не отброшена).
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (unsaved()) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (unsaved() && mRef.current && !saveErrRef.current && !discarded.current) {
        fetch(`/api/meetings/${id}`, { method: 'PUT', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...mRef.current, baseUpdatedAt: base.current }) }).catch(() => {});
      }
    };
  }, []);
  const saveErrRef = useRef(saveErr); saveErrRef.current = saveErr;

  if (!m) return <><Topbar title="Редактор" /><main id="main" tabIndex={-1} className="page"><PageState error={loadErr} onRetry={load} what="встречу" /></main></>;
  const update = (fn: (x: Meeting) => Meeting | void) => {
    if (handoffRef.current) return; // правки во время передачи не принимаются (интерфейс в это время inert)
    const next = structuredClone(mRef.current!);
    const out = fn(next) ?? next;
    mRef.current = out; ver.current++;
    setM(out);
    setSave('dirty');
  };
  const block = m.sections.flatMap((s) => s.blocks).find((b) => b.id === sel) ?? null;
  // «Начать» работает с тем, что лежит на сервере: сначала дождаться подтверждения последней правки.
  // Если встреча уже идёт — её снимок старше редактора: продолжить её или начать новую сессию с текущей версией.
  const start = async () => {
    if (handoffRef.current || !(await finalSave('Сохраняем перед запуском…'))) return;
    let live: { code: string; meetingId: string; status: string } | undefined;
    try { live = (await api<{ code: string; meetingId: string; status: string }[]>('/sessions')).find((x) => x.meetingId === id && x.status !== 'ended'); }
    catch (e) { toastError(e); return; }
    if (!live) return startMeeting(id, true);
    const pick = await choiceDialog('Встреча уже идёт', `Сессия ${live.code} показывает версию на момент своего запуска — правки из редактора в неё не попадают. Продолжить её или начать новую сессию с текущей версией (идущая завершится)?`,
      [{ label: 'Продолжить идущую', primary: true }, { label: 'Начать новую с этой версией' }]);
    if (pick === 0) navigate(`/lead/${live.code}`);
    if (pick === 1) startMeeting(id, true);
  };
  const overwrite = async () => {
    try { const cur = await api<Meeting>(`/meetings/${id}`); base.current = cur.updatedAt; savedVer.current = -1; await flush(); } catch (e) { toastError(e); }
  };
  const saveLabel = save === 'saved' ? 'Сохранено' : save === 'saving' ? 'Сохраняем…' : save === 'dirty' ? 'Есть изменения' : 'Не сохранено';
  const exportItems = (close: () => void) => (
    <>
      <button onClick={() => { close(); download(`${m.id}.md`, exportMarkdown(m), 'text/markdown'); }}><Icon name="download" />Экспорт Markdown</button>
      <button onClick={() => { close(); download(`${m.id}.json`, JSON.stringify(m, null, 2), 'application/json'); }}><Icon name="download" />Экспорт JSON</button>
      <hr />
      <ImportButton onImport={(x) => { close(); update(() => ({ ...x, id: m.id, createdAt: m.createdAt })); toast('Содержимое заменено импортом'); }} />
    </>
  );

  return (
    <>
      <Topbar title={m.title}>
        <span className={`ed-save ${save}`} role="status">{saveLabel}</span>
        <div className="seg tb-wide" role="group" aria-label="Статус подготовки">
          <button aria-pressed={m.status === 'draft'} onClick={() => update((x) => { x.status = 'draft'; })}>Черновик</button>
          <button aria-pressed={m.status === 'ready'} onClick={() => update((x) => { x.status = 'ready'; })}>Готова</button>
        </div>
        <span className="tb-wide"><Menu label="Импорт и экспорт" trigger={(open) => <button className="btn btn-ghost" onClick={open}><Icon name="download" size={14} />Импорт / экспорт</button>}>{exportItems}</Menu></span>
        <Link to={`/preview/${id}`} className="btn btn-ghost tb-wide"><Icon name="eye" size={14} />Предпросмотр</Link>
        <span className="tb-narrow">
          <Menu label="Действия встречи" trigger={(open) => <button className="btn btn-ghost" onClick={open}><Icon name="more" size={14} />Ещё</button>}>
            {(close) => (
              <>
                <span className="menu-label">Статус подготовки</span>
                <button onClick={() => { close(); update((x) => { x.status = 'draft'; }); }}><Icon name={m.status === 'draft' ? 'check' : 'doc'} />Черновик</button>
                <button onClick={() => { close(); update((x) => { x.status = 'ready'; }); }}><Icon name={m.status === 'ready' ? 'check' : 'doc'} />Готова</button>
                <hr />
                <button onClick={() => { close(); navigate(`/preview/${id}`); }}><Icon name="eye" />Предпросмотр</button>
                {exportItems(close)}
              </>
            )}
          </Menu>
        </span>
        <button className="btn btn-primary" onClick={start} disabled={!!handoff}><Icon name="play" size={12} />Начать</button>
      </Topbar>
      {undo && (
        <div className="ed-undo" role="status">
          <span className="grow">Блок «{undo.block.title || undo.block.heading || BLOCK_LABELS[undo.block.type]}» удалён.</span>
          <button className="btn btn-sm" onClick={() => {
            const u = undo; setUndo(null);
            update((x) => { const s = x.sections.find((y) => y.id === u.sid) ?? x.sections[0]; if (s) s.blocks.splice(Math.min(u.index, s.blocks.length), 0, u.block); });
            setSel(u.block.id);
          }}><Icon name="restart" size={13} />Вернуть блок</button>
          <button className="btn btn-sm btn-ghost btn-icon" aria-label="Скрыть сообщение" onClick={() => setUndo(null)}><Icon name="x" /></button>
        </div>
      )}
      {handoff && <div className="ed-handoff" role="status">{handoff} Правка недоступна, пока сервер не подтвердит сохранение.</div>}
      {save === 'error' && saveErr && (
        <div className="ed-alert" role="alert">
          <div className="grow"><b>Изменения не сохранены.</b> {saveErr.message} Ваши правки остаются в этой вкладке.</div>
          <div className="row wrap">
            {saveErr.conflict ? <>
              <button className="btn btn-sm" onClick={overwrite}>Сохранить мою версию поверх</button>
              <button className="btn btn-sm btn-ghost" onClick={async () => { if (await confirmDialog('Загрузить версию с сервера?', 'Ваши несохранённые правки в этой вкладке будут потеряны. Можно сначала скачать их в JSON.', 'Загрузить с сервера')) load(); }}>Загрузить с сервера</button>
            </> : <button className="btn btn-sm" onClick={() => flush()}>Повторить сохранение</button>}
            <button className="btn btn-sm btn-ghost" onClick={downloadMine}><Icon name="download" size={13} />Скачать мою версию</button>
          </div>
        </div>
      )}
      <div className="ed" inert={!!handoff || undefined}>
        <nav className="ed-nav" aria-label="Структура встречи">
          {m.sections.map((s, si) => (
            <div key={s.id} className="toc-sec">
              <div className="toc-sec-title"><span className="mono">{si + 1}</span>{s.title}</div>
              {s.blocks.map((b) => (
                <button key={b.id} className={`toc-item ${b.id === sel ? 'cur' : ''}`} aria-current={b.id === sel || undefined} onClick={() => { setTab('structure'); setSel(b.id); requestAnimationFrame(() => document.getElementById(`ed-${b.id}`)?.scrollIntoView({ block: 'nearest' })); }}>
                  <span className="toc-mark" /><span className="toc-label">{b.title || b.heading || BLOCK_LABELS[b.type]}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <main className="ed-main" id="main" tabIndex={-1}>
          <h1 className="sr-only">Редактор встречи «{m.title}»</h1>
          <div className="ed-tabs" role="group" aria-label="Раздел редактора">
            <button aria-pressed={tab === 'structure'} onClick={() => setTab('structure')}>Секции и блоки</button>
            <button aria-pressed={tab === 'meta'} onClick={() => setTab('meta')}>Сведения и оформление</button>
            <button aria-pressed={tab === 'source'} onClick={() => setTab('source')}>Исходник</button>
          </div>
          {tab === 'meta' && <MetaForm m={m} update={update} />}
          {tab === 'source' && (
            <div className="stack">
              <p className="ed-hint" id="src-help">Исходный конспект хранится без изменений отдельно от адаптированной структуры. Здесь можно дополнить его, но импорт никогда не перезаписывает его без вашего действия.</p>
              <textarea className="textarea" aria-label="Исходный конспект" aria-describedby="src-help" style={{ minHeight: '60vh', fontFamily: 'var(--font-serif)', fontSize: 15 }} value={m.source} onChange={(e) => update((x) => { x.source = e.target.value; })} />
            </div>
          )}
          {tab === 'structure' && <Structure m={m} update={update} sel={sel} setSel={setSel} onDeleted={setUndo} />}
        </main>
        <aside className="ed-preview" aria-label="Предпросмотр экрана">
          <BlockPreview m={m} b={block} />
        </aside>
      </div>
    </>
  );
}

function ImportButton({ onImport }: { onImport: (m: Meeting) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button onClick={() => ref.current?.click()}><Icon name="upload" />Заменить из файла…</button>
      <input ref={ref} type="file" hidden accept=".md,.json,.txt" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (!f) return;
        try {
          const x = importText(await f.text());
          if (await confirmDialog('Заменить содержимое встречи?', `Все секции и блоки будут заменены содержимым файла «${f.name}».`, 'Заменить', false)) onImport(x);
        } catch (err) { toastError(err); }
      }} />
    </>
  );
}

/* ---------- Структура ---------- */

function Structure({ m, update, sel, setSel, onDeleted }: { m: Meeting; update: (fn: (x: Meeting) => Meeting | void) => void; sel: string | null; setSel: (id: string | null) => void; onDeleted: (u: { block: Block; sid: string; index: number }) => void }) {
  const drag = useRef<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const findLoc = (x: Meeting, bid: string) => {
    for (const s of x.sections) { const i = s.blocks.findIndex((b) => b.id === bid); if (i >= 0) return { s, i }; }
    return null;
  };
  const move = (bid: string, toSection: string, before: string | null) => update((x) => {
    const from = findLoc(x, bid); if (!from) return;
    const [b] = from.s.blocks.splice(from.i, 1);
    const target = x.sections.find((s) => s.id === toSection)!;
    const at = before ? target.blocks.findIndex((y) => y.id === before) : -1;
    target.blocks.splice(at < 0 ? target.blocks.length : at, 0, b);
  });
  const addBlock = (sid: string, type: BlockType, after?: string) => {
    const b = newBlock(type);
    update((x) => { const s = x.sections.find((y) => y.id === sid)!; const i = after ? s.blocks.findIndex((y) => y.id === after) + 1 : s.blocks.length; s.blocks.splice(i, 0, b); });
    setSel(b.id);
  };

  return (
    <>
      {m.sections.map((s, si) => (
        <section key={s.id} className={`ed-sec ${over === `sec:${s.id}` ? 'drag-over' : ''}`}
          onDragOver={(e) => { if (drag.current) { e.preventDefault(); if (!over?.startsWith('blk:')) setOver(`sec:${s.id}`); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
          onDrop={(e) => { e.preventDefault(); if (drag.current) move(drag.current, s.id, over?.startsWith('blk:') ? over.slice(4) : null); drag.current = null; setOver(null); setDragging(null); }}>
          <div className="ed-sec-head">
            <span className="mono muted ed-sec-no" aria-hidden>{si + 1}</span>
            <input className="input ed-sec-title" value={s.title} onChange={(e) => update((x) => { x.sections[si].title = e.target.value; })} aria-label={`Название секции ${si + 1}`} />
            <div className="ed-sec-actions" role="group" aria-label={`Секция ${si + 1}`}>
              <button className="btn btn-sm btn-ghost btn-icon" disabled={si === 0} onClick={() => update((x) => { [x.sections[si - 1], x.sections[si]] = [x.sections[si], x.sections[si - 1]]; })} aria-label="Секцию выше"><Icon name="up" /></button>
              <button className="btn btn-sm btn-ghost btn-icon" disabled={si === m.sections.length - 1} onClick={() => update((x) => { [x.sections[si + 1], x.sections[si]] = [x.sections[si], x.sections[si + 1]]; })} aria-label="Секцию ниже"><Icon name="down" /></button>
              <button className="btn btn-sm btn-ghost btn-icon btn-danger" aria-label="Удалить секцию" onClick={async () => {
                if (!s.blocks.length || await confirmDialog('Удалить секцию?', `Секция «${s.title}» и все её блоки (${s.blocks.length}) будут удалены.`)) update((x) => { x.sections.splice(si, 1); });
              }}><Icon name="trash" size={14} /></button>
            </div>
            <input className="input ed-sec-ref" value={s.ref ?? ''} placeholder="Отрывок, например Филиппийцам 3:1–6" onChange={(e) => update((x) => { x.sections[si].ref = e.target.value || undefined; })} aria-label={`Отрывок секции ${si + 1}`} />
          </div>
          <div className="ed-sec-body">
            {s.blocks.map((b) => (
              <div key={b.id} id={`ed-${b.id}`}
                className={`ed-blk ${b.id === sel ? 'sel' : ''} ${dragging === b.id ? 'dragging' : ''} ${over === `blk:${b.id}` ? 'drop-before' : ''}`}
                onDragOver={(e) => { if (drag.current && drag.current !== b.id) { e.preventDefault(); e.stopPropagation(); setOver(`blk:${b.id}`); } }}
                onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (drag.current && drag.current !== b.id) move(drag.current, s.id, b.id); drag.current = null; setOver(null); setDragging(null); }}>
                <div className="ed-blk-head">
                  {/* Перетаскивание — только для мыши; с клавиатуры и на телефоне — «Выше/Ниже» и «Переместить в секцию» в меню блока. */}
                  <span className="ed-grip" draggable aria-hidden title="Перетащите, чтобы переместить"
                    onDragStart={(e) => { drag.current = b.id; setDragging(b.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.id); }}
                    onDragEnd={() => { drag.current = null; setDragging(null); setOver(null); }}><Icon name="grip" size={14} /></span>
                  <button className="ed-blk-toggle" aria-expanded={b.id === sel} aria-controls={`ed-body-${b.id}`} onClick={() => setSel(b.id === sel ? null : b.id)}>
                    <span className="blk-type">{BLOCK_LABELS[b.type]}</span>
                    <span className="ed-blk-title">{b.title || b.heading || b.text || <span className="muted">Без подписи</span>}{b.visibility !== 'leader' && <span className="muted">· {VISIBILITY_LABELS[b.visibility].toLowerCase()}</span>}</span>
                  </button>
                  <Menu label="Действия блока" trigger={(open) => <button className="btn btn-sm btn-ghost btn-icon" onClick={open} aria-label={`Действия блока «${b.title || b.heading || BLOCK_LABELS[b.type]}»`}><Icon name="more" /></button>}>
                    {(close) => (
                      <>
                        <button disabled={si === 0 && s.blocks[0]?.id === b.id} onClick={() => { close(); update((x) => { const l = findLoc(x, b.id)!; const [blk] = l.s.blocks.splice(l.i, 1); if (l.i > 0) l.s.blocks.splice(l.i - 1, 0, blk); else { const p = x.sections[x.sections.indexOf(l.s) - 1]; p.blocks.push(blk); } }); }}><Icon name="up" />Переместить выше</button>
                        <button disabled={si === m.sections.length - 1 && s.blocks.at(-1)?.id === b.id} onClick={() => { close(); update((x) => { const l = findLoc(x, b.id)!; const [blk] = l.s.blocks.splice(l.i, 1); if (l.i < l.s.blocks.length) l.s.blocks.splice(l.i + 1, 0, blk); else { const n = x.sections[x.sections.indexOf(l.s) + 1]; n.blocks.unshift(blk); } }); }}><Icon name="down" />Переместить ниже</button>
                        <button onClick={() => { close(); const copy = { ...structuredClone(b), id: uid() }; update((x) => { const l = findLoc(x, b.id)!; l.s.blocks.splice(l.i + 1, 0, copy); }); setSel(copy.id); }}><Icon name="copy" />Дублировать</button>
                        <span className="menu-label">Переместить в секцию</span>
                        {m.sections.filter((t) => t.id !== s.id).map((t) => <button key={t.id} onClick={() => { close(); move(b.id, t.id, null); }}><Icon name="right" />{t.title}</button>)}
                        <hr />
                        <button className="btn-danger" onClick={() => {
                          close();
                          const i = s.blocks.findIndex((y) => y.id === b.id);
                          update((x) => { const l = findLoc(x, b.id)!; l.s.blocks.splice(l.i, 1); });
                          onDeleted({ block: structuredClone(b), sid: s.id, index: i });
                          if (sel === b.id) setSel(null);
                        }}><Icon name="trash" />Удалить блок</button>
                      </>
                    )}
                  </Menu>
                </div>
                {b.id === sel && <div id={`ed-body-${b.id}`}><BlockForm key={b.id} b={b} onChange={(fn) => update((x) => { const l = findLoc(x, b.id)!; fn(l.s.blocks[l.i]); })} /></div>}
              </div>
            ))}
            <div className="ed-add"><AddBlock onAdd={(t) => addBlock(s.id, t)} /></div>
          </div>
        </section>
      ))}
      <button className="btn" onClick={() => update((x) => { x.sections.push({ id: uid(), title: `Секция ${x.sections.length + 1}`, blocks: [] } as Section); })}><Icon name="plus" />Добавить секцию</button>
    </>
  );
}

function AddBlock({ onAdd }: { onAdd: (t: BlockType) => void }) {
  return (
    <Menu align="left" label="Тип нового блока" trigger={(open) => <button className="btn btn-sm btn-ghost" onClick={open}><Icon name="plus" size={13} />Добавить блок</button>}>
      {(close) => <div className="ed-types">{BLOCK_TYPES.map((t) => <button key={t} onClick={() => { close(); onAdd(t); }}>{BLOCK_LABELS[t]}</button>)}</div>}
    </Menu>
  );
}

/* ---------- Поля ---------- */

function LinesField({ label, value, onChange, hint, rows = 4 }: { label: string; value: string[]; onChange: (v: string[]) => void; hint?: string; rows?: number }) {
  const [raw, setRaw] = useState(value.join('\n'));
  return (
    <label className="field full"><span>{label}</span>
      <textarea className="textarea" rows={rows} value={raw} onChange={(e) => { setRaw(e.target.value); onChange(lines(e.target.value)); }} />
      {hint && <small className="ed-hint">{hint}</small>}
    </label>
  );
}

/** JSON-поле: изменение применяется, только если JSON разобран и прошёл проверку check; иначе — ошибки по полям. */
function JsonField({ label, value, onChange, check }: { label: string; value: unknown; onChange: (v: any) => void; check?: (v: any) => string[] }) {
  const [raw, setRaw] = useState(JSON.stringify(value, null, 2));
  const [errs, setErrs] = useState<string[]>([]);
  const id = useId();
  return (
    <label className="field full"><span>{label}</span>
      <textarea className="textarea mono" rows={8} style={{ fontSize: 12.5 }} value={raw} aria-invalid={errs.length > 0 || undefined} aria-describedby={errs.length ? id : undefined} onChange={(e) => {
        setRaw(e.target.value);
        let v: unknown;
        try { v = JSON.parse(e.target.value); } catch { setErrs(['Некорректный JSON']); return; }
        const issues = check?.(v) ?? [];
        setErrs(issues);
        if (!issues.length) onChange(v);
      }} />
      {errs.length > 0 && <small className="ed-err" id={id} role="alert">Изменения не применены: {errs.join('; ')}</small>}
    </label>
  );
}

const Text = ({ label, value, onChange, area, full, placeholder }: { label: string; value?: string; onChange: (v: string) => void; area?: boolean; full?: boolean; placeholder?: string }) => (
  <label className={`field ${full || area ? 'full' : ''}`}><span>{label}</span>
    {area ? <textarea className="textarea" rows={4} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      : <input className="input" value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
  </label>
);

const PUBLIC_TEXT: BlockType[] = ['heading', 'text', 'quote', 'statement', 'big-idea', 'slide', 'diagram', 'interactive', 'practice', 'activity', 'reflection', 'prayer', 'conclusion', 'image', 'video', 'audio', 'transition', 'scripture-questions', 'discussion-questions'];
const ITEM_TYPES: BlockType[] = ['scripture-questions', 'discussion-questions', 'big-idea', 'conclusion', 'slide', 'text', 'prayer'];

function BlockForm({ b, onChange }: { b: Block; onChange: (fn: (b: Block) => void) => void }) {
  const set = <K extends keyof Block>(k: K, v: Block[K]) => onChange((x) => { x[k] = v; });
  return (
    <div className="ed-blk-body">
      <div className="ed-grid">
        <Text label="Подпись в конспекте" value={b.title} onChange={(v) => set('title', v)} />
        <label className="field"><span>Видимость</span>
          <select className="select" value={b.visibility} onChange={(e) => set('visibility', e.target.value as Block['visibility'])}>
            {VISIBILITY.map((v) => <option key={v} value={v}>{VISIBILITY_LABELS[v]}</option>)}
          </select>
        </label>
        <label className="field"><span>Тип блока</span>
          <select className="select" value={b.type} onChange={(e) => set('type', e.target.value as BlockType)}>
            {BLOCK_TYPES.map((t) => <option key={t} value={t}>{BLOCK_LABELS[t]}</option>)}
          </select>
        </label>
        <div />
        <Text label="Текст конспекта (только для ведущего, на экран не выводится)" value={b.body} onChange={(v) => set('body', v)} area />
      </div>

      {b.type === 'scripture' && (
        <div className="ed-grid">
          <span className="ed-subhead full">Писание</span>
          <Text label="Ссылка" value={b.ref} onChange={(v) => set('ref', v || undefined)} placeholder="Филиппийцам 3:7–9" />
          <div />
          <LinesField label="Стихи — по одному на строке: «номер текст»" rows={8} value={(b.verses ?? []).map((v) => `${v.n} ${v.text}`)}
            onChange={(ls) => set('verses', ls.map((l) => { const m = l.match(/^(\d+[а-я]?)\s+(.*)$/); return m ? { n: m[1], text: m[2] } : { n: '', text: l }; }))}
            hint="Не придумывайте и не перефразируйте текст Писания — вставляйте из выбранного перевода." />
        </div>
      )}

      {PUBLIC_TEXT.includes(b.type) && onScreenish(b) && (
        <div className="ed-grid">
          <span className="ed-subhead full">На экране и у участников</span>
          <Text label={b.type === 'quote' ? 'Заголовок (необязательно)' : 'Заголовок на экране'} value={b.heading} onChange={(v) => set('heading', v || undefined)} />
          {b.type === 'quote' ? <Text label="Автор / источник" value={b.ref} onChange={(v) => set('ref', v || undefined)} /> : <div />}
          <Text label={b.type === 'big-idea' || b.type === 'conclusion' ? 'Кульминация (раскрывается последней)' : 'Короткий текст на экране'} value={b.text} onChange={(v) => set('text', v || undefined)} area />
          {ITEM_TYPES.includes(b.type) && <LinesField label={b.type.endsWith('questions') ? 'Вопросы — по одному на строке' : 'Пункты для пошагового раскрытия — по одному на строке'} value={b.items ?? []} onChange={(v) => set('items', v.length ? v : undefined)} />}
        </div>
      )}

      {(b.type === 'image' || b.type === 'video' || b.type === 'audio' || b.type === 'heading') && <MediaForm b={b} set={set} />}

      {b.type === 'diagram' && !b.visual && (
        <div className="ed-grid">
          <span className="ed-subhead full">Сравнение двух понятий (или выберите визуальный компонент ниже)</span>
          {(['left', 'right'] as const).map((side) => (
            <div key={side} className="stack">
              <Text label={side === 'left' ? 'Левая колонка' : 'Правая колонка'} value={b.compare?.[side].title} onChange={(v) => onChange((x) => { x.compare ??= { left: { title: '' }, right: { title: '' } }; x.compare[side].title = v; })} />
              <LinesField label="Пункты" value={b.compare?.[side].items ?? []} onChange={(v) => onChange((x) => { x.compare ??= { left: { title: '' }, right: { title: '' } }; x.compare[side].items = v; })} />
            </div>
          ))}
        </div>
      )}

      <VisualForm b={b} onChange={onChange} />
      <ActivityForm b={b} onChange={onChange} />
      <SourcesForm b={b} onChange={onChange} />
    </div>
  );
}

const onScreenish = (b: Block) => b.visibility !== 'leader' || ['heading', 'statement', 'big-idea'].includes(b.type);

type Media = NonNullable<Block['media']>;

/** Загрузка файла на свой сервер; вернёт адрес или null (ошибка показана уведомлением). */
async function uploadFile(f: File): Promise<string | null> {
  try { const r = await api<{ url: string }>(`/uploads?name=${encodeURIComponent(f.name)}`, { raw: f }); toast('Файл загружен'); return r.url; }
  catch (err) { toastError(err); return null; }
}

function MediaForm({ b, set }: { b: Block; set: <K extends keyof Block>(k: K, v: Block[K]) => void }) {
  const kind = b.type === 'heading' ? 'image' : b.type as 'image' | 'video' | 'audio';
  const media: Media = b.media ?? { kind, url: '' };
  // Все поля, в т. ч. пришедшие из импорта, сохраняются: меняется только то, что правят здесь.
  const put = (patch: Partial<Media>) => set('media', { ...media, kind, ...patch });
  const file = useRef<HTMLInputElement>(null);
  const vtt = useRef<HTMLInputElement>(null);
  const [x, y] = (media.focus ?? '50% 50%').split(' ').map((v) => parseInt(v, 10));
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [media.url]);
  return (
    <div className="ed-grid">
      <span className="ed-subhead full">{b.type === 'heading' ? 'Фотография к заголовку (необязательно, визуал «карта главы»)' : 'Медиафайл'}</span>
      <Text label="Адрес файла" value={media.url} onChange={(v) => put({ url: v, width: undefined, height: undefined })} placeholder="/uploads/… или https://…" full />
      <div className="row full wrap">
        <button className="btn btn-sm" onClick={() => file.current?.click()}><Icon name="upload" size={13} />Загрузить на сервер</button>
        <span className="ed-hint">Файл хранится на вашем сервере — работает и без интернета в локальной сети. SVG не принимается — сохраните схему как PNG или WebP.</span>
        <input ref={file} type="file" hidden accept={kind === 'image' ? 'image/png,image/jpeg,image/webp,image/gif' : `${kind}/*`} onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          const url = f && await uploadFile(f);
          if (url) put({ url, width: undefined, height: undefined });
        }} />
      </div>
      {kind === 'image' && media.url && (
        // Размер считывается из самого файла: телефон резервирует место заранее, без прыжков вёрстки.
        <div className="ed-media-probe full">
          {broken ? <span className="ed-err" role="alert">Изображение по этому адресу не загружается.</span> : (
            <img src={media.url} alt="" onError={() => setBroken(true)} onLoad={(e) => {
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
              if (w && h && (w !== media.width || h !== media.height)) put({ width: w, height: h });
            }} style={{ objectPosition: media.focus }} />
          )}
          <span className="ed-hint">{media.width && media.height ? `${media.width}×${media.height} px` : 'Размер определится после загрузки'}</span>
        </div>
      )}
      <Text label="Описание (для доступности)" value={media.alt} onChange={(v) => put({ alt: v || undefined })} placeholder="Что изображено — для тех, кто не видит" />
      <Text label="Подпись на экране" value={media.caption} onChange={(v) => put({ caption: v || undefined })} />
      {kind === 'image' && <>
        <label className="field"><span>Как показывать на телефоне</span>
          <select className="select" value={media.role ?? (b.type === 'heading' ? 'photo' : 'graphic')} onChange={(e) => put({ role: e.target.value as Media['role'] })}>
            <option value="photo">Фотография — аккуратный кадр вокруг точки фокуса</option>
            <option value="graphic">Схема или картинка с текстом — целиком, с увеличением</option>
          </select>
        </label>
        {(media.role ?? (b.type === 'heading' ? 'photo' : 'graphic')) === 'photo' ? (
          <fieldset className="field ed-focus"><legend>Точка фокуса кадра</legend>
            <label>По горизонтали, %<input className="input" type="number" min={0} max={100} step={5} value={Number.isFinite(x) ? x : 50} onChange={(e) => put({ focus: `${Math.max(0, Math.min(100, Number(e.target.value) || 0))}% ${Number.isFinite(y) ? y : 50}%` })} /></label>
            <label>По вертикали, %<input className="input" type="number" min={0} max={100} step={5} value={Number.isFinite(y) ? y : 50} onChange={(e) => put({ focus: `${Number.isFinite(x) ? x : 50}% ${Math.max(0, Math.min(100, Number(e.target.value) || 0))}%` })} /></label>
          </fieldset>
        ) : <div />}
      </>}
      {kind !== 'image' && <>
        <Text label="Субтитры WebVTT: адрес файла .vtt" value={media.track} onChange={(v) => put({ track: v || undefined })} placeholder="/uploads/….vtt" />
        <div className="row" style={{ alignSelf: 'end' }}>
          <button className="btn btn-sm" onClick={() => vtt.current?.click()}><Icon name="upload" size={13} />Загрузить субтитры .vtt</button>
          <input ref={vtt} type="file" hidden accept=".vtt,text/vtt" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            const url = f && await uploadFile(f);
            if (url) put({ track: url });
          }} />
        </div>
        <Text label="Текстовая расшифровка (видна участникам под плеером)" value={media.transcript} onChange={(v) => put({ transcript: v || undefined })} area />
        <p className="ed-hint full">На экране: шаг «Раскрыть» запускает воспроизведение, шаг назад — пауза. Субтитры показываются, если браузер поддерживает их для этого вида файла; расшифровка доступна всегда.</p>
      </>}
    </div>
  );
}

function VisualForm({ b, onChange }: { b: Block; onChange: (fn: (b: Block) => void) => void }) {
  if (!b.visual && !['diagram', 'interactive', 'slide', 'heading'].includes(b.type)) return null;
  const def = b.visual ? VISUALS[b.visual.key] : null;
  return (
    <div className="ed-grid">
      <span className="ed-subhead full">Визуальный компонент</span>
      <label className="field full"><span>Компонент из реестра (src/visuals)</span>
        <select className="select" value={b.visual?.key ?? ''} onChange={(e) => onChange((x) => { x.visual = e.target.value ? { key: e.target.value, props: structuredClone(VISUALS[e.target.value].example) } : undefined; })}>
          <option value="">Нет</option>
          {Object.entries(VISUALS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </label>
      {def && <p className="ed-hint full">{def.description}</p>}
      {b.visual && !def && <p className="ed-hint full ed-err" role="alert">Компонент «{b.visual.key}» не зарегистрирован — выберите другой или «Нет».</p>}
      {b.visual && <JsonField key={b.visual.key} label="Параметры (JSON)" value={b.visual.props}
        check={(v) => (v && typeof v === 'object' && !Array.isArray(v) ? visualIssues({ key: b.visual!.key, props: v }) : ['параметры должны быть объектом { … }'])}
        onChange={(v) => onChange((x) => { x.visual!.props = v; })} />}
      {b.visual && def && visualIssues(b.visual).length > 0 && <p className="ed-hint full ed-err" role="alert">Сохранённые параметры повреждены: {visualIssues(b.visual).join('; ')}. Встречу нельзя будет начать, пока они не исправлены.</p>}
    </div>
  );
}

function ActivityForm({ b, onChange }: { b: Block; onChange: (fn: (b: Block) => void) => void }) {
  const a = b.activity;
  if (!a) {
    return <div><button className="btn btn-sm btn-ghost" onClick={() => onChange((x) => { x.activity = { kind: 'poll', prompt: x.heading ?? '', options: ['Да', 'Нет'], multi: false, resultsOnPhones: true }; if (x.visibility === 'leader') x.visibility = 'both'; })}><Icon name="plus" size={13} />Добавить интерактивную активность</button></div>;
  }
  const setA = (patch: Partial<Activity> | ((a: any) => void)) => onChange((x) => { if (typeof patch === 'function') patch(x.activity); else Object.assign(x.activity!, patch); });
  const changeKind = (kind: Activity['kind']) => onChange((x) => {
    const base = { kind, prompt: x.activity?.prompt ?? '', extra: x.activity?.extra, extraLabel: x.activity?.extraLabel, rounds: x.activity?.rounds, resultsOnPhones: true };
    const defaults: Record<string, object> = {
      poll: { options: ['Вариант 1', 'Вариант 2'] }, scale: {}, sort: { categories: ['Первая', 'Вторая'], cards: [{ id: uid(), text: 'Карточка' }] },
      rank: { items: ['Первое', 'Второе'] }, dilemma: { options: [{ text: 'Решение 1' }, { text: 'Решение 2' }] },
      branch: { start: 'start', nodes: [{ id: 'start', text: 'Начало истории', choices: [{ label: 'Выбор 1', next: 'a' }, { label: 'Выбор 2', next: 'b' }] }, { id: 'a', text: 'Продолжение 1', choices: [] }, { id: 'b', text: 'Продолжение 2', choices: [] }] },
      board: { columns: ['Мысли'] },
    };
    x.activity = ActivitySchema.parse({ ...base, ...(defaults[kind] ?? {}) });
  });
  return (
    <div className="ed-grid">
      <span className="ed-subhead full">Интерактивная активность</span>
      <label className="field"><span>Вид</span>
        <select className="select" value={a.kind} onChange={(e) => changeKind(e.target.value as Activity['kind'])}>
          {ACTIVITY_KINDS.map((k) => <option key={k} value={k}>{ACTIVITY_LABELS[k]}</option>)}
        </select>
      </label>
      <label className="check" style={{ alignSelf: 'end', height: 36 }}><input type="checkbox" checked={a.resultsOnPhones} onChange={(e) => setA({ resultsOnPhones: e.target.checked })} />Показывать результаты на телефонах</label>
      <Text label="Вопрос / задание" value={a.prompt} onChange={(v) => setA({ prompt: v })} full />
      {a.kind === 'poll' && <><LinesField label="Варианты — по одному на строке" value={a.options} onChange={(v) => setA({ options: v })} /><label className="check"><input type="checkbox" checked={a.multi} onChange={(e) => setA({ multi: e.target.checked })} />Несколько вариантов</label></>}
      {a.kind === 'scale' && <>
        <ScaleRange min={a.min} max={a.max} onChange={(min, max) => setA({ min, max })} />
        <Text label="Подпись минимума" value={a.minLabel} onChange={(v) => setA({ minLabel: v })} />
        <Text label="Подпись максимума" value={a.maxLabel} onChange={(v) => setA({ maxLabel: v })} />
      </>}
      {a.kind === 'text' && <Text label="Максимальная длина ответа" value={String(a.maxLength)} onChange={(v) => setA({ maxLength: Math.min(500, parseInt(v) || 280) })} />}
      {a.kind === 'wordcloud' && <Text label="Слов от одного участника (1–5)" value={String(a.maxWords)} onChange={(v) => setA({ maxWords: Math.max(1, Math.min(5, parseInt(v) || 3)) })} />}
      {a.kind === 'sort' && <>
        <LinesField label="Категории — по одной на строке" value={a.categories} onChange={(v) => setA({ categories: v })} />
        <LinesField label="Карточки: «текст | подробность, раскрываемая позже»" rows={8} value={a.cards.map((c) => (c.detail ? `${c.text} | ${c.detail}` : c.text))}
          onChange={(v) => setA((x: any) => { x.cards = v.map((l, i) => { const [text, detail] = l.split('|').map((s) => s.trim()); return { id: x.cards[i]?.id ?? uid(), text, ...(detail ? { detail } : {}) }; }); })} />
      </>}
      {a.kind === 'rank' && <LinesField label="Пункты — по одному на строке" value={a.items} onChange={(v) => setA({ items: v })} />}
      {a.kind === 'dilemma' && <>
        <Text label="Ситуация" value={a.situation} onChange={(v) => setA({ situation: v })} area />
        <LinesField label="Решения: «вариант | последствие (раскрывается позже)»" value={a.options.map((o) => (o.consequence ? `${o.text} | ${o.consequence}` : o.text))}
          onChange={(v) => setA({ options: v.map((l) => { const [text, consequence] = l.split('|').map((s) => s.trim()); return { text, ...(consequence ? { consequence } : {}) }; }) })} />
      </>}
      {a.kind === 'branch' && <JsonField label="Узлы сценария (JSON): id, text, choices[{label, next}]" value={a.nodes} onChange={(v) => Array.isArray(v) && setA({ nodes: v, start: v[0]?.id ?? a.start })} />}
      {a.kind === 'board' && <><LinesField label="Колонки доски" value={a.columns} onChange={(v) => setA({ columns: v })} /><Text label="Заметок от участника" value={String(a.perPerson)} onChange={(v) => setA({ perPerson: Math.max(1, Math.min(10, parseInt(v) || 3)) })} /></>}
      {a.kind !== 'reflection' && a.kind !== 'discussion' && <>
        <Text label="Доп. информация (раскрывается кнопкой)" value={a.extra} onChange={(v) => setA({ extra: v || undefined })} area />
        <Text label="Подпись кнопки раскрытия" value={a.extraLabel} onChange={(v) => setA({ extraLabel: v || undefined })} placeholder="Например: Проверить ответ" />
        <LinesField label="Раунды (для «до / после») — по одному на строке" value={a.rounds ?? []} onChange={(v) => setA({ rounds: v.length ? v : undefined })} rows={2} hint="Два раунда и больше — участники могут пересмотреть ответ, экран покажет сравнение." />
      </>}
      <div className="full"><button className="btn btn-sm btn-ghost btn-danger" onClick={() => onChange((x) => { x.activity = undefined; })}><Icon name="trash" size={13} />Убрать активность</button></div>
    </div>
  );
}

/**
 * Границы шкалы. Ноль и отрицательные числа — допустимые значения (без подмены «|| 5»).
 * Пара применяется, только когда она осмысленна; иначе — пояснение у поля, сохранённое значение не меняется.
 */
function ScaleRange({ min, max, onChange }: { min: number; max: number; onChange: (min: number, max: number) => void }) {
  const [raw, setRaw] = useState({ min: String(min), max: String(max) });
  const id = useId();
  const parse = (v: string) => (/^-?\d+$/.test(v.trim()) ? Number(v) : NaN);
  const lo = parse(raw.min), hi = parse(raw.max);
  const err = Number.isNaN(lo) || Number.isNaN(hi) ? 'Введите целые числа' : scaleIssue({ min: lo, max: hi });
  const set = (k: 'min' | 'max', v: string) => {
    const next = { ...raw, [k]: v };
    setRaw(next);
    const a = parse(next.min), b = parse(next.max);
    if (!Number.isNaN(a) && !Number.isNaN(b) && !scaleIssue({ min: a, max: b })) onChange(a, b);
  };
  return (
    <>
      <label className="field"><span>Минимум</span><input className="input" type="number" inputMode="numeric" step={1} value={raw.min} aria-invalid={!!err || undefined} aria-describedby={err ? id : undefined} onChange={(e) => set('min', e.target.value)} /></label>
      <label className="field"><span>Максимум</span><input className="input" type="number" inputMode="numeric" step={1} value={raw.max} aria-invalid={!!err || undefined} aria-describedby={err ? id : undefined} onChange={(e) => set('max', e.target.value)} /></label>
      {err && <small className="ed-err full" id={id} role="alert">Шкала не изменена: {err}.</small>}
    </>
  );
}

function SourcesForm({ b, onChange }: { b: Block; onChange: (fn: (b: Block) => void) => void }) {
  const list = b.sources ?? [];
  if (!list.length && !['big-idea', 'quote', 'text', 'leader', 'diagram'].includes(b.type)) return null;
  return (
    <div className="ed-grid">
      <span className="ed-subhead full">Дополнительные материалы (богословы, источники)</span>
      {list.map((s, i) => (
        <div key={i} className="ed-list-row full" style={{ flexWrap: 'wrap' }}>
          <input className="input" style={{ maxWidth: 160 }} placeholder="Автор" value={s.author ?? ''} onChange={(e) => onChange((x) => { x.sources![i].author = e.target.value; })} />
          <input className="input" placeholder="Название" value={s.title} onChange={(e) => onChange((x) => { x.sources![i].title = e.target.value; })} />
          <input className="input" placeholder="Ссылка" value={s.url ?? ''} onChange={(e) => onChange((x) => { x.sources![i].url = e.target.value || undefined; })} />
          <label className="check"><input type="checkbox" checked={s.verified} onChange={(e) => onChange((x) => { x.sources![i].verified = e.target.checked; })} />Проверено</label>
          <button className="btn btn-sm btn-ghost btn-icon" aria-label="Удалить источник" onClick={() => onChange((x) => { x.sources!.splice(i, 1); })}><Icon name="x" /></button>
        </div>
      ))}
      <div className="full"><button className="btn btn-sm btn-ghost" onClick={() => onChange((x) => { x.sources = [...(x.sources ?? []), { title: '', verified: false }]; })}><Icon name="plus" size={13} />Добавить источник</button>
        <span className="ed-hint"> Непроверенные источники помечаются у ведущего как «требует проверки».</span></div>
    </div>
  );
}

/* ---------- Предпросмотр блока ---------- */

function BlockPreview({ m, b }: { m: Meeting; b: Block | null }) {
  const [step, setStep] = useState(0);
  const [item, setItem] = useState(0);
  useEffect(() => { setStep(0); setItem(0); }, [b?.id]);
  const total = stepCount(b ?? undefined);
  const view = useMemo(() => b ? previewView(m, { kind: 'block', blockId: b.id, step: Math.min(step, total), item: b.items?.length && b.type.endsWith('questions') ? Math.min(item, b.items.length - 1) : null }) : previewView(m, { kind: 'cover' }), [m, b, step, item, total]);
  return (
    <div className="pv">
      <div className="pv-head"><span>Предпросмотр экрана</span>{b && <span className="tag">{BLOCK_LABELS[b.type]}</span>}</div>
      <div className="pv-frame" style={{ cursor: 'default' }}><Stage view={view} /></div>
      {b && !onScreen(b.visibility) && <p className="ed-hint">{b.visibility === 'leader' ? 'Блок виден только ведущему — экран останется нейтральным.' : 'Блок виден только участникам на телефонах.'}</p>}
      {b && total > 0 && (
        <div className="pv-step">
          <button className="btn btn-sm btn-icon" disabled={step <= 0} onClick={() => setStep(step - 1)} aria-label="Назад"><Icon name="left" /></button>
          <span>Шаг {step} из {total}</span>
          <button className="btn btn-sm btn-icon" disabled={step >= total} onClick={() => setStep(step + 1)} aria-label="Вперёд"><Icon name="right" /></button>
        </div>
      )}
      {b?.items?.length && b.type.endsWith('questions') ? (
        <div className="pv-step">
          <button className="btn btn-sm btn-icon" disabled={item <= 0} onClick={() => setItem(item - 1)} aria-label="Предыдущий"><Icon name="left" /></button>
          <span>Вопрос {item + 1} из {b.items.length}</span>
          <button className="btn btn-sm btn-icon" disabled={item >= b.items.length - 1} onClick={() => setItem(item + 1)} aria-label="Следующий"><Icon name="right" /></button>
        </div>
      ) : null}
      {!b && <p className="ed-hint">Выберите блок, чтобы увидеть, как он выглядит на экране.</p>}
    </div>
  );
}

/* ---------- Сведения и оформление ---------- */

function MetaForm({ m, update }: { m: Meeting; update: (fn: (x: Meeting) => Meeting | void) => void }) {
  const set = <K extends keyof Meeting>(k: K, v: Meeting[K]) => update((x) => { x[k] = v; });
  const pal = (mode: 'dark' | 'light', k: keyof Palette, v: string) => update((x) => { (x.theme[mode] ??= { ...x.theme.dark })[k] = v; });
  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="ed-grid">
        <Text label="Название" value={m.title} onChange={(v) => set('title', v)} full />
        <Text label="Подзаголовок" value={m.subtitle} onChange={(v) => set('subtitle', v)} full />
        <Text label="Основной библейский отрывок" value={m.ref} onChange={(v) => set('ref', v)} />
        <MainPassageField m={m} update={update} />
        <Text label="Продолжительность, мин" value={String(m.durationMin)} onChange={(v) => set('durationMin', parseInt(v) || 0)} />
        <Text label="Краткое описание" value={m.summary} onChange={(v) => set('summary', v)} area />
        <Text label="Основная мысль встречи" value={m.bigIdea} onChange={(v) => set('bigIdea', v)} area />
        <Text label="Серия" value={m.series} onChange={(v) => set('series', v)} />
        <Text label="Книги Библии (через запятую)" value={m.books.join(', ')} onChange={(v) => set('books', v.split(',').map((s) => s.trim()).filter(Boolean))} />
        <Text label="Темы (через запятую)" value={m.topics.join(', ')} onChange={(v) => set('topics', v.split(',').map((s) => s.trim()).filter(Boolean))} full />
        <Text label="Обложка в библиотеке: адрес изображения" value={m.cover?.url ?? ''} placeholder="/media/… или /uploads/…" onChange={(v) => update((x) => { x.cover = v.trim() ? { url: v.trim(), alt: x.cover?.alt ?? '' } : undefined; })} />
        <Text label="Описание обложки (для доступности)" value={m.cover?.alt ?? ''} onChange={(v) => update((x) => { if (x.cover) x.cover.alt = v; })} />
        <LinesField label="Ключевые мысли по отрывкам: «отрывок | мысль»" value={m.outline.map((o) => `${o.ref} | ${o.idea}`)} rows={5}
          onChange={(v) => set('outline', v.map((l) => { const [ref, idea] = l.split('|').map((s) => s.trim()); return { ref, idea: idea ?? '' }; }))}
          hint="Используется в заголовках секций (шкала главы)." />
      </div>
      <div className="ed-grid">
        <span className="ed-subhead full">Оформление презентации</span>
        <label className="field"><span>Шрифт заголовков</span>
          <select className="select" value={m.theme.display} onChange={(e) => update((x) => { x.theme.display = e.target.value as Meeting['theme']['display']; })}>
            <option value="literata">Literata — книжный, редакционный</option><option value="onest">Onest — современный гротеск</option><option value="mono">JetBrains Mono — технический</option>
          </select>
        </label>
        <label className="field"><span>Мотив фона</span>
          <select className="select" value={m.theme.motif} onChange={(e) => update((x) => { x.theme.motif = e.target.value as Meeting['theme']['motif']; })}>
            <option value="none">Без мотива</option><option value="rule">Линейка (шкала внизу)</option><option value="grid">Сетка</option>
          </select>
        </label>
        {(['dark', 'light'] as const).map((mode) => (
          <div key={mode} className="stack full">
            <span className="ed-hint">{mode === 'dark' ? 'Тёмная палитра (по умолчанию)' : 'Светлая палитра (для светлого зала)'}</span>
            <div className="row wrap">
              {(['bg', 'fg', 'muted', 'line', 'accent', 'accent2', 'surface'] as const).map((k) => (
                <label key={k} className="check" title={k}>
                  <input type="color" value={(m.theme[mode] ?? m.theme.dark)[k]} onChange={(e) => pal(mode, k, e.target.value)} style={{ width: 32, height: 24, padding: 0, border: 0, background: 'none' }} />
                  <span className="small">{({ bg: 'Фон', fg: 'Текст', muted: 'Второстепенный', line: 'Линии', accent: 'Акцент', accent2: 'Акцент 2', surface: 'Поверхность' })[k]}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
        <div className="full" style={{ aspectRatio: '16/9', borderRadius: 8, overflow: 'hidden', border: '1px solid var(--line-2)', maxWidth: 480 }}><Stage view={previewView(m, { kind: 'cover' })} /></div>
      </div>
    </div>
  );
}

/**
 * Какой блок Писания участники открывают кнопкой «Библейский текст». Только блоки, видимые участникам, с текстом стихов.
 * «Автоматически» — блок, ссылка которого совпадает с основным отрывком встречи.
 */
function MainPassageField({ m, update }: { m: Meeting; update: (fn: (x: Meeting) => Meeting | void) => void }) {
  const all = m.sections.flatMap((s) => s.blocks).filter((b) => b.type === 'scripture');
  const effective = mainPassageBlock(m);
  const invalid = m.mainPassage && !effective;
  return (
    <label className="field full"><span>Текст для кнопки «Библейский текст» у участников</span>
      <select className="select" value={m.mainPassage ?? ''} aria-describedby="main-passage-help" aria-invalid={invalid || undefined}
        onChange={(e) => update((x) => { x.mainPassage = e.target.value || undefined; })}>
        <option value="">Автоматически — блок со ссылкой «{m.ref || '—'}»</option>
        {all.map((b) => <option key={b.id} value={b.id} disabled={!readablePassage(b)}>{b.ref || b.title || 'Писание без ссылки'} · {b.verses?.length ?? 0} ст.{readablePassage(b) ? '' : ' — недоступен участникам'}</option>)}
      </select>
      <small className="ed-hint" id="main-passage-help" style={invalid ? { color: '#ff8b7a' } : undefined}>
        {effective ? `Участники увидят: ${effective.ref || 'отрывок'} (${effective.verses!.length} ст.).`
          : invalid ? 'Выбранный блок скрыт от участников или без текста — участники увидят «текст не добавлен».'
          : 'Подходящий блок не найден — участники увидят «текст не добавлен». Добавьте блок «Библейский отрывок», видимый участникам.'}
      </small>
    </label>
  );
}
