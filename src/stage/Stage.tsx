// Презентационный холст 1920×1080. Один компонент для проектора, превью у ведущего, редактора и обложек.
// Получает только публичную проекцию (ScreenView) — конспект сюда физически не попадает.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AGREE_OPTIONS } from '../../shared/schema.ts';
import { versePages, newSession, toScreen, type ScreenView, type RunView, type Stage as StageT } from '../../shared/session.ts';
import { ACTIVITY_LABELS, type Activity, type Block, type Meeting, type Theme } from '../../shared/schema.ts';
import { optionLabels } from '../../shared/activities.ts';
import { Results, plural } from '../activities/Results.tsx';
import { VISUALS } from '../visuals/index.ts';
import { useFit, fitText, W, H } from './fit.ts';
import { Boundary } from '../ui/kit.tsx';

const FONTS: Record<Theme['display'], string> = {
  literata: "'Literata Variable', Georgia, serif",
  onest: "'Onest Variable', system-ui, sans-serif",
  mono: "'JetBrains Mono Variable', ui-monospace, monospace",
};

export function themeVars(theme: Theme, mode: 'dark' | 'light'): CSSProperties {
  const p = mode === 'light' && theme.light ? theme.light : theme.dark;
  return {
    '--t-bg': p.bg, '--t-fg': p.fg, '--t-muted': p.muted, '--t-line': p.line, '--t-accent': p.accent,
    '--t-accent2': p.accent2, '--t-surface': p.surface, '--t-display': FONTS[theme.display],
  } as CSSProperties;
}

/** Строит ScreenView для предпросмотра без живой сессии (редактор, библиотека, режим «Предпросмотр»). */
export function previewView(m: Meeting, stage: Partial<StageT>, extra?: (s: ReturnType<typeof newSession>) => void): ScreenView {
  const s = newSession(m, 'ДЕМО', '', 0);
  s.stage = { kind: 'cover', item: null, step: 0, visual: {}, ...stage };
  s.phones = false;
  extra?.(s);
  return toScreen(s, 0, { code: '—', url: '' });
}

