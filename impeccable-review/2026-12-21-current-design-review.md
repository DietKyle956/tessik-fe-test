---
target: desktop/ui/src/App.tsx
total_score: 26
max_score: 40
na_heuristics: 
p0_count: 1
p1_count: 4
target_identity: "file:/home/dietkyle/projects/tessik-fe-test/desktop/ui/src/App.tsx"
target_fingerprint: "sha256:90c3dcda1a0a6a92f2bf0f71c1df60cf27cf035361f44ce9dd402762571e7d6d"
target_path: /home/dietkyle/projects/tessik-fe-test/desktop/ui/src/App.tsx
timestamp: 2026-12-21T20-21-54Z
slug: desktop-ui-src-app-tsx
---
Method: dual-agent (A: AssessmentA-2 · B: AssessmentB-2)

## Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of system status | 2 | Header/rail connection state and rail footer count now read clearly, and stages have loading/error/retry branches; but at 1024x768 the destination is hidden on load with no text cue, and Conversation appends messages below the fold with no scroll follow. |
| 2 | Match between system and real world | 3 | Strong vocabulary, human keys (`CORE-7`, `HARBOR-2`), and calm copy; residual gaps: icon-only content-panel toggle labelled only via aria-label, "Dev tools" sits in the product composer stack, and a Blocked task still offers Settle. |
| 3 | User control and freedom | 2 | Withdraw, Drop Task, Cancel Drone, Revoke, and Erase all confirm with Escape and focus restoration; destination switches still discard filters, selection, pager, and drafts, and the 1024 drawer is nonmodal with no focus containment. |
| 4 | Consistency and standards | 3 | Tokens, tabs, ARIA, focus styles, and themed card frames are consistent; the card "Conversation" chip is a static span styled like clickable chips, `Save role` is always enabled while other saves are dirty-gated, and Activity rows only reveal affordance on hover. |
| 5 | Error prevention | 3 | Destructive confirmations, stale-revision refusal, and disabled empty Send exist; Settle remains enabled on a task whose readiness already says waiting/on hold/Drone active, and scope-chip navigation can land on a filter that hides the target. |
| 6 | Recognition rather than recall | 3 | Find/History/Expand are labeled text buttons, Project focus is visibly labeled, cards show an all-Projects cue, and shortcuts appear in the palette; the Tasks list is visually clipped (P0), so list counts cannot be matched to visible rows, and palette search covers only five destinations. |
| 7 | Flexibility and efficiency of use | 2 | Real accelerators exist (Ctrl+1..4, Ctrl+K, Ctrl+,, Ctrl+Shift+M, tab arrows, Find, pager, History, Expand Escape); destination switches reset context, palette cannot find tasks/cards/settings sections, and Ctrl+F inside the composer steals focus to Card Find. |
| 8 | Aesthetic and minimalist design | 3 | Visible field, real 24/20/16/13/12 hierarchy, restrained Spice accent, pinned decision footer, token-derived body frame; the 420-480px working rail starves Cards/Tasks/Settings at 1440-1600px, and every panel shares one weight. |
| 9 | Help users recognize, diagnose, recover from errors | 3 | Dedicated error branches with Retry and `role=alert`, distinct loading `role=status`, specific refusal/stale copy; Settings errors share one generic string and the Tasks list clipping looks like an unreported failure. |
| 10 | Help and documentation | 2 | Settings sections carry descriptions and help text, Curved ownership is explained, palette shows shortcuts; still no onboarding, no plain-language explanation of Card/Drone/Mind/Neural Lace, and no shortcut reference outside the palette. |
| **Total** | | **26/40** | **Acceptable (20-27)** |

## Design Specificity Verdict

**Verdict: partially authored. Distinctive material, vocabulary, and card artifact; category-interchangeable container geometry.**

**LLM assessment (Assessment A):**

