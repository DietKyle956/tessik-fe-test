# Design Review Remediation Specification (2026-12-21)

Source: `impeccable-review/2026-12-21-current-design-review.md` (score 26/40; 1 P0 and 4 P1 issues plus minor observations).
Scope: frontend prototype only. This is a documentation-only synthesis; implementation follows in later work items.

## Problem Statement

Citizens using Tessik Desktop cannot reliably see or act on the work the shell is meant to foreground:

- The Tasks stage is effectively broken at every width: its list pane collapses to a narrow scroll sliver, so task rows are clipped, not hit-testable at their centers, and visually read as an empty panel while filter counts claim work exists.
- The right content rail is capped at 420-480px regardless of viewport, giving Cards, Tasks, and Settings the smallest working column. On a 1600px screen the field gets most of the width while Card bodies become narrow chutes, Tasks collapses to one column, and Settings renders a 281px form with a vertical subnav and four stacked role forms.
- At the 1024x768 minimum viewport the destination panel is hidden on first load behind an icon-only toggle, so a first-time Citizen can believe Cards is empty. Opening the drawer then covers the composer's Send button as an unmodal overlay, leaves focus on the toggle, and lets Tab move through controls hidden behind the drawer. The collapsed Dev tools summary also remains an unexplained tab stop at every width.
- Conversation behaves like a static page rather than a live transcript: sending drops focus to the document body, the newest message appends below the fold with no scroll follow, no new-message affordance exists when scrolled up, messages have no timestamps, and You/Mind differ only by label color.
- Navigation breaks trust: a Card scope chip can navigate to a Task that the header Project focus hides, showing "No tasks match this filter." beside a visible Task detail; changing a Task filter can leave a hidden detail visible; switching destinations discards filters, selection, pager state, find queries, drafts, and scroll; Settle stays enabled on Tasks whose readiness already reports waiting, on hold, or an active Drone; Ctrl+F inside the composer hijacks focus into Card Find; and the command palette only searches five destination names.
- Accessibility and polish gaps remain: generated Card body documents lack `<html lang>` (WCAG 3.1.1), interactive control boundaries are below 3:1 against adjacent surfaces, many targets are under 24px, Activity rows reveal their affordance only on hover, the Card Conversation chip looks clickable but is a static span, Save role is never dirty-gated, and the header and rail footer repeat connection and open-Card status.

## Solution

Rework the shell around the decision loop while preserving Tessik's authored identity:

- Give Tasks a bounded, usable layout with visible, hit-testable rows and independent list/detail panes, never a percentage-clamped sliver.
- Allocate destination-aware panel widths on top of the particle field, keep opaque inset panels and the composer on the field, move Settings subnav horizontal above full-width forms, and present Model roles as compact selectable rows with one active editor.
- Make the 1024x768 header destination discoverable on first load, turn the narrow drawer into a true modal sheet using the shared modal-focus/inert utility, prevent unmodal coverage of Send, and remove the collapsed Dev tools summary from the normal tab order.
- Make Conversation a live transcript: retain composer focus after send, follow the bottom when pinned, offer a Jump-to-latest affordance with new-message count when scrolled up, show `<time>` per message using the shared timestamp formatter, and give You/Mind distinct structure.
- Reconcile navigation targets with Project focus and filters, persist per-destination view state across destination switches, gate Settle on readiness facts, guard Ctrl+F in editable targets, and expand the command palette to tasks, cards, projects, and Settings sections.
- Close accessibility and consistency gaps: add `lang` to generated frame documents, strengthen control boundary tokens and usage to 3:1, raise target density, add Activity affordances, restyle the Card Conversation chip as metadata, dirty-gate Save role, remove duplicate status text, and keep Evidence/Checks expanded by default.
- Encode every fix as regression checks in the existing built-UI Playwright suite (seeded Tauri IPC and mock Hub plus axe-core) and the existing Bun unit/component suite, all gated through `./init.sh`.

## User Stories

