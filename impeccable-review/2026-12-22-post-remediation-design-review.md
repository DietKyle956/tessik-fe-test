---
target: desktop/ui/src/App.tsx
total_score: 33
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 1
target_identity: "file:/home/dietkyle/projects/tessik-fe-test/desktop/ui/src/App.tsx"
target_fingerprint: "sha256:3a98ee4c1f4f382fc39952e7348605252683ac0f446ee6f3351135247ed94e1a"
target_path: /home/dietkyle/projects/tessik-fe-test/desktop/ui/src/App.tsx
timestamp: 2026-12-22T18-04-59Z
slug: desktop-ui-src-app-tsx
---
Method: dual-agent (A: CritiqueAssessmentA · B: CritiqueAssessmentB)

## Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of system status | 4 | Connection, counts, loading/error/empty separation, Jump-to-latest count, and Settle gate reasons are explicit; at 1024 the header "Content 2" badge reports open Cards regardless of active destination. |
| 2 | Match between system and real world | 3 | Strong Tessik vocabulary and human keys (CORE-7, HARBOR-2, Neural Lace, Drone, Mind), but Drone transcripts say "User"/"Assistant" instead of "You"/"Mind" and the narrow toggle says "Content". |
| 3 | User control and freedom | 3 | Confirmations, Escape, focus restoration, Jump to latest, and per-destination state preservation work; at 1024 Escape in an Expanded Card closes the drawer underneath, and reopening the drawer leaves focus on BODY. |
| 4 | Consistency and standards | 4 | Tokens, 5px radii, 1px borders, focus rings, modal focus traps, roving tabs, and dirty-gated saves are consistent; transcript role labels drift from Conversation's speaker vocabulary. |
| 5 | Error prevention | 4 | Settle is disabled with a persistent reason list on HARBOR-2; destructive actions confirm; Save buttons are dirty-gated; empty Send disabled; stale/refusal copy remains mapped. |
| 6 | Recognition rather than recall | 3 | Labels, tabs, History/Find/Expand, and palette entity search are visible; Find misses text shown in Evidence/Checks, and at 1280 Settle controls sit below the 634px Task detail scroll. |
| 7 | Flexibility and efficiency of use | 3 | Ctrl+1..4, Ctrl+K, Ctrl+,, Ctrl+Shift+M, guarded Ctrl+F, arrow tabs, palette jumps, and persistent view state exist; at 1024 destination switching is close-sheet-then-click-rail and the palette is a flat ungrouped list. |
| 8 | Aesthetic and minimalist design | 3 | Field-backed composition, adaptive panel widths, real 24/20/16/13/12 hierarchy, pinned Card footer, restrained warm palette; at 1280 Task detail is 291px wide and tabs wrap, and Project hues remain unused. |
| 9 | Help users recognize, diagnose, recover from errors | 4 | Retry/alert/status paths, specific gate reasons, and confirmation copy are verified; Find's empty state gives no hint about its search scope. |
| 10 | Help and documentation | 2 | Settings carries inline help and the palette shows shortcuts, but there is no onboarding, glossary, or shortcut reference for Mind/Drone/Neural Lace outside context. |
| **Total** | | **33/40** | **Good (28-35)** |

## Design Specificity Verdict

**Verdict: authored for Tessik in vocabulary and decision semantics; still category-interchangeable in macro workspace geometry.**

**LLM assessment:** The particle field is the workspace backdrop again, spanning the full stage (canvas 515x736 at 1280, 602x836 at 1440, 704x836 at 1600; pixel sampling found 49-56% non-background pixels in 1440 stage regions and 27.7% in the 1024 left band). Warm charcoal/Spice palette, 24/20/16/13/12 type hierarchy, and Tessik nouns are consistent. The Card is decision-first: at 1280 a 530px host holds a 500px token-themed iframe while 778px of content scrolls inside a 381px column and the 530x91 decision footer stays pinned. HARBOR-2 gates Settle with three explicit reasons. The shell remains a conventional left-label-rail + header + right-panel + composer + Cmd/Ctrl+K palette, the extension is generic in shape if nouns are swapped, Project identity stays monochrome, and the field responds only to input/turn state, not decision outcomes.

