// Состояние живой встречи и единственный редьюсер команд ведущего.
// Сервер хранит SessionState как авторитетный источник; предпросмотр использует тот же редьюсер локально.
import { z } from 'zod';
import { allBlocks, onPhones, onScreen, ONE_ITEM_TYPES, PUNCHLINE_TYPES, type Block, type Meeting } from './schema.ts';
import { revealVisual, visualSteps } from './visuals.ts';
import { aggregate, MODERATED, NO_SUBMIT, nodeOf, perRound, publicActivity, validateAnswer, type ModStatus, type Resp, type Results } from './activities.ts';

export type Phase = 'ready' | 'open' | 'closed' | 'results' | 'extra' | 'done';
export const PHASE_LABELS: Record<Phase, string> = {
  ready: 'Подготовлена', open: 'Приём ответов', closed: 'Приём завершён',
  results: 'Результаты раскрыты', extra: 'Доп. информация раскрыта', done: 'Завершена',
};

export interface Round { label?: string; node?: string; responses: Resp[] }
export interface Run { phase: Phase; round: number; rounds: Round[]; extraShown: boolean }
export interface Stage { kind: 'cover' | 'join' | 'neutral' | 'block'; blockId?: string; item: number | null; step: number; visual: Record<string, unknown> }
export interface Question { id: string; pid: string; text: string; at: number; status: 'new' | 'shown' | 'done' }
/** Запись личной истории телефона: публичная проекция блока в том виде, в каком её действительно показали. */
export interface HistoryEntry { key: string; blockId: string; at: number; step: number; round?: number; block: Block }

export interface SessionState {
  code: string;
  screenKey: string;
  meeting: Meeting;
  createdAt: number;
  status: 'ready' | 'running' | 'paused' | 'ended';
  clock: { accumulated: number; runningSince: number | null };
  cursor: string | null;
  done: string[];
  skipped: string[];
  stage: Stage;
  blackout: boolean;
  mode: 'dark' | 'light';
  phones: boolean;
  runs: Record<string, Run>;
  participants: Record<string, { token: string; nick?: string; joinedAt: number }>;
  questions: Question[];
  /** Адрес для QR-кода, выбранный ведущим (по умолчанию — адрес в локальной сети). */
  joinBase?: string;
  /** Показанное во время встречи — для просмотра на телефонах. Старые сессии без поля начинают собирать с текущего слайда. */
  history?: HistoryEntry[];
  historyRev?: number;
  rev: number;
}

export const newSession = (meeting: Meeting, code: string, screenKey: string, now: number): SessionState => ({
  code, screenKey, meeting, createdAt: now, status: 'ready',
  clock: { accumulated: 0, runningSince: null },
  cursor: allBlocks(meeting)[0]?.id ?? null, done: [], skipped: [],
  stage: { kind: 'cover', item: null, step: 0, visual: {} },
  blackout: false, mode: 'dark', phones: true, runs: {}, participants: {}, questions: [], rev: 0,
});

export const elapsed = (s: Pick<SessionState, 'clock'>, now: number) =>
  s.clock.accumulated + (s.clock.runningSince ? now - s.clock.runningSince : 0);

export const findBlock = (m: Meeting, id?: string | null) => (id ? allBlocks(m).find((b) => b.id === id) : undefined);
export const sectionOf = (m: Meeting, id?: string | null) => {
  const i = m.sections.findIndex((s) => s.blocks.some((b) => b.id === id));
  return i < 0 ? null : { index: i, total: m.sections.length, title: m.sections[i].title, ref: m.sections[i].ref };
};

export const getRun = (s: SessionState, b: Block): Run => {
  if (!s.runs[b.id]) {
    const a = b.activity;
    s.runs[b.id] = { phase: 'ready', round: 0, extraShown: false, rounds: [{ label: a?.rounds?.[0], node: a?.kind === 'branch' ? a.start : undefined, responses: [] }] };
  }
  return s.runs[b.id];
};

/* ---------- Команды ведущего ---------- */

