# CLAUDE.md — «Встреча»

Платформа для интерактивных христианских молодёжных встреч (баптистская традиция). Весь интерфейс и содержимое — **на русском**.

## Быстрые команды

```bash
npm run dev          # API :3000 + Vite :5173
npm run check        # tsc
npm test             # node:test, tests/unit
npm run build && npm run test:e2e   # Playwright, сервер на :3199 с .e2e-data
```

Сервер запускается Node напрямую из TypeScript (`node server/index.ts`): только стираемый синтаксис (без enum, namespace, parameter properties), импорты с расширением `.ts`, `import type` для типов.

## Где что

- `shared/schema.ts` — единственный источник схемы данных (zod → типы). Меняете модель — меняйте здесь.
- `shared/session.ts` — редьюсер команд ведущего, правила раскрытия `reveal()`, проекции `toScreen`/`toParticipant`, `submitAnswer`. Вся логика живой встречи — только здесь (её же использует клиентский предпросмотр).
- `shared/activities.ts` — проверка ответов, подсчёт результатов, скрытие нераскрытого.
- `server/index.ts` — маршруты API, права, SSE. `server/store.ts` — файлы.
- `src/stage/Stage.tsx` — все слайды презентации. `src/visuals/` — реестр уникальных компонентов.
- `content/meetings/*.json` — подготовленные встречи; `content/sources/*.md` — оригиналы конспектов.

## Правила

- Конспект ведущего (`block.body`) и всё нераскрытое не должны попадать в публичные проекции. Любая новая публичная информация — через `publicBlock`/`publicActivity`; добавляйте проверку в `tests/unit/core.test.ts`.
- Права проверяются на сервере, а не скрытием кнопок.
- Не исполнять код из импортированных конспектов: визуальные компоненты только из реестра `src/visuals/index.ts`.
- Не изобретать стихи, цитаты и источники. Непроверенный источник → `verified: false`.
- Не добавлять баллы, рейтинги и «правильные ответы» участникам.
- Новая встреча по конспекту — строго по `.claude-data/docs/MEETING_CREATION.md`.
- Новый вид активности или визуал — по `.claude-data/docs/ACTIVITIES.md`.
- Стили: токены `.claude-data/docs/DESIGN_SYSTEM.md`; на холсте — только переменные темы `--t-*`.
- После изменений: `npm run check && npm test`, для UI — `npm run build && npm run test:e2e`.
