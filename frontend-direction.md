# Frontend Direction

- Date: 2026-12-28
- Status: implementation complete through fe-062 and the Settings destination dialog redo (fe-064..fe-069, recorded under fe-063); direction aligned to the docked content rail, shared detail modal, and Settings destination dialog
- Review artifact: `frontend-design-review.md`
- Local ADR: `docs/adr/0001-docked-content-rail-and-shared-detail-modal.md`
- Source spec: `spec/2026-12-23-docked-content-rail-and-detail-modal.md`, `spec/2026-12-28-settings-destination-dialog.md`
- Canonical vocabulary: `~/projects/tessik/GLOSSARY.md` (this repo keeps no duplicate glossary)
- Canonical decisions: `~/projects/tessik/docs/adr/0006-cards-evidence-and-rendering-contract.md`, `0009-desktop-app-and-shared-design-system.md`, `0014-field-aware-desktop-composition-and-visual-hierarchy.md`, `0015-decision-first-card-layout-and-token-themed-bodies.md`

## Product intent

Tessik Desktop is a decision-first command center. The primary loop is: see what needs a decision, understand it, and act on it. Tasks, Activity, Drones, and Conversation support that loop. The shell should feel like Tessik's place, not a generic AI workspace with a particle skin.

The particle field is the workspace backdrop, not a hero graphic panel. It keeps its current motion, geometry, colors, and reduced-motion behavior.

## Decisions

### Scope and constraints

- Frontend prototype only: local fixtures, mocks, and the in-repo dev harness. No runtime, build, test, or startup path may read `~/projects/tessik`.
- Keep ADR 0009's calm native minimal constraints: opaque warm surfaces, platform system fonts, 5px radius for controls/panels/chips, 1px borders only for real boundaries and controls, minimal elevation for menus/dialogs/popovers, no gradients or glass effects, dark-only.
- Palette accents keep their semantic roles. Project identity uses key, name, chip, and typography, not semantic accent hues. New Project color tokens would require a token and ADR change.
- Cards remain global across Projects per ADR 0009. Project focus filters Tasks, Activity, and composer scope; Cards only show Project chips and a clear all-Projects cue.
- Primary viewport: 1280x800. Minimum supported viewport: 1024x768 with no overflow, clipping, or overlapping empty states. 1600x900+ expands gracefully. Desktop only.
- Canonical Tessik nouns stay visible: Mind, Drone, Card, Task, Project, Activity, Conversation, Neural Lace, Hub. Direct UI copy addresses the human as "You". Raw IDs in human-facing chips are replaced with human keys or titles.
- The Hub contract mirror, Card type derivation (Decision/Note derived from whether actions exist), generated tokens/messages, and the canonical Tessik repository's ADRs/GLOSSARY stay untouched.
- Remaining shell keyboard, shortcut, hit-target, and contrast sweep work stays fe-022 where it extends beyond the modal/dialog behaviors recorded here.

### Composition and shell

- The particle canvas spans the full main stage behind all destinations and the composer. The composer is an opaque input directly on the field. The grid preserves the 320px particle field minimum.
- Header and left rail remain opaque chrome. The left rail stays label-based with four destinations, narrows to 176px (`--shell-rail-width`), uses a Spice active indicator distinct from hover, and carries compact connection/open-decision status in its footer.
- The 64px header keeps the Conversation control. Project focus is visibly labeled and left-aligned next to the brand. The composer shows the same scope as an integrated status line rather than a separate floating pill.
- The prototype-only PrototypeDriver is a collapsed-by-default dev drawer, clearly labeled and outside the normal tab order until opened.
- The content rail is docked on the right of the particle stage:
  - Cards, Tasks, and Activity use a fixed 352px rail, `calc(var(--shell-rail-width) * 2)` (twice the 176px left rail). At 1024x768 the 352px dock plus the 320px field minimum fits without overflow.
  - Conversation keeps `clamp(440px, 40vw, 640px)`; its content and width are unchanged.
  - Settings remains the fourth rail destination. Opening Settings presents a non-modal settings dialog over the preserved underlying workspace destination and its content-sheet width (352px for Cards/Tasks/Activity; the Conversation clamp for Conversation), keeping that destination, its view state, Project focus, and composer draft rendered and preserved underneath the scrim. See "Settings destination dialog" below.
  - Below 860px (176px rail + 352px dock + 320px field minimum, with margin) the modal-sheet fallback applies to the content sheet. It keeps the existing default-open sheet behavior: labeled toggle with count, scrim, inert background, trapped focus, Escape/backdrop/close dismissal, and session-scoped dismissal. Opening Settings at these narrow widths closes an open content-sheet drawer and overlays only the stage area with the header and rail live; closing Settings leaves the drawer closed.