export function Stage({ view, className, live }: { view: ScreenView; className?: string; live?: boolean }) {
  const { ref, scale } = useFit<HTMLDivElement>();
  const st = view.stage;
  const key = view.blackout ? 'black' : `${st.kind}:${st.blockId ?? ''}:${st.item ?? ''}:${view.block?.type === 'scripture' ? st.step : ''}`;
  return (
    <div ref={ref} className={`stage-fit ${className ?? ''}`} style={themeVars(view.meta.theme, view.mode)}>
      <div className={`stage motif-${view.meta.theme.motif} ${live ? 'live' : ''} ${view.block?.visual?.key === 'passage-map' ? 'has-map' : ''}`} style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${scale})`, visibility: scale ? 'visible' : 'hidden' }}>
        <Crossfade k={key}>{view.blackout ? null : <Slide view={view} />}</Crossfade>
        {!view.blackout && st.kind !== 'cover' && st.kind !== 'join' && <Ruler view={view} />}
        {!view.blackout && view.question && <div className="stage-question" key={view.question}><span>Вопрос из зала</span>{view.question}</div>}
        <div className={`stage-black ${view.blackout ? 'on' : ''}`} />
      </div>
    </div>
  );
}

/** Плавная смена слайдов: старый слой уходит, новый появляется. */
function Crossfade({ k, children }: { k: string; children: ReactNode }) {
  const [cur, setCur] = useState(k);
  const [leaving, setLeaving] = useState<{ k: string; node: ReactNode } | null>(null);
  const last = useRef<ReactNode>(children);
  if (cur !== k) { setLeaving({ k: cur, node: last.current }); setCur(k); }
  useEffect(() => { last.current = children; });
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(null), 160);
    return () => clearTimeout(t);
  }, [leaving]);
  return (
    <>
      {leaving && <div key={`out-${leaving.k}`} className="layer out" aria-hidden>{leaving.node}</div>}
      <div key={`in-${k}`} className="layer in">{children}</div>
    </>
  );
}

function Ruler({ view }: { view: ScreenView }) {
  if (view.meta.theme.motif !== 'rule') return null;
  const s = view.section;
  return (
    <div className="ruler">
      {s && <span className="ruler-mark" style={{ left: `${((s.index + 0.5) / s.total) * 100}%` }} />}
    </div>
  );
}

/* ---------- Выбор слайда ---------- */

function Slide({ view }: { view: ScreenView }) {
  const { stage, block, run } = view;
  if (stage.kind === 'cover') return <Cover view={view} />;
  if (stage.kind === 'join') return <JoinSlide view={view} />;
  if (stage.kind === 'neutral' || !block) return <Neutral view={view} />;
  if (block.visual && VISUALS[block.visual.key]) return <VisualSlide view={view} block={block} />;
  const a = block.activity;
  if (a && a.kind === 'agree') return <StatementSlide view={view} block={block} run={run} />;
  if (a && a.kind !== 'reflection' && a.kind !== 'discussion') return <ActivitySlide view={view} block={block} a={a} run={run!} />;
  switch (block.type) {
    case 'scripture': return <ScriptureSlide block={block} stage={stage} />;
    case 'scripture-questions':
    case 'discussion-questions': return <QuestionSlide view={view} block={block} />;
    case 'statement': return <StatementSlide view={view} block={block} run={null} />;
    case 'big-idea': return <IdeaSlide block={block} />;
    case 'reflection': return <ReflectionSlide block={block} />;
    case 'conclusion': return <ConclusionSlide block={block} />;
    case 'quote': return <QuoteSlide block={block} />;
    case 'image': case 'video': case 'audio': return <MediaSlide block={block} step={stage.step} />;
    case 'heading': return <SectionSlide view={view} block={block} />;
    default: return block.compare ? <CompareSlide block={block} step={stage.step} /> : <GenericSlide block={block} />;
  }
}

/* ---------- Служебные экраны ---------- */

const hostOf = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/j\/.*$/, '');

function Cover({ view }: { view: ScreenView }) {
  const { meta } = view;
  return (
    <div className="slide cover">
      {meta.theme.motif === 'rule' && <CoverArt />}
      <div className="cover-text">
        <span className="cover-ref">{meta.ref}</span>
        <h1 className="cover-title" style={{ fontSize: fitText(meta.title, [[14, 124], [24, 112], [40, 100], [70, 88]], 72) }}>{meta.title}</h1>
        {meta.subtitle && <p className="cover-sub">{meta.subtitle}</p>}
      </div>
      {view.status === 'ended' ? <div className="cover-join"><b>Встреча завершена</b><span>Спасибо, что были с нами</span></div>
        : view.phones && view.join.url && (
          <div className="cover-join">
            <img src={`/api/qr?text=${encodeURIComponent(view.join.url)}`} alt="" />
            <div><span>Подключиться</span><b>{hostOf(view.join.url)}</b><span>код <em>{view.code}</em></span></div>
          </div>
        )}
    </div>
  );
}

/** Ключевой образ темы «Мерило»: две линии с «хвостами» и стрелками. */
function CoverArt() {
  const fins = (x0: number, x1: number, y: number, out: boolean, d = 70) => {
    const s = out ? -1 : 1, dx = d * 0.81, dy = d * 0.59;
    return `M${x0},${y} H${x1} M${x0},${y} l${s * dx},${-dy} M${x0},${y} l${s * dx},${dy} M${x1},${y} l${-s * dx},${-dy} M${x1},${y} l${-s * dx},${dy}`;
  };
  return (
    <svg className="cover-art" viewBox="0 0 1920 1080">
      <path d={fins(1240, 1740, 400, true)} className="a" />
      <path d={fins(1240, 1740, 640, false)} className="b" />
      <path d="M1240,280 V760 M1740,280 V760" className="g" />
    </svg>
  );
}

function JoinSlide({ view }: { view: ScreenView }) {
  if (!view.phones) return <Neutral view={view} note="Встреча проходит без телефонов" />;
  return (
    <div className="slide join">
      <div className="join-qr"><img src={`/api/qr?text=${encodeURIComponent(view.join.url)}`} alt="QR-код для подключения" /></div>
      <div className="join-text">
        <span className="label">Подключайтесь с телефона</span>
        <p className="join-step">Наведите камеру на QR-код или откройте</p>
        <b className="join-host">{hostOf(view.join.url)}</b>
        <p className="join-step">и введите код</p>
        <b className="join-code">{view.code}</b>
        <p className="join-count"><i className="pulse" />{view.online} {plural(view.online, 'участник подключён', 'участника подключены', 'участников подключено')}</p>
        <p className="join-note">Без регистрации и без имени. Телефон не обязателен.</p>
      </div>
    </div>
  );
}

function Neutral({ view, note }: { view: ScreenView; note?: string }) {
  return (
    <div className="slide neutral">
      <span className="neutral-title">{view.meta.title}</span>
      {view.section && <span className="neutral-section">{view.section.title}</span>}
      {note && <span className="neutral-note">{note}</span>}
    </div>
  );
}

/* ---------- Содержательные слайды ---------- */

function SectionSlide({ view, block }: { view: ScreenView; block: Block }) {
  return (
    <div className="slide section">
      {view.section && <span className="label">{String(view.section.index + 1).padStart(2, '0')} / {String(view.section.total).padStart(2, '0')}</span>}
      <h1 className="section-title">{block.heading}</h1>
      {block.ref && <span className="section-ref">{block.ref}</span>}
    </div>
  );
}

function ScriptureSlide({ block, stage }: { block: Block; stage: StageT }) {
  const verses = block.verses ?? [];
  if (stage.item != null && verses[stage.item]) {
    const v = verses[stage.item];
    return (
      <div className="slide scripture focus">
        <span className="scr-ref">{block.ref?.replace(/:.*/, '')}:{v.n}</span>
        <p className="scr-focus" style={{ fontSize: fitText(v.text, [[80, 96], [150, 84], [240, 72]], 64) }}>{v.text}</p>
      </div>
    );
  }
  const pages = versePages(block);
  const page = pages[Math.min(stage.step, pages.length - 1)] ?? [];
  const chars = page.reduce((n, i) => n + verses[i].text.length, 0);
  return (
    <div className="slide scripture">
      <span className="scr-ref">{block.ref}</span>
      {/* Каждый стих с новой строки, номер — на поле: текст читается группами, ни одно слово не убирается. */}
      <div className="scr-text" style={{ fontSize: fitText('x'.repeat(chars), [[160, 64], [240, 60]], 56) }}>
        {page.map((i) => <p key={i} className="scr-verse"><sup>{verses[i].n}</sup>{verses[i].text}</p>)}
      </div>
      {pages.length > 1 && <span className="scr-pages">{Math.min(stage.step, pages.length - 1) + 1} / {pages.length}</span>}
    </div>
  );
}

function QuestionSlide({ view, block }: { view: ScreenView; block: Block }) {
  const q = block.items?.[0];
  return (
    <div className="slide question">
      <span className="label">{block.heading}{view.itemInfo && <em> · {view.itemInfo.index + 1} / {view.itemInfo.total}</em>}</span>
      {q ? <h2 className="q-text" style={{ fontSize: fitText(q, [[60, 92], [110, 84], [170, 76]], 68) }}>{q}</h2>
        : <h2 className="q-text muted">{block.heading}</h2>}
    </div>
  );
}

function StatementSlide({ view, block, run }: { view: ScreenView; block: Block; run: RunView | null }) {
  const text = block.text ?? block.activity?.prompt ?? '';
  const results = liveResults(view, run);
  const res = results?.[results.length - 1];
  const shown = res?.type === 'counts';
  return (
    <div className={`slide statement ${shown ? 'with-results' : ''}`}>
      <span className="label">{block.heading ?? 'Утверждение'}</span>
      <h2 className="st-text" style={{ fontSize: fitText(text, [[60, 88], [110, 80], [180, 70]], 62) }}>{text}</h2>
      {shown && res.type === 'counts' && <AgreeBar counts={res.counts} total={res.total} />}
      {run && <RunStatus view={view} run={run} />}
      {run?.extraShown && block.activity?.extra && <p className="extra">{block.activity.extra}</p>}
    </div>
  );
}

function AgreeBar({ counts, total }: { counts: number[]; total: number }) {
  const t = Math.max(1, total);
  return (
    <div className={`agree-bar ${total ? '' : 'empty'}`}>
      {/* Без голосов — пустая шкала, а не три равные доли. */}
      <div className="agree-track">
        {total > 0 && counts.map((c, i) => <div key={i} className={`agree-seg a${i}`} style={{ flexGrow: c / t }} />)}
      </div>
      <div className="agree-legend">
        {AGREE_OPTIONS.map((o, i) => <span key={o} className={`a${i}`}><i />{o} <b>{total ? `${Math.round((counts[i] / t) * 100)}%` : '—'}</b></span>)}
        <span className="agree-total">{total ? `${total} ${plural(total, 'голос', 'голоса', 'голосов')} — начало разговора, а не ответ` : 'Ждём первые голоса'}</span>
      </div>
    </div>
  );
}

function IdeaSlide({ block }: { block: Block }) {
  const concealed = !block.text && !block.items?.length;
  return (
    <div className={`slide idea ${concealed ? 'concealed' : ''}`}>
      <span className="label">{block.heading ?? 'Основная мысль'}</span>
      {concealed && <div className="idea-wait" aria-hidden />}
      {!!block.items?.length && <ul className="idea-items">{block.items.map((it, i) => <li key={i}>{it}</li>)}</ul>}
      {/* Подчёркивание — для короткой мысли; длинную держит акцентная линия слева, а не пять подчёркнутых строк. */}
      {block.text && <h2 className={`idea-text ${block.text.length > 90 ? 'long' : ''}`} style={{ fontSize: fitText(block.text, [[80, 80], [140, 72], [220, 64]], 60) }}><span>{block.text}</span></h2>}
    </div>
  );
}

function ReflectionSlide({ block }: { block: Block }) {
  return (
    <div className="slide reflection">
      <span className="label">{block.heading ?? 'Личное размышление'}</span>
      <h2 className="refl-text" style={{ fontSize: fitText(block.text, [[80, 72], [140, 64]], 58) }}>{block.text ?? block.activity?.prompt}</h2>
      <span className="refl-note">Ответ — только для вас</span>
    </div>
  );
}

function ConclusionSlide({ block }: { block: Block }) {
  // Когда раскрыт финальный вопрос, он — единственный фокус: заголовок уходит в метку, вступление — в тихий контекст.
  const final = !!block.text;
  return (
    <div className={`slide conclusion ${final ? 'final' : ''}`}>
      {block.heading && (final ? <span className="label">{block.heading}</span> : <h1 className="concl-heading">{block.heading}</h1>)}
      {!!block.items?.length && <div className="concl-lines">{block.items.map((it, i) => <p key={i}>{it}</p>)}</div>}
      {block.text && <h2 className="concl-text" style={{ fontSize: fitText(block.text, [[100, 80], [170, 68]], 60) }}>{block.text}</h2>}
    </div>
  );
}

function QuoteSlide({ block }: { block: Block }) {
  return (
    <div className="slide quote">
      <span className="quote-mark">«</span>
      <h2 className="quote-text" style={{ fontSize: fitText(block.text, [[80, 84], [160, 68]], 54) }}>{block.text}</h2>
      {block.ref && <span className="quote-by">— {block.ref}</span>}
    </div>
  );
}

function GenericSlide({ block }: { block: Block }) {
  return (
    <div className="slide generic">
      {block.heading && <h1 className="gen-heading">{block.heading}</h1>}
      {block.text && <p className="gen-text" style={{ fontSize: fitText(block.text, [[90, 64], [180, 52]], 44) }}>{block.text}</p>}
      {!!block.items?.length && <ul className="gen-items">{block.items.map((it, i) => <li key={i}>{it}</li>)}</ul>}
    </div>
  );
}

function CompareSlide({ block, step }: { block: Block; step: number }) {
  const c = block.compare!;
  const side = (s: typeof c.left, on: boolean, cls: string) => (
    <div className={`cmp-side ${cls} ${on ? 'on' : ''}`}>
      <h2>{s.title}</h2>
      {s.text && <p>{s.text}</p>}
      {s.items && <ul>{s.items.map((x, i) => <li key={i}>{x}</li>)}</ul>}
    </div>
  );
  return (
    <div className="slide compare">
      {block.heading && <span className="label">{block.heading}</span>}
      <div className="cmp">{side(c.left, step >= 1 || block.visibility !== 'on-action', 'l')}<i className="cmp-vs" />{side(c.right, step >= 2, 'r')}</div>
    </div>
  );
}

function MediaSlide({ block, step }: { block: Block; step: number }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  useEffect(() => { const el = ref.current; if (!el) return; if (step >= 1) el.play().catch(() => {}); else el.pause(); }, [step]);
  const m = block.media;
  if (!m?.url) return <GenericSlide block={block} />;
  return (
    <div className={`slide media media-${m.kind}`}>
      {m.kind === 'image' && <img src={m.url} alt={m.alt ?? ''} />}
      {m.kind === 'video' && <video ref={ref} src={m.url} playsInline preload="auto" aria-label={m.alt || block.heading || 'Видео'}>{m.track && <track kind="captions" src={m.track} srcLang="ru" label="Русские субтитры" default />}</video>}
      {m.kind === 'audio' && <><h2 className="gen-heading">{block.heading}</h2><audio ref={ref} src={m.url} preload="auto" /><div className={`audio-wave ${step >= 1 ? 'on' : ''}`}>{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 7) * 90}ms` }} />)}</div></>}
      {m.caption && <span className="media-caption">{m.caption}</span>}
    </div>
  );
}

