import type { FC } from 'react';
import type { Block } from '../../shared/schema.ts';
import type { ParticipantView, RunView, ScreenView } from '../../shared/session.ts';

/** Всё, что получает визуальный компонент. Состояние меняет только ведущий (шаги и state). */
export interface VisualCtx {
  block: Block;
  /** Только раскрытое к текущему шагу (revealVisual). */
  props: any;
  /** Шаг раскрытия (стрелки ← → у ведущего). */
  step: number;
  /** Произвольное состояние, которое ведущий меняет через Controls (команда visual). */
  state: Record<string, unknown>;
  run: RunView | null;
  meta: ScreenView['meta'];
}

/**
 * Вид на телефоне: своя вёрстка для узкого экрана, не уменьшенный холст 1920×1080.
 * meta — только публичная мета участника (без outline с мыслями). step — текущий шаг (или шаг записи истории).
 * props — только раскрытое к этому шагу (revealVisual в shared/visuals.ts): будущие подписи и варианты сюда не приходят.
 * Компонент всегда рисует что-то осмысленное (заголовок, раскрытую часть), а не null.
 */
export interface PhoneCtx {
  block: Block;
  props: any;
  step: number;
  run: RunView | null;
  meta: ParticipantView['meta'];
}

export interface VisualDef {
  label: string;
  description: string;
  /** Пример props для редактора. steps — число шагов раскрытия. */
  example: Record<string, unknown>;
  Screen: FC<VisualCtx>;
  /** Вид на телефоне участника. Без него телефон показывает заголовок и подсказку смотреть на экран. */
  Phone?: FC<PhoneCtx>;
  /** Phone сам выводит заголовок блока — карточка не дублирует его. */
  phoneHeading?: boolean;
  /** Необязательные дополнительные элементы управления у ведущего. */
  Controls?: FC<{ props: any; state: Record<string, unknown>; send: (patch: Record<string, string | number | boolean | null>) => void }>;
}