**Deterministic scan:** CLI detector over `desktop/ui/src` and `desktop/ui/index.html` returned `[]` (0 findings). In-page detector injection succeeded via live-server on five representative views: Cards, Activity, Conversation, and Settings reported "No anti-patterns found."; TasksSelected reported 3 `repeated-container-text` warnings ("Ready", "CORE-7", "Open" rendered 3x in `div.tasks-stage`). These are false positives: each term legitimately appears in the list row, detail header, and Overview field (though detail header plus Overview duplicates key/status within one detail view).

**Visual overlays:** Injection succeeded in headless seeded Playwright pages; no user-visible browser overlay remains. Project HTML contains no detector script.

## Overall Impression

The remediation moved the app from Acceptable (26/40) to Good (33/40). Tasks are visible and hit-testable at every supported viewport, the field reads as the workspace atmosphere, Card decisions stay pinned, Conversation behaves like a live transcript, Settings is compact and dirty-gated, and navigation/state/shortcut coherence holds. The remaining friction is concentrated in three places: narrow-viewport nested modal focus/Escape ownership, Card Find's scope mismatch with visible host content, and the cramped 1280px Tasks detail/action layout. Zero axe violations, zero console/page errors, 4.67:1+ text contrast, 3.9:1+ control borders, 24px+ targets, and zero document overflow hold across the measured surfaces.

## What's Working

1. **Decision-first Card loop with safety rails.** Pinned footer remains visible while content scrolls; Withdraw opens a trapped modal with Escape and focus restoration; Expand fills 768x768 at 1280 and 768x868 at 1440/1600; iframe declares `<html lang="en">` and keeps `title="Card content"` with sandbox/CSP intact.
2. **Trust states and error prevention.** Settle gating disables both buttons and explains waiting/hold/active Drone; Drop/Revoke/Erase/Withdraw use modal semantics; Save role, Save hub name, and Save Project are dirty-gated; connection/retry states and alert/status regions are present.
3. **Navigation and state coherence.** Cards History/Find/pager/selection, Tasks filter/selection/tab, Conversation draft/scroll, and Settings section persist across switches; chip and palette navigation reconcile Project focus and filters; Ctrl+F stays native in editable targets.

## Priority Issues

### 1. [P1] At 1024, Escape in an Expanded Card closes the drawer underneath and strands focus on BODY
- **What:** With the 1024 modal drawer open, clicking Expand opens `.card-overlay-panel` as a second role=dialog. One Escape removes the drawer while the Card overlay remains open; focus becomes BODY and inert state becomes incoherent. A second Escape closes the overlay with focus still BODY because the Expand trigger no longer exists.
- **Why it matters:** 1024x768 is the supported minimum and Expand is the primary reading mode for long Cards. Closing the wrong modal layer breaks keyboard and screen-reader trust.
- **Fix:** Use a LIFO modal stack so only the topmost dialog handles Escape/focus trapping; keep the drawer open while the nested Card overlay exists; restore focus to the Expand trigger after the overlay closes.
- **Suggested command:** `/impeccable harden`

### 2. [P2] At 1024, opening the drawer via toggle or navigation leaves focus on BODY
- **What:** Initial load focuses `H1#shell-stage-heading`, and Escape/close restores focus to the toggle. But after closing and reopening via the header toggle, or navigating to a destination (which auto-opens the drawer), `document.activeElement` remains BODY; the first Tab lands on `.shell-sheet-close`.
- **Why it matters:** A modal dialog must move focus inside on every open transition; keyboard/screen-reader users get no announced context until Tab.
- **Fix:** Invoke the shared modal focus entry on every open transition (not only initial mount), focusing the heading or close button; return focus to the initiating control on close.
- **Suggested command:** `/impeccable harden`

