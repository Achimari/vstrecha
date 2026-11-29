// Визуализация результатов активностей. Размеры в em: один компонент для проектора и телефона.
import type { Results as R } from '../../shared/activities.ts';

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

/** Результаты всех раундов. Если раундов несколько — показывается сравнение «до / после». */
export function Results({ results, rounds, compact, details }: { results: R[]; rounds: (string | undefined)[]; compact?: boolean; details?: Record<string, string> }) {
  const last = results[results.length - 1];
  const prev = results.length > 1 ? results[results.length - 2] : null;
  const cls = `res ${compact ? 'res-compact' : ''}`;
  switch (last.type) {
    case 'counts': return <div className={cls}><Counts r={last} prev={prev?.type === 'counts' ? prev : null} labels={rounds} /></div>;
    case 'scale': return <div className={cls}><Scale r={last} /></div>;
    case 'texts': return <div className={cls}><Texts r={last} /></div>;
    case 'words': return <div className={cls}><Words r={last} /></div>;
    case 'sort': return <div className={cls}><Sort r={last} prev={prev?.type === 'sort' ? prev : null} labels={rounds} details={details} /></div>;
    case 'rank': return <div className={cls}><Rank r={last} /></div>;
    default: return null;
  }
}

function Counts({ r, prev, labels }: { r: Extract<R, { type: 'counts' }>; prev: Extract<R, { type: 'counts' }> | null; labels: (string | undefined)[] }) {
  const max = Math.max(1, ...r.counts, ...(prev?.counts ?? []));
  return (
    <div className="res-bars">
      {prev && (
        <div className="res-legend">
          <span><i className="sw sw-prev" />{labels[labels.length - 2] ?? 'До'}</span>
          <span><i className="sw" />{labels[labels.length - 1] ?? 'После'}</span>
        </div>
      )}
      {r.labels.map((label, i) => (
        <div key={i} className="res-bar">
          <div className="res-bar-label"><span>{label}</span><b>{pct(r.counts[i], r.total)}%</b></div>
          {prev && <div className="res-track thin"><div className="res-fill prev" style={{ transform: `scaleX(${prev.counts[i] / max})` }} /></div>}
          <div className="res-track"><div className="res-fill" style={{ transform: `scaleX(${r.counts[i] / max})` }} /></div>
          <div className="res-bar-n">{r.counts[i]}</div>
        </div>
      ))}
      <Total n={r.total} />
    </div>
  );
}

function Scale({ r }: { r: Extract<R, { type: 'scale' }> }) {
  const max = Math.max(1, ...r.counts);
  return (
    <div className="res-scale">
      <div className="res-cols">
        {r.counts.map((c, i) => (
          <div key={i} className="res-col">
            <div className="res-col-bar" style={{ transform: `scaleY(${c / max})` }} />
            <span>{r.min + i}</span>
          </div>
        ))}
      </div>
      <div className="res-scale-labels"><span>{r.minLabel}</span>{r.mean != null && <b>среднее {r.mean.toFixed(1)}</b>}<span>{r.maxLabel}</span></div>
      <Total n={r.total} />
    </div>
  );
}

function Texts({ r }: { r: Extract<R, { type: 'texts' }> }) {
  if (!r.items.length) return <p className="res-empty">Ответы появятся после одобрения ведущим</p>;
  if (r.columns) {
    return (
      <div className="res-board" style={{ gridTemplateColumns: `repeat(${r.columns.length}, 1fr)` }}>
        {r.columns.map((c, ci) => (
          <div key={ci} className="res-board-col">
            <h4>{c}</h4>
            {r.items.filter((x) => x.column === ci).map((x) => <p key={x.id} className="res-note">{x.text}</p>)}
          </div>
        ))}
      </div>
    );
  }
  return <div className="res-texts">{r.items.map((x) => <p key={x.id} className="res-note">{x.text}</p>)}</div>;
}

function Words({ r }: { r: Extract<R, { type: 'words' }> }) {
  if (!r.words.length) return <p className="res-empty">Слова появятся после одобрения ведущим</p>;
  const max = r.words[0].count;
  return (
    <div className="res-words">
      {r.words.map((w, i) => (
        <span key={w.word} style={{ fontSize: `${0.8 + 1.8 * (w.count / max)}em`, opacity: 0.55 + 0.45 * (w.count / max), animationDelay: `${i * 30}ms` }}
          className={i === 0 ? 'top' : ''}>{w.word}</span>
      ))}
    </div>
  );
}

function Sort({ r, prev, labels, details }: { r: Extract<R, { type: 'sort' }>; prev: Extract<R, { type: 'sort' }> | null; labels: (string | undefined)[]; details?: Record<string, string> }) {
  const share = (counts: number[]) => { const t = counts.reduce((a, b) => a + b, 0); return counts.map((c) => (t ? c / t : 0)); };
  const withDetails = !!details && Object.keys(details).length > 0;
  return (
    <div className={`res-sort ${withDetails ? 'with-details' : ''}`}>
      <div className="res-sort-head">
        <span>{r.categories[0]}</span>
        {prev && <span className="res-legend"><span><i className="sw sw-prev" />{labels[labels.length - 2] ?? 'До'}</span><span><i className="sw" />{labels[labels.length - 1] ?? 'После'}</span></span>}
        <span>{r.categories.slice(1).join(' · ')}</span>
      </div>
      {r.cards.map((c, i) => {
        const now = share(c.counts);
        const before = prev ? share(prev.cards[i].counts) : null;
        // Сдвиг доли первой категории в процентных пунктах: стрелка показывает направление на шкале.
        const shift = before ? Math.round((now[0] - before[0]) * 100) : 0;
        return (
          <div key={c.id} className="res-sort-row">
            <div className="res-sort-label">{c.text}{before && shift !== 0 && <em className={shift < 0 ? 'down' : 'up'} title="Изменение после раскрытия подробностей">{shift > 0 ? `← ${shift}%` : `${-shift}% →`}</em>}{details?.[c.id] && <small>{details[c.id]}</small>}</div>
            <div className="res-split-wrap">
              {before && <Split shares={before} prev />}
              <Split shares={now} />
            </div>
          </div>
        );
      })}
      <Total n={r.total} />
    </div>
  );
}

function Split({ shares, prev }: { shares: number[]; prev?: boolean }) {
  const empty = shares.every((s) => s === 0);
  return (
    <div className={`res-split ${prev ? 'prev' : ''} ${empty ? 'empty' : ''}`}>
      {shares.map((s, i) => (!empty && s === 0 ? null : <div key={i} className={`sp sp-${i}`} style={{ flexGrow: empty ? 1 : s }}>{!prev && s >= 0.12 && <span>{Math.round(s * 100)}%</span>}</div>))}
    </div>
  );
}

function Rank({ r }: { r: Extract<R, { type: 'rank' }> }) {
  return (
    <ol className="res-rank">
      {r.items.map((x, i) => <li key={x.label}><b>{i + 1}</b><span>{x.label}</span><em>{x.avg ? x.avg.toFixed(1) : '—'}</em></li>)}
      <Total n={r.total} />
    </ol>
  );
}

const Total = ({ n }: { n: number }) => <div className="res-total">{n} {plural(n, 'ответ', 'ответа', 'ответов')}</div>;

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
