// Реестр визуальных компонентов. Новый компонент: файл в src/visuals + строка здесь (см. .claude-data/docs/ACTIVITIES.md).
// Конспекты ссылаются на компоненты только по ключу — пользовательский код никогда не исполняется.
import type { VisualDef } from './types.ts';
import { mullerLyer } from './MullerLyer.tsx';
import { orbit } from './Orbit.tsx';
import { direction } from './Direction.tsx';
import { converge } from './Converge.tsx';
import { passageMap } from './PassageMap.tsx';

export const VISUALS: Record<string, VisualDef> = {
  'muller-lyer': mullerLyer,
  orbit,
  direction,
  converge,
  'passage-map': passageMap,
};

export type { VisualCtx, VisualDef, PhoneCtx } from './types.ts';
