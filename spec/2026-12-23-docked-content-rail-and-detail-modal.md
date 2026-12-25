# Docked Content Rail and Shared Detail Modal Specification (2026-12-23)

Source: grill-with-docs alignment session (2026-12-23).
Scope: frontend prototype only. Documentation synthesis; implementation follows in a later work item. Canonical Tessik vocabulary and the existing Hub contract are unchanged.

## Problem Statement

Citizens using Tessik Desktop cannot scan work or inspect one item efficiently:

- The right content rail ("card window") is too wide: Cards `clamp(480px, 46vw, 720px)` (590px at 1280x800), Tasks 614px, Activity 512px. It dominates the particle field and leaves little room for the workspace backdrop.
- Cards is a single-card pager, not a list. A Citizen cannot scan available Cards, see titles and types at a glance, or jump directly to one; History, Find, and bracket keys operate on a hidden sequence.
- Task detail is an inline two-pane surface; Activity rows navigate away to another destination. The three work surfaces use three different interaction models and duplicate modal/overlay chrome.
- Inspecting a Card requires an inline compact view plus a separate full-height Expanded viewer, with an Expand button in between, adding an extra step to the decision loop.
- The narrow-viewport sheet fallback triggers at 1180px, hiding the destination panel at the 1024x768 minimum even though a 352px dock fits comfortably there.

## Solution

Make the content rail a narrow, docked work list for Cards, Tasks, and Activity and open every item in one shared detail modal:

- Shrink the content rail for Cards, Tasks, and Activity to exactly twice the 176px left rail: 352px fixed at desktop. Conversation and Settings keep their current destination-aware widths.
- Each rail row is a compact, scannable summary: title (up to two lines), a type chip, and one minimal status affordance. Cards use the existing contract-derived type: Decision when the Card carries actions, Note when it does not.
- Selecting a row opens a shared DetailModal containing the full item: the complete decision-first Card with pinned footer, the existing Task detail with tabs and actions, or a plain-language Activity event summary with an Open Task/Card action.
- The modal replaces the inline Card view, the Expand button, and the Tasks two-pane detail. Nested modals remain supported (Activity -> Task/Card, Task -> Card, Card -> artifact viewer, confirmation dialogs).
- Lower the modal-sheet fallback breakpoint from 1180px to 860px so the dock stays docked at 1024x768 and wider; below 860px the existing default-open sheet behavior remains.

## User Stories