1. As a Citizen opening Tasks at 1280x800, I want the task list pane to show full, readable task rows, so that I can see and select my work without discovering an invisible scroll sliver.
2. As a Citizen opening Tasks at 1024x768, 1440x900, or 1600x900, I want a task row's full bounds to sit inside the list pane and be clickable at its center, so that selection works consistently at every supported viewport.
3. As a keyboard-only Citizen, I want Tasks list rows and filters to be reachable and visible in the scroll area, so that I can move through work without relying on mouse scrolling.
4. As a Citizen with an active Task filter that matches nothing, I want the empty-filter message to occupy its own readable pane, so that it never overlaps the no-selection hint or the detail pane.
5. As a Citizen who selects a Task and scrolls the list, I want the list and detail panes to scroll independently, so that the stage does not jump or resize when content changes.
6. As a Citizen viewing Tasks on a wide panel, I want a stable two-pane list and detail layout, so that I can compare the list with the selected Task without switching screens.
7. As a Citizen viewing Tasks in a narrower panel, I want explicit bounded list and detail rows with a minimum list height, so that rows remain visible and scrollable rather than collapsing to a percentage slot.
8. As a Citizen reading a Card at 1280x800 or 1440x900, I want the Card host to be wide enough for readable body text, so that I do not read long paragraphs in a narrow chute.
9. As a Citizen reading a Card, I want the pinned decision footer, primary actions, Withdraw, and Expand to remain visible while the content column scrolls, so that the decision-first loop still works after the layout widen.
10. As a Citizen reading a Card, I want Evidence and Checks to remain expanded by default when present, so that the existing decision-first disclosure behavior is not silently changed.
11. As a Citizen on a 1600x900 screen, I want working surfaces to claim more width while the particle field remains visibly present as atmosphere around opaque panels and the composer, so that the product identity stays present but does not starve the work.
12. As a Citizen resizing between supported widths, I want destination-aware panel widths that never cause document horizontal or vertical overflow, so that the workspace stays stable and usable.
13. As a Citizen opening Settings, I want the section navigation laid out horizontally above the form, so that the form uses the full panel width instead of being squeezed beside a vertical subnav.
14. As a Citizen opening Settings, I want Settings tabs to remain keyboard-operable with roving focus, so that horizontal layout does not regress tab navigation.
15. As a Citizen editing Model roles, I want compact role rows and one active role editor instead of four stacked full forms, so that I can understand all roles at a glance and edit one without excessive scrolling.
16. As a Citizen editing a Model role, I want Save role disabled when nothing has changed, so that the control matches the dirty-gating behavior of Save hub name and Save Project.
17. As a Citizen on a 1024x768 first load, I want the destination panel open by default or clearly announced on the content toggle with visible text and a count badge, so that I do not mistake the destination for empty.
18. As a Citizen at 1024x768, I want the content toggle to be a labeled control rather than an icon-only mystery button, so that its purpose is understandable before I open it.
19. As a Citizen opening the destination drawer at 1024x768, I want a proper modal sheet with a scrim, inert background, initial focus inside the sheet, trapped Tab focus, Escape close, backdrop-click close, and focus restoration, so that keyboard and screen-reader users are not left traversing controls hidden behind it.
20. As a Citizen opening the destination drawer at 1024x768, I want the composer and its Send button to be clearly part of an inert background rather than an unmodal overlay target, so that I cannot accidentally interact with a covered composer.
21. As a Citizen closing the destination drawer at 1024x768, I want focus restored to the content toggle and Send to be hit-testable again, so that I can return directly to composing.
22. As a Citizen navigating between destinations at 1024x768, I want the drawer to open when a destination needs to be shown and not trap focus after close, so that navigation remains coherent with the modal contract.
23. As a keyboard-only Citizen at any width, I want the collapsed Dev tools summary and its controls out of the normal tab order until opened, so that I do not encounter an unexplained prototype-only stop.
24. As a developer opening Dev tools, I want its controls to become focusable once expanded, so that the drawer remains usable when intentionally opened.
25. As a Citizen sending a Message in Conversation, I want focus to stay in the composer textarea after send, so that I can continue typing without clicking back into the input.
26. As a Citizen sending a Message in Conversation with the transcript pinned to the bottom, I want the transcript to auto-follow appends, streaming deltas, text wrapping, and resizes, so that the newest message never disappears below the fold.
27. As a Citizen scrolling up in Conversation, I want auto-follow to pause and show a Jump-to-latest affordance, so that reading older messages is not interrupted by new ones.
28. As a Citizen scrolled up in Conversation when new messages arrive, I want the Jump-to-latest affordance to indicate new messages, so that I know what I am missing.
29. As a Citizen activating Jump to latest, I want the transcript to jump to the bottom, resume follow, and clear the new-message indicator, so that I can return to the live edge in one action.
30. As a Citizen reading Conversation messages, I want a compact `<time>` timestamp on each message using the existing timestamp formatter, so that I can tell whether a reply is new, stale, or from before my last turn.
31. As a screen-reader Citizen reading Conversation, I want You and Mind messages to have distinct accessible structure beyond color, so that I can follow who said what even without color perception.
32. As a Citizen reading Conversation, I want the transcript exposed with ordered-list and region semantics and a keyboard-focusable scroll area, so that I can navigate and scroll it with assistive technology.
33. As a Citizen opening a Card whose Task belongs to another Project while header Project focus is set elsewhere, I want navigation to reconcile Project focus to the target Task's Project or clear the conflict, so that the list and detail agree.
34. As a Citizen clicking a Task or Drone scope chip, I want conflicting Task filters cleared or set to the target Task's filter, so that I never land on "No tasks match this filter." beside a visible Task detail.
35. As a Citizen selecting a Task and then choosing a filter that hides it, I want selection cleared or an explicit outside-current-filter state with an action, so that I never see a hidden detail beside a "no matches" list.
36. As a Citizen changing Project focus so the selected Task leaves scope, I want selection reconciled with the visible scope, so that the detail pane and list never disagree.
37. As a Citizen switching from Cards to Tasks and back, I want Cards open/history mode, selected Card, find query, find index, and pager position preserved, so that navigation does not reset my place.
38. As a Citizen switching away from Tasks and back, I want Task filter, selected Task, and active tab preserved, so that I can inspect another destination without losing context.
39. As a Citizen switching away from Conversation and back, I want my draft and transcript scroll position preserved, so that conversation context behaves like a desktop app rather than a web page.
40. As a Citizen switching away from Settings and back, I want my last Settings section preserved, so that returning to Settings resumes where I left off.
41. As a Citizen with a selected Task whose readiness reports waiting on unresolved blockers, on hold, or an active Drone, I want Settle as done and Settle as dropped disabled with a persistent explanation, so that I am not invited into a guaranteed refusal.
42. As a Citizen whose Task readiness changes, I want Settle controls to update from the current readiness facts, so that the gate never becomes stale.
43. As a Citizen, I want race-time Task refusals to remain mapped to their typed error copy even after client-side gating, so that concurrent Hub state changes are still explained.
44. As a Citizen typing in the composer, I want Ctrl+F or Cmd+F to stay native instead of opening Card Find, so that browser/OS find does not lose my draft context.
45. As a Citizen on Cards outside an editable target, I want Ctrl+F or Cmd+F to keep opening Card Find and focusing its input, so that the existing shortcut remains reliable.
46. As a Citizen using the command palette, I want to search destinations, tasks, cards, projects, and Settings sections, so that I can jump directly to work instead of only top-level views.
47. As a keyboard-only Citizen using the command palette, I want combobox/listbox semantics, Arrow keys, Home, End, Enter, Escape, active-descendant labeling, and focus return preserved with the expanded command set, so that the palette remains fully operable.
48. As a Citizen selecting a Task from the command palette, I want the same scope and filter reconciliation as scope-chip navigation, so that the target is visible immediately.
49. As a Citizen selecting a Card from the command palette, I want Cards to open with that Card selected in the correct open or history state, so that deep entry agrees with Card status.
50. As a Citizen selecting a Settings section from the command palette, I want Settings to open on that section, so that deep settings commands match the Card effect navigation path.
51. As a screen-reader Citizen reading a Card body, I want the generated iframe document to declare `lang`, so that its language is announced correctly under WCAG 3.1.1.
52. As a screen-reader Citizen, I want the host iframe title retained, so that the Card content remains identifiable without changing frame containment.
53. As a low-vision Citizen, I want input, select, secondary button, filter, composer input, Project select, Conversation button, Activity row, and Settings tab boundaries to meet 3:1 against adjacent panel and canvas surfaces, so that I can locate controls.
54. As a Citizen using touch or motor-impaired input, I want pager, Card action, Settings control/tab, filter, Activity row, and similar targets to be at least 24x24px with a preference for 32-44px, so that controls are easier to hit.
55. As a Citizen browsing Activity, I want clickable Activity rows to show an always-visible affordance instead of only a hover background, so that I can recognize row actions before hovering.
56. As a Citizen reading a Card, I want the Conversation scope chip either to open Conversation or to read as non-interactive metadata, so that it does not impersonate its clickable Project/Task/Drone siblings.
57. As a Citizen, I want Save role to enable only after a role field changes and to reset after a successful save, so that I understand whether saving would write anything.
58. As a Citizen, I want connection status shown once in the header and open-Card count attached to the Cards destination instead of repeated in the rail footer, so that status information is not duplicated.
59. As a Citizen using the header connection control, I want connected, reconnecting, and offline states with Retry on failure to remain intact after duplicate removal, so that trust-state behavior is unchanged.
60. As a Citizen, I want the existing 5px radii, 1px boundaries, opaque warm surfaces, dark-only theme, and semantic accent roles to remain unchanged, so that this remediation does not introduce visual drift.
61. As a Citizen, I want the particle field's motion, geometry, colors, density, and size untouched, so that the product's identity anchor does not regress while layout changes around it.
62. As a Citizen using reduced motion, I want drawer, disclosure, and focus transitions to continue honoring the OS preference, so that new layout and drawer behavior remains calm and accessible.
63. As a Citizen on a supported viewport, I want zero axe violations, zero console errors, and zero page errors across destinations, dialogs, palette, Settings sections, and the Card body frame, so that the remediation is verified, not merely restyled.
64. As a Citizen switching destinations at 1024x768, 1280x800, 1440x900, and 1600x900, I want no clipping, overlapping empty states, or document overflow, so that the minimum and primary viewports remain trustworthy.
65. As a frontend maintainer, I want the built-UI Playwright suite to assert Tasks geometry and hit-testing at all four viewports, layout bounds, modal drawer semantics, Send hit-testing, conversation follow, state persistence, and shortcuts, so that these regressions cannot return.
66. As a frontend maintainer, I want the Bun unit and component tests to cover shell state reconciliation, per-destination view state, palette filtering, settle gating, timestamp parsing, frame `lang`, token contrast, and dirty-gate logic, so that pure logic is cheap and deterministic to verify.
67. As a frontend maintainer, I want the existing seeded fake Tauri IPC and mock Hub fixtures extended only where needed for overflowing Conversation and blocked Task scenarios, so that verification does not add production runtime dependencies.
68. As a frontend maintainer, I want `./init.sh` to pass drift checks, strict TypeScript, Bun tests, build, and the browser suite in one standard path, so that the repository remains restartable and releasable.
69. As a frontend maintainer, I want existing ADR 0006 containment and CSP rules preserved when adding `lang`, so that accessibility fixes do not weaken frame security.
70. As a Citizen who had previously stored shell preferences, I want existing destination and Project focus preferences to keep loading after any preference additions, so that state changes are backward-compatible.

