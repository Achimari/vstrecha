import type { FC } from 'react';
import type { Block } from '../../shared/schema.ts';
import type { RunView, ScreenView } from '../../shared/session.ts';

/** Всё, что получает визуальный компонент. Состояние меняет только ведущий (шаги и state). */
export interface VisualCtx {
  block: Block;
  props: any;
  /** Шаг раскрытия (стрелки ← → у ведущего). */
  step: number;
  /** Произвольное состояние, которое ведущий меняет через Controls (команда visual). */
  state: Record<string, unknown>;
  run: RunView | null;
  meta: ScreenView['meta'];
}

export interface VisualDef {
  label: string;
  description: string;
  /** Пример props для редактора. steps — число шагов раскрытия. */
  example: Record<string, unknown>;
  Screen: FC<VisualCtx>;
  /** Необязательный вид на телефоне участника. */
  Phone?: FC<VisualCtx>;
  /** Необязательные дополнительные элементы управления у ведущего. */
  Controls?: FC<{ props: any; state: Record<string, unknown>; send: (patch: Record<string, string | number | boolean | null>) => void }>;
}