/* ---------- Визуальные компоненты и активности ---------- */

function VisualSlide({ view, block }: { view: ScreenView; block: Block }) {
  const def = VISUALS[block.visual!.key];
  const run = view.run;
  const rail = block.activity && run && run.phase !== 'ready' && block.activity.kind !== 'reflection';
  const results = liveResults(view, run);
  return (
    <div className={`slide visual ${rail ? 'with-rail' : ''}`}>
      <div className="visual-area">
        <Boundary resetKey={`${block.id}:${view.stage.step}`} fallback={<div className="slide generic"><h2 className="gen-heading">{block.heading ?? 'Схема'}</h2><p className="gen-text">Схему не удалось показать.</p></div>}>
          <def.Screen block={block} props={block.visual!.props} step={view.stage.step} state={view.stage.visual} run={run} meta={view.meta} />
        </Boundary>
      </div>
      {rail && (
        <aside className="rail">
          <span className="label">{ACTIVITY_LABELS[block.activity!.kind]}</span>
          {results ? <Results results={results} rounds={run!.rounds} /> : <OptionsPreview a={block.activity!} />}
          <RunStatus view={view} run={run} />
        </aside>
      )}
    </div>
  );
}

/**
 * Итоги на экране обновляются вживую с открытия раунда. Без телефонов (руки в зале) пустые диаграммы не рисуем —
 * остаётся само задание с вариантами.
 */