## Implementation Decisions

### 1. Shell composition and destination-aware workspace allocation

- Keep the left rail (about 176px, four labeled destinations) and 64px header opaque chrome. Render the particle canvas across the entire main workspace behind destinations and the composer so the field reads as atmosphere around opaque inset panels and remains directly behind the composer.
- Replace the single fixed content-rail width with destination-aware width variables owned by the shell layout styles. A destination panel is an opaque inset surface inside the workspace with visible field margins; the composer stays in the field/composer region with its maximum width preserved and never overlaps the panel.
- Chosen desktop width contract (clamped so the field keeps a visible band and the document never overflows):
  - Cards: `clamp(480px, 46vw, 720px)`.
  - Tasks: `clamp(560px, 48vw, 760px)`.
  - Settings: `clamp(520px, 48vw, 720px)`.
  - Activity and Conversation: `clamp(440px, 40vw, 640px)`.
  - Every panel width is additionally bounded by the workspace's available width minus margins, with the field column allowed to shrink to zero only as a last resort and never below a readable composer minimum.
- Do not add drag-resizable dividers in this remediation. The adaptive destination widths satisfy the allocation need without adding pointer-resize state, keyboard resize semantics, or layout persistence risk. At narrow widths the panel is a modal sheet as described below. This is the simplest adequate approach; a resize divider is explicitly deferred.
- Cards keep their fixed-height decision-first frame, pinned footer, single scrollable content column, Expand viewer, and Evidence/Checks expanded defaults. The widen increases the readable host/iframe width; it must not change footer pinning, Expand behavior, or disclosure defaults.
- Settings:
  - Move the subnav above the form as a horizontal tablist with `aria-orientation="horizontal"`, roving `tabIndex`, Left/Right/Home/End arrow handling, and existing section selection semantics. The form panel takes the full destination width.
  - Replace four always-stacked Model role forms with compact selectable role rows (Mind, Drones, Special Circumstances, Sub-Mind) showing role name and current provider/model/thinking summary, plus one active editor form for the selected role. Use accessible pressed/selected state for the role rows and render only one editor at a time. At wide panels the editor fields lay out horizontally; narrow panels stack them.
  - Preserve existing field labels, validation, save feedback, and API contract.
