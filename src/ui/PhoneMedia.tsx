// Медиа на телефоне участника. Фотография — аккуратный кадр не выше квадрата с точкой фокуса;
// схема или картинка с информацией — целиком, с кнопкой «Открыть изображение». Место резервируется по размерам файла.
// Видео и аудио — нативные плееры без автозапуска; субтитры и расшифровка, если они есть.
import { useEffect, useRef, useState } from 'react';
import type { Block } from '../../shared/schema.ts';

type Media = NonNullable<Block['media']>;

export function PhoneImage({ media, role }: { media: Media; role?: 'photo' | 'graphic' }) {
  const kind = media.role ?? role ?? 'graphic';
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [viewing, setViewing] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  const ratio = media.width && media.height ? media.width / media.height : undefined;
  // Портретное фото не занимает весь экран: кадр не выше квадрата. Схема — в собственных пропорциях.
  const box = kind === 'photo' ? Math.max(ratio ?? 4 / 3, 1) : ratio;
  const src = attempt ? `${media.url}${media.url.includes('?') ? '&' : '?'}retry=${attempt}` : media.url;
  useEffect(() => { const el = img.current; if (el?.complete) setState(el.naturalWidth ? 'ok' : 'error'); }, [src]);
  // Декоративная картинка (пустой alt), которая не загрузилась, просто не занимает место.
  if (state === 'error' && !media.alt && !media.caption) return null;
  return (
    <figure className={`ph-fig ${kind} is-${state}`}>
      <div className="ph-fig-frame" style={box ? { aspectRatio: String(box) } : undefined}>
        {state !== 'error' && (
          <img ref={img} src={src} alt={media.alt ?? ''} width={media.width} height={media.height} decoding="async"
            style={media.focus ? { objectPosition: media.focus } : undefined}
            onLoad={() => setState('ok')} onError={() => setState('error')} />
        )}
        {state === 'loading' && <span className="ph-fig-wait" role="status">Загружаем изображение…</span>}
        {state === 'error' && (
          <div className="ph-fig-fail">
            <span>Изображение не загрузилось</span>
            {media.alt && <span className="ph-fig-alt">На изображении: {media.alt}</span>}
            <button type="button" className="ph-link" onClick={() => { setState('loading'); setAttempt((a) => a + 1); }}>Повторить</button>
          </div>
        )}
      </div>
      {media.caption && <figcaption>{media.caption}</figcaption>}
      {kind === 'graphic' && state === 'ok' && (
        <button type="button" className="ph-link ph-fig-open" onClick={() => setViewing(true)}>Открыть изображение</button>
      )}
      {viewing && <ImageViewer media={media} src={src} onClose={() => setViewing(false)} />}
    </figure>
  );
}

/** Полноэкранный просмотр картинки. Только локально: экран и встреча не меняются. */
function ImageViewer({ media, src, onClose }: { media: Media; src: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!, back = document.activeElement as HTMLElement | null;
    d.showModal();
    return () => { if (d.open) d.close(); back?.focus({ preventScroll: true }); };
  }, []);
  return (
    <dialog ref={ref} className="ph-viewer" aria-label={media.alt ? `Изображение: ${media.alt}` : 'Изображение'}
      onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <button type="button" className="ph-viewer-close" onClick={onClose} autoFocus>Закрыть изображение</button>
      <img src={src} alt={media.alt ?? ''} />
      {media.caption && <p>{media.caption}</p>}
    </dialog>
  );
}

export function PhoneMedia({ media, heading }: { media: Media; heading?: string }) {
  const [failed, setFailed] = useState(false);
  if (media.kind === 'image') return <PhoneImage media={media} />;
  const label = media.alt || heading || (media.kind === 'video' ? 'Видео' : 'Аудио');
  return (
    <figure className={`ph-fig ph-av ${media.kind}`}>
      {failed ? (
        <div className="ph-fig-fail">
          <span>Файл не воспроизводится на этом устройстве.</span>
          <a className="ph-link" href={media.url} target="_blank" rel="noreferrer">Открыть файл отдельно</a>
        </div>
      ) : media.kind === 'video' ? (
        <video controls playsInline preload="metadata" src={media.url} aria-label={label} onError={() => setFailed(true)}
          width={media.width} height={media.height}>
          {media.track && <track kind="captions" src={media.track} srcLang="ru" label="Русские субтитры" default />}
        </video>
      ) : (
        <audio controls preload="none" src={media.url} aria-label={label} onError={() => setFailed(true)}>
          {media.track && <track kind="captions" src={media.track} srcLang="ru" label="Русские субтитры" />}
        </audio>
      )}
      {media.caption && <figcaption>{media.caption}</figcaption>}
      {media.transcript && (
        <details className="ph-transcript"><summary>Текстовая расшифровка</summary><p>{media.transcript}</p></details>
      )}
    </figure>
  );
}