### Hierarchy

- Every destination gets one visible page `h1` at 24px/32px (`display`). Active Card and Task detail titles inside the shared modal use 20px/28px (`section`). Subsections use 16px/24px (`title`). Body copy is 13px/20px. 12px/16px is metadata only.
- Surface hierarchy comes from canvas/panel/elevated tones, the 4px spacing grid, and dividers. Borders mark real boundaries and controls. Elevation is reserved for menus, dialogs, and popovers. Nested static panel stacks are flattened.
- Card body frames receive a host stylesheet generated from `design/tokens.json` and theme values through the existing bridge. The base provides warm surfaces, ink text, Spice links, 13px body text, padding, and styles for headings, lists, tables, blockquotes, code, and focus states. Body headings stay below the host Card title. Author inline CSS remains allowed; ADR 0006 containment and CSP stay unchanged.

### Docked content rail and shared detail modal

This direction reverses the earlier wide destination rails, Cards pager/inline/Expanded split, and Tasks two-pane detail. The local ADR records the reversal and trade-offs: a narrower rail gives the particle field room and gives Cards, Tasks, and Activity one consistent scan-then-open model, at the cost of no side-by-side Task detail and moving Card body/actions behind one click.

#### Shared rail rows

- Cards, Tasks, and Activity adopt one shared `RailRow` model: a full-row button with a two-line clamped title, one type/category chip or label, and one optional status affordance.
- The row's accessible name combines title, type/category, and status. The selected row carries current state semantics.
- No author, project, task, drone, or timestamp metadata is rendered in rail rows; that metadata stays in the detail modal.
- Cards rows show the actions-derived Decision/Note chip, plus an unread marker for unread Cards or an answered/withdrawn status affordance for history Cards.
- Tasks rows show the existing readiness/status classification (Ready, Blocked, Active, Closed).
- Activity rows show the existing plain-language event label plus event category inside the existing day grouping; every row is activatable.

#### Cards

- Cards is a rail list of open or history Cards ordered by the existing open/history ordering helpers. Show/Hide History toggles the list; the pager, prev/next controls, inline Card view, Expand button, and "1 of N" position are removed.
- Find filters rail rows using the existing Card find matching model; match count and step controls reflect matching rail rows, and closing Find restores the list and returns focus to the trigger.
- `[` and `]` step selection through the list and open or update the Card modal.
- The Card modal hosts the complete decision-first Card: header/chips/title/meta, token-themed body frame, Evidence and Checks expanded by default when present, Links and Replies collapsed with summary headers, and the pinned decision footer with actions, Withdraw trigger, stale-revision refusal, error copy, and live announcements. The body scrolls while the footer stays pinned. Artifact preview and Withdraw confirmation stack as nested modals above it.
- Cards remain global across Projects with the existing all-Projects cue and Project chips in the modal. Decision/Note stays UI-derived from whether actions exist; no contract or fixture change.

#### Tasks

- Tasks renders existing filters above shared rail rows in the narrow rail. The inline two-pane detail pane, select hint, and Back button are removed.
- Selecting a row opens the shared Task detail modal containing the existing Task detail: header, key, title, status, Overview/Timeline/Cards/Drones tabs, task Cards tab content, Settle gate with its disabled states and explanation, and Steer/Cancel Drone/Settle actions.
- Drop confirmation, cancel-drone confirmation, and a Card selected from the Cards tab open as nested modals above the Task modal.
- Task filters, readiness classification, Project-focus reconciliation, deep-link reconciliation, and empty-filter/empty-scope messages keep their existing behavior in list-only layout.

#### Activity

- Activity keeps day grouping and Project filtering in the rail. Every row opens an Activity event modal with the plain-language event label as title, exact timestamp, actor, project, and target reference (task key/title or Card title), derived from existing parsers. Raw payloads and internal IDs are never rendered.
- Events with a Task or Card target offer Open Task/Open Card, which opens the target detail modal above the Activity modal without switching destination. Non-targeted events show the summary with no Open action.
- Activity has controlled selection state so modal visibility is deterministic; Project-focus reconciliation clears selection when an event leaves the filtered feed.

