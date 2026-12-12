// Иллюзия Мюллера-Лайера: две равные линии кажутся разными. Шаг 1 (или «Проверить ответ») — измерение.
import type { PhoneCtx, VisualCtx, VisualDef } from './types.ts';

const L = 720, CX = 800, F = 92, A = (36 * Math.PI) / 180;
const x0 = CX - L / 2, x1 = CX + L / 2;
const dx = F * Math.cos(A), dy = F * Math.sin(A);

function Lines({ measured, y1 = 330, y2 = 590, label }: { measured: boolean; y1?: number; y2?: number; label?: string }) {
  // Верхняя линия — «хвосты» наружу (кажется длиннее), нижняя — стрелки (кажется короче).
  const fins = (y: number, out: boolean) => {
    const s = out ? -1 : 1;
    return `M${x0},${y} l${s * dx},${-dy} M${x0},${y} l${s * dx},${dy} M${x1},${y} l${-s * dx},${-dy} M${x1},${y} l${-s * dx},${dy}`;
  };
  return (
    <g className={`ml ${measured ? 'measured' : ''}`}>
      <g className="ml-fins">
        <path d={fins(y1, true)} />
        <path d={fins(y2, false)} />
      </g>
      <path className="ml-shaft" d={`M${x0},${y1} H${x1} M${x0},${y2} H${x1}`} />
      <g className="ml-measure">
        <path className="ml-guide" d={`M${x0},${y1 - 120} V${y2 + 120} M${x1},${y1 - 120} V${y2 + 120}`} />
        <path className="ml-bar" d={`M${x0},${y1} H${x1}`} />
        <path className="ml-bar" d={`M${x0},${y2} H${x1}`} />
        <g className="ml-ruler" transform={`translate(0 ${y2 + 150})`}>
          <path d={`M${x0},0 H${x1}`} />
          {Array.from({ length: 13 }, (_, i) => <path key={i} d={`M${x0 + (i * L) / 12},0 v${i % 6 === 0 ? -26 : -13}`} />)}
          {label && <text x={CX} y={62} textAnchor="middle">{label}</text>}
        </g>
      </g>
    </g>
  );
}

function Screen({ block, step, run, state }: VisualCtx) {
  const measured = step >= 1 || !!run?.extraShown || !!state.measured;
  return (
    <div className="vis vis-ml">
      {block.heading && <h2 className="vis-heading">{block.heading}</h2>}
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid meet">
        <Lines measured={measured} label={measured ? (block.activity?.extra ?? 'Одинаковой длины').replace(/\.$/, '') : undefined} />
      </svg>
    </div>
  );
}

/** На телефоне — те же линии во всю ширину; результат измерения — обычным текстом, а не подписью в SVG. */
function Phone({ block, run, step }: PhoneCtx) {
  const measured = step >= 1 || !!run?.extraShown;
  return (
    <figure className="phv-ml">
      <svg className="vis-ml-phone" viewBox="200 180 1200 560" role="img"
        aria-label={measured ? 'Две горизонтальные линии, измерение показывает: они одинаковой длины' : 'Две горизонтальные линии с разными концами'}>
        <Lines measured={measured} y1={330} y2={560} />
      </svg>
      {measured && !block.activity?.extra && <figcaption className="ph-extra">Измерение: линии одинаковой длины.</figcaption>}
    </figure>
  );
}

export const mullerLyer: VisualDef = {
  label: 'Оптическая иллюзия: какая линия длиннее',
  description: 'Две линии одинаковой длины. Шаг 1 или раскрытие доп. информации активности показывает измерение.',
  example: { steps: 1 },
  Screen,
  Phone,
};
