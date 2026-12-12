// Единая схема данных: zod-схемы — источник и типов, и валидации импорта.
import { z } from 'zod';

export const uid = () => Math.random().toString(36).slice(2, 10);

/* ---------- Типы блоков ---------- */

export const BLOCK_TYPES = [
  'heading', 'text', 'leader', 'scripture', 'quote', 'scripture-questions', 'discussion-questions',
  'statement', 'big-idea', 'transition', 'image', 'video', 'audio', 'slide', 'diagram', 'interactive',
  'practice', 'activity', 'reflection', 'prayer', 'conclusion', 'note',
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export const BLOCK_LABELS: Record<BlockType, string> = {
  heading: 'Заголовок',
  text: 'Текст',
  leader: 'Текст ведущего',
  scripture: 'Библейский отрывок',
  quote: 'Цитата',
  'scripture-questions': 'Вопросы по Писанию',
  'discussion-questions': 'Вопросы для дискуссии',
  statement: 'Утверждение для спора',
  'big-idea': 'Основная мысль',
  transition: 'Переход',
  image: 'Изображение',
  video: 'Видео',
  audio: 'Аудио',
  slide: 'Слайд',
  diagram: 'Визуальная схема',
  interactive: 'Интерактивная иллюстрация',
  practice: 'Практическое задание',
  activity: 'Активность',
  reflection: 'Личное размышление',
  prayer: 'Молитва',
  conclusion: 'Заключение',
  note: 'Заметка ведущего',
};

/** Типы, у которых items — отдельные вопросы (показываются по одному). Остальные раскрывают items по шагам. */
export const ONE_ITEM_TYPES: BlockType[] = ['scripture-questions', 'discussion-questions'];
/** Типы с «кульминацией»: сначала по шагам items, затем text. */
export const PUNCHLINE_TYPES: BlockType[] = ['big-idea', 'conclusion'];

export const VISIBILITY = ['leader', 'screen', 'participants', 'both', 'on-action'] as const;
export type Visibility = (typeof VISIBILITY)[number];
export const VISIBILITY_LABELS: Record<Visibility, string> = {
  leader: 'Только ведущему',
  screen: 'Только на презентации',
  participants: 'Только участникам',
  both: 'Презентация и участники',
  'on-action': 'После действия ведущего',
};
export const onScreen = (v: Visibility) => v === 'screen' || v === 'both' || v === 'on-action';
export const onPhones = (v: Visibility) => v === 'participants' || v === 'both' || v === 'on-action';

/* ---------- Активности ---------- */

export const ACTIVITY_KINDS = [
  'poll', 'agree', 'scale', 'text', 'wordcloud', 'sort', 'rank', 'dilemma', 'branch', 'board', 'reflection', 'discussion',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const ACTIVITY_LABELS: Record<ActivityKind, string> = {
  poll: 'Голосование',
  agree: 'Согласен / не согласен',
  scale: 'Шкала мнений',
  text: 'Анонимные ответы',
  wordcloud: 'Облако слов',
  sort: 'Сортировка карточек',
  rank: 'Расстановка приоритетов',
  dilemma: 'Жизненная ситуация',
  branch: 'Ветвящийся сценарий',
  board: 'Совместная доска',
  reflection: 'Личное размышление',
  discussion: 'Обсуждение без телефонов',
};
export const AGREE_OPTIONS = ['Согласен', 'Не согласен', 'Не уверен'];

const common = {
  prompt: z.string().default(''),
  /** Дополнительная информация, раскрываемая ведущим (фаза «extra»). Скрыта до раскрытия. */
  extra: z.string().optional(),
  /** Подпись кнопки раскрытия доп. информации у ведущего, например «Проверить ответ». */
  extraLabel: z.string().optional(),
  /** Подписи раундов. Больше одной — многоэтапная активность (до/после). */
  rounds: z.array(z.string()).optional(),
  /** Показывать результаты на телефонах после раскрытия. */
  resultsOnPhones: z.boolean().default(true),
};

export const Activity = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('poll'), ...common, options: z.array(z.string()).min(2), multi: z.boolean().default(false) }),
  z.object({ kind: z.literal('agree'), ...common }),
  z.object({
    kind: z.literal('scale'), ...common,
    min: z.number().int().default(1), max: z.number().int().default(5),
    minLabel: z.string().default(''), maxLabel: z.string().default(''),
  }),
  z.object({ kind: z.literal('text'), ...common, maxLength: z.number().int().max(500).default(280) }),
  z.object({ kind: z.literal('wordcloud'), ...common, maxWords: z.number().int().min(1).max(5).default(3) }),
  z.object({
    kind: z.literal('sort'), ...common,
    categories: z.array(z.string()).min(2),
    cards: z.array(z.object({ id: z.string(), text: z.string(), detail: z.string().optional() })).min(1),
  }),
  z.object({ kind: z.literal('rank'), ...common, items: z.array(z.string()).min(2) }),
  z.object({
    kind: z.literal('dilemma'), ...common,
    situation: z.string().default(''),
    options: z.array(z.object({ text: z.string(), consequence: z.string().optional() })).min(2),
  }),
  z.object({
    kind: z.literal('branch'), ...common,
    start: z.string(),
    nodes: z.array(z.object({
      id: z.string(), title: z.string().optional(), text: z.string(),
      choices: z.array(z.object({ label: z.string(), next: z.string().optional() })),
    })).min(1),
  }),
  z.object({ kind: z.literal('board'), ...common, columns: z.array(z.string()).min(1), perPerson: z.number().int().min(1).max(10).default(3) }),
  z.object({ kind: z.literal('reflection'), ...common }),
  z.object({ kind: z.literal('discussion'), ...common }),
]);
export type Activity = z.infer<typeof Activity>;

