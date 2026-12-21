# Tessik Frontend Design Review

- Date: 2026-12-21
- Scope: current desktop UI prototype (`desktop/ui/src`, all destinations and overlays) at 1280x800, 1024x768, 1600x900
- Method: dual-agent Impeccable critique (Assessment A: LLM design review; Assessment B: detector, axe-core, DOM/geometry/contrast evidence, browser overlay)
- Health score: 19/40 (Poor, one point below Acceptable)
- Persisted snapshot: `.impeccable/critique/2026-12-21T15-38-01Z__desktop-ui-src-app-tsx.md`

> Review only. No application code was modified. Settings (fe-020) is not implemented in this prototype; the particle field itself is considered a strength and not the focus of the review.

Method: dual-agent (A: AssessmentA · B: AssessmentB)

## Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of system status | 2 | `data-connection-status` is set but never styled; no live/reconnecting indicator; initial load and Hub failures can both render calm empty copy; loading states are plain text. |
| 2 | Match between system and real world | 2 | Strong product vocabulary, but raw internal IDs ("Task: t1", "Drone: d2"), lowercase "citizen", "Readiness: None", and "Curved status: ready" next to "Curved issue is not ready". |
| 3 | User control and freedom | 2 | Withdraw Card and Cancel Drone fire immediately with no confirmation or undo; Drop dialog ignores Escape; switching destinations discards filters, selection, pager, reply drafts, and scroll. |
| 4 | Consistency and standards | 2 | Card body iframe uses a hardcoded cold palette and 14px system type; Drop confirms while Withdraw does not; Activity errors lack `role=alert` while Conversation has it; task tabs omit the WAI-ARIA arrow-key pattern. |
| 5 | Error prevention | 2 | Drop confirmation, stale-revision refusal, and disabled empty Send exist; yet Approve/Withdraw are one-click, Settle/Cancel stay enabled when refusal is already known, and global Ctrl+1..4 shortcuts fire while typing. |
| 6 | Recognition rather than recall | 2 | Shortcuts are only discoverable inside the palette; "Project focus" label is visually hidden; Activity rows look like plain text; Task-scoped Cards are not clickable; History/Find/Expand hide behind small toolbar buttons. |
| 7 | Flexibility and efficiency of use | 2 | Real accelerators exist (palette, Ctrl+1..4, Find, pager, history, Activity deep links), but project focus ignores Cards, tasks/cards are not searchable, and tabs have no arrow-key support. |
| 8 | Aesthetic and minimalist design | 2 | Warm palette and particle field are appealing, but the screen is a border-heavy stack of equal-weight slabs; 20/24px type tokens are unused; particles are mostly occluded; the 971px dev driver competes with the composer. |
| 9 | Help users recognize, diagnose, and recover from errors | 2 | Refusal and retry copy is specific in places, but header errors have no retry or timing, stage errors are masked as empty states, and Activity's error is not announced. |
| 10 | Help and documentation | 1 | No onboarding or help; Curved, Drone, and Card semantics are unexplained; Settings is blank; shortcuts and keyboard behavior are undocumented in the UI. |
| **Total** | | **19/40** | **Poor (12-19), one point below Acceptable** |

## Design Specificity Verdict

**Verdict: partially authored. The heart is Tessik-specific; the chrome is category-interchangeable.**

**LLM assessment (Assessment A):** The particle field, warm Spice palette, and vocabulary (Mind, Drone, Citizen, Cards, Hub) are a real point of view. Almost none of the surrounding composition behaves as if Tessik were a place. The shell is the default modern AI workspace kit: 208px left rail with four icon-plus-label rows, 64px header with brand chip / center select / right button, centered rounded panel with 1px borders and chips, bottom composer, Cmd/Ctrl+K palette. Swap the strings and this could be a chat app, an agent IDE, or a generic issue tracker on a screensaver. Three specifics:

