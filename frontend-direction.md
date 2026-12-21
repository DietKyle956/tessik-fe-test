# Frontend Direction

- Date: 2026-12-21
- Status: alignment complete; no implementation started
- Review artifact: `frontend-design-review.md`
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
- First pass covers visuals, information architecture, and trust presentation. Deep keyboard, focus-trap, shortcut, destructive-confirmation, hit-target, and contrast work remains fe-022 unless it blocks a surface being touched.

### Composition and shell

- The particle canvas spans the full main stage behind all destinations and the composer. Stage content uses opaque inset panels that leave clear field margins. The composer is an opaque input directly on the field.
- Header and rail remain opaque chrome. The rail stays label-based with four destinations, narrows to about 176px, uses a Spice active indicator distinct from hover, and carries compact connection/open-decision status in its footer.
- The 64px header keeps the Conversation control. Project focus is visibly labeled and left-aligned next to the brand. The composer shows the same scope as an integrated status line rather than a separate floating pill.
- The prototype-only PrototypeDriver becomes a collapsed-by-default dev drawer, clearly labeled and outside the normal tab order until opened.

### Hierarchy

- Every destination gets one visible page `h1` at 24px/32px (`display`). Active Card and Task detail titles use 20px/28px (`section`). Subsections use 16px/24px (`title`). Body copy is 13px/20px. 12px/16px is metadata only.
- Surface hierarchy comes from canvas/panel/elevated tones, the 4px spacing grid, and dividers. Borders mark real boundaries and controls. Elevation is reserved for menus, dialogs, and popovers. Nested static panel stacks are flattened.
- Card body frames receive a host stylesheet generated from `design/tokens.json` and theme values through the existing bridge. The base provides warm surfaces, ink text, Spice links, 13px body text, padding, and styles for headings, lists, tables, blockquotes, code, and focus states. Body headings stay below the host Card title. Author inline CSS remains allowed; ADR 0006 containment and CSP stay unchanged.

### Decision loop

- Cards use a fixed-height frame with a pinned decision footer. Status, actions, and Withdraw stay visible while one content column scrolls.
- The body iframe auto-heights into that content column, eliminating nested iframe scroll. Expand opens a true full-height viewer.
- Evidence and Checks are expanded by default when present. Links and Replies start collapsed with summary count/status headers.
- Tasks uses stable two-pane widths. The stage does not resize with content, the list does not jump on selection, and empty-filter and no-selection messages never overlap.

### Trust and states

- Loading, truly-empty, and error states are visually distinct. Empty copy renders only after a successful load with no data. Errors use `role="alert"` and offer Retry.
- The header gains a persistent connection status control for connected, reconnecting, and offline states with Retry on failure.
- Settings remains reachable until fe-020 lands, with an honest placeholder naming the six planned sections: General, Model roles, Providers, Projects, Devices, Data. The composer stays hidden in Settings.
- Card/Task/Drone scope chips become human-readable and clickable. The composer scope, header Project control, and filtered stages agree.

### Motion

- Only token-timed 120ms/180ms ease-out transitions for overlays, disclosure, and state/focus changes, honoring reduced motion. No new particle behavior or geometry.

## Roadmap

Three features are inserted before fe-020. Deep behavioral accessibility remains fe-022.

| Order | Feature | Priority | Area | Title |
|---|---|---|---|---|
| 1 | fe-027 | 23 | design-system | Establish the visual foundation and field-aware shell |
| 2 | fe-028 | 24 | cards | Make Cards and Tasks decision-first |
| 3 | fe-029 | 25 | shell | Clarify trust states, Project focus, and unbuilt Settings |
| 4 | fe-020 | 26 | settings | Build the Settings page with sub-navigation |
| 5 | fe-021 | 27 | notifications | Add native OS notifications for new decision Cards |
| 6 | fe-022 | 28 | accessibility | Implement keyboard navigation, shortcuts, and WCAG 2.2 AA accessibility |
| 7 | fe-023 | 29 | quality | Add frontend verification gates for contract, containment, accessibility, and browser smoke |