1. As a Citizen opening Cards, I want to see a list of Cards docked in a narrow rail, so that I can scan what needs attention without one Card claiming most of the screen.
2. As a Citizen looking at the Cards rail, I want each row to show the Card title and its type, so that I can tell a Decision from a Note before opening it.
3. As a Citizen reading a Card row, I want the type chip to read Decision when the Card carries actions and Note when it does not, so that the chip matches the Hub contract and glossary.
4. As a Citizen with an unread Card, I want a visible unread marker on its rail row, so that I can spot new Cards without opening them.
5. As a Citizen with a long Card title, I want the title clamped to two lines in the rail row, so that rows stay compact and the list remains scannable.
6. As a Citizen clicking a Card row, I want a modal to open with the complete Card (body, Evidence, Checks, Links, Replies, and pinned decision footer), so that I can understand and act on it in one place.
7. As a Citizen reading a Card in the modal, I want long bodies to scroll inside the modal while the decision footer, actions, and Withdraw stay pinned, so that the decision-first loop still works.
8. As a Citizen acting on a decision Card, I want the action buttons, stale-revision refusals, error copy, and live announcements to behave exactly as they do today, so that moving the Card into a modal does not regress decision handling.
9. As a Citizen opening a Card with Withdraw, I want the withdraw confirmation to appear as a nested modal above the Card modal with correct focus trapping and Escape ordering, so that destructive confirmation remains safe.
10. As a Citizen opening a Card with an artifact, I want the artifact file preview to appear above the Card modal, so that nested previews still work.
11. As a Citizen closing a Card modal, I want focus to return to the Card row that opened it, so that keyboard and screen-reader orientation is preserved.
12. As a Citizen clicking the modal backdrop, pressing Escape, or activating the close control, I want the Card modal to close, so that every dismissal path works consistently.
13. As a Citizen opening Cards with no open Cards, I want the existing quiet empty state in the rail, so that a successful empty snapshot is never confused with loading or failure.
14. As a Citizen with loading, error, or retry states on Cards, I want them to remain distinct and announced in the rail, so that trust states are not lost when the pager is replaced.
15. As a Citizen toggling Show History, I want the rail to list answered and withdrawn Cards instead of open Cards, so that history remains reachable.
16. As a Citizen viewing history Cards, I want rows to show their status affordance (answered or withdrawn) instead of an unread marker, so that closed state is visible in the list.
17. As a Citizen pressing Find on Cards, I want the rail to filter to Cards matching the query using the existing Card find matching scope, so that I can locate a Card by title, metadata, body, Evidence, Checks, or Replies.
18. As a Citizen using Find on Cards, I want the match count and step controls to reflect matching rail rows, so that Find feedback stays meaningful in list mode.
19. As a Citizen closing Find, I want the full rail list restored and focus returned to the Find trigger, so that search does not disturb my place.
20. As a Citizen on Cards, I want the "1 of N" pager and prev/next buttons removed, so that the rail list is the only navigation model.
21. As a keyboard-only Citizen on Cards, I want `[` and `]` to select the previous or next Card and open or update the Card modal, so that rapid Card stepping still works.
22. As a Citizen on Cards with a Project focus set, I want Cards to stay global and show the existing all-Projects cue, so that Project focus behavior does not change.
23. As a Citizen selecting a Card row, I want that row marked as current in the rail, so that the open Card is identifiable when I return to the list.
24. As a Citizen opening Tasks, I want the rail to show the existing task filters above a compact list of task rows, so that I can focus the list the same way as Cards.
25. As a Citizen viewing a task row, I want its title and minimal status affordance, so that I can tell Ready, Blocked, Active, or Closed work without opening every task.
26. As a Citizen selecting a task row, I want the existing Task detail (Overview, Timeline, Cards, Drones tabs plus Settle, Steer, and Cancel Drone actions) to open in the shared modal, so that all task functionality moves without loss.
27. As a Citizen viewing a Task modal, I want the Settle gate, disabled states, explanation, and sticky actions to remain reachable, so that settled readiness rules still apply.
28. As a Citizen opening the Drones tab and cancelling a Drone, I want the confirmation dialog nested above the Task modal with correct focus behavior, so that destructive actions remain guarded.
29. As a Citizen dropping a Task, I want the drop confirmation dialog nested above the Task modal, so that the confirmation flow is preserved.
30. As a Citizen opening the Cards tab inside a Task modal and selecting a Card, I want the Card modal to open on top of the Task modal, so that Card detail is reused and nested navigation works.
31. As a Citizen closing the Task modal, I want focus to return to the task row and the modal selection cleared, so that the list is ready for the next selection.
32. As a Citizen with an empty task filter or no tasks, I want the existing empty-filter and empty-scope messages in the rail, so that empty states stay readable in list-only layout.
33. As a Citizen changing the task filter or Project focus so the selected Task leaves scope, I want reconciliation to clear the selection and close the Task modal, so that the detail never disagrees with the visible list.
34. As a Citizen opening Tasks from a deep link, scope chip, command palette, or notification, I want Project focus and filter reconciled as before and the target Task opened in the modal, so that deep entry agrees with the visible list.
35. As a Citizen opening Activity, I want the existing day-grouped list to render in the narrow rail with each item as a shared row, so that Activity matches Cards and Tasks scanning.
36. As a Citizen viewing an Activity row, I want its existing plain-language label plus its event category, so that I can understand what happened before opening the detail.
37. As a Citizen clicking any Activity row, I want an Activity modal showing the plain-language event label, exact timestamp, actor, project, and target reference, so that I can inspect the event without leaving Activity.
38. As a Citizen viewing an Activity event that targets a Task or Card, I want an Open Task or Open Card action that opens the target detail modal above the Activity modal, so that I can go deeper without losing my Activity context.
39. As a Citizen viewing an Activity event with no target, I want the modal to show the summary without an Open action, so that non-targeted events are still inspectable.
40. As a Citizen, I want Activity modals to never show raw event payloads or internal identifiers, so that the plain-language vocabulary stays intact.
41. As a Citizen with Project focus set, I want Activity rows and its modal to follow the same filtering and reconciliation as today, so that Activity scope remains consistent.
42. As a Citizen at 1280x800, 1440x900, or 1600x900, I want the Cards, Tasks, and Activity rail fixed at 352px (twice the 176px left rail), so that the particle stage remains the workspace backdrop.
43. As a Citizen at the 1024x768 minimum viewport, I want the docked rail visible instead of a sheet, so that the rail is available where a 352px dock fits.
44. As a Citizen narrowing the window below 860px, I want the existing modal-sheet fallback (toggle with count, default open, scrim, inert background, trapped focus, Escape/backdrop close, session dismissal), so that small windows stay usable.
45. As a Citizen navigating the shell at any supported width, I want no horizontal or vertical overflow and the 320px particle field minimum preserved, so that the workspace remains stable.
46. As a Citizen opening Conversation or Settings, I want their existing wider rails and content unchanged, so that chat and settings forms do not lose required room.
47. As a Citizen switching away from Cards, Tasks, or Activity while a detail modal is open, I want the modal to close and the selection cleared, so that returning to the destination does not unexpectedly reopen a stale modal.
48. As a Citizen switching from Cards to Tasks and back, I want per-destination view state (history mode, find query, task filter, active tab) preserved while modal selections are cleared, so that navigation keeps context without stale overlays.
49. As a Citizen changing Project focus while a Card, Task, or Activity modal is open, I want the modal closed and selection reconciled with the new scope, so that focus and detail agree.
50. As a keyboard-only Citizen on a rail row, I want Enter or Space to open the modal, and Escape to close the topmost modal first, so that nested modals remain operable.
51. As a screen-reader Citizen, I want each rail row's accessible name to include its title, type or category, and status affordance, so that the row is understandable without visual layout.
52. As a screen-reader Citizen, I want the shared modal labelled by the item title with dialog semantics and focus moved inside, so that the context is announced on open.
53. As a screen-reader Citizen, I want background content inert while a modal is open and the underlying modal inert while a nested modal is open, so that focus cannot escape to hidden layers.
54. As a low-vision or motor-impaired Citizen, I want rail rows, modal close controls, and nested actions to meet existing 24px target and contrast standards, so that the new surfaces pass the same accessibility gates.
55. As a Citizen using the command palette to open a Task or Card, I want the destination to open with the item's modal already open, so that deep navigation stays direct.
56. As a Citizen activating a scope chip that points to a Task or Card, I want the same modal-opening behavior after scope reconciliation, so that chips and palette agree.
57. As a Citizen activating a notification for a Card, I want Cards to open with that Card modal visible, so that notification handling keeps working.
58. As a Citizen with a selected Card in history mode and a newly arriving Card, I want reconciliation to keep or clear selection using existing rules, so that modal visibility matches valid selection.
59. As a Citizen reading a Card in the modal, I want the Expand button removed because the modal is now the single Card detail surface, so that there is no redundant second viewer.
60. As a Citizen resizing the viewport while a modal is open, I want the modal to keep its width cap (`min(100%, 768px)`) and height behavior without clipping or overflow, so that resizing stays stable.
61. As a maintainer, I want the Hub contract mirror and Card type derivation untouched (Decision/Note derived from actions), so that this change stays a frontend prototype layout change.
62. As a maintainer, I want the shell direction documentation and a local ADR updated to record the reversal of the wide destination rails, Cards pager/expanded split, and Tasks two-pane detail, so that future sessions do not re-derive the old layout.
63. As a maintainer, I want `./init.sh` to pass with drift checks, strict type checking, Bun tests, and the built-UI browser suite after the migration, so that the repo remains restartable from the standard path.

