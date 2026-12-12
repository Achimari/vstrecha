// «Одно слово — два направления»: стрелка-указатель поворачивается от прежней цели к новой.
// Шаг 1 — левая сторона (прежнее), шаг 2 — правая (новое) и подпись.
import type { PhoneCtx, VisualCtx, VisualDef } from './types.ts';

interface Side { ref?: string; original?: string; text?: string }

function Card({ side, cls }: { side?: Side; cls: string }) {
  // Нераскрытая сторона не приходит в props — пустая ячейка держит сетку.
  if (!side) return <div className={`dir-card ${cls}`} aria-hidden />;
  return (
    <div className={`dir-card ${cls}`}>
      {side.ref && <span className="dir-ref">{side.ref}</span>}
      {side.original && <span className="dir-orig">{side.original}</span>}
      {side.text && <span className="dir-text">{side.text}</span>}
    </div>
  );
}

function Screen({ props, step }: VisualCtx) {
  const angle = step >= 2 ? 0 : 180;
  return (
    <div className={`vis vis-dir step-${Math.min(step, 2)}`}>
      <div className="dir-word">
        <span className="dir-greek">{props.word}</span>
        {props.gloss && <span className="dir-gloss">{props.gloss}</span>}
      </div>
      <div className="dir-axis">
        <Card side={props.left} cls="left" />
        <svg className="dir-needle" viewBox="-300 -40 600 80" style={{ transform: `rotate(${angle}deg)` }}>
          <circle r="12" />
          <path d="M-250,0 H250 M215,-26 L254,0 L215,26" />
        </svg>
        <Card side={props.right} cls="right" />
      </div>
      {props.caption && <p className="vis-caption dir-caption">{props.caption}</p>}
    </div>
  );
}

/** Телефон: слово, затем «прежде» и «теперь» одна под другой — греческий и русский текст обычным крупным шрифтом. */
function Phone({ block, props, step }: PhoneCtx) {
  if (!props.word) return <p className="ph-muted">{block.heading ?? 'Схема'} — смотрите на экран.</p>;
  const side = (s: Side | undefined, label: string, cls: string) => s && (
    <div className={`phv-dir-side ${cls}`}>
      <span className="phv-tag">{label}{s.ref && ` · ${s.ref}`}</span>
      {s.original && <span className="phv-orig" lang="grc">{s.original}</span>}
      {s.text && <p>{s.text}</p>}
    </div>
  );
  return (
    <div className={`phv-dir step-${Math.min(step, 2)}`}>
      <div className="phv-dir-word">
        <span className="phv-greek" lang="grc">{props.word}</span>
        {props.gloss && <span className="phv-gloss">{props.gloss}</span>}
      </div>
      {step >= 1 && side(props.left, 'Прежде', 'from')}
      {step >= 2 && <span className="phv-dir-turn" aria-hidden>↓</span>}
      {step >= 2 && side(props.right, 'Теперь', 'to')}
      {step >= 2 && props.caption && <p className="ph-extra">{props.caption}</p>}
      {step < 1 && <p className="ph-muted">Дальше на экране — куда направлено это слово.</p>}
    </div>
  );
}

export const direction: VisualDef = {
  label: 'Одно слово — два направления',
  description: 'Слово в центре и стрелка, которая поворачивается от прежней цели (шаг 1) к новой (шаг 2).',
  example: { steps: 2, word: 'слово', gloss: 'значение', left: { ref: 'ст. 1', original: '…', text: '…' }, right: { ref: 'ст. 2', original: '…', text: '…' }, caption: '…' },
  Screen,
  Phone,
};
