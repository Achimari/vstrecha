# Mobile and UI/UX fixes: results

Date: 2026-12-05. Branch: `main`. Nothing has been committed, pushed or deployed.

## Checks

| Command | Result |
|---|---|
| `npm run check` (tsc) | passes |
| `npm test` | 37/37 pass: 29 existing + 8 in `tests/unit/privacy.test.ts`; `core.test.ts` also gains a check for the reader projection |
| `npm run build` | passes |
| `npm run test:e2e` | 15/15 pass: 6 existing (none weakened) + 9 in `tests/e2e/mobile.spec.ts` |

Every e2e run used the Playwright server on :3199 with a fresh `.e2e-data`. No run touched `data/` or any live session.

### The 9 new e2e scenarios (`tests/e2e/mobile.spec.ts`)
1. **Reader in every state.** The reader opens in waiting, live, reflection, task, paused and ended. It shows 21 verses and their source.
   - Focus moves into the dialog and returns to the button. Escape and browser Back both close it; Back leaves the URL unchanged.
   - Page scroll and reader scroll are both kept, and the reflection draft survives.
   - A task that opens while reading shows a notice with «К заданию».
   - Reading leaves the session `rev` unchanged and does not affect another participant.
   - `/passage` returns 403 without a token. With a token it returns only `{ref, verses, provenance}`.
2. **Scroll on a new task.** If the phone is scrolled to 1500 px in the passage, the new task opens at its heading (scrollY < 40). Another participant's answer does not move the scroll. The send button sits above the bottom history bar.
3. **Leader privacy.** The leader payload contains no participant nickname, no token and no `participants`/`nicks`. Responses carry the tag `r0` instead of an id.
4. **Editor saves.** Navigating away immediately (brand link) and pressing «Начать» immediately both keep the edit.
   - Network failure: an alert appears; «Повторить сохранение» succeeds.
   - 409 conflict: the alert offers «Сохранить мою версию поверх» and «Скачать мою версию».
5. **Widths 320, 360, 390, 430, 768, 1024, 1366 and 1440.** Checked on the library, outline, editor, leader and preview pages.
   - No horizontal scroll.
   - No visible interactive element sits outside the viewport.
   - Library filters collapse on phones.
   - On a touch screen, buttons are at least 44 px.
6. **Keyboard.**
   - Menu: arrow keys work, and Escape returns focus to the trigger.
   - Poll options are native radios, operable with Space and arrows.
   - An editor block expands with Enter and moves through its menu without drag-and-drop.
7. **Failures.** The library on 503 shows an error and «Повторить». A phone that goes offline shows the banner «Связь потеряна» and a "last known state" marker, then recovers when the network returns.
8. **Media and motion.**
   - The portrait photo is cropped to no taller than a square, with alt text.
   - There is no «NN / 00» counter.
   - With reduced motion, the connection indicator does not animate.
   - A 404 image shows its description and «Повторить», which works.
9. **Short screens and zoom.** Checked at 320×568 (DPR 2), 390×500 (DPR 3, roughly an open keyboard) and 640×400 (1280×800 at 200%).
   - The task and its send button fit on screen.
   - The reader's close button stays inside the viewport.
   - The leader's «Дальше» button is visible.

## Status of findings

