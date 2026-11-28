// Формы ответа на телефоне участника. Вся проверка повторяется на сервере.
import { useEffect, useState } from 'react';
import { AGREE_OPTIONS, type Activity } from '../../shared/schema.ts';
import { nodeOf, perRound } from '../../shared/activities.ts';

type Submit = (answer: unknown) => Promise<boolean>;

export function PhoneInput({ a, submit, prev, mine, node }: { a: Activity; submit: Submit; prev: any; mine: any[]; node?: string }) {
  switch (a.kind) {
    case 'poll': return <Choice labels={a.options} multi={a.multi} submit={(c) => submit({ choice: c })} />;
    case 'agree': return <Choice labels={AGREE_OPTIONS} submit={(c) => submit({ choice: c[0] })} />;
    case 'dilemma': return <Choice labels={a.options.map((o) => o.text)} submit={(c) => submit({ choice: c[0] })} />;
    case 'branch': {
      const n = nodeOf(a, node);
      return <><p className="ph-situation">{n.text}</p><Choice labels={n.choices.map((c) => c.label)} submit={(c) => submit({ choice: c[0] })} /></>;
    }
    case 'scale': return <Scale a={a} submit={(v) => submit({ value: v })} />;
    case 'text': return <TextAnswer max={a.maxLength} submit={(t) => submit({ text: t })} />;
    case 'wordcloud': return <Words max={a.maxWords} submit={(w) => submit({ words: w })} />;
    case 'sort': return <Sort a={a} prev={prev?.placement} submit={(p) => submit({ placement: p })} />;
    case 'rank': return <Rank items={a.items} submit={(o) => submit({ order: o })} />;
    case 'board': return <Board a={a} used={mine.length} submit={(column, text) => submit({ column, text })} />;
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

function Choice({ labels, multi, submit }: { labels: string[]; multi?: boolean; submit: (c: number[]) => Promise<boolean> }) {
  const [sel, setSel] = useState<number[]>([]);
  return (
    <>
      {multi && <p className="ph-hint">Можно выбрать несколько вариантов</p>}
      <div className="ph-options" role={multi ? 'group' : 'radiogroup'}>
        {labels.map((l, i) => (
          <button key={i} className="ph-option" role={multi ? 'checkbox' : 'radio'} aria-checked={sel.includes(i)}
            onClick={() => setSel(multi ? (sel.includes(i) ? sel.filter((x) => x !== i) : [...sel, i]) : [i])}>
            <span className="ph-letter">{String.fromCharCode(1040 + i)}</span>{l}
          </button>
        ))}
      </div>
      <SendBar disabled={!sel.length} onSend={() => submit(sel)} />
    </>
  );
}

function Scale({ a, submit }: { a: Extract<Activity, { kind: 'scale' }>; submit: (v: number) => Promise<boolean> }) {
  const [v, setV] = useState<number | null>(null);
  const vals = Array.from({ length: a.max - a.min + 1 }, (_, i) => a.min + i);
  return (
    <>
      <div className="ph-scale">{vals.map((x) => <button key={x} aria-pressed={v === x} onClick={() => setV(x)}>{x}</button>)}</div>
      <div className="ph-scale-labels"><span>{a.minLabel}</span><span>{a.maxLabel}</span></div>
      <SendBar disabled={v == null} onSend={() => submit(v!)} />
    </>
  );
}

function TextAnswer({ max, submit }: { max: number; submit: (t: string) => Promise<boolean> }) {
  const [t, setT] = useState('');
  return (
    <>
      <textarea className="ph-textarea" maxLength={max} value={t} onChange={(e) => setT(e.target.value)} placeholder="Ваш ответ — анонимно" rows={5} />
      <p className="ph-hint">{t.length} / {max} · ведущий увидит ответ без вашего имени и решит, показывать ли его</p>
      <SendBar disabled={!t.trim()} onSend={() => submit(t)} />
    </>
  );
}

function Words({ max, submit }: { max: number; submit: (w: string[]) => Promise<boolean> }) {
  const [w, setW] = useState<string[]>(Array(max).fill(''));
  return (
    <>
      <div className="ph-words">{w.map((x, i) => <input key={i} className="ph-input" maxLength={32} value={x} placeholder={`Слово ${i + 1}`} onChange={(e) => setW(w.map((y, j) => (j === i ? e.target.value : y)))} />)}</div>
      <SendBar disabled={!w.some((x) => x.trim())} onSend={() => submit(w.filter((x) => x.trim()))} />
    </>
  );
}

function Sort({ a, prev, submit }: { a: Extract<Activity, { kind: 'sort' }>; prev?: Record<string, number>; submit: (p: Record<string, number>) => Promise<boolean> }) {
  const [p, setP] = useState<Record<string, number>>(prev ?? {});
  useEffect(() => { if (prev) setP(prev); }, [prev]);
  const done = a.cards.filter((c) => p[c.id] !== undefined).length;
  return (
    <>
      {prev && <p className="ph-hint">Ваши прежние ответы уже отмечены — измените те, что хотите пересмотреть.</p>}
      <div className="ph-sort">
        {a.cards.map((c) => (
          <div key={c.id} className="ph-card">
            <b>{c.text}</b>
            {c.detail && <span className="ph-detail">{c.detail}</span>}
            <div className="ph-seg">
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

function Rank({ items, submit }: { items: string[]; submit: (o: number[]) => Promise<boolean> }) {
  const [order, setOrder] = useState<number[]>([]);
  return (
    <>
      <p className="ph-hint">Нажимайте по порядку: сначала самое важное</p>
      <div className="ph-options">
        {items.map((it, i) => {
          const pos = order.indexOf(i);
          return (
            <button key={i} className="ph-option" aria-checked={pos >= 0} onClick={() => setOrder(pos >= 0 ? order.filter((x) => x !== i) : [...order, i])}>
              <span className="ph-letter">{pos >= 0 ? pos + 1 : '·'}</span>{it}
            </button>
          );
        })}
      </div>
      {order.length > 0 && <button className="ph-link" onClick={() => setOrder([])}>Начать заново</button>}
      <SendBar disabled={order.length < items.length} onSend={() => submit(order)} />
    </>
  );
}

function Board({ a, used, submit }: { a: Extract<Activity, { kind: 'board' }>; used: number; submit: (c: number, t: string) => Promise<boolean> }) {
  const [col, setCol] = useState(0);
  const [t, setT] = useState('');
  const left = perRound(a) - used;
  if (left <= 0) return <p className="ph-hint">Вы добавили все заметки. Дождитесь продолжения обсуждения.</p>;
  return (
    <>
      {a.columns.length > 1 && <div className="ph-seg wide">{a.columns.map((c, i) => <button key={i} aria-pressed={col === i} onClick={() => setCol(i)}>{c}</button>)}</div>}
      <textarea className="ph-textarea" maxLength={200} rows={3} value={t} onChange={(e) => setT(e.target.value)} placeholder="Короткая заметка" />
      <p className="ph-hint">Можно добавить ещё {left}</p>
      <SendBar disabled={!t.trim()} label="Добавить на доску" onSend={async () => { if (await submit(col, t)) setT(''); }} />
    </>
  );
}