- Keep one visible page `h1`, active Card/Task `20px` title hierarchy, `16px` subsections, `13px` body, and `12px` metadata. Use existing spacing tokens; no new color tokens, Project color tokens, elevation register, glass, gradients, or radius changes.

### 2. Tasks stage layout

- Remove the percentage `max-height` clamp on the Tasks list pane inside the content panel. The Tasks stage fills the available destination body height with `min-height: 0` and owns its internal scroll rather than collapsing under an auto-sized grid row.
- Layout contract:
  - At a container width of 560px or more, render a true two-pane grid: list pane and detail pane side by side, each independently scrollable, with stable minimum widths (list at least 240px, detail at least 320px when the panel allows). Pane widths do not change when a Task is selected.
  - Below 560px container width, render a stacked bounded grid: filter row auto, list row with a stable minimum around 200px and a bounded share of remaining height, detail row taking the remainder; both list and detail scroll independently inside the stage. No percentage `max-height` may reduce the list below its usable row height.
- Put filters, list, and empty/no-selection messages in distinct layout regions with normal flow. Empty-filter/scope copy lives in the list region with readable padding; the no-selection hint lives in the detail region. They must never overlap and must remain visible when they are the only content.
- Task rows remain full-width buttons with readable key/title/status/readiness chips; ensure the list scrolls to every row and `scrollTop` works under keyboard and pointer input. At narrow drawer widths the Tasks stage uses the same two-pane or stacked contract inside the sheet.
- Preserve selection, filter count, tab roving behavior, and detail content; only the geometry and scrolling contract changes.

### 3. Narrow viewport drawer and Dev tools

- Keep the existing breakpoint at viewport width 1180px and below as the narrow drawer mode; 1024x768 remains the minimum supported viewport.
- First-load discoverability: on a narrow viewport, initialize the content panel open by default unless the Citizen has explicitly closed it in this session; the content toggle remains visible and gains a visible text label plus an open-Cards count badge (not icon-only). The button keeps `aria-expanded`, `aria-controls`, and an accessible name that includes the label and count context.
- Open narrow drawer as a modal sheet:
  - Use the existing shared modal-focus/inert utility for focus entry, focus trapping, background inertness, optional Escape handling, and focus restoration. Do not create a second modal implementation.
  - The sheet is a dialog (`role="dialog"`, `aria-modal="true"`) labelled by the destination heading, with a visible close control inside the sheet. Add a scrim covering the workspace background. On open: move initial focus to the close control or the sheet heading inside the sheet. While open: background header, rail, composer, and hidden content are inert. Tab and Shift+Tab stay inside the sheet. Escape and backdrop click request close. On close: focus returns to the content toggle.
  - The sheet is inset from the workspace edges with a width bounded by the destination panel width and available workspace; it never causes document overflow. Because it is modal, the composer and Send button are inert behind the scrim, not unmodal overlay targets. When closed, the composer and Send button are normally hit-testable and focusable.
  - Navigation that needs to show a destination from a closed state opens the sheet; view-change focus management must not move focus into inert background. Keep the destination heading as the first meaningful location inside the sheet.
- Remove the collapsed Dev tools (PrototypeDriver) summary from the normal tab order at every width. Track its open state and set the summary/toggle to `tabIndex=-1` while collapsed; when opened, its trigger and controls become focusable, and when collapsed again they leave the tab order. Content remains hidden/non-focusable when collapsed. Keep the drawer collapsed by default and prototype-only behavior intact.
- Persist/retain the drawer open/closed state for the current shell session without adding a desktop resize divider. Keep existing shell preference loading for destination and Project focus backward-compatible.

### 4. Conversation live transcript