const liveResults = (view: ScreenView, run: RunView | null) =>
  run?.results && run.phase !== 'ready' && (view.phones || run.results.some((r) => r.total > 0)) ? run.results : null;

function ActivitySlide({ view, block, a, run }: { view: ScreenView; block: Block; a: Activity; run: RunView }) {
  const results = liveResults(view, run);
  const details = a.kind === 'sort' ? Object.fromEntries(a.cards.flatMap((c) => (c.detail ? [[c.id, c.detail]] : []))) : undefined;
  return (
    <div className={`slide activity kind-${a.kind} ${results ? 'has-results' : ''}`}>
      <header className="act-head">
        <span className="label">{block.heading ?? ACTIVITY_LABELS[a.kind]}{run.rounds.length > 1 && <em> · {run.rounds[run.round] ?? `Раунд ${run.round + 1}`}</em>}</span>
        {a.kind === 'dilemma' && a.situation
          ? <p className="act-situation" style={{ fontSize: fitText(a.situation, [[140, 56], [240, 48]], 44) }}>{a.situation}</p>
          : <h2 className="act-prompt" style={{ fontSize: fitText(a.prompt, [[50, 76], [100, 64]], 56) }}>{a.prompt}</h2>}
      </header>
      <div className="act-body">
        {results ? <Results results={results} rounds={run.rounds} details={details} /> : a.kind === 'sort' ? <SortBoard a={a} /> : <OptionsPreview a={a} />}
      </div>
      <footer className="act-foot">
        {run.extraShown && a.extra && a.kind !== 'sort' ? <p className="extra">{a.extra}</p> : <span />}
        <RunStatus view={view} run={run} />
      </footer>
    </div>
  );
}

