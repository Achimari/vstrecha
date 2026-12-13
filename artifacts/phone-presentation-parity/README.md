# Phone participant view versus computer presentation

Compared `/j/:code` with `/screen/:code`. This audit did not change application code.

## Why they differ

The phone is a separate application view, not a responsive version of the presentation.

- The presentation receives `toScreen()` and renders `Stage.tsx`, with components for section headings, questions, conclusions, scripture pages, comparisons, and registered visuals.
- The phone receives `toParticipant()` and renders `Participant.tsx`. It chooses between `BlockView`, `PublicContent`, activity forms, local reflections, and `ReviewCard`.
- A block visible to participants uses the current participant projection. A presentation-only block can still be read on the phone through the history-backed “Сейчас на экране” fallback. Tests explicitly support this behavior despite the potentially confusing “Только на презентации” label.
- `capture()` stores the most revealed historical state. That is correct for browsing history, but that historical snapshot is also used as the phone's current presentation fallback.
- The participant projection has less navigation metadata: `step` is present, while presentation `section`, `itemInfo`, and the selected scripture verse are absent.

Different layouts, answer forms, local notes, independent history browsing, manual media playback, and the full Bible reader are intentional. Shared content and reveal timing should still agree.

## Findings

| Finding | Evidence and cause | Classification |
| --- | --- | --- |
| Final question appears early and introductory lines disappear | Existing `b8-final`, step 0: presentation has no final question; phone already shows it. At step 1 the presentation shows the first introductory line; phone omits it. `BlockView` and `ReviewCard` return `Reflection` before rendering the block's revealed content. `publicActivity()` also sends the complete reflection prompt even while the identical `block.text` is concealed. | Confirmed bug using the supplied meeting |
| Current phone content stays ahead after a backward step | In an isolated copy, change `b4-idea.visibility` to `screen`, show steps 0–4, then return to step 3. Presentation hides the final text; phone retains it under “Сейчас на экране”. `ReviewCard` uses `e.block` from the maximum historical reveal. Only visuals receive a current-step adjustment. | Confirmed bug using a supported visibility change |
| Plain section heading has weak hierarchy and irrelevant guidance | Synthetic, schema-valid `heading` block with `visibility: both`: presentation renders an `h1`; phone renders only a `.ph-kicker`, a reference, and “Обсуждаем вслух.” No primary heading is present. `PublicContent` has no dedicated heading-block renderer. The supplied meeting's `passage-map` headings do have a dedicated phone renderer. | Confirmed rendering gap for supported plain headings |
| Comparison ignores current step emphasis | Synthetic, schema-valid `compare` block, step 0: presentation right side lacks `.on` and has opacity `0.15`; phone renders both sides normally. `PublicContent` has no step input. The right side is a dimmed preview on the presentation, not absent or completely hidden. | Confirmed presentation/phone emphasis difference; preserve the intended preview semantics when fixing |
| Scripture does not identify the presentation's current passage position | Existing `b1-read`, page 0: presentation renders 3 verses; phone renders all 21. `ScriptureSlide` uses `versePages()` and `stage.item`; phone renders every `b.verses` entry and does not receive `stage.item`. | Full-text reading is intentional; lack of current page/verse context is a usability gap |
| Question and section progress is incomplete | `ScreenView` includes `section` and `itemInfo`; `ParticipantView` does not. Phone `passage-map` progress counts Bible outline passages, which is not the same as the number of meeting sections. `blockKey()` includes only block ID and activity round, so another question within the same block is not a new scrolling identity. | Confirmed contract/identity omissions in source; deep-scroll impact should receive a focused reproduction |

The original missing-question bug has already been fixed in the current source: `publicBlock()` no longer clears question items for phones. Preserve that fix and its regression tests.

## Evidence

Browser reproduction used a production build, Chromium, a desktop presentation context, and an independent iPhone 13 participant context. Server data and fixture changes were isolated in a temporary directory. The supplied meeting was not edited.

- [Observed results](findings.json)
- Final question, step 0: [presentation](01-conclusion-step0-presentation.png), [phone](01-conclusion-step0-phone.png)
- Backward step: [presentation](02-history-step-back-presentation.png), [phone](02-history-step-back-phone.png)
- Plain section: [presentation](03-generic-section-presentation.png), [phone](03-generic-section-phone.png)
- Comparison: [presentation](04-compare-presentation.png), [phone](04-compare-phone.png)

`npm run build` passed. This audit used diagnostic reproductions; no new application fixes or permanent tests were added. It did not rerun the full test suite or reproduce these new findings in WebKit. The existing Playwright configuration runs `mobile.spec.ts` only in Chromium and limits WebKit to `audit-v2.spec.ts`.

## Source map

- `shared/session.ts`: `reveal`, `publicBlock`, `toScreen`, `toParticipant`, `capture`, `historyFor`.
- `shared/activities.ts`: `publicActivity`.
- `src/pages/Participant.tsx`: `blockKey`, `Live`, `BlockView`, `PublicContent`, `ReviewCard`, `Reflection`.
- `src/stage/Stage.tsx`: `Slide`, `SectionSlide`, `ScriptureSlide`, `QuestionSlide`, `ConclusionSlide`, `CompareSlide`.
- `src/visuals/PassageMap.tsx`: intentionally distinct passage progress layout.
- `src/visuals/types.ts`: separate `Screen` and `Phone` render contracts.

The implementation task is in [claude-prompt.md](claude-prompt.md).