- Extend the Conversation message model with an optional ISO timestamp (`createdAt?: string`) carried from transcript and stream entries. The transcript parser reads a timestamp from the entry or its event/payload using the existing camelCase and snake_case timestamp aliases, normalizes valid values to ISO, and omits invalid or missing timestamps without failing the parse. Sent citizen messages use the send result timestamp when available; streaming messages get a timestamp at creation and retain it when finalized. Markers may omit timestamps. Missing timestamps render no `<time>` element rather than an invalid date.
- Extract the existing `formatReplyTimestamp` helper into the shared formatting module and reuse it in Card replies and Conversation messages. Render a compact `<time dateTime="...">` per timestamped message, preserving the raw timestamp in `dateTime`.
- Transcript semantics and speaker structure:
  - Keep the Conversation region semantics, ordered-list message semantics, speaker labels ("You"/"Mind"), message text, marker items, live status region, loading/error/retry branches, and streaming markers.
  - Add structural, non-color-only speaker differentiation in each message item: distinct layout/grouping and explicit visible speaker text (for example, different block treatment/indent and label placement for You versus Mind) using existing surface/text tokens. Do not rely on accent hue alone.
  - Make the scroll container keyboard-focusable with an accessible label so keyboard and screen-reader users can scroll it. Avoid making the whole live transcript an assertive live region; announce only discrete new-message status when using the Jump-to-latest affordance.
- Scroll-follow contract as a pure model plus component wiring:
  - Treat "pinned to bottom" as within a small bottom threshold (24px) of the scroll container's maximum scroll offset. On initial load with items, start scrolled to the bottom and pinned.
  - When pinned, appends, streaming deltas, content wrapping, and container resizes keep the transcript scrolled to the bottom.
  - When the Citizen scrolls above the threshold, unpin and stop auto-follow. On new items while unpinned, increment an unseen message indicator and show a persistent "New messages" / "Jump to latest" button with an accessible label and count. Clicking/activating it scrolls to the bottom, resumes pinning, clears the unseen count, and places focus on the transcript scroll region so focus does not fall to the body when the affordance disappears.
  - Preserve the draft and scroll/follow state across destination switches via shell view state; draft remains controlled by the shell composer, and restoring Conversation restores the saved scroll offset or bottom pin.
- Keep focus in the composer textarea after send. Remove the blur after submit, explicitly retain/restore textarea focus for both Enter and Send-button submission, and keep composer focus/particle input state consistent. Do not move focus to the transcript unless the Citizen activates Jump to latest.

### 5. Navigation reconciliation, state persistence, shortcut coherence, and command palette

- Introduce a shell navigation target contract consumed by the shell and destination stages. Target rules:
  - Opening a Task or Drone target from a Card/Activity chip or palette sets header Project focus to the target Task's Project when known; if the Project is unknown or unavailable, clear Project focus to All Projects. Target scope wins over a conflicting header focus.
  - Opening a Task target sets the Tasks filter to the target's derived filter and selects the target Task (and requested tab, such as Drones when opened from a Drone chip). This overrides any stored conflicting filter or selection for that navigation.
  - Opening a Project chip/command sets Project focus to that Project and navigates to Tasks; Cards stay global per ADR 0009.
  - Opening a Card target selects it in the matching open/history queue and navigates to Cards.
  - Opening Conversation navigates to Conversation without discarding other destinations' saved state.
- Selection/filter agreement:
  - If a Citizen changes the Task filter or Project focus and the selected Task is no longer visible, clear the selection and its selection-local transient state (tabs, action drafts, timeline fetch state) and show the no-selection hint. Do not show hidden detail beside an empty list.
  - Target-driven navigation is the only path allowed to force a new filter/selection pair; it must leave list and detail agreeing.
  - Reuse existing pure readiness/classification/reconciliation helpers where possible; add pure reducer/helper functions for conflict resolution so the contract is unit-testable without a DOM.
- Per-destination view state:
  - Lift destination view state out of components that unmount on destination switch and hold it in shell state (session-scoped, not persisted across app restart except the existing destination/Project focus preferences). Keep ephemeral state local to components: open dialogs, pending network actions, fetched revision/timeline data, frame answers, expanded viewer, reply submission state, and transient errors.
  - Shape (decision-rich contract):

```ts
type CardsViewState = {
  historyMode: boolean;
  openSelectedId: string | null;
  historySelectedId: string | null;
  findOpen: boolean;
  findQuery: string;
  findIndex: number;
};

type TasksViewState = {
  filter: TaskFilter;
  selectedTaskId: string | null;
  activeTab: TaskTab;
};

type ConversationViewState = {
  scrollTop: number;
  pinnedToBottom: boolean;
};

type SettingsViewState = {
  section: SettingsSection;
};

type ShellViewState = {
  cards: CardsViewState;
  tasks: TasksViewState;
  conversation: ConversationViewState;
  settings: SettingsViewState;
};

type NavigationTarget =
  | { kind: "task"; taskId: string; tab?: TaskTab }
  | { kind: "card"; cardId: string }
  | { kind: "project"; projectId: string }
  | { kind: "conversation" };
```

  - Settings section stays in shell state and is reflected in the per-destination slice for uniform persistence across destination switches. Cards pager position is derived from the persisted selected Card and queue; reconciliation keeps a valid selected id when cards change. Tasks stored filter/selection are validated against current tasks/Project focus and cleared if invalid.
  - Stage components accept controlled view state and change callbacks from the shell, with existing standalone defaults preserved only where tests or embeddings need them; the App path is controlled.