- **Identity anchor boxed out.** The particle canvas exists only in the visual row (520px tall at 1280x800, 446px at 1024x768; the bottom 216px/258px composer band is plain canvas with no particles). The 832x452 card panel covers 78% of the stage width and 87% of the visual row height; pixel sampling found particles only in a sparse left gutter. Tasks, Activity, and Conversation stages paint opaque `--surface-canvas` over the field; Settings is accidentally the only screen where the field gets the full surface.
- **Core artifact does not look like Tessik.** `desktop/ui/src/frames/framePolicy.ts` hardcodes a cold host stylesheet: background `#0b0c0e`, text `#e6e8eb`, links `#8ab4f8`, 14px system font, no padding, no styling for headings, tables, blockquotes, or lists. Rich card bodies render as raw browser-default HTML (H1 28px duplicating the 16px card title) inside a blue-black window pasted into a warm card. Links inside cards are blue while every app link is Spice.
- **Visual system flattens everything into one primitive.** 5px radius on controls, panels, and chips; 1px `#343331` border nearly everywhere; only 12/13/16px text (20px section and 24px display tokens used zero times); palette project hues (teal, fremen, oasis, rose, ember) used zero times in CSS. Nothing carries project identity, unread-ness, or authorship beyond a neutral chip.

**Deterministic scan (Assessment B):**

- CLI detector: `impeccable detect --json desktop/ui/src desktop/ui/index.html` exited 0 with **0 findings** (`/tmp/critique-detect.json` is `[]`). The tool itself warns this is regex matching only over 128 `.css/.ts/.tsx` files and that parsed-page rules (tiny-text, low-contrast, other element rules) did not run. This is an undercount, not a clean bill of health. No `.impeccable` config ignores were active. A supplementary URL scan of `http://127.0.0.1:5178/` timed out after 30s (not clean).
- In-page overlay: live-server started (port 8400), preflight mutation succeeded, `detect.js` loaded and rendered the fixed top banner, console messages were read, then live-server was stopped with `--keep-inject` and the overlay script removed from the managed tab. No overlay is left visible. Per-destination in-page results:
  - Cards: 1 anti-pattern `flat-type-hierarchy` - "Role sizes: h2 12px, h5 12px, body 13px, h4 13px, h3 16px (largest adjacent step 1.23:1; target 1.25:1; weight separates headings from body text)".
  - Activity: 1 anti-pattern `flat-type-hierarchy` - "Role sizes: h2 12px, h3 12px, body 13px (largest adjacent step 1.08:1)".
  - Tasks, Conversation, Settings: "No anti-patterns found" (Settings clean is weak evidence: the page has no body).
- Axe-core 4.13.0: `page-has-heading-one` on Tasks, Activity, Conversation, Settings; `heading-order` on Cards (`.card-links > h4`); one real contrast failure (`#878580` muted on `#282726` elevated = 4.04:1 at 12px, live on the selected task key and pressed filter count). False positives excluded: disabled Send/Send reply contrast 3.33:1 (WCAG-exempt inactive control); transient header Conversation contrast flags during the 120ms transition/backdrop dim (rest is 7.26:1); overlay banner region violation; pager 22x26 and 16px checkbox labels likely covered by the 24px spacing exception.

Both assessments agree the type hierarchy is flat; the in-page overlay confirmed Assessment A's read while the CLI JSON missed it by design. B additionally measured concrete defects A did not: the Tasks empty-state overlap, the 4.04:1 muted-on-elevated pair, the 20x20 palette close target overlapping the input, the iframe being focusable with no outline, and the verified Project-focus/Cards divergence.

## Overall Impression

Warm, distinctive shell wrapped around a generic slab layout. The particle field is the best asset and is mostly hidden or covered. The core Card loop buries its decision buttons under one or two nested scrolls. The accessibility skeleton is largely intended but focus management and destructive-action safety are broken where they matter most, and Settings is an empty room. The single biggest opportunity: treat the particle field as the workspace and make Cards decision-first, then propagate one token-driven visual system into the card bodies and all surfaces.