/* ---------- Блоки, секции, встреча ---------- */

export const Source = z.object({
  title: z.string(),
  author: z.string().optional(),
  url: z.string().optional(),
  note: z.string().optional(),
  /** Проверено: источник найден и соответствует ссылке. false → «требует проверки». */
  verified: z.boolean().default(false),
});
export type Source = z.infer<typeof Source>;

const Side = z.object({ title: z.string(), text: z.string().optional(), items: z.array(z.string()).optional() });

export const Block = z.object({
  id: z.string(),
  type: z.enum(BLOCK_TYPES),
  visibility: z.enum(VISIBILITY).default('screen'),
  /** Подпись блока в конспекте ведущего. */
  title: z.string().default(''),
  /** Полный текст конспекта. Никогда не уходит на экран или телефоны. */
  body: z.string().default(''),
  /* Публичная часть — только то, что ведущий решил показывать. */
  heading: z.string().optional(),
  text: z.string().optional(),
  ref: z.string().optional(),
  verses: z.array(z.object({ n: z.string(), text: z.string() })).optional(),
  items: z.array(z.string()).optional(),
  compare: z.object({ left: Side, right: Side }).optional(),
  media: z.object({
    kind: z.enum(['image', 'video', 'audio']), url: z.string(), alt: z.string().optional(), caption: z.string().optional(),
    /** Размер исходного файла в пикселях: место под картинку резервируется заранее. */
    width: z.number().int().positive().optional(), height: z.number().int().positive().optional(),
    /** photo — фотография (допустим аккуратный кадр); graphic — схема или картинка с информацией (показывается целиком). */
    role: z.enum(['photo', 'graphic']).optional(),
    /** Точка фокуса фотографии при кадрировании, CSS object-position, например «50% 40%». */
    focus: z.string().regex(/^\d{1,3}% \d{1,3}%$/).optional(),
    /** Субтитры WebVTT (адрес файла) и текстовая расшифровка для видео и аудио. */
    track: z.string().optional(), transcript: z.string().optional(),
  }).optional(),
  /** Зарегистрированный визуальный компонент (src/visuals). Произвольный код не исполняется. */
  visual: z.object({ key: z.string(), props: z.record(z.string(), z.unknown()).default({}) }).optional(),
  activity: Activity.optional(),
  sources: z.array(Source).optional(),
  /** Происхождение текста Писания (перевод, редакция) — публичная пометка, показывается рядом с текстом. */
  provenance: z.string().optional(),
  collapsed: z.boolean().optional(),
});
export type Block = z.infer<typeof Block>;

