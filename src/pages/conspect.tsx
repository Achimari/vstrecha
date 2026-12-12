// Отображение блока конспекта для ведущего (рабочее пространство и режим чтения).
import { BLOCK_LABELS, VISIBILITY_LABELS, ACTIVITY_LABELS, ONE_ITEM_TYPES, onScreen, meetingStats, type Block, type Meeting, type Source } from '../../shared/schema.ts';
import { VISUALS } from '../visuals/index.ts';
import { Icon } from '../ui/icons.tsx';
import { plural } from '../activities/Results.tsx';

export const paragraphs = (text: string) => text.split(/\n{2,}|\n/).map((p) => p.trim()).filter(Boolean);

export function Prose({ text, className = 'prose' }: { text: string; className?: string }) {
  return <div className={className}>{paragraphs(text).map((p, i) => <p key={i}>{p}</p>)}</div>;
}

const VIS_TAG: Record<string, string> = { leader: '', screen: 'tag-info', participants: 'tag-ok', both: 'tag-accent', 'on-action': 'tag-warn' };

export function BlockMeta({ b }: { b: Block }) {
  return (
    <div className="blk-meta">
      <span className="blk-type">{BLOCK_LABELS[b.type]}</span>
      {b.visibility !== 'leader' && <span className={`tag ${VIS_TAG[b.visibility]}`}>{VISIBILITY_LABELS[b.visibility]}</span>}
      {b.activity && b.activity.kind !== 'reflection' && <span className="tag">{ACTIVITY_LABELS[b.activity.kind]}</span>}
      {b.visual && <span className="tag">{VISUALS[b.visual.key]?.label ?? `Неизвестный компонент: ${b.visual.key}`}</span>}
    </div>
  );
}

/** Тело блока. onItem/onVerse — показать конкретный вопрос или стих на экране. */
export function BlockContent({ b, onItem, onVerse, activeItem }: {
  b: Block; onItem?: (i: number) => void; onVerse?: (i: number | null) => void; activeItem?: number | null;
}) {
  const a = b.activity;
  return (
    <div className="blk-content">
      {b.title && b.type !== 'scripture' && <h3 className="blk-title">{b.title}</h3>}
      {b.type === 'scripture' && <Scripture b={b} onVerse={onVerse} activeItem={activeItem} />}
      {b.body && <Prose text={b.body} />}
      {(b.heading || b.text) && b.type !== 'scripture' && onScreen(b.visibility) && !(b.items?.length && !b.text) && (
        <div className="blk-public">
          <span className="blk-public-label"><Icon name="monitor" size={12} />На экране</span>
          {b.heading && <b>{b.heading}</b>}
          {b.text && <p>{b.text}</p>}
        </div>
      )}
      {b.type === 'reflection' && b.text && !onScreen(b.visibility) && <p className="blk-reflect">{b.text}</p>}
      {!!b.items?.length && (
        <ol className={`blk-items ${onItem ? 'clickable' : ''}`}>
          {b.items.map((it, i) => (
            <li key={i} className={activeItem === i ? 'on' : ''}>
              {onItem ? <button onClick={() => onItem(i)} title="Показать на экране"><span>{it}</span><Icon name="monitor" size={13} /></button> : it}
            </li>
          ))}
        </ol>
      )}
      {a && 'options' in a && a.kind === 'poll' && <ul className="blk-opts">{a.options.map((o, i) => <li key={i}>{o}</li>)}</ul>}
      {a?.kind === 'dilemma' && <ul className="blk-opts">{a.options.map((o, i) => <li key={i}>{o.text}{o.consequence && <em> — {o.consequence}</em>}</li>)}</ul>}
      {a?.kind === 'sort' && (
        <table className="blk-table">
          <thead><tr><th>Карточка</th><th>Подробности (раскрываются позже)</th></tr></thead>
          <tbody>{a.cards.map((c) => <tr key={c.id}><td>{c.text}</td><td>{c.detail ?? '—'}</td></tr>)}</tbody>
        </table>
      )}
      {a?.extra && <p className="blk-extra"><b>{a.extraLabel ?? 'Доп. информация'}:</b> {a.extra}</p>}
      {!!b.sources?.length && <Sources list={b.sources} />}
    </div>
  );
}

function Scripture({ b, onVerse, activeItem }: { b: Block; onVerse?: (i: number | null) => void; activeItem?: number | null }) {
  return (
    <div className="blk-scripture">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="blk-ref">{b.ref}</span>
        {onVerse && <button className="btn btn-sm btn-ghost" onClick={() => onVerse(null)}>Весь отрывок на экран</button>}
      </div>
      <p className="scripture-text">
        {(b.verses ?? []).map((v, i) => onVerse
          ? <button key={i} type="button" className={`verse clickable ${activeItem === i ? 'on' : ''}`} onClick={() => onVerse(i)}
              aria-pressed={activeItem === i} title="Показать этот стих на экране"><sup>{v.n}</sup>{v.text} </button>
          : <span key={i} className="verse"><sup>{v.n}</sup>{v.text} </span>)}
      </p>
    </div>
  );
}

