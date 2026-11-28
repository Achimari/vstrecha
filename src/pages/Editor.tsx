// Блочный редактор: Встреча → Секции → Блоки. Автосохранение, drag-and-drop, предпросмотр экрана.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, download } from '../lib/api.ts';
import { Link } from '../lib/router.tsx';
import {
  Meeting, BLOCK_TYPES, BLOCK_LABELS, VISIBILITY, VISIBILITY_LABELS, ACTIVITY_KINDS, ACTIVITY_LABELS, Activity as ActivitySchema,
  newBlock, uid, onScreen, type Activity, type Block, type Section, type BlockType, type Palette,
} from '../../shared/schema.ts';
import { exportMarkdown, importText } from '../../shared/markdown.ts';
import { stepCount } from '../../shared/session.ts';
import { Stage, previewView } from '../stage/Stage.tsx';
import { VISUALS } from '../visuals/index.ts';
import { Topbar } from '../ui/Topbar.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, confirmDialog, toast, toastError } from '../ui/kit.tsx';
import { startMeeting } from './Library.tsx';

type Save = 'saved' | 'dirty' | 'saving' | 'error';
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export function Editor({ id }: { id: string }) {
  const [m, setM] = useState<Meeting | null>(null);
  const [save, setSave] = useState<Save>('saved');
  const [saveErr, setSaveErr] = useState('');
  const [tab, setTab] = useState<'structure' | 'meta' | 'source'>('structure');
  const [sel, setSel] = useState<string | null>(null);
  const base = useRef<string>('');

  useEffect(() => { api<Meeting>(`/meetings/${id}`).then((x) => { base.current = x.updatedAt; setM(x); setSel(x.sections[0]?.blocks[0]?.id ?? null); }).catch(toastError); }, [id]);

  // Автосохранение: через 800 мс после последнего изменения.
  useEffect(() => {
    if (!m || save !== 'dirty') return;
    const t = setTimeout(async () => {
      const check = Meeting.safeParse(m);
      if (!check.success) { setSave('error'); setSaveErr(check.error.issues[0]?.message ?? 'Ошибка данных'); return; }
      setSave('saving');
      try {
        const r = await api<Meeting>(`/meetings/${id}`, { method: 'PUT', body: { ...m, baseUpdatedAt: base.current } });
        base.current = r.updatedAt;
        setSave((s) => (s === 'saving' ? 'saved' : s));
        setSaveErr('');
      } catch (e) { setSave('error'); setSaveErr((e as Error).message); }
    }, 800);
    return () => clearTimeout(t);
  }, [m, save, id]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (save === 'dirty' || save === 'saving') e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [save]);

  if (!m) return null;
  const update = (fn: (x: Meeting) => Meeting | void) => {
    setM((prev) => { const next = structuredClone(prev!); return fn(next) ?? next; });
    setSave('dirty');
  };
  const block = m.sections.flatMap((s) => s.blocks).find((b) => b.id === sel) ?? null;

  return (
    <>
      <Topbar title={m.title}>
        <span className={`ed-save ${save}`} title={saveErr}>{save === 'saved' ? 'Сохранено' : save === 'saving' ? 'Сохраняем…' : save === 'dirty' ? 'Есть изменения' : `Не сохранено: ${saveErr}`}</span>
        <div className="seg" role="group" aria-label="Статус подготовки">
          <button aria-pressed={m.status === 'draft'} onClick={() => update((x) => { x.status = 'draft'; })}>Черновик</button>
          <button aria-pressed={m.status === 'ready'} onClick={() => update((x) => { x.status = 'ready'; })}>Готова</button>
        </div>
        <Menu trigger={(open) => <button className="btn btn-ghost" onClick={open}><Icon name="download" size={14} />Импорт / экспорт</button>}>
          {(close) => (
            <>
              <button onClick={() => { close(); download(`${m.id}.md`, exportMarkdown(m), 'text/markdown'); }}><Icon name="download" />Экспорт Markdown</button>
              <button onClick={() => { close(); download(`${m.id}.json`, JSON.stringify(m, null, 2), 'application/json'); }}><Icon name="download" />Экспорт JSON</button>
              <hr />
              <ImportButton onImport={(x) => { close(); update(() => ({ ...x, id: m.id, createdAt: m.createdAt })); toast('Содержимое заменено импортом'); }} />
            </>
          )}
        </Menu>
        <Link to={`/preview/${id}`} className="btn btn-ghost"><Icon name="eye" size={14} />Предпросмотр</Link>
        <button className="btn btn-primary" onClick={() => startMeeting(id)}><Icon name="play" size={12} />Начать</button>
      </Topbar>
      <div className="ed">
        <nav className="ed-nav" aria-label="Структура">
          {m.sections.map((s, si) => (
            <div key={s.id} className="toc-sec">
              <div className="toc-sec-title"><span className="mono">{si + 1}</span>{s.title}</div>
              {s.blocks.map((b) => (
                <button key={b.id} className={`toc-item ${b.id === sel ? 'cur' : ''}`} onClick={() => { setTab('structure'); setSel(b.id); document.getElementById(`ed-${b.id}`)?.scrollIntoView({ block: 'nearest' }); }}>
                  <span className="toc-mark" /><span className="toc-label">{b.title || b.heading || BLOCK_LABELS[b.type]}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <main className="ed-main">
          <div className="ed-tabs">
            <button aria-pressed={tab === 'structure'} onClick={() => setTab('structure')}>Секции и блоки</button>
            <button aria-pressed={tab === 'meta'} onClick={() => setTab('meta')}>Сведения и оформление</button>
            <button aria-pressed={tab === 'source'} onClick={() => setTab('source')}>Исходник</button>
          </div>
          {tab === 'meta' && <MetaForm m={m} update={update} />}
          {tab === 'source' && (
            <div className="stack">
              <p className="ed-hint">Исходный конспект хранится без изменений отдельно от адаптированной структуры. Здесь можно дополнить его, но импорт никогда не перезаписывает его без вашего действия.</p>
              <textarea className="textarea" style={{ minHeight: '60vh', fontFamily: 'var(--font-serif)', fontSize: 15 }} value={m.source} onChange={(e) => update((x) => { x.source = e.target.value; })} />
            </div>
          )}
          {tab === 'structure' && <Structure m={m} update={update} sel={sel} setSel={setSel} />}
        </main>
        <aside className="ed-preview">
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

function Structure({ m, update, sel, setSel }: { m: Meeting; update: (fn: (x: Meeting) => Meeting | void) => void; sel: string | null; setSel: (id: string | null) => void }) {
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
            <span className="mono muted" style={{ fontSize: 12 }}>{si + 1}</span>
            <input className="input grow" value={s.title} onChange={(e) => update((x) => { x.sections[si].title = e.target.value; })} aria-label="Название секции" />
            <input className="input" style={{ width: 170 }} value={s.ref ?? ''} placeholder="Отрывок" onChange={(e) => update((x) => { x.sections[si].ref = e.target.value || undefined; })} aria-label="Отрывок секции" />
            <button className="btn btn-sm btn-ghost btn-icon" disabled={si === 0} onClick={() => update((x) => { [x.sections[si - 1], x.sections[si]] = [x.sections[si], x.sections[si - 1]]; })} aria-label="Секцию выше"><Icon name="up" /></button>
            <button className="btn btn-sm btn-ghost btn-icon" disabled={si === m.sections.length - 1} onClick={() => update((x) => { [x.sections[si + 1], x.sections[si]] = [x.sections[si], x.sections[si + 1]]; })} aria-label="Секцию ниже"><Icon name="down" /></button>
            <button className="btn btn-sm btn-ghost btn-icon btn-danger" aria-label="Удалить секцию" onClick={async () => {
              if (!s.blocks.length || await confirmDialog('Удалить секцию?', `Секция «${s.title}» и все её блоки (${s.blocks.length}) будут удалены.`)) update((x) => { x.sections.splice(si, 1); });
            }}><Icon name="trash" size={14} /></button>
          </div>
          <div className="ed-sec-body">
            {s.blocks.map((b) => (
              <div key={b.id} id={`ed-${b.id}`}
                className={`ed-blk ${b.id === sel ? 'sel' : ''} ${dragging === b.id ? 'dragging' : ''} ${over === `blk:${b.id}` ? 'drop-before' : ''}`}
                onDragOver={(e) => { if (drag.current && drag.current !== b.id) { e.preventDefault(); e.stopPropagation(); setOver(`blk:${b.id}`); } }}
                onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (drag.current && drag.current !== b.id) move(drag.current, s.id, b.id); drag.current = null; setOver(null); setDragging(null); }}>
                <div className="ed-blk-head" onClick={() => setSel(b.id === sel ? null : b.id)}>
                  <span className="ed-grip" draggable title="Перетащите, чтобы переместить"
                    onDragStart={(e) => { drag.current = b.id; setDragging(b.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.id); }}
                    onDragEnd={() => { drag.current = null; setDragging(null); setOver(null); }}
                    onClick={(e) => e.stopPropagation()}><Icon name="grip" size={14} /></span>
                  <span className="blk-type" style={{ width: 150, flex: 'none' }}>{BLOCK_LABELS[b.type]}</span>
                  <span className="ed-blk-title">{b.title || b.heading || b.text || <span className="muted">Без подписи</span>}{b.visibility !== 'leader' && <span className="muted">· {VISIBILITY_LABELS[b.visibility].toLowerCase()}</span>}</span>
                  <Menu trigger={(open) => <button className="btn btn-sm btn-ghost btn-icon" onClick={(e) => { e.stopPropagation(); open(); }} aria-label="Действия блока"><Icon name="more" /></button>}>
                    {(close) => (
                      <>
                        <button onClick={() => { close(); const copy = { ...structuredClone(b), id: uid() }; update((x) => { const l = findLoc(x, b.id)!; l.s.blocks.splice(l.i + 1, 0, copy); }); setSel(copy.id); }}><Icon name="copy" />Дублировать</button>
                        <span className="menu-label">Переместить в секцию</span>
                        {m.sections.filter((t) => t.id !== s.id).map((t) => <button key={t.id} onClick={() => { close(); move(b.id, t.id, null); }}><Icon name="right" />{t.title}</button>)}
                        <hr />
                        <button className="btn-danger" onClick={() => { close(); update((x) => { const l = findLoc(x, b.id)!; l.s.blocks.splice(l.i, 1); }); }}><Icon name="trash" />Удалить блок</button>
                      </>
                    )}
                  </Menu>
                </div>
                {b.id === sel && <BlockForm key={b.id} b={b} onChange={(fn) => update((x) => { const l = findLoc(x, b.id)!; fn(l.s.blocks[l.i]); })} />}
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
    <Menu align="left" trigger={(open) => <button className="btn btn-sm btn-ghost" onClick={open}><Icon name="plus" size={13} />Добавить блок</button>}>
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

function JsonField({ label, value, onChange }: { label: string; value: unknown; onChange: (v: any) => void }) {
  const [raw, setRaw] = useState(JSON.stringify(value, null, 2));
  const [err, setErr] = useState('');
  return (
    <label className="field full"><span>{label}</span>
      <textarea className="textarea mono" rows={8} style={{ fontSize: 12.5 }} value={raw} onChange={(e) => {
        setRaw(e.target.value);
        try { onChange(JSON.parse(e.target.value)); setErr(''); } catch { setErr('Некорректный JSON — изменения не применены'); }
      }} />
      {err && <small style={{ color: '#ff8b7a' }}>{err}</small>}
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

function MediaForm({ b, set }: { b: Block; set: <K extends keyof Block>(k: K, v: Block[K]) => void }) {
  const kind = b.type === 'heading' ? 'image' : b.type as 'image' | 'video' | 'audio';
  const media = b.media ?? { kind, url: '' };
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="ed-grid">
      <span className="ed-subhead full">{b.type === 'heading' ? 'Фотография к заголовку (необязательно, визуал «карта главы»)' : 'Медиафайл'}</span>
      <Text label="Адрес файла" value={media.url} onChange={(v) => set('media', { ...media, kind, url: v })} placeholder="/uploads/… или https://…" full />
      <div className="row full">
        <button className="btn btn-sm" onClick={() => ref.current?.click()}><Icon name="upload" size={13} />Загрузить на сервер</button>
        <span className="ed-hint">Файл хранится на вашем сервере — работает и без интернета в локальной сети.</span>
        <input ref={ref} type="file" hidden accept={`${kind}/*`} onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          try { const r = await api<{ url: string }>(`/uploads?name=${encodeURIComponent(f.name)}`, { raw: f }); set('media', { ...media, kind, url: r.url }); toast('Файл загружен'); } catch (err) { toastError(err); }
        }} />
      </div>
      <Text label="Описание (для доступности)" value={media.alt} onChange={(v) => set('media', { ...media, kind, alt: v })} />
      <Text label="Подпись на экране" value={media.caption} onChange={(v) => set('media', { ...media, kind, caption: v })} />
      {kind !== 'image' && <p className="ed-hint full">На экране: шаг «Раскрыть» запускает воспроизведение, шаг назад — пауза.</p>}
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
      {b.visual && !def && <p className="ed-hint full" style={{ color: '#ff8b7a' }}>Компонент «{b.visual.key}» не зарегистрирован.</p>}
      {b.visual && <JsonField key={b.visual.key} label="Параметры (JSON)" value={b.visual.props} onChange={(v) => onChange((x) => { x.visual!.props = v; })} />}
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
        <Text label="Минимум" value={String(a.min)} onChange={(v) => setA({ min: parseInt(v) || 0 })} />
        <Text label="Максимум" value={String(a.max)} onChange={(v) => setA({ max: parseInt(v) || 5 })} />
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