## Implementation Decisions

### Layout and responsive shell

- The destination content rail width for Cards, Tasks, and Activity is a fixed `calc(var(--shell-rail-width) * 2)` = 352px, token-derived from the 176px left rail. Conversation and Settings keep their existing destination-aware widths.
- The existing grid formula with the 320px field minimum remains; at 1024x768 the dock plus field minimum fits.
- The narrow content-sheet media query moves from 1180px to 860px (176 rail + 352 dock + 320 field minimum, with margin). Below 860px the existing sheet behavior is retained unchanged: default open on first load, labeled toggle with count, scrim, inert background, modal focus, Escape/backdrop/close, session-scoped dismissal.
- The particle field, composer placement, header, left rail, tokens, and motion rules are unchanged.

### Card type

- No contract change. Card type remains UI-derived from the existing contract shape: `deriveCardKind(card)` returns `"decision"` when `card.actions.length > 0`, otherwise `"note"`, using the existing Decision/Note catalog labels.
- The rail row's type chip replaces the old kind chip presentation; there is no `result`/`ask`/`grilling` enum and no new Card field, fixture field, or contract mirror update.

### Shared rail row

- Introduce one shared rail-row component used by Cards, Tasks, and Activity adapters. It renders a title (two-line clamp), one type chip/label, and one optional status affordance, as a full-row button.
- Cards adapter: title, Decision/Note chip, and unread marker when the Card is unread; history rows show answered/withdrawn status instead of the unread marker.
- Tasks adapter: title plus minimal readiness/status affordance from existing task classification/readiness (Ready, Blocked, Active, Closed).
- Activity adapter: existing plain-language event label plus event category, inside the existing day grouping.
- Row accessible name combines title, type/category, and status affordance. Selected row carries current state semantics.
- No author, project, task, drone, or timestamp metadata is rendered in rail rows; those stay in the detail modal (Card/Task scope chips and metadata remain unchanged inside the modal).

