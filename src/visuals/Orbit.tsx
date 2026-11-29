// Схема «центр жизни»: что стоит в центре, а что вращается вокруг. Шаг 0 — вариант 1, шаг 1 — вариант 2, шаг 2 — оба рядом.
// Ведущий может поставить в центр любой элемент (Controls).
import type { VisualCtx, VisualDef } from './types.ts';

const R = 280, CR = 112, SR = 74; // спутник вмещает подпись 28 px («Христос») без выхода за круг

function layout(props: any, center: string) {
  const self = props.self ?? 'Я', christ = props.christ ?? 'Христос';
  const nodes: string[] = [self, christ, ...(props.items ?? [])];
  const other = center === self ? christ : center === christ ? self : null;
  const sats = [...(other ? [other] : []), ...nodes.filter((n) => n !== center && n !== other)];
  const pos: Record<string, { x: number; y: number; c: boolean }> = { [center]: { x: 0, y: 0, c: true } };
  sats.forEach((n, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / sats.length;
    pos[n] = { x: Math.cos(a) * R, y: Math.sin(a) * R, c: false };
  });
  return { nodes, pos, christ };
}

function Diagram({ props, center }: { props: any; center: string }) {
  const { nodes, pos, christ } = layout(props, center);
  return (
    <g>
      <circle className="orb-ring" r={R} />
      <text className="orb-ring-label" x={-R * 0.72 - 24} y={-R * 0.72 - 10} textAnchor="end">{props.ring ?? 'моя жизнь'}</text>
      {nodes.map((n) => {
        const p = pos[n];
        return (
          <g key={n} className={`orb-node ${n === christ ? 'is-christ' : ''} ${p.c ? 'is-center' : ''}`}
            style={{ transform: `translate(${p.x}px, ${p.y}px)` }}>
            <circle r={p.c ? CR : SR} />
            <text dy="0.35em" textAnchor="middle">{n}</text>
          </g>
        );
      })}
    </g>
  );
}

function Screen({ props, step, state }: VisualCtx) {
  const v = props.variants ?? [];
  const self = props.self ?? 'Я', christ = props.christ ?? 'Христос';
  if (step >= 2) {
    return (
      <div className="vis vis-orbit both">
        <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid meet">
          <g transform="translate(420 400) scale(0.86)"><Diagram props={props} center={self} /></g>
          <g transform="translate(1180 400) scale(0.86)"><Diagram props={props} center={christ} /></g>
          <text className="orb-caption-label" x={420} y={790} textAnchor="middle">{v[0]?.label}</text>
          <text className="orb-caption" x={420} y={840} textAnchor="middle">{v[0]?.caption}</text>
          <text className="orb-caption-label" x={1180} y={790} textAnchor="middle">{v[1]?.label}</text>
          <text className="orb-caption" x={1180} y={840} textAnchor="middle">{v[1]?.caption}</text>
        </svg>
      </div>
    );
  }
  const center = (state.center as string) ?? (step === 1 ? christ : self);
  const variant = center === self ? v[0] : center === christ ? v[1] : null;
  return (
    <div className="vis vis-orbit">
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid meet">
        <g transform="translate(800 390)"><Diagram props={props} center={center} /></g>
      </svg>
      <div className="vis-caption" key={center}>
        {variant ? <><span>{variant.label}</span>{variant.caption}</> : <>В центре — {center}</>}
      </div>
    </div>
  );
}

function Controls({ props, state, send }: { props: any; state: Record<string, unknown>; send: (p: Record<string, string | null>) => void }) {
  const nodes: string[] = [props.self ?? 'Я', props.christ ?? 'Христос', ...(props.items ?? [])];
  return (
    <div className="vis-controls">
      <span className="muted">В центр:</span>
      {nodes.map((n) => (
        <button key={n} className="btn btn-sm" aria-pressed={state.center === n} onClick={() => send({ center: state.center === n ? null : n })}>{n}</button>
      ))}
    </div>
  );
}

export const orbit: VisualDef = {
  label: 'Схема: что в центре жизни',
  description: 'Кольцо «моя жизнь» с центром и элементами вокруг. Шаги: вариант 1 → вариант 2 → оба рядом. Ведущий может поставить в центр любой элемент.',
  example: { steps: 2, self: 'Я', christ: 'Христос', ring: 'моя жизнь', items: ['Учёба', 'Друзья', 'Семья'], variants: [{ label: 'Вариант №1', caption: '…' }, { label: 'Вариант №2', caption: '…' }] },
  Screen,
  Controls,
};
