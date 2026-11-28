// Состояние живой встречи и единственный редьюсер команд ведущего.
// Сервер хранит SessionState как авторитетный источник; предпросмотр использует тот же редьюсер локально.
import { z } from 'zod';
import { allBlocks, onPhones, onScreen, ONE_ITEM_TYPES, PUNCHLINE_TYPES, type Block, type Meeting } from './schema.ts';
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
  z.object({ type: z.literal('show'), blockId: id, item: z.number().int().min(0).nullable().optional() }),
  z.object({ type: z.literal('stage'), kind: z.enum(['cover', 'join', 'neutral']) }),
  z.object({ type: z.literal('item'), index: z.number().int().min(0).nullable() }),
  z.object({ type: z.literal('step'), delta: z.number().int().min(-1).max(1) }),
  z.object({ type: z.literal('navigate'), delta: z.union([z.literal(-1), z.literal(1)]) }),
  z.object({ type: z.literal('blackout'), on: z.boolean() }),
  z.object({ type: z.literal('mode'), mode: z.enum(['dark', 'light']) }),
  z.object({ type: z.literal('phones'), on: z.boolean() }),
  z.object({ type: z.literal('visual'), patch: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])) }),
  z.object({
    type: z.literal('activity'), blockId: id,
    action: z.enum(['open', 'close', 'results', 'hide-results', 'extra', 'next-round', 'done', 'reset-round', 'restart']),
    node: z.string().optional(),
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

/** Применяет команду к состоянию (мутирует). Возвращает текст ошибки или null. */
export function applyCommand(s: SessionState, cmd: Command, now: number): string | null {
  if (s.status === 'ended' && cmd.type !== 'clear-data') return 'Встреча уже завершена';
  const block = 'blockId' in cmd ? findBlock(s.meeting, cmd.blockId) : undefined;
  if ('blockId' in cmd && !block) return 'Блок не найден';

  switch (cmd.type) {
    case 'start':
    case 'resume':
      if (s.status === 'running') return null;
      s.status = 'running'; s.clock.runningSince = now; break;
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
      s.stage = { kind: 'block', blockId: b.id, item, step: same ? s.stage.step : 0, visual: same ? s.stage.visual : {} };
      s.cursor = b.id; s.blackout = false; markDone(s, b.id);
      break;
    }
    case 'stage':
      s.stage = { kind: cmd.kind, item: null, step: 0, visual: {} }; s.blackout = false; break;
    case 'item':
      s.stage.item = cmd.index; break;
    case 'step':
      s.stage.step = Math.max(0, Math.min(stepCount(findBlock(s.meeting, s.stage.blockId)), s.stage.step + cmd.delta)); break;
    case 'navigate': {
      // Кликер управляет публичной последовательностью на сервере: сначала вопрос/шаг, затем соседний блок.
      // Конспект и закрытые участникам блоки не передаются в окно проектора даже для расчёта перехода.
      const slides = allBlocks(s.meeting).filter((b) => onScreen(b.visibility));
      const index = s.stage.kind === 'block' ? slides.findIndex((b) => b.id === s.stage.blockId) : -1;
      const current = slides[index];
      const count = current && (ONE_ITEM_TYPES.includes(current.type) ? current.items?.length
        : current.type === 'scripture' && s.stage.item !== null ? current.verses?.length : 0);
      if (count) {
        const item = (s.stage.item ?? 0) + cmd.delta;
        if (item >= 0 && item < count) return applyCommand(s, { type: 'item', index: item }, now);
      } else if (current) {
        const step = s.stage.step + cmd.delta;
        if (step >= 0 && step <= stepCount(current)) return applyCommand(s, { type: 'step', delta: cmd.delta }, now);
      }
      const candidates = cmd.delta === 1 ? slides.slice(index + 1) : slides.slice(0, Math.max(0, index)).reverse();
      const next = candidates.find((b) => !s.skipped.includes(b.id));
      if (next) {
        const item = cmd.delta === -1 && ONE_ITEM_TYPES.includes(next.type) && next.items?.length ? next.items.length - 1 : undefined;
        const err = applyCommand(s, { type: 'show', blockId: next.id, item }, now);
        if (!err && cmd.delta === -1) s.stage.step = stepCount(next);
        return err;
      }
      if (current && cmd.delta === -1) return applyCommand(s, { type: 'stage', kind: 'cover' }, now);
      return null;
    }
    case 'blackout':
      s.blackout = cmd.on; break;
    case 'mode':
      s.mode = cmd.mode; break;
    case 'phones':
      s.phones = cmd.on; break;
    case 'visual':
      s.stage.visual = { ...s.stage.visual, ...cmd.patch }; break;
    case 'skip':
      s.skipped = cmd.on ? [...new Set([...s.skipped, cmd.blockId])] : s.skipped.filter((x) => x !== cmd.blockId); break;
    case 'activity': {
      const b = block!;
      if (!b.activity) return 'У блока нет активности';
      const run = getRun(s, b);
      const round = run.rounds[run.round];
      switch (cmd.action) {
        case 'open':
          if (s.stage.blockId !== b.id) applyCommand(s, { type: 'show', blockId: b.id }, now);
          run.phase = 'open'; break;
        case 'close': run.phase = 'closed'; break;
        case 'results': run.phase = 'results'; break;
        case 'hide-results': run.phase = 'closed'; break;
        case 'extra': run.phase = 'extra'; run.extraShown = true; break;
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
      s.questions = []; s.participants = {}; break;
  }
  s.rev++;
  return null;
}

/* ---------- Шаги раскрытия ---------- */

const PAGE_CHARS = 380;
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
  if (b.visual) return { steps: Number(b.visual.props.steps ?? 0), items, text: true, concealed: false };
  if (ONE_ITEM_TYPES.includes(b.type)) return { steps: 0, items, text: true, concealed: false };
  const own = items ? items : b.compare ? 2 : 0;
  const gate = onAction ? 1 : 0;
  return { steps: own + gate, items: Math.max(0, Math.min(items, step - gate)), text: step >= gate, concealed: onAction && step === 0 };
}
export const stepCount = (b?: Block) => (b ? reveal(b, 0).steps : 0);

/* ---------- Проекции по ролям ---------- */

export interface Join { code: string; url: string }

/** Публичная проекция блока: без конспекта, без будущих пунктов, без скрытых подробностей. */
export function publicBlock(b: Block, s: Pick<SessionState, 'stage' | 'runs'>, forPhones = false): Block {
  const run = s.runs[b.id];
  const st = s.stage.blockId === b.id ? s.stage : { item: null, step: 0 };
  const r = reveal(b, st.step);
  const items = !b.items ? undefined
    : ONE_ITEM_TYPES.includes(b.type) ? (forPhones ? [] : st.item != null && b.items[st.item] != null ? [b.items[st.item]] : [])
    : b.items.slice(0, r.items);
  const hide = r.concealed;
  return {
    id: b.id, type: b.type, visibility: b.visibility, title: '', body: '',
    heading: b.heading, text: hide || !r.text ? undefined : b.text, ref: b.ref,
    verses: hide ? undefined : b.verses, items: hide ? [] : items, compare: hide ? undefined : b.compare,
    media: hide ? undefined : b.media, visual: b.visual, sources: undefined,
    activity: b.activity && publicActivity(b.activity, !!run?.extraShown, run?.rounds[run.round]?.node),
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

const revealed = (p: Phase) => p === 'results' || p === 'extra';

function runView(b: Block, s: SessionState): RunView | null {
  if (!b.activity) return null;
  const run = s.runs[b.id];
  if (!run) return { phase: 'ready', round: 0, rounds: [b.activity.rounds?.[0]], count: 0, results: null, extraShown: false };
  return {
    phase: run.phase, round: run.round, rounds: run.rounds.map((r) => r.label), extraShown: run.extraShown,
    count: new Set(run.rounds[run.round].responses.map((r) => r.pid)).size,
    results: revealed(run.phase) ? runResults(b, run, true) : null,
  };
}

export interface ScreenView {
  code: string; status: SessionState['status']; mode: SessionState['mode']; blackout: boolean; phones: boolean;
  meta: { title: string; subtitle: string; ref: string; theme: Meeting['theme']; outline: Meeting['outline'] };
  stage: Stage; block: Block | null; run: RunView | null; section: ReturnType<typeof sectionOf>;
  online: number; join: Join; question: string | null; rev: number;
  itemInfo: { index: number; total: number } | null;
}

export function toScreen(s: SessionState, online: number, join: Join): ScreenView {
  const b = s.stage.kind === 'block' ? findBlock(s.meeting, s.stage.blockId) : undefined;
  const visible = b && onScreen(b.visibility) ? b : undefined;
  return {
    code: s.code, status: s.status, mode: s.mode, blackout: s.blackout, phones: s.phones,
    meta: { title: s.meeting.title, subtitle: s.meeting.subtitle, ref: s.meeting.ref, theme: s.meeting.theme, outline: s.meeting.outline },
    stage: s.stage, block: visible ? publicBlock(visible, s) : null, run: visible ? runView(visible, s) : null,
    section: sectionOf(s.meeting, b?.id), online, join, rev: s.rev,
    question: s.questions.find((q) => q.status === 'shown')?.text ?? null,
    itemInfo: visible && ONE_ITEM_TYPES.includes(visible.type) && s.stage.item != null ? { index: s.stage.item, total: visible.items?.length ?? 0 } : null,
  };
}

export interface ParticipantView {
  status: SessionState['status']; mode: SessionState['mode'];
  meta: { title: string; ref: string; theme: Meeting['theme'] };
  block: Block | null; run: (RunView & { mine: any[]; prev: any | null; resultsOnPhones: boolean }) | null;
  nick?: string; rev: number;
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
    run = { ...v, results: onPh ? v.results : null, mine, prev, resultsOnPhones: onPh };
  }
  return {
    status: s.status, mode: s.mode,
    meta: { title: s.meeting.title, ref: s.meeting.ref, theme: s.meeting.theme },
    block: visible ? publicBlock(visible, s, true) : null, run,
    nick: s.participants[pid]?.nick, rev: s.rev,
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