#### Shared DetailModal

- One shared DetailModal provides `role="dialog"`, `aria-modal="true"`, labelling from the item title, fixed scrim, width `min(100%, 768px)`, Escape/backdrop/close dismissal, focus trap, and focus return to the originating rail row.
- Height modes: `fill` for Card and Task modals (Card decision footer pinned, body scrolls; Task tabs/actions usable); `auto` capped at viewport height for Activity event modals.
- Nested modals stack above lower modals, mark lower layers inert, restore focus correctly, and close topmost first on Escape.
- Modal visibility derives from per-destination selection state. Closing a modal clears that selection.
- Changing destination closes the open modal and clears its selection while preserving per-destination history, Find, task filter, active tab, Conversation, and Settings state.
- Changing Project focus reconciles selection and closes modals when the selected item leaves scope.
- Deep links from notifications, command palette, scope chips, and navigation reconcile Project focus/filter as before and then open the target modal through selection state.

### Settings destination dialog

Settings remains the fourth left-rail destination, presented as a non-modal workspace dialog over the preserved underlying workspace.

- Destination and state: Opening Settings makes the Settings rail item the active destination while the prior workspace destination (Cards, Tasks, Activity, or Conversation) stays rendered underneath with its view state preserved (Cards history/Find, Tasks filter and active tab, Activity state, Conversation state), along with Project focus, the content-sheet width (352px for Cards/Tasks/Activity; the Conversation clamp for Conversation), and the composer draft.
- Detail-modal clearing: Opening Settings closes any open Card, Task, or Activity detail modal stack without discarding other destination state.
- Layering and geometry: The scrim covers exactly the shell-stage plus shell-content-sheet union at desktop widths; the header and left rail stay outside the scrim, visible, and interactive. Covered stage and content-sheet regions, including the composer rendered underneath, become inert. The dialog is centered in the scrim region, capped at 960px wide, keeps a stable height bounded inside the scrim region, and scrolls its Settings content internally so long sections do not overflow or resize the shell. It fits 1024x768 and wider with no overflow or clipped controls.
- Semantics and focus: The Settings surface uses `role="dialog"` labelled by the Settings title, with no app-wide `aria-modal`, no app-wide focus trap, and no app-wide inerting of header or rail (only the stage and content sheet are inert). Initial focus enters Settings on open; focus returns to the opener on close (the Settings rail trigger fallback when the opener no longer exists).
- Dismissal: Close control, Escape (topmost layer first), scrim click, and the Settings rail toggle. Closing returns to the prior destination with preserved state, width, and composer draft. Activating another rail destination or any header control closes Settings and performs that action. Settings is never persisted as the startup destination; stored Settings destination values are ignored on load and writes coerce to a page destination.
- Entry points and content: Rail activation, the Settings keyboard shortcut, command palette Settings destination command, deep-link/navigation intent targeting a Settings section, and the `open_provider_settings` Card effect (landing on Providers) all resolve to the same destination dialog and section targeting. All six Settings sections (General, Model roles, Providers, Projects, Devices, Data) and existing content, forms, sub-navigation, loading, error, retry, and empty states are unchanged by this presentation and navigation redo.
- Stacking: Nested Settings confirmations remain true modals above Settings with focus trapping and return focus. The command palette stacks above Settings: section commands keep Settings open and switch section; destination commands close Settings and navigate. Escape closes a confirmation first, then the palette, then Settings.
- Narrow widths (<=860px): The content sheet remains the existing hidden full-viewport drawer. Opening Settings closes an open drawer; Settings overlays the shell-stage area with header and rail live and interactive; the dialog stays bounded with internal scrolling in short viewports. Closing Settings returns to the prior destination with the drawer left closed. Activating another narrow rail destination closes Settings and follows existing narrow destination navigation without reopening an unsolicited drawer.
- Shared DetailModal: Card, Task, and Activity detail modals continue to use the shared DetailModal behavior recorded above (`role="dialog"`, `aria-modal="true"`, focus trap, inert lower layers, Escape ordering). `aria-modal` and the app-wide modal path remain for true modals only (detail modals, Settings confirmations, command palette); the top-level Settings destination dialog does not use that app-wide path.

### Trust and states

