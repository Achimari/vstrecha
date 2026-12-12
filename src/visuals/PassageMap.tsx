// Заголовок секции с «линейкой главы»: отрывки из meeting.outline на шкале стихов, текущий подсвечен.
// Основные мысли не показываются — их раскрывает ведущий позже.
import { useState } from 'react';
import { parseRange } from '../stage/fit.ts';
import type { PhoneCtx, VisualCtx, VisualDef } from './types.ts';
import { PhoneImage } from '../ui/PhoneMedia.tsx';

function Screen({ block, props, meta }: VisualCtx) {
  const segs = meta.outline.map((o) => parseRange(o.ref)).filter(Boolean) as { chapter: number; from: number; to: number }[];
  const min = Math.min(...segs.map((s) => s.from), 1), max = Math.max(...segs.map((s) => s.to), 1);
  const x = (v: number) => ((v - min) / (max - min + 1)) * 100;
  const active = Number(props.active ?? -1);
  // Необязательная фотография блока (block.media) — справа от заголовка; при ошибке загрузки слайд остаётся без неё.
  const [broken, setBroken] = useState(false);
  const photo = block.media?.kind === 'image' && block.media.url && !broken ? block.media : null;
  return (
    // Композиция фото чередуется по номеру отрывка: широкая полоса внизу или кадр «в обрез» справа.
    <div className={`vis vis-map ${photo ? `has-photo ${Math.floor((active + 1) / 2) % 2 ? 'photo-band' : 'photo-side'}` : ''}`}>
      {photo && <img className="map-photo" src={photo.url} alt={photo.alt ?? ''} width={768} height={1296} onError={() => setBroken(true)} />}
      <div className="map-top">
        <span className="map-index">{active >= 0 ? `${String(active + 1).padStart(2, '0')} / ${String(segs.length).padStart(2, '0')}` : ''}</span>
        {block.ref && <span className="map-ref">{block.ref}</span>}
      </div>
      <h1 className="map-heading">{block.heading}</h1>
      {segs.length > 0 && (
        <div className="map-ruler">
          {Array.from({ length: max - min + 1 }, (_, i) => (
            <span key={i} className="map-tick" style={{ left: `${x(min + i)}%` }}><i>{min + i}</i></span>
          ))}
          {segs.map((s, i) => (
            <span key={i} className={`map-seg ${i === active ? 'on' : i < active ? 'past' : ''}`}
              style={{ left: `${x(s.from)}%`, width: `${x(s.to + 1) - x(s.from)}%` }} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Телефон: заголовок секции один раз, ссылка, фотография как отдельный кадр и короткий прогресс —
 * только если известно число отрывков (meta.outlineCount). Самих мыслей отрывков на телефоне нет.
 */
function Phone({ block, props, meta }: PhoneCtx) {
  const active = Number(props.active ?? -1);
  const n = meta.outlineCount;
  const counted = active >= 0 && n > 0 && active < n;
  return (
    <div className="phv-map">
      {counted && <span className="ph-kicker">Отрывок {active + 1} из {n}</span>}
      <h1>{block.heading}</h1>
      {block.ref && <span className="ph-ref">{block.ref}</span>}
      {counted && (
        <ol className="phv-steps" aria-hidden>
          {Array.from({ length: n }, (_, i) => <li key={i} className={i === active ? 'on' : i < active ? 'past' : ''} />)}
        </ol>
      )}
      {block.media?.kind === 'image' && block.media.url && <PhoneImage media={block.media} role="photo" />}
    </div>
  );
}

export const passageMap: VisualDef = {
  label: 'Заголовок секции с картой главы',
  description: 'Заголовок секции и шкала стихов главы из «Ключевых мыслей по отрывкам». props.active — номер текущего отрывка (с 0). Фотография блока (media, image): широкая полоса внизу или кадр справа — чередуются по номеру отрывка.',
  example: { active: 0 },
  Screen,
  Phone,
  phoneHeading: true,
};
