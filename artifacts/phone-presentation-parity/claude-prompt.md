# Task: make the phone participant view follow the presentation's content and reveal state

Work in the Vstrecha repository. Compare `/j/:code` (phone participant) with `/screen/:code` (computer presentation). Implement and verify the fixes below. Keep the interface in Russian. Do not deploy or commit unless requested.

Read `CLAUDE.md`, `.claude-data/docs/ARCHITECTURE.md`, and this audit:
`artifacts/phone-presentation-parity/README.md`.
Browser evidence and screenshots are in the same directory; measured results are in `findings.json`.

## Goal and scope

Both views should communicate the same current public block, question, revealed text, and progression. Keep the phone's readable mobile layout, answer forms, private reflections, full Bible reader, and independent history navigation. Do not replace the phone UI with the scaled 1920×1080 presentation canvas.

The original missing-question bug is already fixed: `publicBlock()` now sends the selected question to participants instead of an empty array. Preserve that implementation and its tests. The task is to fix the remaining inconsistencies in the shared reveal contract and phone rendering paths.

## Confirmed bugs to fix

1. **Conclusion/reflection reveals content too early and drops revealed lines.**

   Reproduce with the existing `b8-final` block in `v-chem-pravda-brat`:
   - Start a session and show the block at step 0. The presentation shows the heading; the phone already shows the complete final question and reflection form.
   - At steps 1 and 2, the presentation adds the two introductory items. The phone never renders those items.
   - The final question belongs at step 3.

   Causes: `Participant.tsx` short-circuits to `Reflection` in both `BlockView` and `ReviewCard`, ignoring public `items` and their reveal sequence. `publicBlock()` conceals `text` but `publicActivity()` still sends the identical final text through `activity.prompt`.

   Fix the public data projection as well as rendering: concealed content must not leak through a duplicate field, SSE, or a fresh history snapshot. Compose the revealed block content with the reflection form so the introduction is retained. Open the reflection question/form at its actual reveal step. Preserve local drafts and normal standalone reflection behavior. Check other supported combinations of block type and `reflection`/`discussion` activity for the same bypass; change only cases you reproduce.

2. **The phone's current presentation fallback uses historical maximum reveal.**

   In an isolated meeting copy, set `b4-idea.visibility = 'screen'`. Start, show the block, reveal steps 0–4, then return to step 3. The presentation hides the final thought again. The phone still shows it with “Сейчас на экране”.

   Causes: `capture()` intentionally preserves maximum historical reveal; `Live` uses that history entry as its current presentation fallback; `ReviewCard` uses `e.block` directly. Only the visual component's step is clamped, which does not fix ordinary text/items.

   Separate the current safe presentation snapshot from the historical snapshot. Derive the current view from authoritative server state and the shared projection rules. Apply this to ordinary blocks, items, conclusions, scripture position, comparisons, visuals, and relevant activity details. History browsing should keep already revealed content; live following must match the present step, including backward navigation. Do not make history forget previously shown content. Preserve the existing read-only presentation mirror for `screen` blocks; do not silently reinterpret visibility labels or enable answering on those blocks.

3. **Plain section headings lack a proper phone rendering path.**

   Create a schema-valid plain `heading` block with `visibility: 'both'`, a heading, and an optional reference. Presentation uses `SectionSlide` with a primary heading; phone uses only `.ph-kicker` and adds “Обсуждаем вслух.”

   Give plain section headings a meaningful primary heading and the relevant reference/progress, in both the current view and history. Show discussion instructions only where appropriate. Preserve the existing dedicated `passage-map` phone view and avoid duplicate headings/images. Distinguish meeting section progress from Bible-outline passage progress: they count different things.

## Related consistency gaps to address

- **Comparison steps:** create a plain `text` block with `compare.left/right` and `visibility: 'both'`. At step 0 the presentation's right side is a dimmed preview (`opacity: 0.15`, without `.on`), while the phone treats both sides as fully current. Define and share current/preview/revealed state so phone progression communicates the same sequence. Do not describe the existing dimmed preview as completely hidden. Truly concealed content must be excluded by the server, not merely hidden with CSS. Keep unsupported future content out of history snapshots too.
- **Scripture context:** `b1-read` page 0 shows 3 verses on the presentation and all 21 on the phone. Full reading is an intended mobile feature. Preserve it and the independent Bible reader, while giving the live phone view a clear indication of the current presentation page or focused verse. Handle backward movement and verse focus. Avoid forcing the user out of manual reading or resetting their reader scroll.
- **Question/section metadata:** the phone lacks `ScreenView.itemInfo`, section context, and focused scripture item metadata. Add only the safe metadata needed for current and historical rendering. Do not send the full meeting, notes, unrevealed outline ideas, raw visual state, or private run data.
- **Question identity/scroll:** `blockKey()` currently uses only block ID and activity round. Reproduce a question change within the same block while the phone is scrolled. Include the current question in the relevant view identity so a newly displayed question starts readably. Do not reset scroll/drafts on votes, counters, reconnects with unchanged content, or ordinary updates. Preserve intentional history scroll restoration.

## Implementation constraints

- Keep business/reveal logic in `shared/session.ts` and related shared projection helpers. Use a single definition of what is currently public; do not reimplement reveal thresholds independently in every phone renderer.
- Keep current content and historical maximum disclosure as distinct concepts.
- Reuse public rendering primitives where that removes divergence. Avoid a large unrelated redesign.
- Preserve activity acceptance rules, `resultsOnPhones`, moderation, anonymous answers, local-only notes, and participant/leader role boundaries.
- Do not alter prepared meeting content to hide rendering defects. Use isolated copies and small schema-valid fixtures for reproductions.
- Preserve intentional role differences: participant input versus projector results, manual phone media playback, independent history, waiting/pause states, and full reading. Projector blackout/theme policy is outside this task unless a concrete related bug is reproduced.

## Verification and acceptance

Add regression tests that fail before the corresponding fixes and pass afterward:

- `b8-final` steps 0/1/2/3: same disclosed introduction/question; prompt absent from public payloads before reveal; normal reflections and saved local drafts still work.
- Presentation-only `b4-idea`: reveal fully, step back, verify live phone/presentation agree; explicitly browsing history still shows previously revealed content.
- Plain headings and `passage-map`: correct title/reference/progress with no duplicate content or irrelevant discussion hint.
- Question blocks: correct selected question and index/total, both forward and backward; preserve the earlier question visibility fix.
- Comparison state and scripture page/verse context, including backward navigation.
- Late join, reload, reconnect, history return-to-live, and no movement of the presentation when a participant browses history.
- Verify public payloads and rendered UI, not just CSS visibility or snapshots of component structure.

Test a desktop presentation and independent phone contexts at 320, 390, and 430 CSS pixels. Cover Chromium and WebKit. The current Playwright configuration only runs `audit-v2.spec.ts` in WebKit, so explicitly include the new relevant tests there or adjust the project test match narrowly; do not assume a `mobile.spec.ts` test automatically runs in Safari's engine.

Run the repository checks: `npm run check`, `npm test`, `npm run build`, and `npm run test:e2e`. Report the actual commands and results, any remaining intentional differences, and before/after evidence for the confirmed bugs. Complete the implementation rather than stopping at a plan.