### Cards list and controls

- The Cards stage becomes a list of open Cards (or history Cards) ordered by the existing open/history ordering helpers. The single-card pager, prev/next buttons, and "1 of N" position are removed.
- Show/Hide History toggles between open and history lists using existing `historyMode` state.
- Find becomes a rail-level filter over the loaded Cards using the existing Card find matching model (title, metadata, body, Evidence, Checks, Replies) when Card detail is available. Count and step state reflect matching rows; closing Find restores the list and focus to the trigger. In-card highlight traversal is retired as part of the move to list mode.
- `[` and `]` step the selected Card and open/update the Card modal.
- Existing global Cards cue, Project chip metadata inside the modal, loading/error/empty states, and read-state behavior are preserved.

### Tasks list and modal

- Tasks renders filters plus the shared rail rows; the inline two-pane detail pane, select hint, and Back button are removed.
- Selecting a task row opens the shared detail modal containing the existing Task detail component (header, key, title, status, Overview/Timeline/Cards/Drones tabs, task cards list, Settle/Steer/Cancel actions and Settle gate). The Task detail component is extracted so it can render in the Task modal and in a nested Task modal opened from Activity.
- Drop confirmation and cancel-drone confirmation remain nested dialogs above the Task modal.
- Selecting a Card in the Task modal's Cards tab opens the Card detail modal above the Task modal.
- Filters, readiness classification, project-focus reconciliation, and deep-link reconciliation keep their existing behavior; clearing selection closes the modal.

### Activity list and modal

- Activity keeps day grouping and project filtering in the rail; every row is activatable and opens the Activity event modal. Rows without a target show no Open action.
- An Activity event modal displays the existing plain-language event label as title, exact timestamp, actor, project, and target reference (task key/title or Card title), derived from existing feed/model parsers. Raw event payload and internal IDs are not rendered.
- When the event has a Task or Card target, the modal's Open Task/Open Card action opens the target detail modal above the Activity modal without switching destination. The target's detail data uses the same data-source paths as the destination surface; Card actions and Task tabs/actions work inside the nested modal.
- Activity gains controlled view state for the selected event so modal visibility is deterministic; reconciliation with Project focus clears selection when the event leaves the filtered feed.

### Shared detail modal

- Build one shared detail-modal component from the existing expanded Card overlay behavior and shared modal-focus utility: `role="dialog"`, `aria-modal="true"`, labelled by the item title, fixed scrim, width `min(100%, calc(var(--space-8) * 24))` (768px), Escape/backdrop/close dismissal, focus trapped inside, and focus returned to the originating rail row on close.
- Height modes: `fill` (full viewport height) for Card and Task modals so the Card decision footer stays pinned and Task tabs/actions remain usable; `auto` capped at viewport height for Activity event modals.
- Card modal hosts the full Card content directly (no inline card, no Expand button): header/chips/title/meta, body frame, Evidence, Checks, Links, Replies, and pinned decision footer with actions, refusal/error handling, and Withdraw trigger. Artifact preview stays a nested modal above it.
- Modal stack is owned by the existing modal-focus stack: nested modals inert lower layers and restore focus correctly; Escape closes the topmost modal first.
- Modal visibility derives from per-destination selection state (existing card open/history selection and task `selectedTaskId`; new Activity selection). Closing a modal clears the corresponding selection.
- Switching destination closes an open modal and clears its selection, while per-destination filters/history/find/tab state continues to persist. Changing Project focus reconciles selection and closes modals when the selected item leaves scope.
- Deep links (notifications, command palette, Task/Card scope chips, navigation targets) continue to navigate to the destination and reconcile focus/filter, then open the target modal via selection state.

### Documentation and prototype constraints

- Update the frontend direction document to replace the wide destination rails, Cards pager/inline/expanded split, and Tasks two-pane detail with the docked rail and shared modal model.
- Add a local ADR in this repository recording the reversal and its trade-offs. Do not edit the canonical Tessik repository or its ADRs. GLOSSARY.md stays unchanged because no domain term changes; "Card" keeps its decision/note meaning.
- All new copy is added through the message catalog and generated messages drift check. Contract mirror files remain byte-identical.

## Testing Decisions

A good test asserts user-visible behavior at the highest seam that can observe it: layout and modal interactions through the built-UI browser harness, state transitions through the pure shell/view-state reducers, and component contracts through props/SSR and callback harnesses. Avoid tests that pin internal implementation, incidental CSS values, or duplicate the same assertion at multiple seams.

