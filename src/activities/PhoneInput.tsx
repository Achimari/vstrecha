// Формы ответа на телефоне участника. Вся проверка повторяется на сервере.
// Незаконченный ответ — черновик в localStorage по ключу встреча + участник + блок + раунд:
// чужие ответы, обновления SSE, просмотр истории и переподключение его не сбрасывают. Сам он никогда не отправляется.
import { useId, useState } from 'react';
import { AGREE_OPTIONS, type Activity } from '../../shared/schema.ts';
import { nodeOf, perRound, scaleIssue } from '../../shared/activities.ts';
import { storage } from '../lib/api.ts';

type Submit = (answer: unknown) => Promise<boolean>;

/** Состояние формы, переживающее размонтирование. Начальное значение вычисляется один раз на ключ. */
function useDraft<T>(key: string, init: () => T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => storage.get<T | null>(key, null) ?? init());
  return [v, (x: T) => { setV(x); storage.set(key, x); }];
}

export function PhoneInput({ a, submit, prev, mine, node, draftKey: k }: { a: Activity; submit: Submit; prev: any; mine: any[]; node?: string; draftKey: string }) {
  switch (a.kind) {
    case 'poll': return <Choice k={k} labels={a.options} multi={a.multi} submit={(c) => submit({ choice: c })} />;
    case 'agree': return <Choice k={k} labels={AGREE_OPTIONS} submit={(c) => submit({ choice: c[0] })} />;
    case 'dilemma': return <Choice k={k} labels={a.options.map((o) => o.text)} submit={(c) => submit({ choice: c[0] })} />;
    case 'branch': {
      const n = nodeOf(a, node);
      return <><p className="ph-situation" id="task-node">{n.text}</p><Choice k={k} labels={n.choices.map((c) => c.label)} submit={(c) => submit({ choice: c[0] })} /></>;
    }
    case 'scale': return <Scale k={k} a={a} submit={(v) => submit({ value: v })} />;
    case 'text': return <TextAnswer k={k} max={a.maxLength} submit={(t) => submit({ text: t })} />;
    case 'wordcloud': return <Words k={k} max={a.maxWords} submit={(w) => submit({ words: w })} />;
    case 'sort': return <Sort k={k} a={a} prev={prev?.placement} submit={(p) => submit({ placement: p })} />;
    case 'rank': return <Rank k={k} items={a.items} submit={(o) => submit({ order: o })} />;
    case 'board': return <Board k={k} a={a} used={mine.length} submit={(column, text) => submit({ column, text })} />;
    default: return null;
  }
}

function SendBar({ disabled, onSend, label = 'Отправить ответ' }: { disabled: boolean; onSend: () => void; label?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="ph-send">
      <button className="ph-btn primary" disabled={disabled || busy} onClick={async () => { setBusy(true); await onSend(); setBusy(false); }}>{busy ? 'Отправляем…' : label}</button>
    </div>
  );
}

/** Варианты — нативные radio/checkbox: стрелки, пробел и чтение группы работают как в любой форме. Имя группы — вопрос задания. */
function Choice({ k, labels, multi, submit }: { k: string; labels: string[]; multi?: boolean; submit: (c: number[]) => Promise<boolean> }) {
  const [sel, setSel] = useDraft<number[]>(k, () => []);
  const name = useId();
  return (
    <>
      {multi && <p className="ph-hint" id={`${name}-h`}>Можно выбрать несколько вариантов</p>}
      <div className="ph-options" role={multi ? 'group' : 'radiogroup'} aria-labelledby="task-q" aria-describedby={multi ? `${name}-h` : undefined}>
        {labels.map((l, i) => (
          <label key={i} className="ph-option">
            <input type={multi ? 'checkbox' : 'radio'} name={name} checked={sel.includes(i)}
              onChange={() => setSel(multi ? (sel.includes(i) ? sel.filter((x) => x !== i) : [...sel, i]) : [i])} />
            <span className="ph-letter" aria-hidden>{String.fromCharCode(1040 + i)}</span>{l}
          </label>
        ))}
      </div>
      <SendBar disabled={!sel.length} onSend={() => submit(sel)} />
    </>
  );
}

function Scale({ k, a, submit }: { k: string; a: Extract<Activity, { kind: 'scale' }>; submit: (v: number) => Promise<boolean> }) {
  const [v, setV] = useDraft<number | null>(k, () => null);
  // Повреждённая шкала из старого файла: не рисуем невыполнимое задание и не выделяем огромный массив.
  if (scaleIssue(a)) return <p className="ph-muted" role="alert">Шкала в этом задании настроена неверно, ответить с телефона не получится. Скажите ведущему.</p>;
  const vals = Array.from({ length: a.max - a.min + 1 }, (_, i) => a.min + i);
  return (
    <>
      <div className="ph-scale" role="group" aria-labelledby="task-q" aria-describedby="scale-labels">{vals.map((x) => <button key={x} aria-pressed={v === x} onClick={() => setV(x)}>{x}</button>)}</div>
      <div className="ph-scale-labels" id="scale-labels"><span>{a.minLabel && `${a.min} — ${a.minLabel}`}</span><span>{a.maxLabel && `${a.max} — ${a.maxLabel}`}</span></div>
      <SendBar disabled={v == null} onSend={() => submit(v!)} />
    </>
  );
}