const id = z.string().min(1).max(64);
export const Command = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('end') }),
  z.object({ type: z.literal('cursor'), blockId: id }),
  z.object({ type: z.literal('show'), blockId: id, item: z.number().int().min(0).nullable().optional(), step: z.number().int().min(0).optional() }),
  z.object({ type: z.literal('stage'), kind: z.enum(['cover', 'join', 'neutral']) }),
  z.object({ type: z.literal('item'), index: z.number().int().min(0).nullable() }),
  z.object({ type: z.literal('step'), delta: z.number().int().min(-1).max(1) }),
  /** skip — сразу к следующему блоку, минуя шаги и этапы активности (кнопка «Пропустить»). */
  z.object({ type: z.literal('navigate'), delta: z.union([z.literal(-1), z.literal(1)]), skip: z.boolean().optional() }),
  z.object({ type: z.literal('blackout'), on: z.boolean() }),
  z.object({ type: z.literal('mode'), mode: z.enum(['dark', 'light']) }),
  z.object({ type: z.literal('phones'), on: z.boolean() }),
  z.object({ type: z.literal('visual'), patch: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])) }),
  z.object({
    type: z.literal('activity'), blockId: id,
    action: z.enum(['open', 'close', 'results', 'hide-results', 'extra', 'next-round', 'done', 'reset-round', 'restart']),
    node: z.string().optional(),
    /** Раунд, который видел ведущий: повторное нажатие после смены раунда отклоняется. */
    round: z.number().int().min(0).optional(),
  }),
  z.object({ type: z.literal('skip'), blockId: id, on: z.boolean() }),
  z.object({ type: z.literal('moderate'), blockId: id, round: z.number().int().min(0), respId: id.optional(), status: z.enum(['approved', 'hidden', 'pending']) }),
  z.object({ type: z.literal('delete-response'), blockId: id, round: z.number().int().min(0), respId: id }),
  z.object({ type: z.literal('question'), id, action: z.enum(['show', 'hide', 'done']) }),
  z.object({ type: z.literal('clear-data') }),
  z.object({ type: z.literal('join-base'), url: z.string().url().max(200) }),
]);
export type Command = z.infer<typeof Command>;

const markDone = (s: SessionState, blockId: string) => { if (!s.done.includes(blockId)) s.done.push(blockId); };

/* ---------- Жизненный цикл активности ---------- */

/** Блок собирает ответы с телефонов: активность с отправкой, телефоны включены, блок виден участникам. */
export const collects = (s: Pick<SessionState, 'phones'>, b?: Block): b is Block =>
  !!b?.activity && !NO_SUBMIT.has(b.activity.kind) && s.phones && onPhones(b.visibility);
const stageBlock = (s: SessionState) => (s.stage.kind === 'block' ? findBlock(s.meeting, s.stage.blockId) : undefined);

/**
 * Свежая активность (phase=ready — раунд ни разу не открывался) на экране идущей встречи открывает первый раунд.
 * Повторный показ закрытой или завершённой активности ничего не открывает: это делается только вручную.
 */
function autoOpen(s: SessionState) {
  const b = stageBlock(s);
  if (s.status !== 'running' || !collects(s, b) || (s.runs[b.id]?.phase ?? 'ready') !== 'ready') return;
  getRun(s, b).phase = 'open';
  s.stage.step = 0; // ответ эксперимента не раскрывается, пока идёт голосование
}

/** Уход с открытой активности закрывает приём; ответы остаются. */
function leave(s: SessionState, nextId?: string) {
  if (s.stage.kind !== 'block' || s.stage.blockId === nextId) return;
  const run = s.runs[s.stage.blockId!];
  if (run?.phase === 'open') run.phase = 'closed';
}

export interface Plan { label: string; cmd: Command }
const act = (b: Block, action: Extract<Command, { type: 'activity' }>['action'], round?: number): Command => ({ type: 'activity', blockId: b.id, action, round });

/** Этап активности, который выполняет «Дальше» в идущей встрече: открыть → закрыть → подробности → следующий раунд. */
function activityStep(s: SessionState, b: Block): Plan | null {
  const a = b.activity;
  if (!a || NO_SUBMIT.has(a.kind)) return null;
  const run = s.runs[b.id];
  const phase = run?.phase ?? 'ready';
  if (collects(s, b)) {
    if (phase === 'ready') return { label: 'Открыть приём ответов', cmd: act(b, 'open') };
    if (phase === 'open') return { label: 'Закрыть приём ответов', cmd: act(b, 'close', run!.round) };
  }
  if (a.extra && !run?.extraShown) return { label: a.extraLabel ?? 'Показать подробности', cmd: act(b, 'extra') };
  const r = run?.round ?? 0;
  if (a.kind !== 'branch' && a.rounds && r + 1 < a.rounds.length) return { label: `Следующий раунд: ${a.rounds[r + 1]}`, cmd: act(b, 'next-round', r) };
  return null;
}

/**
 * Что сделает кликер / стрелка / «Дальше». Единое правило для проектора, ведущего и предпросмотра:
 * этап активности → вопрос / стих / шаг → соседний публичный блок. Конспект и блоки «только ведущему» пропускаются.
 */