Proposed seams (confirm these match expectations before implementation):

1. **Built-UI browser app seam (primary, one seam for the feature)** - existing Playwright harness with seeded Hub fixtures, mock Tauri IPC/Hub, and axe. This is the highest seam and covers the end-to-end behavior: docked rail geometry and breakpoint, rail row content and accessibility, modal open/close/nesting/stacking, Card decision actions/withdraw/artifact, Task tabs/actions/confirmations, Activity detail and nested target modals, deep links, Project focus and destination changes, and no overflow at 1024x768, 1280x800, 1600x900, and sub-860 sheet width.
2. **Pure shell/view-state seam** - existing reducer and view-state helpers at the lowest cost: selection/open-close patches, destination-change modal clearing, Activity selection state, Project-focus reconciliation, and deep-link target application. Test with Bun unit tests.
3. **Component contract seam** - existing SSR and controlled-props style for Cards, Tasks, Activity, shell stage, and shared rail row/detail modal; callback behavior through pure patch helpers and the existing TasksStage hook-dispatcher harness where needed.

Module coverage and prior art:

- Update existing browser suites rather than fork them: layout (dock widths, 860 breakpoint, sheet fallback, no overflow; retire two-pane/1180 assertions), expanded-card-decision (Card modal opens directly from rail row; remove Expand-step assumptions), task-detail-layout (Task modal replaces two-pane/Back assertions; preserve tabs, settle gate, confirmations, focus), activity-affordance (rows open Activity modal; Open Task/Card nests target modal; retire direct-navigation assumptions), navigation (deep links and scope chips open modals; activity targets open nested modals), narrow-modal-stack (run at a sub-860 viewport and include detail-modal stacking above/below sheet), card-find-scope (list filtering behavior), target-sizes, accessibility (axe on rail rows and each modal kind, landmark/heading/focus semantics), and speakership where modalized Task/Activity content is exercised.
- Unit/component suites: view-state and shell-state reducers, navigation target application, CardsStage, TasksStage, ActivityStage, shared rail-row/detail-modal component tests, and App SSR. Retire pager-only, two-pane-only, and Expand-only assertions that no longer describe user-visible behavior.
- Add browser checks for: 352px measured rail at 1280/1440/1600; rail visible at 1024x768; sheet fallback below 860; Decision/Note chip derivation from actions; unread/history affordances; title clamp; bracket-key stepping; Task and Card nested modals and focus restoration; Activity modal fields/no raw payload; destination/Project change modal clearing; deep link and notification opening the modal.
- Retain existing pure model prior art: card ordering/kind/labels and find model, task filtering/readiness, activity feed building, modal focus utility tests.
- Gate with `./init.sh` (verify-state, frozen install, drift checks, strict typecheck, Bun tests, built-UI Playwright suite).

## Out of Scope

- Hub contract changes, generated contract mirror changes, or new Card fields/types; no `result`, `ask`, or `grilling` classification.
- Conversation and Settings content or width redesign.
- Particle field motion, geometry, colors, density, or size; tokens, palette, radii, glass/gradient, light theme.
- Real Tauri/Rust runtime, real Hub transport, or backend behavior; prototype fixtures and mocks only.
- Drag-and-drop docking, resizable rails, multi-select, URL routing, or keyboard shortcuts beyond `[`/`]` and existing modal/escape semantics.
- Filtering Cards by Project or changing Project-focus scope rules.
- Changes to canonical Tessik repository ADRs or GLOSSARY.md.
- Unrelated visual polish beyond what the layout/modal migration touches.

## Further Notes

- This design reverses earlier direction decisions (wide destination-aware rails for Cards/Tasks/Activity, Cards fixed panel plus pager plus Expand, Tasks stable two-pane layout). The local ADR records the trade-off: smaller rail gives the particle field room and a consistent scan-then-open model across work surfaces, at the cost of removing side-by-side Task list/detail and moving Card actions/body behind one click.
- Existing confirmation dialogs (withdraw, artifact preview, cancel-drone, drop) do not need to be rewritten as new features, but must stack correctly above the new shared detail modals and remain covered by their current accessibility behavior.
- Existing Card find matching scope is reused for rail filtering; the in-card match-highlight traversal and pager-specific Find stepping retire with the pager.
- Activity rows without a target become modal-activatable informational rows rather than plain non-interactive spans, because every row now opens its event summary modal.
- Sheet fallback tests move to a viewport below 860px; 1024x768 is now a docked-rail layout.