## What's Working

1. **A real product identity exists in vocabulary, palette, and motion.** Mind, Drone, Citizen, Cards, and Hub form a coherent world; Spice amber on warm charcoal is distinctive; the particle engine reacts to typing/turn state and honors `prefers-reduced-motion` in both engine and CSS.
2. **Several hard workflows are thoughtfully modeled.** Drop Task has a consequence-first confirmation and reason field; card actions handle stale revisions and refusal reasons; Activity groups by day and deep-links to the exact Task or Card (Task events open Tasks already filtered to Closed and selected); Cards Find reports real counts ("1 of 4" for "Settings") across the sandboxed body; the card frame policy (sandbox, CSP, script hashes) is locked down.
3. **The accessibility skeleton is mostly present.** Semantic landmarks, `aria-current` on rail items, a labelled project select, a combobox with `aria-activedescendant` and arrow/Home/End/Enter/Escape handling, a global 2px Spice `:focus-visible` ring, `role="alert"` on card/task/conversation errors, visually hidden labels, and reduced-motion coverage. Failures are execution gaps, not absence of intent.

## Priority Issues

### 1. [P1] Primary decisions are buried under nested scroll and the core Card artifact is document-first
**What:** At 1280x800 the card host is 452px tall while card c1 content is 1363px. Section boxes run header 131-223, body 235-528, links 540-607, evidence 619-1070, replies 1082-1365, footer 1377-1462; "Approve layout / Request changes / Open provider settings" sit at y 1390-1428 and Withdraw at 1436-1462, 822px below the card window. The body iframe is 220px tall with its own 613px internal scroll, so reading requires scrolling the card, then the iframe, then the card again. The 2px scrollbar is nearly invisible until hovered. At 1024x768 the host shrinks to 768x380 with the same 1363px content. Expand opens a 768x552 overlay whose iframe is still 220px tall (and 734px wide, narrower than inline 772px), leaving 260px of dead space. Even simple card c4 has 713px content and actions start at y 626. On Tasks, the detail pane is 456px tall against 721-1058px of content, with Settle/Steer at y 615-800.
**Why it matters:** "Read a Card, make a decision" is the product's main job. Hiding the decision controls below one or more invisible scrollbars turns that into a scavenger hunt and makes one-click approvals and withdrawals both easy to miss and easy to trigger accidentally once found.
**Fix:** Pin a decision footer (title, stakes, options) outside the card scroll; move Evidence, Checks, Links, and Replies into collapsible sections or a secondary tab strip; let the body size itself or open in a true full-height viewer; fix the expanded overlay to fill its body or remove it. On Tasks, pin Settle/Steer in a primary action bar below the scroll area. Compact the composer region and collapse the PrototypeDriver into a dev drawer.
**Suggested command:** `/impeccable layout` (follow with `distill` and `shape`).

### 2. [P1] The interface cannot distinguish "nothing" from "broken", and Settings is an empty room
**What:** Settings renders only a 12px `h2` "Settings" at (232, 80) with no body, explanation, or sub-navigation, while hiding the composer (`ShellStage.tsx` sets `body = null`). In error/loading conditions the header shows a small error chip, but Cards says "Nothing needs your attention right now.", Tasks says "No tasks to show.", Activity says "No activity to show." with no stage-level error. Initial snapshot loading renders the same empty states because there is no loading gate. `data-connection-status` is never styled; there is no live/reconnecting/offline indicator beyond the chip, which has no Retry or timing. Activity's error block has no `role="alert"`/`aria-live`; loading text is not live. Seeded devices and standing directions are surfaced nowhere.
**Why it matters:** False calm is worse than an error: a user concludes there are no decisions or tasks when the Hub is unreachable. A blank Settings tab reads as a broken build or corrupt state.
**Fix:** Either remove Settings from the rail/palette until fe-020 exists or show an honest placeholder naming the six planned sections; give Cards/Tasks/Activity explicit loading and error states that never render empty copy on failure; add a styled connection-status indicator and Retry action in the header; use `role="status"`/`aria-live` for loading and `role="alert"` for errors consistently.
**Suggested command:** `/impeccable harden` (follow with `clarify`).