| ID | Status | What was done |
|---|---|---|
| UX-01 | Fixed | The phone no longer embeds a shrunken projector canvas. Sections use their own layout: counter, h1, reference, step indicator, then the photo. |
| UX-02 | Fixed | Phone renderers for PassageMap, Orbit, Direction, Converge and MullerLyer are HTML. Labels are ≥16 px, secondary text ≥14 px, and they follow the projector's reveal steps. |
| UX-03 | Fixed | The counter «Отрывок N из M» comes from `outlineCount` and is only shown when valid. |
| UX-04 | Fixed | `media.role/width/height/focus` added. A photo is cropped to no taller than a square around `focus`. A graphic is shown in full with «Открыть изображение». Captions, alt text, loading, error and retry states added. |
| UX-05 | Disclosed | The only cover on disk is 458×200; no higher-resolution source exists. I did not upscale it or create a new one. Fix: supply an original ≥1200 px wide. |
| UX-06 | Fixed | See the reader section below. |
| UX-07 | Fixed | Outline: secondary actions move into «Ещё» at ≤1024 px, and the topbar becomes two rows at ≤720 px. |
| UX-08 | Fixed | Editor: no overflow at 320–1440 (it did overflow at 768–950 px; found by the new test). |
| UX-09 | Fixed | Section fields are stacked (on narrow screens the title is full width and the action buttons get their own row). Tabs wrap. The block-type picker is capped at `min(480px, 100vw − 32px)`. |
| UX-10 | Fixed | The import dialog is stacked; the file button is full width on phones. |
| UX-11 | Fixed | Leader at ≤860 px: a «Конспект / Экран и ответы» switch and a sticky bottom bar with «Дальше». Touch targets are 44 px. |
| UX-12 | Fixed | Scroll position is stored per view key. A new live view starts at the top; returning to a history item restores its position. |
| UX-13 | Fixed | `bottom: 67px` replaced by `--dock-h`, measured with ResizeObserver. Safe-area insets and `scroll-padding` are handled. |
| UX-14 | Fixed | Pending edits are saved before internal navigation and before «Начать». Save failures and conflicts have recovery actions. `beforeunload` plus a keepalive save. The `baseUpdatedAt` contract is kept. |
| UX-15 | Fixed | `PageState` (loading, error, 404, offline, «Повторить») on every page. The leader check no longer treats an error as success. |
| UX-16 | Fixed | Connection states are distinct (connecting / lost / unavailable). On phones the `offline`/`online` events are handled too (a dropped network does not make SSE fail). Buttons are disabled while a request is in progress. Announcements go through `aria-live`. |
| UX-17 | Fixed | Every phone field has a visible label, help text and a character counter. |
| UX-18 | Fixed | Menu follows the menu-button pattern: arrows, Home/End, Escape, Tab. Choice uses native radios/checkboxes. Editor blocks have a toggle button plus «Переместить выше/ниже». |
| UX-19 | Fixed | Skip link, focus moves to `#main` on route change, `document.title` set, one h1 per page, dialogs named. |
| UX-20 | Fixed | `prefers-reduced-motion` now also covers the phone loops, the live dot, menu/dialog/toast animations and the spinner. |
| UX-21 | Fixed | `--fg-4` raised from #57585e (2.7:1) to #6b6c72 (3.7:1) and kept only for icons. Meaningful text uses `--fg-3` (4.7:1). |
| UX-22 | Fixed | `leaderView` no longer includes `participants`, `history`, nicknames, or question `pid`. Responses use per-round tags. The participant-facing copy now says that the server keeps the link between an answer and a phone until the data is deleted. |
| UX-23 | Fixed | Filters persist in sessionStorage, have a «Сбросить фильтры» button and distinct empty states, and collapse on phones (the collapsing was broken by CSS order; found by the screenshots). |
| UX-24 | Fixed | The Preview toolbar is a separate bar below the slide and shows a short status on phones. |
| UX-25 | Fixed (code), not covered by e2e | Video and audio on phones: controls, `playsinline`, captions `track`, a transcript in `<details>`, an error fallback, no autoplay. The seed meeting has no video or audio, so no e2e scenario covers them. |
| UX-26 | Fixed | 8 unit tests and 9 e2e tests added. Assertions in existing tests were not weakened. |

## The Bible reader (UX-06)
- A «Библейский текст» button sits in the sticky phone header in every state; the ended screen has its own button. The leader workspace and the outline have «Читать текст» next to the reference.
- **Which passage it shows.**
  - `meeting.mainPassage` is optional and can be set in the editor's details.
  - Fallback: the first `scripture` block visible to participants whose reference equals `meeting.ref`.
  - If the designated passage is hidden or invalid, the reader shows nothing rather than substituting another passage.
- **Data source.** `GET /live/:code/passage?token=` requires a participant token and reads only from the session snapshot.
- **Provenance.** In the seed meeting it reads: «Ст. 1–2 — Синодальный перевод; ст. 3–21 — в редакции конспекта встречи». If a block has no provenance, the reader says «Текст из материалов встречи». Missing verses are listed, never filled in.
- **Accessibility.** Native `<dialog>`; focus moves to «Закрыть» and returns to the opener. Escape and Back close it; draft and scroll are kept; A−/A+ text size is remembered.

## Limits of this verification
- **WebKit not run.** Playwright 1.65.1 needs `webkit-2388`; only 2336 and 2342 are installed, and I did not download a browser. Everything was checked in Chromium with iPhone 13 emulation and the DPR variants listed above.
- **No real-device testing.** Not checked: iOS Safari or Android, the virtual keyboard (simulated with a 500 px tall viewport), VoiceOver/TalkBack.
- **200% zoom is approximated** by the matching CSS viewport (640×400) rather than real browser zoom.
- **44 px touch targets** follow Apple HIG. WCAG 2.2 AA only requires 24 px.
- **Light projector palette.** The accent on the light background is 3.9:1. That passes for large projector text (≥26 px, needs 3:1); phones always use the dark palette.
- **Seed file and data.**
  - `content/meetings/v-chem-pravda-brat.json` (the seed) gained `mainPassage`, `provenance`, and photo dimensions and focus.
  - `data/meetings/…` is untouched. It works through the fallback, so its reader shows the neutral «Текст из материалов встречи».

## Files
- **Screenshots.**
  - `before/`: copied from the audit.
  - `after/`: 39 shots: phone at 390 in every state, plus library, outline and editor at 320/360/390/430, leader at 390 and 1440, preview.
  - Script: `capture.spec.ts`.
- **New files.** `src/ui/Reader.tsx`, `src/ui/PhoneMedia.tsx`, `tests/unit/privacy.test.ts`, `tests/e2e/mobile.spec.ts`.
- **Changed.** 28 files (schema, session, server, pages, styles, visuals, `core.test.ts`, seed meeting). The documentation in `.claude-data/docs` was also updated: ARCHITECTURE, ACTIVITIES, DESIGN_SYSTEM, MEETING_CREATION.
