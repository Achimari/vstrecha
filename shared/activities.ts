// Движок активностей: проверка ответов, подсчёт результатов, публичная проекция определения.
// Используется сервером (авторитетно) и клиентом (предпросмотр). Логика — только здесь.
import { AGREE_OPTIONS, type Activity, type Meeting } from './schema.ts';
import { meetingVisualIssues } from './visuals.ts';

export type ModStatus = 'pending' | 'approved' | 'hidden';
export interface Resp { id: string; pid: string; at: number; answer: any; status?: ModStatus }

/** Виды, ответы которых — свободный текст и требуют модерации перед показом. */
export const MODERATED = new Set<Activity['kind']>(['text', 'wordcloud', 'board']);
/** Виды без отправки на сервер. */
export const NO_SUBMIT = new Set<Activity['kind']>(['reflection', 'discussion']);
/** Шкала: целые границы от −100 до 100, минимум меньше максимума, не больше 21 значения — всё помещается на телефоне. */
export const SCALE = { lo: -100, hi: 100, values: 21 };
export function scaleIssue(a: { min: number; max: number }): string | null {
  if (!Number.isSafeInteger(a.min) || !Number.isSafeInteger(a.max)) return 'границы шкалы — целые числа';
  if (a.min < SCALE.lo || a.max > SCALE.hi) return `границы шкалы — от ${SCALE.lo} до ${SCALE.hi}`;
  if (a.max <= a.min) return 'максимум должен быть больше минимума';
  if (a.max - a.min + 1 > SCALE.values) return `не больше ${SCALE.values} значений на шкале`;
  return null;
}
const scaleOk = (a: { min: number; max: number }) => !scaleIssue(a);

/**
 * Проверка перед сохранением и запуском: то, что схема данных принимает, но что сломает показ.
 * Параметры визуальных компонентов (по контракту ключа) и диапазоны шкал. Старые файлы при этом читаются как есть.
 */
export function meetingIssues(m: Pick<Meeting, 'sections'>): string[] {
  const out = meetingVisualIssues(m);
  for (const s of m.sections) for (const b of s.blocks) {
    if (b.activity?.kind === 'scale') { const e = scaleIssue(b.activity); if (e) out.push(`блок ${b.id} («${s.title}»): activity: ${e}`); }
  }
  return out;
}

/** Сколько ответов участник может дать в одном раунде. */
export const perRound = (a: Activity) => (a.kind === 'board' ? a.perPerson : 1);

export const optionLabels = (a: Activity, node?: string): string[] => {
  switch (a.kind) {
    case 'poll': return a.options;
    case 'agree': return AGREE_OPTIONS;
    case 'dilemma': return a.options.map((o) => o.text);
    case 'branch': return nodeOf(a, node)?.choices.map((c) => c.label) ?? [];
    default: return [];
  }
};

export const nodeOf = (a: Extract<Activity, { kind: 'branch' }>, id?: string) =>
  a.nodes.find((n) => n.id === (id ?? a.start)) ?? a.nodes[0];

const clean = (s: unknown, max: number) =>
  typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const isInt = (n: unknown, lo: number, hi: number): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;

type Valid = { ok: true; value: any } | { ok: false; error: string };
const bad = (error: string): Valid => ({ ok: false, error });

/** Проверяет и нормализует ответ. Сервер принимает только то, что прошло здесь. */
export function validateAnswer(a: Activity, ans: any, node?: string): Valid {
  if (!ans || typeof ans !== 'object') return bad('Пустой ответ');
  switch (a.kind) {
    case 'poll': {
      const c = ans.choice;
      if (!Array.isArray(c) || c.length < 1 || new Set(c).size !== c.length) return bad('Выберите вариант');
      if (!a.multi && c.length !== 1) return bad('Можно выбрать только один вариант');
      if (!c.every((i) => isInt(i, 0, a.options.length - 1))) return bad('Неизвестный вариант');
      return { ok: true, value: { choice: [...c].sort((x, y) => x - y) } };
    }
    case 'agree':
    case 'dilemma':
    case 'branch': {
      const n = optionLabels(a, node).length;
      return isInt(ans.choice, 0, n - 1) ? { ok: true, value: { choice: ans.choice } } : bad('Выберите вариант');
    }
    case 'scale':
      return scaleOk(a) && isInt(ans.value, a.min, a.max) ? { ok: true, value: { value: ans.value } } : bad('Выберите значение на шкале');
    case 'text': {
      const text = clean(ans.text, a.maxLength);
      return text ? { ok: true, value: { text } } : bad('Напишите ответ');
    }
    case 'wordcloud': {
      const words = (Array.isArray(ans.words) ? ans.words : [])
        .map((w: unknown) => clean(w, 32).toLowerCase()).filter(Boolean).slice(0, a.maxWords);
      return words.length ? { ok: true, value: { words: [...new Set(words)] } } : bad('Напишите хотя бы одно слово');
    }
    case 'sort': {
      const p = ans.placement;
      if (!p || typeof p !== 'object') return bad('Распределите карточки');
      const value: Record<string, number> = {};
      for (const card of a.cards) {
        if (!isInt(p[card.id], 0, a.categories.length - 1)) return bad('Распределите все карточки');
        value[card.id] = p[card.id];
      }
      return { ok: true, value: { placement: value } };
    }
    case 'rank': {
      const o = ans.order;
      const n = a.items.length;
      if (!Array.isArray(o) || o.length !== n || new Set(o).size !== n || !o.every((i) => isInt(i, 0, n - 1)))
        return bad('Расставьте все пункты по порядку');
      return { ok: true, value: { order: o } };
    }
    case 'board': {
      const text = clean(ans.text, 200);
      if (!isInt(ans.column, 0, a.columns.length - 1)) return bad('Выберите колонку');
      return text ? { ok: true, value: { column: ans.column, text } } : bad('Напишите текст заметки');
    }
    case 'reflection':
    case 'discussion':
      return bad('Эта активность не требует отправки ответа');
  }
}