### 3. [P1] Project focus is half-wired and contradicts what is on screen
**What:** Selecting "Harbor" in the header sets the composer scope to "Project: Harbor" and filters Tasks (HARB-13 only) and Activity (2 events), but Cards stays at "1 of 3" showing Orbit's "Pick a color for the orbital diagram" card with chip "Project: Orbit", "Task: t6". Root cause: `selectVisibleCards` in `desktop/ui/src/shell/shellData.ts` ignores its project focus argument and `CardsStage` receives no `projectFocus` prop. The control's label is only visually hidden text; at 1600x900 it floats dead-center in the header with no icon or label; the composer repeats the scope in a separate pill. Card scope chips show raw IDs ("Task: t1", "Drone: d2") and are not interactive.
**Why it matters:** Scope is a trust contract. Showing "Project: Harbor" while displaying an Orbit card teaches users not to trust the selector, and a user could act on the wrong project's card.
**Fix:** Make project focus a visibly labelled global lens that applies to Cards (and Conversation if project-scoped), or relabel it honestly as a Tasks/Activity filter. Group it with the brand/scope chip, unify it with the composer scope pill, make card project/task/drone chips clickable, and resolve IDs to human keys/titles.
**Suggested command:** `/impeccable shape` (follow with `clarify`).

### 4. [P1] Focus, keyboard, destructive-action, and hit-target integrity are broken
**What:** Verified at 1280x800:
- Drop Task dialog opens with focus on `BODY`, Tab moves to background filter buttons, and Escape does not close it.
- Expanded Card overlay opens with focus on `BODY`; Tab traverses background reply/action controls; no `inert`/`aria-hidden` on background.
- Command palette moves focus to input and has correct combobox semantics, but Tab escapes to background controls; its 20x20 close button overlaps the input (fails WCAG 2.5.8 and spacing exception).
- Task tabs all have `tabIndex=0`; ArrowRight does nothing; no roving tabindex.
- The card iframe is focusable with `outline: none`; next Tab lands on a link inside the frame's 613px scrolled content.
- Withdraw card and Cancel Drone are one-click with no confirmation or undo; Settle and Steer stay enabled when readiness already predicts refusal.
- Global Ctrl+1..4 fire inside text fields (Ctrl+1 while composing silently switches destinations); shell shortcuts are not ignored in editable targets.
- Sending a message blurs the composer to `BODY`; Conversation has no timestamps and no auto-scroll follow effect (source-level risk once content exceeds the box; newest message ended at y 1032 vs stage bottom 668 at 1600x900 after adding messages).
- Real contrast failures: muted `#878580` on elevated `#282726` = 4.04:1 at 12px (selected task key, pressed filter count); ember `#cc6b49` on elevated `#282726` = 4.09:1. Control boundaries are `#343331` on `#1c1b1a` (1.36:1) and on `#282726` (1.18:1), below 3:1 non-text. Targets under 44px include pager 22x26, palette close 20x20, toolbar/Find 26px, filter 26px, rail 38px, dev checkboxes 16x16.
**Why it matters:** These are the moments where a desktop agent product must feel safest and most competent. Keyboard and screen-reader users get stranded behind modals or thrown into hidden controls; mouse users can destroy work with one click; users lose typing context spontaneously.
**Fix:** One shared modal primitive with initial focus, focus trap/inert background, Escape, and focus restoration for palette, card overlays, and Drop dialog; confirmation or undo for Withdraw and Cancel Drone; disable or explain Settle/Steer when refusal is known; roving tabindex plus Left/Right/Home/End for task tabs; ignore shell shortcuts in editable targets; keep composer focus after send; auto-scroll conversation with a "new messages" affordance and timestamps; fix the muted/ember-on-elevated token pair, strengthen control borders, enlarge the palette close target, and give the iframe a visible focus strategy.
**Suggested command:** `/impeccable harden` (follow with `polish`).

