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
- Conversation keeps `clamp(440px, 40vw, 640px)`. Settings no longer uses a wider destination rail: it is the fourth rail destination presented as a workspace dialog, while the prior destination's content-sheet width stays underneath (Cards/Tasks/Activity 352px; Conversation clamp).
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

### Settings destination dialog

- Settings remains the fourth rail destination. Opening Settings makes the Settings rail item the active destination while the prior workspace destination (Cards, Tasks, Activity, or Conversation) stays rendered underneath with its view state preserved: Cards history/find, Tasks filter and active tab, Activity state, Conversation state, Project focus, content-sheet width (352px for Cards/Tasks/Activity; Conversation clamp), and composer draft.
- Opening Settings closes any open Card, Task, or Activity detail modal stack without discarding other destination state.
- The Settings scrim covers exactly the shell-stage plus shell-content-sheet union at desktop widths. The header and left rail stay outside the scrim, visible, and interactive. The covered stage and content-sheet, including the composer, become inert. Settings forms stay usable.
- The Settings dialog is centered in the scrim region, capped at 960px wide, with a stable height bounded inside the scrim region and internal Settings panel scrolling so long sections do not overflow or resize the shell. It fits 1024x768 and wider with no overflow or clipped controls.
- Settings is non-modal at app level: `role="dialog"` labelled by the Settings title, with dialog semantics but no app-wide `aria-modal`, app-wide focus trap, or app-wide inerting of header or rail. Only the stage and content-sheet are inert. Initial focus enters Settings; focus returns to the opener on close (Settings rail trigger fallback when the opener no longer exists).
- Dismissal: close control, Escape (topmost layer first), scrim click, and Settings rail toggle. Closing returns to the prior destination with preserved state, width, and composer draft. Activating another rail destination or any header control closes Settings and performs that action. The Settings rail item toggles Settings closed.
- Settings is never persisted as the startup destination; stored Settings destination values are ignored on load and writes coerce to a page destination.
- Entry points all land in the same destination dialog: the rail, the Ctrl+, shortcut, the command palette Settings destination command, deep-link/navigation intent targeting a Settings section, and the `open_provider_settings` Card effect (lands on Providers).
- All six Settings sections (General, Model roles, Providers, Projects, Devices, Data), confirmations, palette/shortcut/deep-link entry points, and existing Settings content, sections, forms, sub-navigation, loading, error, retry, and empty states are unchanged.
- Nested Settings confirmations remain true modals above Settings with focus trapping and return focus. The command palette stacks above Settings: section commands keep Settings open and switch section; destination commands close Settings and navigate. Escape closes a confirmation first, then the palette, then Settings.
- At narrow widths (<=860px), the content sheet remains the existing hidden full-viewport drawer. Opening Settings closes any open drawer; Settings overlays the shell-stage area with the header and rail live and interactive; the dialog stays bounded with internal scrolling in short viewports; closing Settings returns to the prior destination with the drawer left closed; activating another narrow rail destination closes Settings and follows existing narrow destination navigation without reopening an unsolicited drawer.

### Navigation and state

- Changing destination closes the modal and clears selection while preserving per-destination history, find, task filter, active tab, and conversation state. Opening Settings as a destination dialog preserves the prior destination state underneath while Settings is active, clears detail-modal selections, and closes back to the prior destination.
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
- Making Settings a non-modal workspace dialog keeps the header and rail live, so only the stage and content sheet are inert; nested confirmations and palette stacking with Escape/focus ordering add layering complexity.

### Neutral

- Conversation keeps its rail, content, and width unchanged. Settings opens as a destination dialog over the preserved prior destination rather than taking a destination rail width or replacing the underlying workspace.
- Card type derivation (Decision/Note from actions), trust states, palette, Settings content scope, motion, and deferred scope stay as previously directed.
- Documentation, local fixtures, and browser/unit coverage migrate to the list-and-modal model; no runtime, backend, or contract behavior changes.

## Reversal / scope notes

- This ADR reverses earlier local direction for wide destination-aware content rails, the Cards fixed panel + pager + inline/expanded viewer, Tasks stable two-pane detail, and the 1180px sheet breakpoint.
- This ADR also corrects the Settings decision to the accepted rail-destination workspace dialog.
- No changes to canonical Tessik ADRs/GLOSSARY, the Hub contract mirror, generated tokens/messages, the particle field, header/rail chrome, or Settings content scope.
- It does not edit canonical Tessik ADRs 0014 and 0015, the canonical GLOSSARY, or the 2026-12-21 direction record in the canonical repository. `frontend-direction.md` is updated in this repository.
- Scope is frontend prototype layout and interaction only: no Hub contract change, no new Card fields/types, no Project filtering of Cards, no Conversation redesign and no Settings content redesign, no particle/token/motion changes, and no drag-and-drop, resizable rails, URL routing, or shortcuts beyond `[`/`]` and existing modal/Escape semantics.

## References

- `spec/2026-12-23-docked-content-rail-and-detail-modal.md`
- `spec/2026-12-28-settings-destination-dialog.md`
- `frontend-direction.md`
- Canonical Tessik decisions: `~/projects/tessik/docs/adr/0014-field-aware-desktop-composition-and-visual-hierarchy.md`, `~/projects/tessik/docs/adr/0015-decision-first-card-layout-and-token-themed-bodies.md`