### fe-027 - Establish the visual foundation and field-aware shell

Scope: decisions under Composition and shell, Hierarchy, Motion, and the token-themed Card body host stylesheet/bridge from Decision loop. Includes the rail/header geometry, dev drawer, stage `h1` roles, and surface/border flattening.

Verification focus:
- 1280x800, 1024x768, and 1600x900 checks: field visible around opaque inset panels and behind the composer; no glass, gradients, or radius changes; particle motion/geometry unchanged and unclipped; no horizontal overflow.
- Heading and type checks: one visible 24px page `h1` per destination, 20px active Card/Task title, 16px subsections, 12px metadata only, clean heading order.
- Surface checks: nested Tasks/Drones stacks flattened; borders only on boundaries/controls; elevation only on menus/dialogs/popovers.
- Shell checks: label rail around 176px, active Spice indicator distinct from hover, footer status/count, visibly labeled left-aligned Project focus, integrated composer scope, PrototypeDriver collapsed and out of tab order until opened.
- Card body frame checks: token-derived warm stylesheet, padding, headings/tables/code/lists, Spice links, 13px body, author inline CSS still works, theme bridge updates, sandbox/CSP unchanged.
- Motion checks: overlay/disclosure transitions honor reduced motion; no particle regression.
- Gates: `bun run tokens:check`, `bun run messages:check`, `bun run typecheck`, `bun test`, `bun run build`, and browser smoke with zero console/page errors.

### fe-028 - Make Cards and Tasks decision-first

Scope: Card fixed-height frame, pinned decision footer, single host scroll column, auto-height body iframe, full-height Expand, supporting-section defaults, Tasks stable two-pane layout, and empty-state overlap fix.

Verification focus:
- Long Card at 1280x800 and 1024x768: decision footer/actions visible without scrolling, only content column scrolls, iframe has no inner scroll, Evidence/Checks open by default when present, Links/Replies collapsed with summaries, Expand fills available height and removes dead space.
- Task selection and filter changes at 1280x800 and 1024x768: stage width stable, list does not jump, empty-filter and no-selection states never overlap, 20px detail title hierarchy applies.
- Touched surfaces do not regress current keyboard/focus behavior; full behavioral sweep remains fe-022.
- Gates: typecheck, tests, build, browser smoke with seeded rich and simple Cards plus Tasks at both viewports.

### fe-029 - Clarify trust states, Project focus, and unbuilt Settings

Scope: distinct loading/empty/error states, header connection status with Retry, Settings honest placeholder, Project focus presentation, all-Projects Cards cue, clickable scope chips with human keys/titles, unified composer scope.

Verification focus:
- Forced offline/reconnecting/error and initial loading: header status and stage errors appear with Retry; errors are announced; empty copy never appears on failure; Activity error has `role="alert"`.
- Successful empty snapshot: quiet empty copy appears only then.
- Project focus selection: Tasks/Activity filter, Cards remain global with an explicit cue and Project chips, composer scope agrees with header, chips show human keys/titles and open their target.
- Settings placeholder lists General, Model roles, Providers, Projects, Devices, Data and states it is not yet available; composer hidden in Settings.
- No raw internal IDs ("Task: t1", "Drone: d2") in human-facing scope chips.
- Gates: typecheck, tests, build, browser smoke for failure/empty/loading and focus states.

## Deferred or excluded

- Deep keyboard/focus restoration, modal focus traps, Escape handling, roving tabs, shortcut suppression in editable targets, destructive confirmations, hit-target sweep, and full contrast audit remain fe-022.
- Settings content, sub-navigation, provider/device/project forms, and destructive erase flow remain fe-020.
- Native OS notifications remain fe-021.
- Automated verification gates remain fe-023.
- Particle field motion, geometry, colors, density, and size stay untouched.
- No filtering Cards by Project; no new semantic accent usage for Projects; no glass, gradients, new radii, light theme, or new font stacks.
- No changes to the Hub contract, Rust/Tauri runtime, or anything outside the frontend prototype.