### 5. [P1] Tessik's authored identity stops at the shell; the card body and surfaces belong to a generic dark dashboard
**What:** `FRAME_HOST_STYLESHEET` in `desktop/ui/src/frames/framePolicy.ts:91-102` hardcodes `#0b0c0e` background, `#e6e8eb` text, `#8ab4f8` links, 14px/1.5 system font, zero body padding, and no rules for h1-h3, tables, blockquotes, code, or lists. A card body renders its H1 at 28px beneath the app's 16px card title, flush at x=0. In the main app only 12/13/16px type renders (12px appears 55 declarations, 13px 29, 16px 5); `--font-size-section` (20px) and `--font-size-display` (24px) are never referenced. Stage headings are 12px muted `h2` smaller than 16px card titles; no `h1` exists on any main document; axe flags `heading-order` on Cards and `page-has-heading-one` on every other view. Every primitive shares 5px radius and a 1px `#343331` border; palette project hues (teal, fremen, oasis, rose, ember) are unused. The particle field is absent from the 216px composer band and occluded by opaque panels on Tasks, Activity, and Conversation. The dev-only PrototypeDriver is 971x44 at 1280 (11 controls, wrapping to 768x86 at 1024) and styled like product chrome with no dev label.
**Why it matters:** The card is the hero object; when it looks like a different, unstyled app, the illusion of one coherent product breaks at the moment of highest attention. Hiding the particle field behind opaque slabs wastes the strongest brand asset, and the flat scale/radius/border system makes every surface feel like a wireframe.
**Fix:** Generate the frame host stylesheet from design tokens (warm canvas/panel/elevated/fg/secondary/muted, Spice links, 13px body, styled h1-h3, tables, blockquotes, code, lists) while preserving sandbox/CSP; add body padding. Make stage surfaces field-aware (translucent panels or a layout where cards float over the field rather than covering it). Use 20/24px tokens for stage and card titles, vary radii/elevation by role, use project hues for identity, add unread/open-count badges in the rail, sort open Cards by urgency/newest, and move PrototypeDriver into a clearly marked collapsible dev drawer outside the normal tab order.
**Suggested command:** `/impeccable colorize` + `/impeccable typeset` (follow with `shape` and `overdrive`).

## Persona Red Flags

**Alex (Power User):**
- Global shortcuts (Ctrl+1..4, Ctrl+K, Ctrl+Shift+M) fire inside text fields; Ctrl+1 while composing silently changes destination.
- Every destination switch resets context: Tasks Active filter and selected TESS-104 return as Ready with no selection; Cards c1 "2 of 3" returns as c4 "1 of 3"; reply drafts and scroll position are lost.
- No keyboard path for pager, Find, History, or decision actions; task tabs lack arrow keys; palette searches only five destination names, not tasks, cards, or projects.
- Project focus cannot triage Cards; no unread/open count in the rail; open cards ordered oldest-first.
- 11 tab stops of PrototypeDriver on every composer view; Task detail is a 1058px scroll inside a 456px pane with Settle/Steer buried and refusal buttons enabled until clicked.