function Sources({ list }: { list: Source[] }) {
  return (
    <div className="blk-sources">
      {list.map((s, i) => (
        <div key={i} className="src">
          <span className={`tag ${s.verified ? 'tag-ok' : 'tag-warn'}`}>{s.verified ? 'Источник найден' : 'Требует проверки'}</span>
          <span><b>{s.author}</b> · {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</span>
          {s.note && <p className="muted">{s.note}</p>}
        </div>
      ))}
      <p className="muted src-note">Дополнительный материал. Основание выводов — Писание.</p>
    </div>
  );
}

/* ---------- Режим «Ведение»: один блок, сначала то, что видят участники ---------- */

export interface QuestionPick { sel: number; setSel: (i: number) => void; live: number | null; show: (i: number) => void }

/**
 * Содержимое выбранного блока в режиме «Ведение». Порядок: Писание / вопрос / публичный текст / задание,
 * затем конспект ведущего (длинный — под одной подписанной раскрывашкой), затем раскрываемое позже и источники.
 * Ничего не удаляется и не сокращается молча: полный текст всегда доступен в один клик.
 */
export function FocusContent({ b, onVerse, activeItem, q }: { b: Block; onVerse?: (i: number | null) => void; activeItem?: number | null; q?: QuestionPick }) {
  const a = b.activity;
  const pub = (b.heading || b.text) && b.type !== 'scripture' && onScreen(b.visibility) && !(b.items?.length && !b.text);
  const task = a?.prompt && a.prompt !== b.text && a.prompt !== b.heading ? a.prompt : '';
  const later = a?.kind === 'sort' ? a.cards.some((c) => c.detail) : a?.kind === 'dilemma' ? a.options.some((o) => o.consequence) : false;
  const moreParts = [later || a?.extra ? 'раскрывается позже' : '', b.sources?.length ? `источники (${b.sources.length})` : ''].filter(Boolean);
  const hasPublic = !!(pub || b.verses?.length || b.items?.length || a || b.visual);
  return (
    <div className="blk-content fx-content">
      {b.type === 'scripture' && <Scripture b={b} onVerse={onVerse} activeItem={activeItem} />}
      {q && b.items?.length ? <Questions items={b.items} q={q} /> : null}
      {pub && (
        <div className="blk-public">
          <span className="blk-public-label"><Icon name="monitor" size={12} />{b.visibility === 'on-action' ? 'На экране после раскрытия' : 'На экране'}</span>
          {b.heading && <b>{b.heading}</b>}
          {b.text && <p>{b.text}</p>}
        </div>
      )}
      {b.type === 'reflection' && b.text && !onScreen(b.visibility) && <p className="blk-reflect">{b.text}</p>}
      {!!b.items?.length && !ONE_ITEM_TYPES.includes(b.type) && <ol className="blk-items">{b.items.map((it, i) => <li key={i}>{it}</li>)}</ol>}
      {task && <p className="fx-task"><span>Задание</span>{task}</p>}
      {a?.kind === 'poll' && <ul className="blk-opts">{a.options.map((o, i) => <li key={i}>{o}</li>)}</ul>}
      {a?.kind === 'dilemma' && <ul className="blk-opts">{a.options.map((o, i) => <li key={i}>{o.text}</li>)}</ul>}
      {a?.kind === 'sort' && <p className="fx-cards"><span>{a.categories.join(' / ')}:</span> {a.cards.map((c) => c.text).join(' · ')}</p>}
      {b.body && <Notes text={b.body} collapse={hasPublic} />}
      {moreParts.length > 0 && (
        <details className="fx-more">
          <summary>{moreParts.join(' · ').replace(/^./, (c) => c.toUpperCase())}</summary>
          <div className="fx-more-body">
            {a?.kind === 'sort' && later && (
              <table className="blk-table">
                <thead><tr><th>Карточка</th><th>Подробности (раскрываются позже)</th></tr></thead>
                <tbody>{a.cards.map((c) => <tr key={c.id}><td>{c.text}</td><td>{c.detail ?? '—'}</td></tr>)}</tbody>
              </table>
            )}
            {a?.kind === 'dilemma' && later && <ul className="blk-opts">{a.options.map((o, i) => <li key={i}>{o.text}{o.consequence && <em> — {o.consequence}</em>}</li>)}</ul>}
            {a?.extra && <p className="blk-extra"><b>{a.extraLabel ?? 'Доп. информация'}:</b> {a.extra}</p>}
            {!!b.sources?.length && <Sources list={b.sources} />}
          </div>
        </details>
      )}
    </div>
  );
}

/** Конспект ведущего. Длинный текст рядом с публичной частью: первый абзац как есть + полный текст по клику. */
function Notes({ text, collapse }: { text: string; collapse: boolean }) {
  const ps = paragraphs(text);
  if (!collapse || ps.length < 2 || text.length < 480) return <div className="fx-notes"><span className="fx-label">Конспект ведущего</span><Prose text={text} /></div>;
  return (
    <div className="fx-notes">
      <span className="fx-label">Конспект ведущего</span>
      <p className="prose fx-notes-lead">{ps[0]}</p>
      <details>
        <summary><span className="fx-closed">Читать полностью · {ps.length} {plural(ps.length, 'абзац', 'абзаца', 'абзацев')}</span><span className="fx-opened">Свернуть конспект</span></summary>
        <Prose text={text} />
      </details>
    </div>
  );
}

/** Подборка вопросов: выбранный вопрос крупно, весь список рядом. Выбор не меняет экран — только кнопка «На экран». */
function Questions({ items, q }: { items: string[]; q: QuestionPick }) {
  const i = Math.min(q.sel, items.length - 1);
  const live = q.live === i;
  return (
    <div className="fx-q">
      <div className={`fx-q-card ${live ? 'live' : ''}`}>
        <div className="fx-q-head">
          <span className="mono">Вопрос {i + 1} из {items.length}</span>
          {live ? <span className="tag tag-accent"><Icon name="monitor" size={12} />На экране</span> : <span className="tag tag-sel">Выбран</span>}
          <div className="grow" />
          <button className="btn btn-sm btn-ghost btn-icon" disabled={i <= 0} onClick={() => q.setSel(i - 1)} aria-label="Предыдущий вопрос"><Icon name="left" /></button>
          <button className="btn btn-sm btn-ghost btn-icon" disabled={i >= items.length - 1} onClick={() => q.setSel(i + 1)} aria-label="Следующий вопрос"><Icon name="right" /></button>
        </div>
        <p className="fx-q-text">{items[i]}</p>
        {q.live !== null && !live && <button className="btn btn-sm fx-q-show" onClick={() => q.show(i)}><Icon name="monitor" size={13} />Вопрос {i + 1} на экран</button>}
      </div>
      <ol className="fx-qlist" aria-label="Все вопросы">
        {items.map((it, k) => (
          <li key={k}>
            <button aria-pressed={k === i} onClick={() => q.setSel(k)}>
              <span className="mono">{k + 1}</span><span className="grow">{it}</span>
              {q.live === k && <><Icon name="monitor" size={12} /><span className="sr-only">на экране</span></>}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function MeetingStats({ m }: { m: Meeting }) {
  const st = meetingStats(m);
  return (
    <p className="meet-stats">
      <span><b>{m.durationMin}</b> мин</span>
      <span><b>{st.sections}</b> {plural(st.sections, 'секция', 'секции', 'секций')}</span>
      <span><b>{st.blocks}</b> {plural(st.blocks, 'блок', 'блока', 'блоков')}</span>
      <span><b>{st.responses}</b> {plural(st.responses, 'задание', 'задания', 'заданий')} с ответами</span>
      <span><b>{st.reflections}</b> {plural(st.reflections, 'личное размышление', 'личных размышления', 'личных размышлений')}</span>
      <span><b>{st.visuals}</b> {plural(st.visuals, 'визуальная схема', 'визуальные схемы', 'визуальных схем')}</span>
      {m.series && <span>Серия: {m.series}</span>}
    </p>
  );
}

/** Ссылка на основной отрывок и рядом — открыть его текст (только чтение, экран не меняется). */
export function PassageRef({ m, onRead }: { m: Meeting; onRead?: () => void }) {
  if (!m.ref && !onRead) return null;
  return (
    <span className="passage-ref">
      {m.ref && <span className="blk-ref">{m.ref}</span>}
      {onRead && <button type="button" className="btn btn-sm btn-ghost" onClick={onRead} aria-haspopup="dialog"><Icon name="doc" size={13} />Читать текст</button>}
    </span>
  );
}

export function MeetingHeader({ m, compact, onRead, level = 1 }: { m: Meeting; compact?: boolean; onRead?: () => void; level?: 1 | 2 }) {
  const H = level === 1 ? 'h1' : 'h2';
  return (
    <section className={`meet-head ${compact ? 'compact' : ''}`}>
      {!compact && <><PassageRef m={m} onRead={onRead} /><H className="meet-title">{m.title}</H></>}
      <MeetingStats m={m} />
      {m.summary && <Prose text={m.summary} />}
      {m.outline.length > 0 && (
        <table className="blk-table outline">
          <thead><tr><th>Отрывок</th><th>Основная мысль</th></tr></thead>
          <tbody>{m.outline.map((o, i) => <tr key={i}><td className="mono">{o.ref}</td><td>{o.idea}</td></tr>)}</tbody>
        </table>
      )}
      {m.bigIdea && <p className="meet-idea"><span>Главная мысль встречи</span>{m.bigIdea}</p>}
    </section>
  );
}