Authored for Tessik:
- The particle field is now the workspace backdrop, not a covered graphic: the canvas spans the full left stage (803x836 at 1440, 944x836 at 1600) behind the composer. Decoded-screenshot sampling found 33-42% non-background pixels in the stage above the composer at all four viewports, versus 0.97% in the rail and 3.62% in the content rail at 1440.
- Warm charcoal/Spice palette, real 24/20/16/13/12px hierarchy, zero raw hex/rgb literals in `styles.css`, and product nouns used consistently (Card, Task, Drone, Mind, Project, Hub, Neural Lace). Human keys (`CORE-7`, `HARBOR-2`) replace raw IDs in chips.
- The Card is decision-first: the decision footer (`Try again / Keep waiting / Withdraw`) stays pinned while 776px of content scrolls in a 457px column; Expand is a true full-height 768x768 viewer at 1280x800 with focus on Close and Escape restoring the Expand button; the card body iframe is token-themed (13px/20px, `rgb(230,220,198)` on `rgb(21,19,19)`, 16px padding) instead of the old cold palette.
- Evidence -> Checks -> Replies follows the product's proof-then-decide loop with count summaries.

Still category-interchangeable:
- The composition remains the standard modern AI-workspace kit: 176px left label rail, 64px header (`brand + project select + status + Conversation`), a 420-480px right inspector, centered bottom composer, `Ctrl/Cmd+K` palette, and 5px-radius 1px-border panels. Swap the nouns and it is an agent IDE or chat app with a details pane.
- Every destination is forced into the same narrow panel (Cards 428px at 1440, Tasks 387px, Activity 447px, Conversation 447px, Settings 447px with a 281px form). Nothing except the composer is composed around the field.
- Project identity is monochrome; project hues (`teal`, `fremen`, `rose`, etc.) are unused in CSS, so project membership is a grey chip only. The field reacts to typing/turn state but not to decision outcomes (Card answered, Task settled).
- Settings is a generic vertical subnav + narrow form; Conversation is a plain transcript with no timestamps or speaker structure beyond a 12px label.

**Deterministic scan (Assessment B):**