**Sam (Accessibility-Dependent):**
- Control boundaries 1.36:1 (panel) or 1.18:1 (elevated), below 3:1 non-text; muted on elevated 4.04:1 and ember on elevated 4.09:1 below 4.5:1.
- Many targets far below 44x44: pager 22x26, palette close 20x20, toolbar/filter 26px, rail 38px, dev checkboxes 16x16.
- Drop dialog and Expanded overlay do not move or trap focus; Tab enters background; Escape fails on Drop; palette Tab escapes; no `inert`/`aria-hidden`; task tabs lack roving tabindex; iframe focus has no visible outline.
- Activity error lacks `role="alert"`; loading states are not live; Activity rows that are buttons look like static text; page headings are 12px `h2` with no `h1`.
- Screen-reader copy includes raw "Task: t1", "Drone: d2", lowercase "citizen", and "Readiness: None" near blocker reasons; iframe accessible naming was not exposed in the ARIA snapshot.

**Jordan (Busy, Interrupted First-Timer):**
- Decision buttons are below the fold on every seeded Card; the 2px scrollbar gives almost no cue that more exists.
- A Hub failure presents as calm empty states with only a tiny header chip; false calm wastes time.
- "Project: Harbor" in the composer coexists with an Orbit card on screen; project focus is visually unlabeled in the header.
- Withdraw Card and Cancel Drone are one click; a sent Conversation message can vanish below the fold while focus drops to `BODY` and no timestamps exist.
- Settings is a blank destination with no message about whether it is unfinished or broken.

## Minor Observations

