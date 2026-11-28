// «Одно слово — два направления»: стрелка-указатель поворачивается от прежней цели к новой.
// Шаг 1 — левая сторона (прежнее), шаг 2 — правая (новое) и подпись.
import type { VisualCtx, VisualDef } from './types.ts';

interface Side { ref?: string; original?: string; text?: string }

function Card({ side, cls }: { side?: Side; cls: string }) {
  if (!side) return null;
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

export const direction: VisualDef = {
  label: 'Одно слово — два направления',
  description: 'Слово в центре и стрелка, которая поворачивается от прежней цели (шаг 1) к новой (шаг 2).',
  example: { steps: 2, word: 'слово', gloss: 'значение', left: { ref: 'ст. 1', original: '…', text: '…' }, right: { ref: 'ст. 2', original: '…', text: '…' }, caption: '…' },
  Screen,
};