function SortBoard({ a }: { a: Extract<Activity, { kind: 'sort' }> }) {
  return (
    <div className="sort-board">
      <div className="sort-cols">{a.categories.map((c) => <span key={c}>{c}</span>)}</div>
      <div className="sort-cards">
        {a.cards.map((c, i) => (
          <div key={c.id} className={`sort-card ${c.detail ? 'has-detail' : ''}`} style={{ animationDelay: `${i * 40}ms` }}>
            <b>{c.text}</b>
            {c.detail && <span>{c.detail}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function OptionsPreview({ a }: { a: Activity }) {
  const labels = optionLabels(a);
  if (labels.length) return <ol className="opts">{labels.map((l, i) => <li key={i}><b>{String.fromCharCode(1040 + i)}</b>{l}</li>)}</ol>;
  if (a.kind === 'scale') return <div className="scale-preview"><span>{a.minLabel || a.min}</span><i /><span>{a.maxLabel || a.max}</span></div>;
  if (a.kind === 'rank') return <ol className="opts">{a.items.map((l, i) => <li key={i}><b>{i + 1}</b>{l}</li>)}</ol>;
  if (a.kind === 'board') return <div className="board-preview">{a.columns.map((c) => <span key={c}>{c}</span>)}</div>;
  return null;
}

function RunStatus({ view, run }: { view: ScreenView; run: RunView }) {
  if (run.phase === 'ready' || run.phase === 'done') return null;
  const n = `${run.count} ${plural(run.count, 'ответ', 'ответа', 'ответов')}`;
  if (run.phase === 'open') {
    // Одна строка: идёт приём, сколько ответов, куда подключаться опоздавшим. Инструкции уже на телефонах.
    return (
      <div className="run-status open">
        <i className="pulse" />{view.phones ? <><b>{n}</b>{view.join.url && <span className="run-code">{hostOf(view.join.url)} · код {view.code}</span>}</> : 'Обсуждаем вслух'}
      </div>
    );
  }
  return view.phones ? <div className="run-status">Приём ответов завершён · {n}</div> : null;
}