export function plan(s: SessionState, delta: 1 | -1, skip = false): Plan | null {
  const slides = allBlocks(s.meeting).filter((b) => onScreen(b.visibility));
  const index = s.stage.kind === 'block' ? slides.findIndex((b) => b.id === s.stage.blockId) : -1;
  const current = slides[index];
  if (current && !skip) {
    if (delta === 1 && s.status === 'running') { const g = activityStep(s, current); if (g) return g; }
    const count = ONE_ITEM_TYPES.includes(current.type) ? current.items?.length
      : current.type === 'scripture' && s.stage.item !== null ? current.verses?.length : 0;
    if (count) {
      const item = (s.stage.item ?? 0) + delta;
      if (item >= 0 && item < count) return { label: current.type === 'scripture' ? 'Следующий стих' : 'Следующий вопрос', cmd: { type: 'item', index: item } };
    } else {
      const step = s.stage.step + delta;
      if (step >= 0 && step <= stepCount(current)) return { label: current.type === 'scripture' ? 'Следующая страница' : 'Раскрыть', cmd: { type: 'step', delta } };
    }
  }
  const candidates = delta === 1 ? slides.slice(index + 1) : slides.slice(0, Math.max(0, index)).reverse();
  const next = candidates.find((b) => !s.skipped.includes(b.id));
  if (next) {
    const item = delta === -1 && ONE_ITEM_TYPES.includes(next.type) && next.items?.length ? next.items.length - 1 : undefined;
    return { label: 'Следующий слайд', cmd: { type: 'show', blockId: next.id, item, step: delta === -1 ? stepCount(next) : undefined } };
  }
  if (current && delta === -1) return { label: 'Обложка', cmd: { type: 'stage', kind: 'cover' } };
  return null;
}

/** Применяет команду к состоянию (мутирует). Возвращает текст ошибки или null. */
export function applyCommand(s: SessionState, cmd: Command, now: number): string | null {
  if (s.status === 'ended' && cmd.type !== 'clear-data') return 'Встреча уже завершена';
  const block = 'blockId' in cmd ? findBlock(s.meeting, cmd.blockId) : undefined;
  if ('blockId' in cmd && !block) return 'Блок не найден';

  switch (cmd.type) {
    case 'start':
    case 'resume':
      if (s.status === 'running') return null;
      s.status = 'running'; s.clock.runningSince = now; autoOpen(s); break;
    case 'pause':
      if (s.status !== 'running') return null;
      s.clock.accumulated = elapsed(s, now); s.clock.runningSince = null; s.status = 'paused'; break;
    case 'end':
      s.clock.accumulated = elapsed(s, now); s.clock.runningSince = null; s.status = 'ended';
      s.stage = { kind: 'cover', item: null, step: 0, visual: {} };
      for (const r of Object.values(s.runs)) if (r.phase === 'open') r.phase = 'closed';
      break;
    case 'cursor':
      s.cursor = cmd.blockId; break;
    case 'show': {
      const b = block!;
      const same = s.stage.kind === 'block' && s.stage.blockId === b.id;
      const item = cmd.item ?? (ONE_ITEM_TYPES.includes(b.type) && b.items?.length ? 0 : null);
      const step = cmd.step !== undefined ? Math.min(cmd.step, stepCount(b)) : same ? s.stage.step : 0;
      leave(s, b.id);
      s.stage = { kind: 'block', blockId: b.id, item, step, visual: same ? s.stage.visual : {} };
      s.cursor = b.id; s.blackout = false; markDone(s, b.id);
      autoOpen(s);
      break;
    }
    case 'stage':
      leave(s);
      s.stage = { kind: cmd.kind, item: null, step: 0, visual: {} }; s.blackout = false; break;
    case 'item':
      s.stage.item = cmd.index; break;
    case 'step':
      s.stage.step = Math.max(0, Math.min(stepCount(findBlock(s.meeting, s.stage.blockId)), s.stage.step + cmd.delta)); break;
    case 'navigate': {
      const p = plan(s, cmd.delta, cmd.skip);
      return p ? applyCommand(s, p.cmd, now) : null;
    }
    case 'blackout':
      s.blackout = cmd.on; break;
    case 'mode':
      s.mode = cmd.mode; break;
    case 'phones':
      s.phones = cmd.on; autoOpen(s); break;
    case 'visual':
      s.stage.visual = { ...s.stage.visual, ...cmd.patch }; break;
    case 'skip':
      s.skipped = cmd.on ? [...new Set([...s.skipped, cmd.blockId])] : s.skipped.filter((x) => x !== cmd.blockId); break;
    case 'activity': {
      const b = block!;
      if (!b.activity) return 'У блока нет активности';
      const run = getRun(s, b);
      if (cmd.round !== undefined && cmd.round !== run.round) return 'Раунд уже сменился — команда устарела';
      const round = run.rounds[run.round];
      switch (cmd.action) {
        case 'open':
          if (s.stage.blockId !== b.id) applyCommand(s, { type: 'show', blockId: b.id }, now);
          run.phase = 'open'; break;
        case 'close': run.phase = 'closed'; break;
        case 'results': run.phase = 'results'; break;
        case 'hide-results': run.phase = 'closed'; break;
        case 'extra':
          if (run.phase === 'open') run.phase = 'closed'; // подробности не раскрываются при открытом голосовании
          run.phase = 'extra'; run.extraShown = true;
          // У схемы с активностью раскрытие подробностей и есть последний шаг (иллюзия: измерение линий).
          if (b.visual && s.stage.blockId === b.id) s.stage.step = stepCount(b);
          break;
        case 'done': run.phase = 'done'; break;
        case 'next-round': {
          const a = b.activity;
          let node: string | undefined;
          if (a.kind === 'branch') {
            node = cmd.node;
            if (!node || !a.nodes.some((n) => n.id === node)) return 'Выберите следующий шаг сценария';
          }
          run.rounds.push({ label: a.rounds?.[run.round + 1] ?? `Раунд ${run.round + 2}`, node, responses: [] });
          run.round++; run.phase = 'open';
          break;
        }
        case 'reset-round':
          round.responses = []; run.phase = 'open'; break;
        case 'restart':
          delete s.runs[b.id]; getRun(s, b); break;
      }
      break;
    }
    case 'moderate': {
      const round = s.runs[cmd.blockId]?.rounds[cmd.round];
      if (!round) return 'Раунд не найден';
      for (const r of round.responses) if (!cmd.respId || r.id === cmd.respId) r.status = cmd.status as ModStatus;
      break;
    }
    case 'delete-response': {
      const round = s.runs[cmd.blockId]?.rounds[cmd.round];
      if (!round) return 'Раунд не найден';
      round.responses = round.responses.filter((r) => r.id !== cmd.respId);
      break;
    }
    case 'question': {
      const q = s.questions.find((x) => x.id === cmd.id);
      if (!q) return 'Вопрос не найден';
      if (cmd.action === 'show') { for (const x of s.questions) if (x.status === 'shown') x.status = 'done'; q.status = 'shown'; }
      else q.status = 'done';
      break;
    }
    case 'join-base':
      s.joinBase = cmd.url.replace(/\/+$/, ''); break;
    case 'clear-data':
      for (const r of Object.values(s.runs)) for (const round of r.rounds) round.responses = [];
      s.questions = []; s.participants = {}; s.historyRev = (s.historyRev ?? 0) + 1; break;
  }
  capture(s, now);
  s.rev++;
  return null;
}