- CLI detector: `/home/dietkyle/.agents/skills/impeccable/scripts/impeccable detect --json desktop/ui/src desktop/ui/index.html` exited 0 with **0 findings**. The tool warns that `.tsx/.ts/.css` use regex matching only and `index.html` is statically analyzed without executing the SPA. URL scan was skipped (seeded state requires the mock Hub/Tauri fixture; live overlay used instead). No `.impeccable` ignores were active.
- In-page overlay: preflight mutation succeeded on the seeded page; `impeccable live-server --background` served `detect.js` on port 8400 and injection succeeded (`window.impeccableScan` present). Per-destination console findings: Cards, Tasks list, Activity, Conversation, Settings, Settings > Data, Expanded Card = `[impeccable] No anti-patterns found.` Tasks selected = 1 anti-pattern, 3 `repeated-container-text` logs (`"Ready"`, `"CORE-7"`, `"Open"` each rendered 3x in `div.tasks-stage`) - most likely a false positive because the key/status/readiness legitimately appear in the list row, detail header, and read-only scoped card metadata. Live-server was stopped with `--keep-inject`; port 8400 is closed and no overlay remains.
- Axe-core 4.13.0 (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`): **0 violations** on Cards, Expanded Card, Withdraw, Tasks list, Tasks selected, Tasks tabs, Drop, Cancel Drone, Activity, Conversation, all six Settings sections, Command Palette, Revoke, Erase. Tasks selected/tabs have `color-contrast` incomplete (6 nodes) caused by the clipped list pane; manual contrast passes (`Active/Blocked/Closed` 8.37:1, counts 4.67:1). Card body iframe (checked via frame Runtime.evaluate because its CSP blocked `addScriptTag`) has 2 serious violations: `html-has-lang` (real WCAG 3.1.1 gap in the generated srcdoc `<html>` at `src/frames/framePolicy.ts:211`) and `document-title` (effectively mitigated by the host iframe `title="Card content"`). The 2 console CSP errors observed there came from the test's injection attempt, not the app.

**Visual overlays:** the detector overlay ran in a headless seeded Playwright page, not a user-visible browser tab. No overlay remains visible and no project entry file was edited.

## Overall Impression

A major step up: the decision loop is now genuinely decision-first, the particle field is the workspace backdrop again, the card body finally belongs to Tessik, and destructive dialogs, loading/error/empty separation, connection status, Settings, and most accessibility behavior are real and verified (0 axe violations across main-document surfaces; 0 text-contrast failures; 0 console/page errors). The score rises from 19/40 to 26/40.

The gains are undercut by one hard regression and one structural misallocation. The Tasks list pane is clamped to ~49px at every tested width, so the primary task list is effectively invisible and unhittable. The fixed 420-480px content rail that made the field visible now gives the actual work the smallest column, forcing Tasks into a broken single column and Settings into a 281px phone-width form on a 1600px screen. At 1024x768 the destination is hidden on load and the drawer covers the composer's Send button. Fix the Tasks list and rebalance the workspace around the working surfaces; keep the field as atmosphere around a real workspace rather than the majority column.

## What's Working

1. **Decision-first Card loop works in practice.** At 1280x800/1440x900/1600x900 the footer stays pinned while 776px of content scrolls in 357-457px; Withdraw is visually distinct (`rgb(232,128,110)` outline) and confirmed; Expand fills the viewport (768x768 at 1280x800), focuses Close, and Escape restores focus to Expand. The token-themed iframe removes the "two products" seam.
2. **Field restored and visual foundation coherent.** The canvas spans the full stage with 33-42% non-background pixels above the composer; type hierarchy (24/20/16/13/12), warm surfaces, Spice focus ring (9.47:1 vs canvas), reduced-motion coverage, and 5px-only radii are consistent and token-driven with zero raw color literals.
3. **Safety and accessibility skeleton are now trustworthy.** Withdraw, Drop Task, Cancel Drone, Revoke device, and Erase all open proper modals: initial focus (Cancel or the reason field), Tab trapped inside, background `inert`, Escape closes, focus restored. Axe reports zero violations across every main-document surface/settings section/dialog; all visible text passes AA; loading/empty/error states are separated and announced.

## Priority Issues

### 1. [P0] Tasks list is clipped to a ~49px scroll slot at every viewport and appears empty
- **What:** `.tasks-list-pane` resolves to 48.8px tall at 1280x800, 1440x900, 1600x900, and inside the 1024 drawer (`scrollHeight 122 / clientHeight 49`, `overflow-y:auto`). Cause: `.shell-content-rail .tasks-list-pane { max-height: 40% }` in `desktop/ui/src/styles.css:2591` inside the rail's auto-sized grid row. The filter row consumes ~30px, leaving only ~6.8px of the 68px CORE-7 row visible; `elementFromPoint` at the row center returns `DIV.tasks-stage`, and a screenshot sample of the list area shows 0% bright pixels. The empty message is confined to a 39px well and ~73px of dead gap precedes the detail pane.
- **Why it matters:** Tasks is one of four destinations and the only place to inspect, steer, or settle work. Filter counts ("Ready 1", "Blocked 1") sit above an empty-looking panel; a user must discover an invisible sliver scroll to reach a task. It also drives the "No tasks match this filter." confusion and the axe incomplete contrast results.
- **Fix:** Remove the percentage `max-height` on the rail list pane; give the list an explicit bounded height (e.g. `grid-template-rows: minmax(120px, 40%) minmax(0, 1fr)` with the pane filling its row) or restore a real two-pane list/detail layout with stable minimums. Add a seeded regression check asserting a task row's full bounding rect sits inside the list pane's client rect and is hit-testable at its center.
- **Suggested command:** `/impeccable layout`

### 2. [P1] The fixed 420-480px content rail gives the primary work surfaces the smallest column
- **What:** At 1440x900 the stage is 803px and the rail 461px; at 1600x900 the stage is 944px and the rail 480px. Cards get a 402px host (370px iframe) at 1440 and 361px at 1280 (~40 chars/line); Tasks collapses to one column (direct cause of issue 1); Settings splits 447px into a 128px subnav + 281px form, with Model roles measuring 1148px of content in a 734px scroller (16 controls) and Projects 852px.
- **Why it matters:** The primary loop is "see what needs a decision, understand it, act on it." Allocating 54-63% of the main area to the field/composer and capping the working surface at 480px turns long Card bodies, tables, evidence, task lists, and settings forms into narrow vertical chutes - worst on the 1600px screen where space is abundant.
- **Fix:** Make the content column destination-aware and resizable: widen adaptively (e.g. `clamp(420px, 44vw, 720px)` with a collapsible divider), or place Cards/Tasks/Settings in the main stage and treat the field as an atmosphere band. Move Settings subnav horizontal above the form so the form gets the full rail width, and render Model roles as compact rows or a one-role editor instead of four stacked full forms. Keep the field visible around the workspace rather than winning the width contest.
- **Suggested command:** `/impeccable layout` (follow with `/impeccable shape` and `/impeccable distill`)

### 3. [P1] At the 1024x768 minimum viewport the destination is hidden on load, and the drawer covers the composer and focus order
- **What:** On first load at 1024x768 `data-content-rail="closed"`, `.shell-content-rail` is translated off-screen with `visibility:hidden`; nothing indicates Cards exist except a 38x38 icon-only `aria-label="Toggle content panel"` button, while the rail shows Cards active and "2 open Cards". Opening the drawer places it at x544-1024, covering 344px of the 576px composer panel and 100% of the Send button (64x38 at x810.6-875; `elementFromPoint` over Send returns the drawer's `.card-actions`). The drawer has no scrim, no `inert` background, and focus remains on the toggle; Tab goes through header Conversation, all four rail items, the visually covered composer textarea, and the collapsed "Dev tools" summary before reaching drawer content.
- **Why it matters:** 1024x768 is the documented minimum supported viewport. A first-time user sees no Cards at all; while reading a Card/Task the composer is unreachable; keyboard users tab through controls hidden behind the drawer. Separately, the collapsed PrototypeDriver `<summary>` stays in the tab order at every width, contradicting the direction that dev tools stay out of the normal tab order until opened.
- **Fix:** At <=1180px either open the destination panel by default when content exists or add a visible text/badge cue on the toggle. Make the open drawer a proper modal sheet (scrim, `inert` background, initial focus, focus trap, Escape, backdrop click) or a non-overlapping split that keeps the composer usable. Never let the drawer cover Send. Take the collapsed Dev tools summary out of the tab order until opened.
- **Suggested command:** `/impeccable layout` (follow with `/impeccable harden`)

### 4. [P1] Conversation loses the user's message: no scroll follow, no timestamps, focus drops to BODY
- **What:** With a 24-entry transcript `.conversation-stage` measures 2735px scroll in a 758px viewport but `scrollTop` stays 0, and wrapping/streaming a 25th message leaves `scrollTop` at 0 with the newest message below the fold (y 2740-2844). Messages have no `<time>` elements and speakers differ only by a 12px label ("You"/"Mind"). Enter sends, clears the draft, and `document.activeElement` becomes `BODY`.
- **Why it matters:** Sending a message produces a disappearing act: nothing moves, nothing confirms the append, and typing focus is lost. Without timestamps an interrupted user cannot tell whether a reply is new, stale, or from before their last turn. This is the companion surface to the composer and should feel like a live transcript.
- **Fix:** Keep focus in the textarea after send (or focus the transcript with a "Jump to latest" control), auto-follow when pinned to bottom and show a "new messages" affordance when scrolled up. Render a compact timestamp per message (`formatReplyTimestamp` already exists in `lib/format.ts`) and give You/Mind distinct structure beyond label color. Add a scroll-follow check with an overflowing transcript.
- **Suggested command:** `/impeccable polish` (follow with `/impeccable animate`)

### 5. [P1] Scope, selection, and shortcut coherence break across navigation
- **What:** With header Project focus set to Harbor, clicking the card scope chip `Task: CORE-7` opens Tasks showing "No tasks match this filter." beside the CORE-7 detail (a Core task). Selecting a task then choosing a filter that hides it (Closed) leaves the hidden detail visible. Switching destinations resets state: Cards `2 of 2` returns as `1 of 2`; Tasks `Blocked` + selected HARBOR-2 returns as `Ready` with no selection. `Settle as done` / `Settle as dropped` stay enabled on HARBOR-2 while readiness already reports "Waiting on CORE-7", "On hold", "A Drone is active." `Ctrl+F` inside the composer opens Card Find and moves focus to `.cards-find-input` because `CardsStage`'s document keydown handler lacks the `isEditableTarget` guard.
- **Why it matters:** Scope is a trust contract; showing a Harbor lens and a "no matches" list beside a Core detail teaches users the selector is cosmetic and makes wrong-project actions easy. Losing filters/selection/pager/drafts on every destination switch makes a desktop app feel like a web page. Enabled settle actions invite guaranteed refusals.
- **Fix:** Reconcile scope when navigating via a chip (set focus to the target's project or clear it) and clear conflicting filters so list and detail agree; when a filter hides the selection, clear it or mark the detail as outside the current filter with an explicit action. Persist per-destination view state across navigation. Disable or explain known-refusal actions using the existing readiness facts. Add `isEditableTarget(event.target)` before handling `Ctrl+F` in `CardsStage`.
- **Suggested command:** `/impeccable clarify` (follow with `/impeccable harden` and `/impeccable shape`)

## Persona Red Flags

**Alex (Power User):**
- Tasks list is a ~49px scroll sliver at every width; the seeded CORE-7 row shows only 6.8px of its text and is not hit-testable at its center. Everything Tasks-related starts with scrolling a barely visible well.
- `Ctrl+K` palette searches only five destination names - not tasks, cards, projects, or settings sections. History, Find, Expand, and pager have no shortcuts. `Ctrl+F` inside the composer steals the draft context and opens Card Find; `Ctrl+K` is suppressed there instead.
- Every destination switch resets context: Cards `2 of 2` returns as `1 of 2`; Tasks `Blocked` + HARBOR-2 returns as `Ready` with no selection; reply drafts and Find queries vanish.
- `Settle as done`/`Settle as dropped` remain enabled on HARBOR-2 despite three listed blockers - a guaranteed refusal round-trip.
- Conversation focus drops to `BODY` after Enter and the newest message is appended below the fold with no scroll follow or timestamps.

**Sam (Accessibility-Dependent):**
- Card body iframe `<html>` has no `lang` attribute (axe serious, WCAG 3.1.1). On the plus side, the host iframe's `title="Card content"` mitigates the `document-title` finding.
- Non-text control boundaries are below 3:1: `border-subtle #343331` vs panel `#1c1b1a` = 1.36:1, `surface-elevated #282726` vs panel = 1.15:1, `border-strong #575653` vs panel = 2.34:1. Affects inputs/selects, secondary buttons, filters, composer input, project select, Conversation button, Activity rows, and Settings tabs.
- Pager buttons measure 22.3x30px (under 24px, though centers 78.4px apart likely satisfy the 2.5.8 spacing exception). Target density is generally small: 21/22 Cards targets under 44px at 1440 (24-38px tall), Settings 14/14.
- At 1024 both the drawer open state and the closed state hide content without moving or containing focus; the background composer remains in the Tab order behind the drawer; the collapsed Dev tools summary is an unexplained extra tab stop at every width.
- Task list clipping hides every task row's text in a 49px container; the empty-filter message is confined to 39px. Screen-reader/zoomed users get a DOM list that visually is not there.
- Conversation has no timestamps; Activity rows are `<button>` elements styled as plain text (affordance only on hover); the card "Conversation" chip is a non-interactive span styled like its clickable siblings.

**Jordan (Busy, Interrupted First-Timer):**
- At 1024x768 the first screen has no Cards and no explanation - just an unlabeled panel icon next to "Connected", while the rail says "Cards" and "2 open Cards". Jordan concludes the destination is empty.
- Opening Tasks shows a filter bar and what looks like an empty panel despite "Ready 1" and "Blocked 1"; the 49px list well is almost invisible.
- Clicking the CORE-7 chip while Project focus is Harbor lands on "No tasks match this filter." with a visible Core task detail; scope trust collapses immediately.
- Sending a message makes it vanish below the fold with no scroll, no timestamp, and focus gone; only the cleared draft suggests anything happened.
- Reading a Card at 1280 leaves 361px of width and 357px of scroll for 776px of content; Evidence is open by default (325px) and pushes Checks and Replies below the fold while the field to the left gets 684px.
- Settings > Model roles renders 16 controls in 281px with 1148px of content in a 734px scroller and four always-enabled `Save role` buttons; required vs optional is not distinguishable at a glance.

## Minor Observations

- Save consistency: Settings `Save hub name` and `Save Project` are disabled at rest, while all four `Save role` buttons are enabled with no changes; unclear whether they are no-ops or writes.
- "Connected" is shown twice (header right and rail footer); "2 open Cards" in the rail footer duplicates the rail's Cards entry.
- The card "Conversation" scope chip is a static `<span>` styled identically to clickable Project/Task chip buttons; make it open Conversation or restyle it as metadata.
- Dev tools `<summary>` is a 34px bar in the composer stack sharing product panel styling, despite being prototype-only.
- Card Evidence/Checks open by default (prior direction), consuming 325px of the 457px first viewport and pushing Checks/Replies below the fold; a scan-first order (summary lines or collapsed body) would fit the decision loop better.
- Pager buttons show only `‹`/`›` with aria-labels, at 22.3x30px; easy to mistake for decoration.
- Activity rows are 30px tall with a 1px bottom border and hover-only background; day headings are clear, event times are minute-precision clock-only `<time>` values.
- Find works ("Try again" -> 1 of 1; "ready" -> 1 of 1); opening Find shrinks the card host from 421px to 398px tall while the stage height stays fixed.
- Settings dialogs are 704px wide (wider than the 480px rail) overlaying the stage; visually consistent with centered dialog elevation.
- Empty-filter Tasks states no longer overlap (`No tasks match this filter.` y183 h44, `Select a Task...` y533 h52) but both are clipped by the list-pane bug.
- Text contrast is clean: 0 failures across all visible surfaces; muted-on-elevated is 4.04:1 (unused for live 12/13px text); focus ring 9.47:1 vs canvas, 8.8:1 vs panel.
- Only radii are 5px (32 elements) and 50% (connection dot); borders are 1px only; elevation on dialogs is `drop-shadow(...)` with a 78% backdrop.
- No document-level horizontal or vertical overflow at 1024x768, 1280x800, 1440x900, or 1600x900; header fits cleanly at 1024; zero console/page errors in every run.
- Card body iframe host title mitigates axe `document-title`; `<html>` lang remains missing.
- Reduced-motion behavior, focus ring, tab roving (Tasks tabs, Settings subnav), Escape close, and focus restoration all verified working.
- The particle field does not reach the composer band (0% non-background in the left 114x196 gap at 1440; 0.61% in the right strip); particles are strong in the stage above it.

## Questions to Consider

- If the particle field is Tessik's identity, why does the actual work get the smallest column on a 1600px screen? What would destination-specific content allocation look like - Cards wide, Tasks two-pane, Settings full-width forms, field as atmosphere - while keeping the field visibly present?
- Is the right content rail serving Tasks and Settings, or has a generic "details pane" forced Tasks into a broken single column and Settings into a 281px phone form? What would you lose by letting the workspace claim the main stage and treating the field as a collapsible band?
- At 1024x768, should the default be content-first (field as a strip) with the panel open, and the drawer reserved for secondary detail? Or should the open drawer be a real modal sheet with scrim, inert background, focus trap, and Escape?
- When a scope chip click conflicts with Project focus, which contract wins - the focus lens or the target? Should the lens clear automatically so the list and detail agree?
- What is the right persistence model for per-destination state (filters, selection, pager, drafts, scroll) in a desktop app where switching destinations is cheap and constant?
- If Conversation is the companion surface to the composer, what makes it feel like a live transcript - timestamps, follow-pinned scrolling, speaker structure, turn boundaries, streaming state?
- Should the field react to decision outcomes (Card answered, Task settled) so the identity anchor ties to the primary loop rather than only to typing/thinking?
- Is one calm 5px-radius/1px-border material right for every surface, or should the primary artifact (Card) and primary workspace have a deliberate second weight/elevation register distinct from chrome?