- Settle gate:
  - Add a pure readiness-derived settle gate: when a Task is open, compute blocked reasons from existing readiness facts for unresolved blockers ("waiting"), held ("on hold"), and an active Drone. When any reason exists, disable Settle as done and Settle as dropped and render a persistent, associated explanation adjacent to the actions (not hover-only) using the existing readiness reason copy and `aria-describedby`. When none exists, keep controls enabled as today. When Task becomes terminal, keep current hide behavior. Keep pending-action disable behavior and keep Hub refusal mapping for race conditions. Curved-link refusal remains governed by existing command refusal behavior, not added to this gate.
- Ctrl+F guard:
  - In the Cards document keydown handler, call the existing editable-target guard before handling the Mod+F shortcut. When focus is in a textarea, text-like input, select, or contenteditable, do not preventDefault, do not open Card Find, and do not move focus. Keep Escape and find-close restoration behavior intact for the open find input. Card bracket navigation already guards editable targets and must remain guarded.
- Command palette expansion:
  - Extend the palette command model from destination/conversation-only entries to dynamic commands for Projects, Tasks, Cards, and Settings sections, alongside the five existing base commands. Use kind-discriminated stable ids, render labels from the message catalog, and include human keys/titles in searchable text (for example Task key plus title, Project key plus name).
  - Search is case-insensitive substring matching over label and key/title; keep ordering deterministic, clamp/move active index for the current result count, and reset active index when query changes. Preserve combobox/listbox, `aria-activedescendant`, ArrowUp/ArrowDown/Home/End/Enter/Escape, mouse hover, backdrop click, empty result status, and modal focus behavior.
  - Selection resolves to the existing shell actions or the navigation target contract: Project command focuses Project and navigates to Tasks; Task command reconciles scope/filter/selection and navigates to Tasks; Card command selects the Card in its correct queue and navigates to Cards; Settings-section command navigates to Settings with that section. Dynamic commands appear only when data is available. Do not add new global keyboard shortcuts in this remediation.
  - Add/update message catalog copy for new labels, counts, sheet close, Jump-to-latest/New messages, settle explanation, and count badge; regenerate generated messages and keep the drift check green.

### 6. Accessibility, trust, and polish

- Card body frame language:
  - Add `lang="en"` to the generated frame document `<html>` produced by the frame policy assembler for both srcdoc and loopback documents. Keep CSP, sandbox, hash-pinned bridge, token-themed host stylesheet, and host iframe title unchanged. Do not alter ADR 0006 containment rules.
- Control boundary contrast:
  - Introduce a 3:1 control boundary contract without changing particle tokens or adding Project color tokens. Strengthen the neutral strong-border token (palette strong line and its semantic border role) to a warm neutral that meets at least 3:1 against all three surfaces (canvas, panel, elevated). The calculated candidate `#7a7873` yields approximately 4.20:1 vs canvas, 3.90:1 vs panel, and 3.38:1 vs elevated and is acceptable if the token contrast test confirms it.
  - Use the strengthened control boundary token for the border of interactive controls: text inputs, selects, secondary and regular buttons, filter chips, composer input/panel control boundaries, Project focus select, Conversation button, clickable Activity rows, Settings tabs, pager buttons, Card action buttons, Task controls, and scope buttons. Keep the subtle border token for non-interactive dividers, panel outlines, and separators. Accent-primary and danger controls keep their existing accent/state border or filled treatment, which already exceed 3:1 against adjacent surfaces.
  - Update token contrast tests to assert the strong/control boundary token meets 3:1 against canvas, panel, and elevated, and add built-UI computed-style checks for representative controls across destinations. Particle token tests and no-raw-color guards remain unchanged and must keep passing.
- Target density:
  - Raise interactive target minimums to at least 24x24px, preferring 32-44px height for primary/product controls. Specifically ensure pager buttons, Card action buttons, Settings controls and tabs, Task filters/buttons, Activity rows, rail items, Conversation button, Project focus select, and composer Send meet the floor; icon-only controls such as pager arrows are at least 32x32px. Avoid making adjacent targets overlap; keep 4px spacing grid and reduced density not cramped.
- Activity affordance:
  - Give clickable Activity rows an always-visible affordance in their resting state (for example persistent boundary/row styling plus a visible trailing open indicator/icon) rather than hover-only background. Keep non-clickable Activity rows as plain text spans, preserve day grouping, time elements, target click behavior, and minimum target height.
- Card Conversation scope chip:
  - Restyle the Card Conversation scope chip as non-interactive metadata: remove clickable-chip affordance (no hover border/color change, no pointer cursor, muted metadata presentation) so it no longer impersonates Project/Task/Drone buttons. Keep human-readable label; no session id becomes visible. (Opening Conversation from the Card is intentionally not added because the Card session id is not guaranteed to be the Mind Conversation view.)
- Save role dirty-gating:
  - Compare each role editor's current normalized provider/modelId/thinkingLevel against its persisted baseline normalized the same way (including Sub-Mind's locked provider and absent thinking). Disable Save role when unchanged or saving; enable only when dirty and not saving. Successful save resets the baseline and disables Save again; swapping roles or receiving updated persisted data resets dirty state. Reuse existing feedback/error behavior and validation copy.
- Remove duplicated status:
  - Keep the header connection status control as the single connection indicator (connected/reconnecting/offline with Retry and live status semantics). Remove the connection status text from the rail footer. Move the open-Cards count into a visible badge attached to the Cards rail destination item, with accessible naming that includes the count, and remove the separate footer open-Cards line. This intentionally refines the earlier rail-footer presentation to eliminate duplicate status while keeping both facts visible in chrome.