/* ---------- Результаты ---------- */

export type Results =
  | { type: 'counts'; labels: string[]; counts: number[]; total: number }
  | { type: 'scale'; min: number; max: number; minLabel: string; maxLabel: string; counts: number[]; mean: number | null; total: number }
  | { type: 'texts'; columns?: string[]; items: { id: string; text: string; column?: number; status: ModStatus }[]; total: number }
  | { type: 'words'; words: { word: string; count: number }[]; total: number }
  | { type: 'sort'; categories: string[]; cards: { id: string; text: string; counts: number[] }[]; total: number }
  | { type: 'rank'; items: { label: string; avg: number; firsts: number }[]; total: number }
  | { type: 'none'; total: number };

/** Считает результаты раунда. publicOnly — только одобренные модератором тексты. */
export function aggregate(a: Activity, responses: Resp[], node?: string, publicOnly = false): Results {
  const total = new Set(responses.map((r) => r.pid)).size;
  const visible = publicOnly ? responses.filter((r) => r.status === 'approved') : responses;
  switch (a.kind) {
    case 'poll':
    case 'agree':
    case 'dilemma':
    case 'branch': {
      const labels = optionLabels(a, node);
      const counts = labels.map(() => 0);
      for (const r of responses) {
        const c = r.answer.choice;
        for (const i of Array.isArray(c) ? c : [c]) if (counts[i] !== undefined) counts[i]++;
      }
      return { type: 'counts', labels, counts, total };
    }
    case 'scale': {
      // Повреждённая шкала из старого файла не должна ронять подсчёт (отрицательная или огромная длина).
      const counts = Array.from({ length: scaleOk(a) ? a.max - a.min + 1 : 0 }, () => 0);
      let sum = 0;
      for (const r of responses) { counts[r.answer.value - a.min]++; sum += r.answer.value; }
      return { type: 'scale', min: a.min, max: a.max, minLabel: a.minLabel, maxLabel: a.maxLabel, counts, mean: responses.length ? sum / responses.length : null, total };
    }
    case 'text':
    case 'board':
      return {
        type: 'texts', columns: a.kind === 'board' ? a.columns : undefined, total,
        items: visible.map((r) => ({ id: r.id, text: r.answer.text, column: r.answer.column, status: r.status ?? 'pending' })),
      };
    case 'wordcloud': {
      const freq = new Map<string, number>();
      for (const r of visible) for (const w of r.answer.words as string[]) freq.set(w, (freq.get(w) ?? 0) + 1);
      return { type: 'words', words: [...freq].map(([word, count]) => ({ word, count })).sort((x, y) => y.count - x.count).slice(0, 60), total };
    }
    case 'sort':
      return {
        type: 'sort', categories: a.categories, total,
        cards: a.cards.map((c) => {
          const counts = a.categories.map(() => 0);
          for (const r of responses) { const i = r.answer.placement[c.id]; if (counts[i] !== undefined) counts[i]++; }
          return { id: c.id, text: c.text, counts };
        }),
      };
    case 'rank':
      return {
        type: 'rank', total,
        items: a.items.map((label, i) => {
          const pos = responses.map((r) => (r.answer.order as number[]).indexOf(i));
          return { label, avg: pos.length ? pos.reduce((x, y) => x + y, 0) / pos.length + 1 : 0, firsts: pos.filter((p) => p === 0).length };
        }).sort((x, y) => (x.avg || 99) - (y.avg || 99)),
      };
    default:
      return { type: 'none', total };
  }
}

/** Определение активности без скрытого до раскрытия содержимого (доп. информация, подробности, последствия). */
export function publicActivity(a: Activity, revealed: boolean, node?: string): Activity {
  const base = { ...a, extra: revealed ? a.extra : undefined };
  switch (base.kind) {
    case 'sort': return { ...base, cards: base.cards.map((c) => ({ ...c, detail: revealed ? c.detail : undefined })) };
    case 'dilemma': return { ...base, options: base.options.map((o) => ({ ...o, consequence: revealed ? o.consequence : undefined })) };
    case 'branch': { const n = nodeOf(base, node); return { ...base, start: n.id, nodes: [n] }; }
    default: return base;
  }
}