### 3. [P2] Card Find searches only the sandboxed body while visible Evidence/Checks/Replies text is ignored
- **What:** Find "Try again" matches the iframe body, but queries "provider", "Settings", "health", "DeepSeek", "Risk", and "credentials" return "No matches" despite those words being visibly rendered in the same Card's Evidence, Checks, or Replies. The input has no scope hint.
- **Why it matters:** Find reads as broken because users see the word on screen while Find says none exist; on seeded cards with a short body, Find is effectively useless for the decision artifact.
- **Fix:** Index all host-rendered Card text (title, meta, body, Evidence, Checks, Replies) in addition to the iframe, or relabel the control "Search card content" and explain excluded regions; add tests for body and Evidence hits.
- **Suggested command:** `/impeccable clarify`

### 4. [P2] Drone transcripts call speakers "User"/"Assistant" instead of Tessik's "You"/"Mind"
- **What:** Tasks > HARBOR-2 > Drones transcript renders role chips "Assistant" and "User" beside timestamps, while Conversation consistently uses "You" and "Mind". Task timeline actor labels also leave an unmapped "citizen" raw kind.
- **Why it matters:** Product vocabulary is the main authored signal; generic chat roles break the world model and create inconsistent screen-reader semantics.
- **Fix:** Route transcript role labels and timeline actor labels through one shared speakership vocabulary (You / Mind / Drone / Tool / System), updating catalog copy and tests.
- **Suggested command:** `/impeccable clarify`

### 5. [P3] At 1280, Tasks detail is 291px wide, tabs wrap, and Settle actions fall below the fold
- **What:** At 1280 the two-pane split is a 240px list plus 291px detail. The four tabs wrap Drones onto a second row. For HARBOR-2, Settle actions sit at y993 inside a 634px detail scroller; at 1024 they sit at y1164 in a 295px scroller; at 1440/1600 they end at y898 inside a 900px viewport. "Back to tasks" remains visible in the desktop two-pane where the list is already present.
- **Why it matters:** 1280x800 is the primary viewport; wrapping tabs and pushing the deciding action a full scroll below the header slows the main Task action and makes the detail feel cramped.
- **Fix:** Give the detail a wider minimum or reduce tab padding so tabs stay on one line at 291px; pin the Settle/Steer action bar at the bottom of the detail pane (or compact sticky action strip); hide "Back to tasks" when the list pane is visible.
- **Suggested command:** `/impeccable layout`

## Persona Red Flags

**Alex (Power User):**
- At 1024, switching destinations requires Escape/close sheet, click rail, then the sheet auto-opens again; focus drops to BODY on reopen.
- Expanding a Card at 1024 and pressing Escape closes the drawer, leaves the overlay open, and loses focus; at 1280 Expand hides the decision footer entirely.
- Find "provider"/"Settings" returning "No matches" beside visible Evidence text breaks trust in the shortcut.
- At 1280, Tasks detail is 291px with wrapped tabs and Settle/Drones actions below a 634px scroll; palette is a flat 17-item list with no group headings or key hints.

**Sam (Accessibility-Dependent):**
- Opening the 1024 drawer via toggle/navigation leaves focus on BODY inside role=dialog aria-modal.
- Escape on the nested Expanded Card/drawer stack closes the background dialog, leaves the overlay open, and ultimately loses focus.
- Drone transcripts announce "User"/"Assistant" while Conversation announces "You"/"Mind".
- Positives verified: 0 axe violations across 22 main-document states plus narrow initial drawer; iframe lang=en and title present; all sampled targets >=24px; visible focus rings; strong 3:1 borders.

**Jordan (Busy, Interrupted First-Timer):**
- At 1024 the default-open sheet covers the composer and makes Send inert; closing requires finding the icon-only Close button or Escape. The "Content 2" toggle does not name Cards and duplicates the rail badge.
- Selecting HARBOR-2 reveals a long detail whose Settle buttons are off-screen at 1280 with no sticky action affordance.
- "Back to tasks" on desktop while the task list is visible is an unexplained extra control.
- Positives: Card find/History/Expand are labeled, blocked Tasks explain why they cannot settle, and Conversation timestamps/Jump to latest are clear.

## Minor Observations