- Keep Evidence and Checks expanded by default when present, and keep existing disclosure ordering and tests; do not relitigate the ADR 0015 decision.
- Keep motion limited to existing token-timed transitions and reduced-motion behavior. No particle behavior changes.

### 7. Verification gates and fixtures

- Extend existing browser test fixtures rather than adding production runtime dependencies: use seeded fake Tauri IPC and mock Hub seed options for overflowing Conversation transcripts with timestamps, blocked/hold/Drone-active Tasks, and multiple cards/tasks/projects for palette and persistence checks. Extend seed options only as needed for deterministic test data; no backend or contract changes.
- Keep `./init.sh` as the single verification path. It must continue to run drift checks (tokens, messages, bridge, contract mirror), strict TypeScript, Bun unit/component tests, app build (including the build performed by the browser suite runner), and the built-UI browser suite with zero failures, zero axe violations on covered surfaces, and zero console/page errors.

## Testing Decisions

### Seams

- One primary seam: the existing built-UI Playwright browser suite with seeded fake Tauri IPC and mock Hub (`openApp` with viewport/localStorage/seed options, checker assertions, axe-core injection). It exercises the real built app, geometry, hit-testing, focus, inertness, modal behavior, scroll behavior, computed contrast, and integration across modules.
- One secondary seam: the existing Bun unit/component tests (`bun:test` plus static React markup rendering and pure model/reducer modules) for deterministic logic in shell state/navigation, task readiness/settle gating, conversation parsing/scroll-follow model, activity model, settings model/dirty-gate, token contrast, frame policy, modal focus helpers, keyboard/editable-target guard, and formatting.
- No new seams are proposed. Do not introduce a new test harness, browser framework, or DOM library; reuse the existing browser harness and Bun test setup. Existing browser suites to extend or keep green as prior art are the accessibility suite (axe scans plus keyboard/dialog/tab/announcement behavior), particles suite, notifications suite, and containment/bridge suite; existing Bun prior art includes shell state/palette/components tests, stage component/model tests for Cards/Tasks/Conversation/Activity/Settings, generated token contrast tests, frame policy tests, modal focus tests, keyboard/editable-target tests, and formatting tests.

### What makes a good test

- Test observable behavior from the outside: rendered roles/names/text, element bounds and hit-testing, scroll offsets, focus location, inert attributes, keyboard action outcomes, computed colors/contrast, accessibility violations, and console/page errors. Do not assert internal state names, CSS class implementation details, or full DOM snapshots where behavioral assertions exist.
- Prefer pure-model assertions for decisions (filters, scope reconciliation, scroll follow state transitions, settle gate, timestamp parsing, token contrast, dirty comparison) and one built-UI assertion per user-visible contract.
- Geometry tests assert invariants rather than brittle exact pixels: a task row bounding rect is fully inside the list pane client rect and `elementFromPoint` at its center resolves to the row button; panels stay within min/max bounds and never cause document overflow; empty-state regions do not intersect; controls meet minimum target dimensions.
- Accessibility tests assert zero serious/critical/color-contrast axe violations on each destination, Settings section, open dialogs, palette, and Card frame language; keep behavior checks for tab order, focus trap/restoration, announcements, and keyboard shortcuts.
- Every browser scenario checks zero page errors and zero console errors through the existing handle error helper.

### Coverage and prior art

- Tasks layout regression (browser): seed Tasks at 1024x768, 1280x800, 1440x900, and 1600x900; assert row bounds fully inside list pane, center hit-test returns row button, list scrolls to further rows, empty-filter and no-selection regions render in distinct non-overlapping panes, and the 1024 drawer with Tasks open satisfies the same row geometry checks. Prior art: accessibility suite destination/landmark/tab traversal checks and TasksStage component tests.
- Workspace allocation, Settings, and Cards (browser + component): assert destination panel width is within the configured destination clamp/readable minimum at 1280/1440/1600, canvas/field region remains non-zero and visible around opaque panels, document has no horizontal or vertical overflow at all four viewports, Settings subnav is horizontal above the form and form spans the panel width, Model roles show compact rows plus one active editor, Save role dirty-gating works, and Card footer/Expand/Evidence/Checks defaults remain. Prior art: existing axe scans across views/settings sections, accessibility Expand/withdraw checks, CardsStage/SettingsStage component tests.
- Narrow drawer and Dev tools (browser): at 1024x768 assert first-load destination discoverability (open sheet or visible text/badge toggle), drawer has dialog/aria-modal semantics, scrim, background inert, initial focus inside, Tab/Shift+Tab trapped, Escape closes, backdrop click closes, focus restores to toggle, Send is not an actionable/hit-testable target while modal, Send is hit-testable when closed; collapsed Dev tools summary is absent from Tab traversal at 1024 and 1440 across views and becomes tabbable when opened. Prior art: accessibility suite dialog/tab traversal/focus restoration checks and modalFocus tests.
- Conversation live transcript (browser + model/component): seed an overflowing transcript with timestamps; assert focus remains in composer textarea after Enter and Send click, pinned transcript follows appended/streaming/wrapped content and resizes, scrolling up pauses follow and shows Jump to latest, new items update its indicator/count, activating it resumes follow and moves focus safely, each timestamped message renders `<time dateTime>` via shared formatter, You/Mind structure differs beyond color, and axe is clean. Prior art: existing ConversationStage/model tests, accessibility behavior checks, seed `conversationTranscripts` option.
- Navigation, state persistence, shortcut, and palette (browser + pure tests): set header focus Harbor then activate the CORE-7 scope chip and assert Project focus reconciles, filter updates, and CORE-7 detail is visible with a matching list; select a Task then choose a hiding filter and assert selection clears/no hidden detail; switch destinations repeatedly and assert Cards history/find/pager/selection, Tasks filter/tab/selection, Conversation draft/scroll, and Settings section persist; assert Settle buttons disabled with explanation on HARBOR-2 readiness facts and recover when facts change; assert Ctrl+F in composer does not open Card Find while Ctrl+F outside editable still does; assert palette search returns tasks, cards, projects, and Settings sections with keyboard combobox behavior and correct target navigation. Prior art: shellState/paletteCommands/shellComponents/TasksStage/CardsStage/SettingsStage/App component tests, accessibility palette/shortcut tests.
- Accessibility and polish (browser + unit): assert generated frame document includes `lang` in frame policy tests and browser frame check while host iframe title remains; token contrast test asserts control boundary >=3:1 on all three surfaces and browser computed-style checks verify representative control boundaries; target-size checks cover pager/Card actions/Settings controls/tabs/filters/Activity rows; Activity rows have a visible resting affordance; Card Conversation chip is non-interactive metadata; header/rail DOM contains a single connection status and no duplicate footer open-Cards line while Cards rail badge shows count; axe runs clean on every surface/dialog/settings section/palette; Evidence/Checks default expansion regression remains. Prior art: generated token contrast tests, framePolicy tests, accessibility suite axe/behavior checks, ShellRail/ShellHeader/ActivityStage/CardsStage tests.
- Browser fixture and gate checks: extend browser-tests suites list/coverage without changing suite runner semantics; `TESSIK_BROWSER_SUITE` filtering continues to work. Run full `./init.sh` after implementation (drift, strict typecheck, `bun test`, build via browser runner, browser suite), accepting only zero failures, zero axe violations, and zero console/page errors.

