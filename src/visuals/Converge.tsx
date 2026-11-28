// «Всё сходится в одном»: пункты по шагам соединяются линиями с центром. Последний шаг — подпись.
import type { VisualCtx, VisualDef } from './types.ts';

const CX = 1230, CY = 430, CR = 150;

function Screen({ props, step }: VisualCtx) {
  const items: { ref?: string; text: string }[] = props.items ?? [];
  const n = items.length;
  const y = (i: number) => (n === 1 ? CY : 150 + (i * 560) / (n - 1));
  const done = step > n;
  return (
    <div className={`vis vis-conv ${done ? 'done' : ''}`}>
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid meet">
        {items.map((it, i) => {
          const shown = step > i;
          const x1 = 780, y1 = y(i);
          const len = Math.hypot(CX - CR - x1, CY - y1);
          return (
            <g key={i} className={`conv-item ${shown ? 'shown' : ''}`}>
              {it.ref && <text className="conv-ref" x={100} y={y1 - 26}>{it.ref}</text>}
              <text className="conv-text" x={100} y={y1 + 18}>{it.text}</text>
              <line x1={x1} y1={y1} x2={CX - (CR + 14) * ((CX - x1) / Math.hypot(CX - x1, CY - y1))} y2={CY - (CR + 14) * ((CY - y1) / Math.hypot(CX - x1, CY - y1))}
                style={{ strokeDasharray: len, strokeDashoffset: shown ? 0 : len }} />
            </g>
          );
        })}
        <g className="conv-center" transform={`translate(${CX} ${CY})`}>
          <circle r={CR} />
          <text textAnchor="middle">
            {String(props.center ?? '').split(' ').map((w, i, a) => <tspan key={i} x="0" dy={i === 0 ? `${-(a.length - 1) * 0.55 + 0.35}em` : '1.1em'}>{w}</tspan>)}
          </text>
        </g>
      </svg>
      {props.caption && <p className="vis-caption conv-caption">{props.caption}</p>}
    </div>
  );
}

export const converge: VisualDef = {
  label: 'Всё сходится в одном',
  description: 'Пункты появляются по шагам и соединяются с центром. Последний шаг (steps = число пунктов + 1) показывает подпись.',
  example: { steps: 4, center: 'Центр', caption: 'Подпись', items: [{ ref: 'ст. 1', text: 'пункт' }, { ref: 'ст. 2', text: 'пункт' }, { ref: 'ст. 3', text: 'пункт' }] },
  Screen,
};