/* ---------- История для телефонов ---------- */

const HISTORY_MAX = 120;

/** Логическая запись: отдельный вопрос подборки, раунд активности или блок целиком (страницы Писания — одна запись). */
function entryKey(s: SessionState, b: Block) {
  if (ONE_ITEM_TYPES.includes(b.type)) return `${b.id}#${s.stage.item ?? 0}`;
  if (b.activity && !NO_SUBMIT.has(b.activity.kind)) return `${b.id}@${s.runs[b.id]?.round ?? 0}`;
  return b.id;
}

/**
 * Запоминает показанное на экране в момент показа — той же публичной проекцией, что уходит на проектор.
 * Ничего не восстанавливается из встречи задним числом; голоса, таймер и счётчики записей не создают.
 */
/** Блок, который сейчас показан и попадает в историю: идущая встреча, не затемнение, блок публичный. */
function presented(s: SessionState) {
  if ((s.status !== 'running' && s.status !== 'paused') || s.stage.kind !== 'block' || s.blackout) return undefined;
  const b = findBlock(s.meeting, s.stage.blockId);
  return b && (onScreen(b.visibility) || (s.phones && onPhones(b.visibility))) ? b : undefined;
}

/**
 * Показанное сейчас — публичной проекцией текущего шага. Писание — только до последнего показанного стиха
 * (страница до текущей или выделенный стих), будущие страницы не уходят. shown — «сколько раскрыто»: шаг или число стихов.
 */
function shownNow(s: SessionState, b: Block): { block: Block; shown: number } {
  const block = publicBlock(b, s);
  if (b.type !== 'scripture' || !block.verses?.length) return { block, shown: s.stage.step };
  const pages = versePages(b);
  const shown = Math.max(s.stage.item ?? -1, pages[Math.min(s.stage.step, pages.length - 1)].at(-1)!) + 1;
  return { block: { ...block, verses: block.verses.slice(0, shown) }, shown };
}

function capture(s: SessionState, now: number) {
  const b = presented(s);
  if (!b) return;
  const { block, shown } = shownNow(s, b);
  const key = entryKey(s, b);
  const list = (s.history ??= []);
  const old = list.find((e) => e.key === key);
  if (old) {
    // Шаг назад не прячет раскрытое. Новый шаг записывается, даже если данные те же (у схемы шаг меняет вёрстку).
    if (shown < old.step || (shown === old.step && JSON.stringify(old.block) === JSON.stringify(block))) return;
    old.block = block; old.step = shown;
  } else {
    const run = s.runs[b.id];
    list.push({ key, blockId: b.id, at: now, step: shown, round: key.includes('@') ? run?.round ?? 0 : undefined, block });
    if (list.length > HISTORY_MAX) list.splice(0, list.length - HISTORY_MAX);
  }
  s.historyRev = (s.historyRev ?? 0) + 1;
}

/** Ключ записи истории для того, что сейчас на экране (если оно уже записано). */
function liveKey(s: SessionState) {
  const b = stageBlock(s);
  if (!b || s.blackout) return null;
  const key = entryKey(s, b);
  return s.history?.some((e) => e.key === key) ? key : null;
}

export type SectionInfo = { index: number; total: number; title: string };
export type ItemInfo = { index: number; total: number };
export type HistoryItem = HistoryEntry & {
  phase?: Phase; mine?: unknown[]; results?: Results[] | null; labels?: (string | undefined)[];
  /** Раздел встречи и номер вопроса подборки — как подписи на экране в момент показа. */
  section?: SectionInfo | null; itemInfo?: ItemInfo | null;
};

