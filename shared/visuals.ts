// Контракты визуальных компонентов без React: проверка параметров (импорт, редактор, сервер) и публичная проекция по шагам.
// Компоненты в src/visuals получают только то, что вернула revealVisual, — нераскрытое не уходит ни на экран, ни на телефоны.
import { z } from 'zod';

const str = z.string().max(400);
const Side = z.object({ ref: str.optional(), original: str.optional(), text: str.optional() });

/** Схемы параметров по ключу. steps — число шагов раскрытия; у каждого компонента свой осмысленный предел. */
export const VISUAL_SCHEMAS = {
  'muller-lyer': z.object({ steps: z.number().int().min(0).max(1).default(1), recall: z.boolean().optional() }),
  orbit: z.object({
    steps: z.number().int().min(0).max(2).default(2),
    self: str.min(1).optional(), christ: str.min(1).optional(), ring: str.optional(),
    items: z.array(str.min(1)).max(10).default([]),
    variants: z.array(z.object({ label: str.optional(), caption: str.optional() })).max(2).default([]),
  }),
  direction: z.object({
    steps: z.number().int().min(0).max(2).default(2),
    word: str.min(1), gloss: str.optional(), left: Side.optional(), right: Side.optional(), caption: str.optional(),
  }),
  converge: z.object({
    steps: z.number().int().min(1).max(11).optional(),
    center: str.min(1), caption: str.optional(),
    items: z.array(z.object({ ref: str.optional(), text: str.min(1) })).min(1).max(10),
  }).refine((p) => p.steps === undefined || p.steps === p.items.length + 1, { path: ['steps'], message: 'должно быть число пунктов + 1' }),
  'passage-map': z.object({ active: z.number().int().min(-1).max(50).default(-1) }),
} as const;
export type VisualKey = keyof typeof VISUAL_SCHEMAS;
export const VISUAL_KEYS = Object.keys(VISUAL_SCHEMAS) as VisualKey[];

type Visual = { key: string; props: Record<string, unknown> };
const known = (k: string): k is VisualKey => Object.hasOwn(VISUAL_SCHEMAS, k);

/** Ошибки параметров компонента: «props.items: …». Пусто — всё в порядке. */
export function visualIssues(v: Visual): string[] {
  if (!known(v.key)) return [`компонент «${v.key}» не зарегистрирован`];
  const r = VISUAL_SCHEMAS[v.key].safeParse(v.props);
  return r.success ? [] : r.error.issues.slice(0, 5).map((i) => `props.${i.path.join('.') || '(все)'}: ${i.message}`);
}

/** Ошибки всех визуальных компонентов встречи, с указанием блока. Используется сервером при сохранении и запуске. */
export function meetingVisualIssues(m: { sections: { title: string; blocks: { id: string; visual?: Visual }[] }[] }): string[] {
  return m.sections.flatMap((s) => s.blocks.flatMap((b) => (b.visual ? visualIssues(b.visual).map((e) => `блок ${b.id} («${s.title}»): ${e}`) : [])));
}

function parse(v: Visual): any {
  if (!known(v.key)) return null;
  const r = VISUAL_SCHEMAS[v.key].safeParse(v.props);
  return r.success ? r.data : null;
}

/** Число шагов раскрытия. Повреждённые параметры — 0 шагов (слайд показывается без схемы). */
export function visualSteps(v: Visual): number {
  const p = parse(v);
  if (!p) return 0;
  return v.key === 'converge' ? p.steps ?? p.items.length + 1 : p.steps;
}

/**
 * Публичные параметры на шаге step: только уже раскрытое. null — компонент неизвестен или параметры повреждены
 * (тогда слайд показывается без схемы, а не роняет приложение).
 * state — выбор ведущего (у orbit — элемент в центре), его видят все, кто видит слайд.
 */
export function revealVisual(v: Visual, step: number, state: Record<string, unknown> = {}): Record<string, unknown> | null {
  const p = parse(v);
  if (!p) return null;
  switch (v.key as VisualKey) {
    case 'orbit': {
      const self = p.self ?? 'Я', christ = p.christ ?? 'Христос';
      const nodes = [self, christ, ...p.items];
      const center = typeof state.center === 'string' && nodes.includes(state.center) ? state.center : undefined;
      const open = (i: number) => i <= step || (i === 0 && center === self) || (i === 1 && center === christ);
      return { steps: p.steps, self, christ, ring: p.ring, items: p.items, variants: [0, 1].map((i) => (open(i) ? p.variants[i] ?? null : null)), center };
    }
    case 'direction':
      return {
        steps: p.steps, word: p.word, gloss: p.gloss,
        left: step >= 1 ? p.left : undefined, right: step >= 2 ? p.right : undefined, caption: step >= 2 ? p.caption : undefined,
      };
    case 'converge': {
      const n = p.items.length;
      return { steps: p.steps ?? n + 1, center: p.center, count: n, items: p.items.slice(0, Math.max(0, Math.min(step, n))), caption: step > n ? p.caption : undefined };
    }
    default:
      return p;
  }
}
