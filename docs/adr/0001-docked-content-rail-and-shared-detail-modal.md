# ADR 0001: Docked Content Rail and Shared Detail Modal

- Status: Accepted
- Date: 2026-12-28

## Context

The 2026-12-21 frontend direction placed wide, destination-aware content rails on Cards, Tasks, and Activity; made Cards a fixed-height single-card panel with a pager and an Expand viewer; gave Tasks a stable two-pane list/detail layout; and triggered the narrow modal-sheet fallback at 1180px. In practice this produced three different work-surface interaction models, let the content rail dominate the particle field, hid Cards behind a pager instead of a scannable list, added redundant Card views, and pushed the sheet fallback above the 1024x768 minimum viewport even though a narrow dock fits there.

The canonical Tessik ADRs and GLOSSARY are not edited by this change. The prototype's direction document (`frontend-direction.md`) is updated locally to record this reversal.

## Decision

Adopt a fixed, narrow docked content rail and one shared detail modal for Cards, Tasks, and Activity.

### Layout and responsive shell

- Cards, Tasks, and Activity use a fixed 352px content rail: `calc(var(--shell-rail-width) * 2)`, twice the 176px left rail.
- Conversation keeps `clamp(440px, 40vw, 640px)`.
- Settings opens as its own modal dialog over the entire shell-stage and shell-content-sheet area rather than widening the content sheet as a destination. The active destination and content-sheet width stay unchanged behind it; the modal provides the Settings title, close control, scrim, inert background, focus trap, Escape/backdrop dismissal, and focus return to the Settings rail trigger. Narrow screens cover the app with the modal while the narrow content sheet stays closed. Settings keeps its section content/state and is not persisted as a destination.
- The 320px particle field minimum remains. At 1024x768 the docked 352px rail renders with no overflow.
- The modal-sheet fallback breakpoint moves from 1180px to 860px (176px rail + 352px dock + 320px field minimum, with margin). Below 860px the existing default-open sheet behavior remains: labeled toggle with count, scrim, inert background, trapped focus, Escape/backdrop/close, and session-scoped dismissal.
- The particle field, composer placement, header, left rail, tokens, and motion rules are unchanged.

### Shared rail row

- Cards, Tasks, and Activity use one shared `RailRow` model: a full-row button with a two-line clamped title, one type/category chip or label, and one optional status affordance.
- The selected row carries current-state semantics. The accessible name combines title, type/category, and status affordance.

### Shared detail modal

- One shared `DetailModal` provides `role="dialog"`, `aria-modal`, labelling by the item title, a fixed scrim, width `min(100%, 768px)`, Escape/backdrop/close dismissal, focus trapping, and focus return to the originating rail row.
- Height modes: `fill` for Card and Task modals so the Card decision footer and actions stay pinned while the body scrolls and Task tabs/actions remain usable; `auto`, capped at viewport height, for Activity modals.
- Nested modals stack: lower layers are inert, Escape closes the topmost modal first, and focus is restored correctly. Modal visibility derives from per-destination selection state; closing clears the corresponding selection.

### Cards

- Cards is a rail list of open Cards or history Cards. Show History toggles the list.
- Find filters rail rows and the count/step controls reflect matching rows.
- `[` and `]` step selection and open or update the Card modal.
- The pager (`1 of N`, prev/next), inline Card, and Expand button are removed; the modal is the single Card detail surface.
- Decision/Note stays derived from whether actions exist; there is no contract change. Cards remain global across Projects.

### Tasks

- Tasks renders filters plus rail rows. The inline two-pane detail, select hint, and Back button are removed.
- Selecting a row opens the shared Task detail modal containing the existing Overview/Timeline/Cards/Drones tabs, Settle gate, Steer/Cancel Drone actions, nested confirmations, and nested Card modal on top.

### Activity

- Activity keeps day grouping and Project filtering; every row is activatable and opens an Activity event modal.
- The modal shows the plain-language event label, exact timestamp, actor, project, and target reference, with no raw payload or internal IDs.
- Targeted events offer Open Task/Card, which opens the target detail modal above the Activity modal without switching destination. Non-targeted events show no Open action.

### Navigation and state

- Changing destination closes the modal and clears selection while preserving per-destination history, find, task filter, active tab, conversation, and settings state.
- Changing Project focus reconciles selection and closes modals when the selected item leaves scope.
- Deep links (notifications, command palette, scope chips, navigation) reconcile focus/filter and then open the target modal.
- The Hub contract mirror, Card Decision/Note derivation, canonical Tessik docs/ADRs/GLOSSARY, particle field, tokens, and motion remain untouched.

## Consequences

### Positive

- The smaller 352px rail gives the particle field room to remain the workspace backdrop.
- Cards, Tasks, and Activity share one consistent scan-then-open model with shared rail rows and one detail modal.
- Cards becomes directly scannable (open and history lists, Find filtering, bracket stepping) instead of paging through a hidden sequence.
- Redundant Card surfaces (inline view and Expand viewer) collapse into one modal surface.
- The dock stays docked at the 1024x768 minimum viewport thanks to the 860px sheet breakpoint.

### Negative / trade-offs

- Removing side-by-side Task list/detail means a Task's detail now covers the rail and list context while open.
- Card actions and body move behind one click (open the modal) rather than being immediately visible inline.
- Nested modal stacking adds complexity: inert lower layers, Escape ordering, focus trapping, and focus restoration must stay correct across Activity -> Task/Card, Task -> Card, Card -> artifact viewer, and confirmation dialogs.
- Selection-derived visibility and cross-surface reconciliation add state transitions to cover (destination changes, Project focus changes, deep links, history/filter changes).

### Neutral

- Conversation rail, content, and width are unchanged. Settings content and sections are unchanged, but Settings now opens as its own modal over the shell-stage and shell-content-sheet instead of using a wider destination rail, so switching to Settings never resizes the content sheet.
- Card type derivation (Decision/Note from actions), trust states, palette, Settings placeholder scope, motion, and deferred scope stay as previously directed.
- Documentation, local fixtures, and browser/unit coverage migrate to the list-and-modal model; no runtime, backend, or contract behavior changes.

## Reversal / scope notes

- This ADR reverses earlier local direction for wide destination-aware content rails, the Cards fixed panel + pager + inline/expanded viewer, Tasks stable two-pane detail, and the 1180px sheet breakpoint.
- It does not edit canonical Tessik ADRs 0014 and 0015, the canonical GLOSSARY, or the 2026-12-21 direction record in the canonical repository. `frontend-direction.md` is updated in this repository.
- Scope is frontend prototype layout and interaction only: no Hub contract change, no new Card fields/types, no Project filtering of Cards, no Conversation redesign, no Settings section/content redesign beyond opening Settings as its own modal, no particle/token/motion changes, and no drag-and-drop, resizable rails, URL routing, or shortcuts beyond `[`/`]` and existing modal/Escape semantics.

## References

- `spec/2026-12-23-docked-content-rail-and-detail-modal.md`
- `frontend-direction.md`
- Canonical Tessik decisions: `~/projects/tessik/docs/adr/0014-field-aware-desktop-composition-and-visual-hierarchy.md`, `~/projects/tessik/docs/adr/0015-decision-first-card-layout-and-token-themed-bodies.md`