const sectionInfo = (m: Meeting, id?: string): SectionInfo | null => {
  const x = sectionOf(m, id);
  return x && { index: x.index, total: x.total, title: x.title };
};
/** «Вопрос 2 из 5» у подборки вопросов. */
const itemInfoOf = (b: Block, item: number | null): ItemInfo | null =>
  ONE_ITEM_TYPES.includes(b.type) && item != null ? { index: item, total: b.items?.length ?? 0 } : null;

/** История для конкретного участника: публичные записи + его собственные ответы и безопасные итоги (если разрешены на телефонах). */
export function historyFor(s: SessionState, pid: string): HistoryItem[] {
  return (s.history ?? []).map((h) => {
    const b = findBlock(s.meeting, h.blockId);
    const item = /#(\d+)$/.exec(h.key);
    const e: HistoryItem = { ...h, section: sectionInfo(s.meeting, h.blockId), itemInfo: b && item ? itemInfoOf(b, Number(item[1])) : null };
    const run = s.runs[e.blockId];
    const round = e.round !== undefined ? run?.rounds[e.round] : undefined;
    if (!b?.activity || !round) return e;
    const rounds = run!.rounds.slice(0, e.round! + 1);
    return {
      ...e, phase: run!.round === e.round ? run!.phase : 'done', labels: rounds.map((r) => r.label),
      mine: round.responses.filter((r) => r.pid === pid).map((r) => r.answer),
      results: b.activity.resultsOnPhones && run!.phase !== 'ready' ? rounds.map((r) => aggregate(b.activity!, r.responses, r.node, true)) : null,
    };
  });
}

/* ---------- Шаги раскрытия ---------- */

const PAGE_CHARS = 300; // ≈3 стиха: 56–64 px, по стиху на строку, без переполнения холста
/** Делит отрывок на «страницы» для экрана, чтобы на слайде не было стены текста. */
export function versePages(b: Block): number[][] {
  const pages: number[][] = [];
  let cur: number[] = [], len = 0;
  (b.verses ?? []).forEach((v, i) => {
    if (cur.length && len + v.text.length > PAGE_CHARS) { pages.push(cur); cur = []; len = 0; }
    cur.push(i); len += v.text.length;
  });
  if (cur.length) pages.push(cur);
  return pages;
}

/**
 * Правила пошагового раскрытия блока. Используются и для подсчёта шагов, и для публичной проекции,
 * поэтому ещё не раскрытое содержимое физически не уходит на экран и телефоны.
 */
export function reveal(b: Block, step: number) {
  const onAction = b.visibility === 'on-action';
  const items = b.items?.length ?? 0;
  if (PUNCHLINE_TYPES.includes(b.type)) {
    const gate = onAction || items > 0 ? 1 : 0;
    return { steps: items + (b.text ? gate : 0), items: Math.min(step, items), text: step >= items + gate, concealed: false };
  }
  if (b.media && b.media.kind !== 'image') return { steps: 1, items, text: true, concealed: false };
  if (b.type === 'scripture') return { steps: Math.max(0, versePages(b).length - 1), items, text: true, concealed: false };
  if (b.visual) return { steps: visualSteps(b.visual), items, text: true, concealed: false };
  if (ONE_ITEM_TYPES.includes(b.type)) return { steps: 0, items, text: true, concealed: false };
  const own = items ? items : b.compare ? 2 : 0;
  const gate = onAction ? 1 : 0;
  return { steps: own + gate, items: Math.max(0, Math.min(items, step - gate)), text: step >= gate, concealed: onAction && step === 0 };
}
export const stepCount = (b?: Block) => (b ? reveal(b, 0).steps : 0);

/**
 * Стороны сравнения на шаге: true — в фокусе, false — приглушённое превью (на экране — полупрозрачно, содержимое публично).
 * Полностью скрытое (on-action до раскрытия) убирает сам publicBlock.
 */
export const compareState = (b: Pick<Block, 'visibility'>, step: number) =>
  ({ left: step >= 1 || b.visibility !== 'on-action', right: step >= 2 });

/** Что из Писания сейчас на экране: индексы стихов страницы (или выделенный стих), номер страницы и их число. */
export interface ScriptureFocus { on: number[]; focus: number | null; page: number; pages: number }
export function scriptureFocus(b: Block, st: { step: number; item: number | null }): ScriptureFocus {
  const pages = versePages(b);
  const page = Math.max(0, Math.min(st.step, pages.length - 1));
  if (st.item != null && b.verses?.[st.item]) return { on: [st.item], focus: st.item, page, pages: pages.length };
  return { on: pages[page] ?? [], focus: null, page, pages: pages.length };
}

/* ---------- Проекции по ролям ---------- */

export interface Join { code: string; url: string }