- Loading, truly-empty, and error states are visually distinct. Empty copy renders only after a successful load with no data. Errors use `role="alert"` and offer Retry.
- The header carries a persistent connection status control for connected, reconnecting, and offline states with Retry on failure.
- Settings opens as a non-modal workspace dialog over the preserved destination; the workspace and composer stay rendered underneath the scrim (the composer inert while covered), and closing returns to the prior destination with its state and composer draft intact. Existing Settings content, sections, forms, sub-navigation, loading, error, retry, and empty states are unchanged by this presentation and navigation redo.
- Conversation keeps its existing wider rail and content.
- Scope chips are human-readable and clickable. The composer scope, header Project control, and filtered stages agree.

### Motion

- Only token-timed 120ms/180ms ease-out transitions for overlays, disclosure, and state/focus changes, honoring reduced motion. No new particle behavior or geometry.

## Evolution and roadmap

The visual foundation and field-aware shell (fe-027), decision-first Cards and Tasks (fe-028), trust states/Project focus/unbuilt Settings (fe-029), the docked content rail and shared detail modal migration (fe-055..fe-062), and the Settings destination dialog redo (fe-064..fe-069, corrected feature recorded under fe-063) are complete. fe-062 is documentation and gating only: it records this direction and the local ADR, then gates the migration. fe-020 Settings content and sub-navigation are complete and unchanged by the presentation and navigation redo.

| Order | Feature | Area | Title |
|---|---|---|---|
| 1 | fe-027 | design-system | Establish the visual foundation and field-aware shell |
| 2 | fe-028 | cards | Make Cards and Tasks decision-first |
| 3 | fe-029 | shell | Clarify trust states, Project focus, and unbuilt Settings |
| 4 | fe-055..fe-061 | shell/work-surfaces | Dock the content rail and move work detail into the shared detail modal |
| 5 | fe-062 | documentation | Record docked rail and shared detail modal direction and gate migration |
| 6 | fe-064..fe-069 | shell/settings | Redo Settings as a non-modal destination dialog over the preserved workspace (corrected fe-063) |
| 7 | fe-020 | settings | Build the Settings page with sub-navigation |
| 8 | fe-021 | notifications | Add native OS notifications for new decision Cards |
| 9 | fe-022 | accessibility | Complete keyboard navigation, shortcut, hit-target, and WCAG 2.2 AA sweep beyond implemented modal/dialog behavior |
| 10 | fe-023 | quality | Add frontend verification gates for contract, containment, accessibility, and browser smoke |

### fe-062 - Record direction and gate the migration

Scope: documentation and gate alignment for the docked content rail and shared detail modal implemented in fe-055..fe-061.

Verification focus:
- `frontend-direction.md` and `docs/adr/0001-docked-content-rail-and-shared-detail-modal.md` describe the 352px docked rail, 860px sheet fallback, shared RailRow, shared DetailModal, Cards list/history/Find/bracket stepping, Tasks modal tabs/actions/Settle gate, Activity event modal with nested target modals, selection clearing, deep links, and preserved Conversation/Settings/canonical constraints.
- No current-direction claims remain for wide Cards/Tasks/Activity rails, Cards pager/inline/Expanded split, Tasks two-pane detail, or the 1180px breakpoint.
- Migration verifies with `./init.sh`: drift checks, strict typecheck, Bun tests, and the built-UI browser suite at 1024x768, 1280x800, 1440x900, 1600x900, and a sub-860 sheet width.
- Canonical Tessik repository, ADRs, GLOSSARY, contract mirror, generated tokens/messages, particle field, composer placement, header, left rail, and motion remain unchanged.

## Deferred or excluded

- Remaining deep keyboard/focus, roving-tab, shortcut suppression, hit-target, and full contrast audit sweeps stay fe-022 beyond the modal/dialog behaviors implemented in the docked-rail migration.
- Existing Settings content, sections, forms, sub-navigation, loading/error/retry/empty states, and destructive erase flow are unchanged by this presentation and navigation redo.
- Native OS notifications remain fe-021.
- Automated verification gates remain fe-023.
- Particle field motion, geometry, colors, density, and size stay untouched.
- No drag-and-drop docking, resizable rails, multi-select, URL routing, or keyboard shortcuts beyond `[`/`]` and existing modal/Escape semantics.
- No filtering Cards by Project; no new semantic accent usage for Projects; no glass, gradients, new radii, light theme, or new font stacks.
- No changes to the Hub contract, contract mirror, generated tokens/messages, Rust/Tauri runtime, canonical Tessik docs/ADRs/GLOSSARY, or anything outside the frontend prototype.