- **Expand omits the decision footer:** at 1280/1440/1600 the overlay renders only header + iframe; no actions or Withdraw, separating reading from deciding.
- **"Content 2" narrow toggle:** generic non-Tessik label; badge always shows open Cards even on Tasks/Activity/Settings.
- **Palette shape:** 520x378 dialog with 17 flat options, no section headings, no Esc/arrow/Enter hint.
- **Activity timestamps:** three seeded events 10s apart all render the same minute; day heading is absolute ("Dec 16, 2026").
- **Settings Projects scrolling:** panel is 575px client / 640px scroll at 1280; second Save Project sits below the panel bottom.
- **Desktop rail/panel inset:** desktop content rail is flush top-to-bottom with a 1px left border, while the 1024 sheet is inset 16px with border/radius; the same destination looks structurally different across breakpoints.
- **Project identity:** project hues remain unused in CSS; Projects are neutral chips with key/name only.
- **Card iframe document title:** srcdoc `<html lang="en">` has an empty `<title>` (axe serious); host iframe `title="Card content"` mitigates for AT.
- **Latent token risk:** `--text-muted` on `--surface-elevated` = 4.04:1; no rendered seeded instance found (measured minimum 4.67:1 on panel).
- **Tasks detail duplication:** detail header plus Overview repeat key/status inside one view.

## Questions to Consider

1. Should the desktop destination panel sit as a true inset object with field margins (like the 1024 sheet) rather than running flush top-to-bottom with only a 1px rule?
2. Should Expand retain the pinned decision footer so reading a Card and acting on it are never separated?
3. Should Find search every visible Card artifact (body + Evidence + Checks + meta), or explicitly label itself "Search card content" and explain exclusions?
4. What single speakership vocabulary should govern Conversation, Tasks, and Drones? Which copy still leaks generic workspace terms ("Content")?
5. At 1024, is a modal sheet requiring close-then-navigate the right shape for a four-destination command center, or should the rail stay reachable beside the sheet?
6. As the Hub grows beyond two Tasks/Cards, how should the palette group destinations, Projects, Tasks, Cards, and Settings sections?

## Evidence Appendix

- **Assessments:** Dual-agent; Assessment A design review + Assessment B detector/browser evidence, both isolated. Neither model has image input; findings rely on DOM geometry, computed styles, text, hit-testing, keyboard/focus inspection, axe-core 4.13.0, detector overlay, and PIL pixel sampling.
- **Axe-core:** 69 main-document runs across 4 viewports x 17 surfaces (Cards, ExpandedCard, WithdrawDialog, TasksList, TasksSelected, DropDialog, Activity, Conversation, all six Settings sections, RevokeDialog, EraseDialog, CommandPalette) plus 1024 NarrowDrawerInitial: 0 violations. Two 1024 incomplete color-contrast checks (DropDialog, RevokeDialog) are backdrop-overlap false signals; manual 8.37:1 pass and clean at wider viewports. Card body iframe: `html-has-lang` fixed (`<html lang="en" data-theme="dark">`), 1 serious `document-title` violation mitigated by host iframe title.
- **Contrast/targets/overflow:** 1,430 visible text elements checked, 0 failures (min 4.67:1); 675 enabled controls checked, 0 control boundaries below 3:1 (min 3.9:1); 679 targets checked, 0 below 24x24 (min 32x24 Cards, 32x32 elsewhere); 45 runs with zero document horizontal/vertical overflow; reduced-motion disables all transitions/animations.
- **Geometry:** destination rail widths match contract at 1280/1440/1600 (Cards 589/662/720, Tasks/Settings 614/691/760, Activity/Conversation 512/576/640); Tasks row 209x68 fully inside list and center hit-testable at 1280 and 492x296 list/detail at 1024; Card footer pinned 530x91 at 1280; Conversation 48-entry overflow starts pinned at maxScroll, shows Jump to latest / 1 new message when scrolled up and sending, and resumes follow on activation.
- **Console/page errors:** zero across all runs.
- **In-page detector:** live-server port 8400, injected detect.js on 5 views, stopped with `--keep-inject`; port closed, index.html untouched; 3 TasksSelected repeated-container-text warnings judged false positives.
- **Limits:** CLI URL detector scan replaced by live overlay for seeded state; headless only, no direct screenshot viewing; seeded fixture data is small (2 open Cards, 3 Activity events, 2 Tasks).