/**
 * Публичная проекция блока: без конспекта, без будущих пунктов, без скрытых подробностей.
 * Визуальный компонент — только параметры, раскрытые на текущем шаге (revealVisual); повреждённый — без схемы.
 * provenance Писания — честная пометка о переводе, публичная по назначению.
 */
export function publicBlock(b: Block, s: Pick<SessionState, 'stage' | 'runs'>): Block {
  const run = s.runs[b.id];
  const st = s.stage.blockId === b.id ? s.stage : { item: null, step: 0, visual: {} };
  const vprops = b.visual ? revealVisual(b.visual, st.step, st.visual) : null;
  const r = reveal(b, st.step);
  const items = !b.items ? undefined
    : ONE_ITEM_TYPES.includes(b.type) ? (st.item != null && b.items[st.item] != null ? [b.items[st.item]] : [])
    : b.items.slice(0, r.items);
  const hide = r.concealed;
  const act = b.activity && publicActivity(b.activity, !!run?.extraShown, run?.rounds[run.round]?.node);
  return {
    id: b.id, type: b.type, visibility: b.visibility, title: '', body: '',
    heading: b.heading, text: hide || !r.text ? undefined : b.text, ref: b.ref,
    verses: hide ? undefined : b.verses, items: hide ? [] : items, compare: hide ? undefined : b.compare,
    media: hide ? undefined : b.media, visual: b.visual && vprops ? { key: b.visual.key, props: vprops } : undefined, sources: undefined,
    // Вопрос размышления или обсуждения — та же кульминация, что text: до раскрытия не уходит и копией в activity.prompt.
    activity: act && NO_SUBMIT.has(act.kind) && (hide || !r.text) ? { ...act, prompt: '' } : act,
    ...(b.type === 'scripture' && b.provenance && !hide ? { provenance: b.provenance } : {}),
  };
}

export interface RunView {
  phase: Phase; round: number; rounds: (string | undefined)[]; count: number;
  results: Results[] | null; extraShown: boolean;
}

/** Результаты всех раундов: публичные (только одобренные тексты) или полные для ведущего. */
export function runResults(b: Block, run: Run, publicOnly: boolean): Results[] {
  return run.rounds.map((r) => aggregate(b.activity!, r.responses, r.node, publicOnly));
}

function runView(b: Block, s: SessionState): RunView | null {
  if (!b.activity) return null;
  const run = s.runs[b.id];
  if (!run) return { phase: 'ready', round: 0, rounds: [b.activity.rounds?.[0]], count: 0, results: null, extraShown: false };
  return {
    phase: run.phase, round: run.round, rounds: run.rounds.map((r) => r.label), extraShown: run.extraShown,
    count: new Set(run.rounds[run.round].responses.map((r) => r.pid)).size,
    // Живые итоги: только агрегаты (тексты — только одобренные), с первого открытия раунда.
    results: run.phase !== 'ready' ? runResults(b, run, true) : null,
  };
}

export interface ScreenView {
  code: string; status: SessionState['status']; mode: SessionState['mode']; blackout: boolean; phones: boolean;
  /** outline — только ссылки отрывков для шкалы главы; мысли отрывков раскрывает ведущий в своих блоках. */
  meta: { title: string; subtitle: string; ref: string; theme: Meeting['theme']; outline: { ref: string }[] };
  stage: Stage; block: Block | null; run: RunView | null; section: ReturnType<typeof sectionOf>;
  online: number; join: Join; question: string | null; rev: number;
  itemInfo: { index: number; total: number } | null;
  /** Только для окна проектора вошедшего ведущего: подпись следующего этапа активности. */
  next?: string | null;
}

export function toScreen(s: SessionState, online: number, join: Join): ScreenView {
  const b = s.stage.kind === 'block' ? findBlock(s.meeting, s.stage.blockId) : undefined;
  const visible = b && onScreen(b.visibility) ? b : undefined;
  return {
    code: s.code, status: s.status, mode: s.mode, blackout: s.blackout, phones: s.phones,
    meta: { title: s.meeting.title, subtitle: s.meeting.subtitle, ref: s.meeting.ref, theme: s.meeting.theme, outline: s.meeting.outline.map((o) => ({ ref: o.ref })) },
    stage: s.stage, block: visible ? publicBlock(visible, s) : null, run: visible ? runView(visible, s) : null,
    section: sectionOf(s.meeting, b?.id), online, join, rev: s.rev,
    question: s.questions.find((q) => q.status === 'shown')?.text ?? null,
    itemInfo: visible ? itemInfoOf(visible, s.stage.item) : null,
  };
}

/* ---------- Основной библейский текст встречи (читалка) ---------- */

/** Отрывок можно читать с телефона в любой момент: Писание с текстом стихов, видимое участникам без действия ведущего. */
export const readablePassage = (b?: Block): b is Block =>
  !!b && b.type === 'scripture' && (b.visibility === 'both' || b.visibility === 'participants') && !!b.verses?.some((v) => v.text.trim());

const normRef = (r: string) => r.toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, ' ').trim();