## Out of Scope

- Backend, Hub, HTTP/WebSocket contract, Tauri runtime, contract mirror schema, or fixture protocol changes; no runtime, build, test, or startup dependency on `~/projects/tessik`.
- Particle field motion, geometry, colors, density, size, canvas behavior, or token changes.
- New product features not raised by the review: reason-driven particle reactions to decision outcomes, onboarding or glossary surfaces, a new elevation register, new Project color tokens, light theme, glass/gradients, new radii, or new font stacks.
- Changing Evidence/Checks default expansion or other ADR 0015 Card disclosure decisions.
- Real data sources beyond local fixtures and mocks, new notifications behavior, or new global keyboard shortcuts beyond the existing shortcut set.
- Drag-resizing the content panel, persisted desktop divider geometry, or a new resize interaction model.
- Making the Card Conversation metadata chip open Conversation; this remediation restyles it as non-interactive metadata because the Card session id is not guaranteed to be the Mind Conversation.
- Changing Hub-side settle authority or removing refusal handling; only client-side gating from existing readiness facts is in scope.
- Publishing this specification to Curved or any issue tracker, applying triage labels, editing `feature_list.json`, or editing application code/tests/existing documentation as part of this spec task.

## Further Notes

- This specification was produced in a documentation-only task. No application code, tests, `feature_list.json`, or existing docs were modified. Ticket creation and tracking for the implementation work are left to a later agent/session per the task override; the user override explicitly says not to publish to Curved or apply labels.
- Assumptions made because no interview was allowed:
  - Narrow behavior: drawer opens by default on narrow first load unless explicitly closed in the session, and the toggle always shows visible text plus the open-Cards badge.
  - Modal approach: the narrow drawer is a modal sheet reusing the shared modal-focus/inert utility rather than a split layout; a modal sheet is simpler and keeps the composer from being an unmodal overlay target.
  - Desktop resize: no drag divider; destination-aware clamped widths are the chosen adequate approach.
  - Tasks threshold: two-pane at container width >= 560px, bounded stacked rows below that; this is a layout assumption validated by geometry tests at all supported viewports.
  - Conversation chip: restyled as non-interactive metadata rather than adding navigation that may not match the Mind session.
  - Settle gate reasons: exactly the existing readiness facts for unresolved blockers (waiting), hold (on hold), and active Drone; Curved-link refusal remains handled by existing refusal responses.
  - Conversation timestamps: parsed from entry/event `createdAt`/`created_at` and common timestamp aliases when present; messages without timestamps remain valid and render no time element. `formatReplyTimestamp` is shared out of Cards into the formatting module rather than duplicated.
  - Per-destination state is session-scoped via shell state; only existing destination and Project focus preferences remain persisted across restarts. This satisfies "across destination switches" without persisting transient drafts or find queries to disk.
  - Control boundary color candidate `#7a7873` is a target; the token contrast test is authoritative and must enforce >=3:1 against canvas, panel, and elevated while keeping particle tokens untouched.
  - Removing the duplicate connection/open-Cards footer text refines ADR 0014's rail-footer presentation in favor of a single header connection control and a Cards rail badge; keep both facts visible and accessible.
  - Existing message catalog drift checking means all new copy is added through the message generation workflow, not hand-edited generated output.
- Review questions intentionally deferred: field reactions to decision outcomes, onboarding/glossary, new elevation register, Project color tokens, and Evidence/Checks default changes are recorded in Out of Scope and are not prerequisites for this remediation.
- The existing accessibility skeleton (modal focus behavior, roving tabs, Escape handling, announcements, axe baseline, seeded browser harness) is prior art to reuse; do not fork it.