function TextAnswer({ k, max, submit }: { k: string; max: number; submit: (t: string) => Promise<boolean> }) {
  const [t, setT] = useDraft(k, () => '');
  return (
    <>
      <label className="ph-field" htmlFor="answer-text"><span>Ваш ответ</span></label>
      <textarea id="answer-text" className="ph-textarea" maxLength={max} value={t} onChange={(e) => setT(e.target.value)} placeholder="Без имени" rows={5}
        aria-describedby="task-q answer-help" />
      <p className="ph-hint" id="answer-help">{t.length} / {max} · ведущий увидит ответ без вашего имени и псевдонима и решит, показывать ли его</p>
      <SendBar disabled={!t.trim()} onSend={() => submit(t)} />
    </>
  );
}

function Words({ k, max, submit }: { k: string; max: number; submit: (w: string[]) => Promise<boolean> }) {
  const [w, setW] = useDraft<string[]>(k, () => Array(max).fill(''));
  return (
    <>
      <div className="ph-words" role="group" aria-labelledby="task-q">
        {w.map((x, i) => (
          <label key={i} className="ph-field"><span>Слово {i + 1}{i > 0 && ' (необязательно)'}</span>
            <input className="ph-input" maxLength={32} value={x} onChange={(e) => setW(w.map((y, j) => (j === i ? e.target.value : y)))} />
          </label>
        ))}
      </div>
      <SendBar disabled={!w.some((x) => x.trim())} onSend={() => submit(w.filter((x) => x.trim()))} />
    </>
  );
}

function Sort({ k, a, prev, submit }: { k: string; a: Extract<Activity, { kind: 'sort' }>; prev?: Record<string, number>; submit: (p: Record<string, number>) => Promise<boolean> }) {
  // Прежний раунд подставляется один раз на раунд, а не при каждом новом объекте prev из SSE (раньше сбрасывало выбор).
  const [p, setP] = useDraft<Record<string, number>>(k, () => ({ ...prev }));
  const done = a.cards.filter((c) => p[c.id] !== undefined).length;
  return (
    <>
      {prev && <p className="ph-hint">Ваши прежние ответы уже отмечены — измените те, что хотите пересмотреть.</p>}
      <div className="ph-sort">
        {a.cards.map((c) => (
          <div key={c.id} className="ph-card">
            <b id={`card-${c.id}`}>{c.text}</b>
            {c.detail && <span className="ph-detail">{c.detail}</span>}
            <div className="ph-seg" role="group" aria-labelledby={`card-${c.id}`}>
              {a.categories.map((cat, i) => (
                <button key={i} className={`c${i}`} aria-pressed={p[c.id] === i} onClick={() => setP({ ...p, [c.id]: i })}>{cat}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <SendBar disabled={done < a.cards.length} onSend={() => submit(p)} label={done < a.cards.length ? `Распределено ${done} из ${a.cards.length}` : 'Отправить ответ'} />
    </>
  );
}

function Rank({ k, items, submit }: { k: string; items: string[]; submit: (o: number[]) => Promise<boolean> }) {
  const [order, setOrder] = useDraft<number[]>(k, () => []);
  return (
    <>
      <p className="ph-hint">Нажимайте по порядку: сначала самое важное</p>
      <div className="ph-options" role="group" aria-labelledby="task-q">
        {items.map((it, i) => {
          const pos = order.indexOf(i);
          return (
            <button key={i} className="ph-option" aria-pressed={pos >= 0} aria-label={pos >= 0 ? `${it}: место ${pos + 1}` : it}
              onClick={() => setOrder(pos >= 0 ? order.filter((x) => x !== i) : [...order, i])}>
              <span className="ph-letter" aria-hidden>{pos >= 0 ? pos + 1 : '·'}</span>{it}
            </button>
          );
        })}
      </div>
      {order.length > 0 && <button className="ph-link" onClick={() => setOrder([])}>Начать заново</button>}
      <SendBar disabled={order.length < items.length} onSend={() => submit(order)} />
    </>
  );
}

function Board({ k, a, used, submit }: { k: string; a: Extract<Activity, { kind: 'board' }>; used: number; submit: (c: number, t: string) => Promise<boolean> }) {
  const [d, setD] = useDraft(k, () => ({ col: 0, t: '' }));
  const { col, t } = d;
  const setCol = (c: number) => setD({ ...d, col: c });
  const setT = (x: string) => setD({ ...d, t: x });
  const left = perRound(a) - used;
  if (left <= 0) return <p className="ph-hint">Вы добавили все заметки. Дождитесь продолжения обсуждения.</p>;
  return (
    <>
      {a.columns.length > 1 && <div className="ph-seg wide" role="group" aria-label="Колонка доски">{a.columns.map((c, i) => <button key={i} aria-pressed={col === i} onClick={() => setCol(i)}>{c}</button>)}</div>}
      <label className="ph-field" htmlFor="board-text"><span>Заметка{a.columns.length > 1 && ` в колонку «${a.columns[col]}»`}</span></label>
      <textarea id="board-text" className="ph-textarea" maxLength={200} rows={3} value={t} onChange={(e) => setT(e.target.value)} placeholder="Коротко"
        aria-describedby="task-q board-help" />
      <p className="ph-hint" id="board-help">{t.length} / 200 · можно добавить ещё {left}</p>
      <SendBar disabled={!t.trim()} label="Добавить на доску" onSend={async () => { if (await submit(col, t)) setT(''); }} />
    </>
  );
}