/**
 * Блок основного текста. Явное поле meeting.mainPassage — только оно (скрытый или пустой блок не заменяется другим).
 * Без поля (старые встречи) — первый блок Писания, ссылка которого совпадает с meeting.ref. Иначе — нет текста.
 */
export function mainPassageBlock(m: Meeting): Block | null {
  if (m.mainPassage) { const b = findBlock(m, m.mainPassage); return readablePassage(b) ? b : null; }
  if (!m.ref.trim()) return null;
  return allBlocks(m).find((b) => readablePassage(b) && !!b.ref && normRef(b.ref) === normRef(m.ref)) ?? null;
}

export interface Passage { ref: string; verses: { n: string; text: string }[]; provenance?: string }
/** Минимальная публичная проекция: ссылка, стихи и пометка о происхождении текста. Ничего больше из встречи. */
export function passageOf(m: Meeting): Passage | null {
  const b = mainPassageBlock(m);
  if (!b) return null;
  return { ref: b.ref || m.ref, verses: b.verses!.filter((v) => v.text.trim()).map(({ n, text }) => ({ n, text })), ...(b.provenance ? { provenance: b.provenance } : {}) };
}

/**
 * Каких стихов нет в материалах: сравнение номеров с диапазоном ссылки («Книга 3:1–21»), включая первый и последний стих.
 * Ничего не дописывает. Номера вида «12а» и «1–2» понимаются; прочие нестандартные, повторы и ссылки на несколько глав
 * честно описываются в note, а пропуски считаются только там, где это однозначно.
 */
export function verseCoverage(ref: string, verses: { n: string }[]): { missing: string[]; notes: string[] } {
  const have = new Map<number, number>();
  const odd: string[] = [];
  for (const v of verses) {
    const m = /^(\d{1,3})[а-яa-z]?(?:\s*[-\u2010-\u2015]\s*(\d{1,3})[а-яa-z]?)?$/i.exec(v.n.trim());
    const from = m ? Number(m[1]) : NaN, to = m?.[2] ? Number(m[2]) : from;
    if (!m || to < from || to - from > 50) { odd.push(v.n.trim() || '(без номера)'); continue; }
    for (let i = from; i <= to; i++) have.set(i, (have.get(i) ?? 0) + 1);
  }
  const notes: string[] = [];
  if (odd.length) notes.push(`Нестандартная нумерация (${odd.slice(0, 5).join(', ')}) — эти стихи показаны как есть, пропуски вокруг них не проверялись.`);
  const dup = [...have].filter(([, c]) => c > 1).map(([n]) => n);
  if (dup.length) notes.push(`Номера стихов повторяются: ${dup.slice(0, 5).join(', ')}.`);
  const multi = /\d+:\d+\s*[-\u2010-\u2015]\s*\d+:\d+/.test(ref) || (ref.match(/\d+:\d+/g)?.length ?? 0) > 1;
  const one = multi ? null : /(\d+):(\d+)(?:\s*[-\u2010-\u2015]\s*(\d+))?\s*$/.exec(ref.trim());
  const nums = [...have.keys()];
  if (!nums.length) return { missing: [], notes };
  let lo = Math.min(...nums), hi = Math.max(...nums);
  if (one) { lo = Number(one[2]); hi = Number(one[3] ?? one[2]); }
  else if (multi) notes.push('Ссылка охватывает несколько глав — нумерация не сверялась, пропуски не проверялись.');
  else notes.push('Диапазон ссылки не распознан — проверены только пропуски внутри текста.');
  const missing: string[] = [];
  if (!multi && hi - lo <= 200) {
    for (let i = lo; i <= hi; i++) {
      if (have.has(i)) continue;
      let j = i; while (j + 1 <= hi && !have.has(j + 1)) j++;
      missing.push(i === j ? String(i) : `${i}–${j}`); i = j;
    }
  }
  const outside = one ? nums.filter((n) => n < lo || n > hi) : [];
  if (outside.length) notes.push(`Стихи ${outside.slice(0, 5).join(', ')} — вне диапазона ссылки ${ref}.`);
  return { missing, notes };
}

/** Число отрывков главы для счётчика заголовков секций на телефоне — только количество, без самих мыслей. */
export const outlineCount = (m: Meeting) => m.outline.filter((o) => /\d+:\d+/.test(o.ref)).length;

/* ---------- Ведущий: ответы без связи с участниками ---------- */

/**
 * Ответы для ведущего: без идентификатора участника и времени. Внутри раунда — условная метка по порядку
 * (нужна только для подсчёта ответивших); в другом раунде и другой активности метки начинаются заново,
 * поэтому ответы одного человека нельзя связать между собой или с псевдонимом.
 */
export function leaderRuns(runs: Record<string, Run>): Record<string, Run> {
  return Object.fromEntries(Object.entries(runs).map(([id, run]) => [id, {
    ...run,
    rounds: run.rounds.map((r) => {
      const seen = new Map<string, string>();
      const tag = (pid: string) => { if (!seen.has(pid)) seen.set(pid, `r${seen.size}`); return seen.get(pid)!; };
      return { ...r, responses: r.responses.map((x) => ({ id: x.id, pid: tag(x.pid), at: 0, answer: x.answer, ...(x.status ? { status: x.status } : {}) })) };
    }),
  }]));
}