- **Tasks stage width is content-driven:** `.tasks-stage` lacks a width constraint; at 1280x800 the stage is 368px wide at x 560 with no selection, then 965px at x 261 once selected (list pane jumps 299px; 200px at 1024). Selecting Harbor + Active with 0 results overlaps "No tasks match this filter." with "Select a Task to see its details." because both use absolutely positioned `.shell-stage-empty` at the bottom center of the stage, outside the list/detail panes.
- **State resets:** `.tasks-detail-title` H3 and `.tasks-overview-title` H4 duplicate the task title; overview shows "Readiness: None" with "Curved issue is not ready" and "A Drone is active"; seeded data also shows "Curved status: ready" next to the refusal.
- **Rail:** 624px of empty vertical space below 4 items; 208px wide (20% of a 1024px window); active and hover share the same elevated background, distinguished only by a 1px border; no logo, unread badge, or connection indicator.
- **Header:** project select floats dead-center (x 856-955 at 1600x900) with no visible label; error chip is 380x26 at 1280; no live/reconnecting state; Conversation active is shown only in the header button, not the rail.
- **Cards:** raw IDs "Task: t1"/"Drone: d2"; not clickable; no unread marker or card timestamp; Decision chip gets an accent border while Note is neutral; toolbar/History/Find are 26px tall and pager buttons 22x26; Find starts at "0 of 0" before a query and shrinks the host from 452px to 410px; Expand overlay is 768x552 with a 220px iframe (734px wide vs 772px inline) leaving 260px unused and a 132x26 close button.
- **Composer:** disabled Send is the loudest accent element at rest (Spice fill at 0.55 opacity, contrast 3.33:1 but WCAG-exempt); scope pill floats 26px above a 640px composer duplicating the header select; no Enter/Shift+Enter hint; send blurs to `BODY`.
- **PrototypeDriver:** 971x44 at 1280, 11 controls, same panel/border/button styling as product chrome, no dev label, no collapse; wraps to 768x86 at 1024 and pushes the composer region to 258px of the 704px stage.
- **Activity:** 13 events in 3 day groups, 750px scroll inside 488px; event buttons look like plain text; relative labels Today/Yesterday mixed with "Dec 19, 2026"; some machine-like copy; error block lacks `role=alert`; retry is 26px.
- **Conversation:** no timestamps; speaker difference is background/border only; auto-height stage vertically centers (y 112 vs y 80 for Activity); newest message can end at y 1032 vs stage bottom 668 with no scroll follow (source risk); marker copy is clean.
- **Task Drones tab:** over-nested surfaces (#1c1b1a / #282726 / #151313 four levels deep); transcript timestamps are long ("Dec 21, 2026 7:28 AM") for same-week events; actor label shows "citizen" instead of "You"; task-scoped Cards tab items are non-interactive `<li>`.
- **Tokens/CSS:** 0 hex/rgb/hsl literals in `styles.css`; only hardcoded pixel values are breakpoints `860px` and `.card-frame-iframe` `min-height: 220px`. Unused tokens: `--font-size-section`, `--font-size-display`, `--motion-duration-slow`, `--elevation-menu`, `--elevation-popover`, project hues; all three radii are 5px.
- **Motion:** no `@keyframes` or CSS animations; 19 transitions at 120ms fast ease-out; overlays appear instantly; reduced-motion is a global kill with no alternative state cue.
- **Palette:** 520x256; five destination options only with shortcut chips; no visible footer hint for Esc/arrows; close button 20x20 overlapping input.
- **Empty/error states:** Cards empty copy is 12px muted at the bottom edge; Tasks/Activity empty copy is generic; Activity loading/error exist with Retry (error not announced); Conversation error is `role="alert"` with Retry; header error has no retry.
- **No horizontal overflow** at 1024x768, 1280x800, or 1600x900; header fits at 1024; aria-current/aria-pressed/aria-selected/aria-controls/tablist/tab/tabpanel/dialog/alert/status wiring exists in expected places; no console or page errors in normal seeded use.

## Questions to Consider

- If the particle field is Tessik's identity, why does the first card cover 87% of the visual row and why do Tasks, Activity, Conversation, and Settings paint opaque canvas over it? What would a layout look like where the field is the workspace and cards are objects in it, not a modal on top?
- What if the Card were decision-first instead of document-first: title, stakes, and options always visible, with body/evidence/checks as supporting exhibits? Would that eliminate the 1363px scroll problem?
- Should project focus be a genuine global lens (filtering Cards, Tasks, Activity, and Conversation scope) with a visible identity, or should it be renamed to what it actually filters today?
- What does "Settings is not built" look like in a product that respects the user's time: hidden navigation, disabled with an explanation, or an honest preview of the six planned sections?
- How can untrusted card HTML inherit Tessik's design tokens without losing author freedom? What is the minimal host stylesheet contract (palette, type scale, tables, blockquotes, links, focus) that makes every card feel authored for Tessik?
- What single signature moment should make Tessik unmistakable? Could answering a decision, completing a Task, or connecting a Drone visibly move the particle field or change its state, tying the identity anchor to the core loop?
- Should dev-only controls live in a separate visual register (collapsible dev drawer, monospace/dashed styling, dedicated shortcut) so they never compete with product hierarchy or tab order?
- What is the right preservation model for navigation state (filters, selection, pager, drafts, scroll) in a desktop app where switching destinations is cheap and constant?
- Does task detail belong to an issue tracker (read-only fields, Back to tasks) or to Tessik's control-room world (one active Drone, live state, steer/settle as the primary act)? Which chrome would that remove?

## Recommended Follow-up Sequence

When implementation begins, address in this order:

1. `/impeccable layout` - pin Card decision footer, remove nested Card scroll/dead space in Expand, pin Task Settle/Steer, fix Tasks two-pane width jump and overlapping empty states.
2. `/impeccable harden` - separate loading/error from empty states, add connection status and Retry, make Settings an honest placeholder or hide it until fe-020, consistent live regions.
3. `/impeccable shape` - make project focus a real global lens or rename it, unify header and composer scope, make scope chips clickable and resolve IDs.
4. `/impeccable harden` then `/impeccable polish` - shared modal focus trap/inert/Escape/restore, destructive confirmation or undo, roving task tabs, shortcut suppression in editable targets, conversation follow/timestamps, contrast and hit-target fixes.
5. `/impeccable colorize` + `/impeccable typeset` then `/impeccable shape` / `/impeccable overdrive` - token-derived card body stylesheet, real 20/24px hierarchy, project hues, field-aware surfaces, dev drawer.
6. `/impeccable polish` - final pass after fixes.