export const Section = z.object({
  id: z.string(),
  title: z.string(),
  ref: z.string().optional(),
  blocks: z.array(Block).default([]),
});
export type Section = z.infer<typeof Section>;

const Palette = z.object({
  bg: z.string(), fg: z.string(), muted: z.string(), line: z.string(),
  accent: z.string(), accent2: z.string(), surface: z.string(),
});
export type Palette = z.infer<typeof Palette>;

export const Theme = z.object({
  display: z.enum(['literata', 'onest', 'mono']).default('literata'),
  dark: Palette,
  light: Palette.optional(),
  /** Мотив оформления экрана: линейка, сетка или без мотива. */
  motif: z.enum(['rule', 'grid', 'none']).default('none'),
});
export type Theme = z.infer<typeof Theme>;

export const DEFAULT_THEME: Theme = {
  display: 'onest',
  motif: 'none',
  dark: { bg: '#101113', fg: '#f1efe9', muted: '#8d8f96', line: '#2b2d33', accent: '#ff6a3d', accent2: '#e8c26a', surface: '#17181c' },
  light: { bg: '#f4f2ec', fg: '#141416', muted: '#6b6b70', line: '#d9d5ca', accent: '#e2512a', accent2: '#a87b1c', surface: '#ebe8df' },
};

export const Meeting = z.object({
  id: z.string(),
  title: z.string().min(1),
  subtitle: z.string().default(''),
  ref: z.string().default(''),
  summary: z.string().default(''),
  bigIdea: z.string().default(''),
  /** Ключевые мысли по отрывкам (таблица из конспекта). */
  outline: z.array(z.object({ ref: z.string(), idea: z.string() })).default([]),
  durationMin: z.number().int().min(0).default(60),
  status: z.enum(['draft', 'ready']).default('draft'),
  archived: z.boolean().default(false),
  series: z.string().default(''),
  topics: z.array(z.string()).default([]),
  books: z.array(z.string()).default([]),
  /** id блока «Библейский отрывок» с основным текстом встречи (читалка участника). Без поля — блок с той же ссылкой, что ref. */
  mainPassage: z.string().optional(),
  /** Обложка для библиотеки (необязательно). Без неё карточка рисует обложку из темы. */
  cover: z.object({ url: z.string(), alt: z.string().default('') }).optional(),
  theme: Theme.default(DEFAULT_THEME),
  sections: z.array(Section).default([]),
  /** Исходный конспект без изменений. */
  source: z.string().default(''),
  createdAt: z.string().default(() => new Date().toISOString()),
  updatedAt: z.string().default(() => new Date().toISOString()),
});
export type Meeting = z.infer<typeof Meeting>;

export const blankMeeting = (title = 'Новая встреча'): Meeting => Meeting.parse({
  id: uid(), title, sections: [{ id: uid(), title: 'Вступление', blocks: [] }],
});

export const newBlock = (type: BlockType): Block => Block.parse({
  id: uid(), type,
  visibility: type === 'leader' || type === 'note' || type === 'transition' ? 'leader'
    : type === 'reflection' ? 'participants' : type === 'activity' || type === 'practice' ? 'both' : 'screen',
  ...(type === 'activity' ? { activity: { kind: 'poll', prompt: '', options: ['Вариант 1', 'Вариант 2'] } } : {}),
  ...(type === 'reflection' ? { activity: { kind: 'reflection', prompt: '' } } : {}),
});

export const allBlocks = (m: Pick<Meeting, 'sections'>) => m.sections.flatMap((s) => s.blocks);
export function meetingStats(m: Pick<Meeting, 'sections'>) {
  const blocks = allBlocks(m);
  const kinds = blocks.map((b) => b.activity?.kind);
  return {
    sections: m.sections.length, blocks: blocks.length,
    /** Задания, на которые участники отвечают (голосование, сортировка, ситуации…). */
    responses: kinds.filter((k) => k && k !== 'reflection' && k !== 'discussion').length,
    reflections: kinds.filter((k) => k === 'reflection').length,
    visuals: blocks.filter((b) => b.visual).length,
  };
}