export interface ParticipantView {
  status: SessionState['status']; mode: SessionState['mode'];
  /** outlineCount — для счётчика «02 / 05»; passage — есть ли основной текст для читалки. */
  meta: { title: string; ref: string; theme: Meeting['theme']; outlineCount: number; passage: boolean };
  block: Block | null; run: (RunView & { mine: any[]; prev: any | null; resultsOnPhones: boolean; accepting: boolean }) | null;
  nick?: string; rev: number;
  /** Текущий шаг раскрытия на экране — для своей вёрстки визуала на телефоне (у блока и у записи «Сейчас на экране»). */
  step: number;
  /** Ревизия истории (меняется только при новой или раскрытой записи) и ключ записи, которая сейчас на экране. */
  history: { rev: number; live: string | null };
  /**
   * Слайд «только на презентации», который сейчас на экране, — в его текущем виде (шаг назад снова прячет раскрытое).
   * Только для чтения; та же проекция, что у проектора, Писание — до показанного стиха. Не путать с записью истории.
   */
  screen: Block | null;
  /** Подписи текущего показа (для block или screen): раздел встречи, номер вопроса, страница или стих Писания на экране. */
  section: SectionInfo | null; itemInfo: ItemInfo | null; scripture: ScriptureFocus | null;
}

export function toParticipant(s: SessionState, pid: string): ParticipantView {
  const b = s.stage.kind === 'block' ? findBlock(s.meeting, s.stage.blockId) : undefined;
  const visible = b && s.phones && onPhones(b.visibility) ? b : undefined;
  let run: ParticipantView['run'] = null;
  if (visible?.activity) {
    const v = runView(visible, s)!;
    const r = s.runs[visible.id];
    const mine = r ? r.rounds[r.round].responses.filter((x) => x.pid === pid).map((x) => x.answer) : [];
    const prev = r && r.round > 0 ? r.rounds[r.round - 1].responses.find((x) => x.pid === pid)?.answer ?? null : null;
    const onPh = visible.activity.resultsOnPhones;
    // Кнопка отправки на телефоне — по тем же условиям, что проверяет submitAnswer.
    const accepting = s.status === 'running' && !NO_SUBMIT.has(visible.activity.kind) && r?.phase === 'open';
    run = { ...v, results: onPh ? v.results : null, mine, prev, resultsOnPhones: onPh, accepting };
  }
  const shown = visible ?? presented(s);
  return {
    status: s.status, mode: s.mode,
    meta: { title: s.meeting.title, ref: s.meeting.ref, theme: s.meeting.theme, outlineCount: outlineCount(s.meeting), passage: !!mainPassageBlock(s.meeting) },
    block: visible ? publicBlock(visible, s) : null, run,
    nick: s.participants[pid]?.nick, rev: s.rev, step: s.stage.kind === 'block' ? s.stage.step : 0,
    history: { rev: s.historyRev ?? 0, live: liveKey(s) },
    screen: !visible && shown ? shownNow(s, shown).block : null,
    section: shown ? sectionInfo(s.meeting, shown.id) : null,
    itemInfo: shown ? itemInfoOf(shown, s.stage.item) : null,
    scripture: shown?.type === 'scripture' && shown.verses?.length ? scriptureFocus(shown, s.stage) : null,
  };
}

/* ---------- Ответы участников ---------- */

/** Принимает ответ участника. Все проверки прав и состояния — здесь, на сервере. */
export function submitAnswer(s: SessionState, pid: string, blockId: string, round: number, answer: unknown, now: number, rid: string): string | null {
  if (!s.participants[pid]) return 'Участник не найден. Подключитесь заново.';
  if (s.status !== 'running') return s.status === 'paused' ? 'Встреча на паузе' : 'Встреча сейчас не идёт';
  if (!s.phones) return 'Ответы с телефонов отключены';
  if (s.stage.kind !== 'block' || s.stage.blockId !== blockId) return 'Эта активность уже не активна';
  const b = findBlock(s.meeting, blockId);
  if (!b?.activity || NO_SUBMIT.has(b.activity.kind)) return 'Эта активность не принимает ответы';
  const run = s.runs[blockId];
  if (!run || run.phase !== 'open') return 'Приём ответов закрыт';
  if (run.round !== round) return 'Начался новый раунд — обновите экран';
  const r = run.rounds[round];
  if (r.responses.filter((x) => x.pid === pid).length >= perRound(b.activity)) return 'Ответ уже принят';
  const v = validateAnswer(b.activity, answer, r.node);
  if (!v.ok) return v.error;
  r.responses.push({ id: rid, pid, at: now, answer: v.value, status: MODERATED.has(b.activity.kind) ? 'pending' : undefined });
  s.rev++;
  return null;
}

export { nodeOf };
