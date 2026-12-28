# Settings Destination Dialog Specification (2026-12-28)

Source: grill-with-docs alignment session (2026-12-28), refining the Settings decision recorded in the docked rail and shared detail modal direction.
Scope: frontend prototype only. Documentation synthesis; implementation follows in a later work item. Canonical Tessik vocabulary, the existing Hub contract, and the Settings section content are unchanged.

## Problem Statement

Citizens using Tessik Desktop get an inconsistent Settings experience from the current implementation:

- Settings is treated as a destination-less modal layered outside the rail destination model, so the rail never shows Settings as the active destination and the prior destination is not clearly modelled as the place Settings returns to.
- The modal presentation uses app-wide modal semantics: `aria-modal`, an app-wide focus trap, and app-wide inerting. This makes the header and left rail unavailable while Settings is open even though they are visible, so a Citizen cannot switch destinations, change Project focus, or use header controls without dismissing Settings first.
- At narrow widths Settings covers the whole app, including the header and left rail, instead of overlaying only the workspace stage area.
- The dialog has no stable, centered, bounded-width and bounded-height geometry with internal scrolling; the panel is stretched across the whole overlay region.
- The direction document and local ADR currently describe the destination-less modal behavior (focus trap, `aria-modal`, narrow app-wide coverage), so the repo's recorded direction disagrees with the intended product decision.
- The previous `fe-063` implementation commit mixed code, tests, docs, ADR, and feature state in one direction; redoing it cleanly requires reverting that commit back to the `fe-062` baseline and recording fresh evidence under the corrected `fe-063` decision.

## Solution

Keep Settings as the fourth rail destination, but present it as a workspace dialog over the stage and content sheet:

- Opening Settings makes Settings the active rail destination while the destination that was visible underneath, its view state, and its content-sheet width stay rendered and preserved.
- The scrim covers exactly the `shell-stage` plus `shell-content-sheet` union. Header and left rail stay visible and interactive. Covered stage and sheet content becomes inert so obscured controls cannot be clicked or tabbed to.
- The Settings dialog is centered, capped at 960px wide, has a stable height bounded inside the scrim region, and scrolls its Settings content internally.
- Settings is a non-modal dialog at app level: it has dialog semantics labelled by the Settings title, but no `aria-modal` and no app-wide focus trap. Initial focus enters Settings; focus returns to the opener on close.
- Closing via the close control, Escape, scrim click, or the Settings rail toggle returns to the prior destination. Activating another rail destination or any header control closes Settings and performs that action.
- Nested Settings confirmations remain true modals. The command palette stacks above Settings; section commands jump within Settings, and destination commands close Settings and navigate.
- Opening Settings closes any open Card, Task, or Activity detail modal; other destination state stays preserved.
- The composer stays rendered in the preserved workspace underneath the scrim.
- At narrow widths (<=860px) the content-sheet is a hidden full-viewport drawer; opening Settings closes that drawer, overlays the shell-stage area with header and rail live, and closing returns to the prior destination with the drawer left closed.
- Settings is never persisted as the startup destination.
- All six Settings sections, confirmations, palette/shortcut/deep-link entry points, and `open_provider_settings` card flows remain unchanged.

The repository plan is a full revert of the previous `fe-063` commit back to the `fe-062` baseline, then a clean redo under `fe-063` with fresh verification evidence, followed by correcting the direction document and local ADR.

## User Stories

1. As a Citizen, I want Settings to remain the fourth rail destination, so that the shell's destination model stays consistent with Cards, Tasks, and Activity.
2. As a Citizen opening Settings, I want the Settings rail item to become the active destination, so that the rail shows where I am.
3. As a Citizen opening Settings from Cards, Tasks, Activity, or Conversation, I want the previous destination to stay rendered underneath, so that my workspace is not replaced or reset.
4. As a Citizen opening Settings from Cards, I want the Cards content-sheet width to remain unchanged underneath the scrim, so that the workspace does not resize.
5. As a Citizen opening Settings from Tasks, I want the 352px Tasks content-sheet width to remain unchanged underneath the scrim, so that the workspace does not resize.
6. As a Citizen opening Settings from Activity, I want the 352px Activity content-sheet width to remain unchanged underneath the scrim, so that the workspace does not resize.
7. As a Citizen opening Settings from Conversation, I want the Conversation content-sheet width to remain unchanged underneath the scrim, so that the wider Conversation rail is preserved.
8. As a Citizen opening Settings, I want the previous destination's view state (Cards history/find, Tasks filter/tab, Activity state, Conversation state) to stay preserved, so that closing Settings returns me to the same context.
9. As a Citizen, I want the Settings scrim to cover exactly the union of the stage and content sheet, so that Settings visually belongs to the workspace rather than covering app chrome.
10. As a Citizen, I want the header to remain visible and interactive while Settings is open, so that I can use header controls.
11. As a Citizen, I want the left rail to remain visible and interactive while Settings is open, so that I can switch destinations directly.
12. As a Citizen, I want activating another rail destination while Settings is open to close Settings and navigate to that destination, so that rail navigation is immediate.
13. As a Citizen, I want activating the Settings rail item while Settings is open to close Settings and return to the prior destination, so that the rail item works as a toggle.
14. As a Citizen, I want activating any header control while Settings is open to close Settings and perform that header action, so that header behavior is not blocked by Settings.
15. As a Citizen, I want the Settings dialog centered inside the scrim region, so that it reads as a deliberate workspace dialog.
16. As a Citizen, I want the Settings dialog capped at 960px wide, so that Settings forms remain comfortable to use at wide viewports.
17. As a Citizen, I want the Settings dialog to keep a stable height bounded inside the scrim region, so that switching sections does not make the dialog jump or overflow the workspace.
18. As a Citizen scrolling within a long Settings section, I want scrolling to happen inside the Settings dialog, so that the header, rail, and underlying shell remain stable.
19. As a Citizen, I want the Settings dialog to have dialog semantics labelled by its Settings title, so that assistive technology announces the dialog context.
20. As a Citizen using a screen reader, I do not want the Settings dialog to claim the rest of the app is modal, so that the live header and rail remain reachable and accurately described.
21. As a keyboard-only Citizen, I do not want an app-wide focus trap while Settings is open, so that I can move between Settings, the header, and the rail.
22. As a keyboard-only Citizen opening Settings, I want initial focus to move into the Settings dialog, so that keyboard interaction starts in the new surface.
23. As a keyboard-only Citizen closing Settings via any dismissal path, I want focus to return to the opener, so that I keep my place in the shell.
24. As a keyboard-only Citizen, I want obscured stage and content-sheet controls to be inert while Settings is open, so that focus and pointer activation cannot reach hidden controls behind the scrim.
25. As a pointer user, I want clicking the scrim outside the Settings dialog to close Settings, so that dismissal matches other overlays.
26. As a keyboard-only Citizen, I want pressing Escape to close Settings when no nested confirmation or palette is above it, so that Escape behaves predictably.
27. As a Citizen, I want the Settings close control to close Settings, so that there is an explicit dismissal action.
28. As a Citizen closing Settings, I want to return to the prior destination with its preserved view state and content-sheet width, so that opening Settings does not disrupt my work.
29. As a Citizen opening Settings while a Card detail modal is open, I want that detail modal closed, so that no stale detail modal sits under or over Settings.
30. As a Citizen opening Settings while a Task detail modal is open, I want that detail modal closed, so that no stale detail modal sits under or over Settings.
31. As a Citizen opening Settings while an Activity detail modal is open, I want that detail modal closed, so that no stale detail modal sits under or over Settings.
32. As a Citizen opening Settings while a nested detail modal is open, I want the detail modal stack closed, so that the preserved destination returns without stale overlays.
33. As a Citizen opening Settings, I want the global composer to stay rendered in the preserved workspace underneath the scrim, so that the workspace underneath is genuinely preserved.
34. As a Citizen, I want the composer content and draft state preserved when Settings opens and closes, so that Settings does not clear my in-progress message.
35. As a Citizen, I want the composer region to be inert while covered by the Settings scrim, so that I cannot accidentally type or submit through the overlay.
36. As a Citizen switching from Settings to another destination via the rail, I want Settings to close and the destination to render normally, so that navigation never leaves Settings stranded.
37. As a Citizen using the command palette while Settings is open, I want the palette to stack above Settings, so that palette interaction is not hidden by the Settings overlay.
38. As a Citizen choosing a Settings section command from the palette, I want Settings to stay open and jump to that section, so that section commands work within Settings.
39. As a Citizen choosing a destination command from the palette, I want Settings to close and the chosen destination to navigate, so that destination commands are unambiguous.
40. As a Citizen opening the palette and selecting the Settings destination command while Settings is closed, I want Settings to open as the active destination, so that palette entry matches rail entry.
41. As a Citizen opening Settings via the keyboard shortcut, I want the same destination-dialog behavior as the rail entry, so that every entry point agrees.
42. As a Citizen opening Settings through a deep link or navigation intent targeting a Settings section, I want Settings to open on that section, so that deep entry lands correctly.
43. As a Citizen triggering an `open_provider_settings` Card effect, I want Settings to open on the Providers section, so that Card flows remain unchanged.
44. As a Citizen pressing Escape when the palette is stacked above Settings, I want Escape to close the palette first and keep Settings open, so that topmost layers dismiss in order.
45. As a Citizen pressing Escape when a Settings confirmation is open, I want Escape to close the confirmation first and keep Settings open, so that nested confirmations dismiss in order.
46. As a Citizen opening a Settings confirmation (such as revoke device or erase all data), I want it to remain a true modal above Settings with focus trapping and return focus, so that destructive confirmations stay guarded.
47. As a Citizen, I want all six Settings sections (General, Model roles, Providers, Projects, Devices, Data) to remain available with unchanged content, so that this change is presentation and navigation only.
48. As a Citizen, I want Settings forms, sub-navigation, and keyboard tab behavior inside Settings to remain unchanged, so that existing Settings work is not regressed.
49. As a Citizen, I want Settings loading, error, retry, and empty states to remain unchanged inside the dialog, so that trust states are preserved.
50. As a Citizen at a narrow width (<=860px), I want the content sheet to remain a hidden full-viewport drawer while Settings is open, so that the drawer does not compete with the Settings dialog.
51. As a Citizen opening Settings at a narrow width while the content-sheet drawer is open, I want that drawer closed, so that Settings opens cleanly.
52. As a Citizen at a narrow width, I want Settings to overlay the shell-stage area while the header and left rail stay live, so that narrow layouts keep chrome usable.
53. As a Citizen closing Settings at a narrow width, I want to return to the prior destination with the drawer left closed, so that closing Settings does not reopen an unsolicited sheet.
54. As a Citizen at a narrow width, I want the Settings dialog to stay bounded with internal scrolling, so that Settings remains usable in short viewports.
55. As a Citizen at the supported desktop viewports, I want no horizontal or vertical overflow and no clipped Settings controls, so that the dialog fits the workspace at 1024x768 and wider.
56. As a Citizen opening Settings at the 1024x768 minimum viewport, I want the dialog to fit inside the scrim region with internal scrolling, so that the minimum viewport stays usable.
57. As a Citizen, I want Settings never to be persisted as the startup destination, so that launching the app always starts on a real workspace destination.
58. As a Citizen with stored preferences containing Settings, I want startup to ignore that destination and boot on the default page destination, so that old or corrupt preferences cannot strand startup on Settings.
59. As a Citizen closing Settings, I want the stored destination preference to remain a page destination, so that persistence stays coherent.
60. As a Citizen, I want opening Settings to preserve the Project focus, so that Settings does not change workspace scope.
61. As a Citizen changing Project focus from the header while Settings is open, I want Settings to close and the Project focus action to take effect, so that header controls behave normally.
62. As a screen-reader Citizen, I want the Settings dialog not to declare `aria-modal`, so that the interactive header and rail are not announced as unavailable.
63. As a screen-reader Citizen, I want the scrim-covered workspace stage and content sheet to be inert, so that only live chrome and Settings are exposed for interaction.
64. As a low-vision or motor-impaired Citizen, I want the Settings dialog, close control, tabs, and fields to retain existing target size, focus ring, and contrast standards, so that the presentation change passes accessibility gates.
65. As a Citizen, I want Settings motion to use the existing token-timed overlay transitions with reduced-motion handling, so that no new motion behavior is introduced.
66. As a maintainer, I want the previous `fe-063` commit fully reverted back to the `fe-062` baseline, including code, tests, docs, ADR, feature list, and event log, so that the redo does not carry the rejected destination-less modal design.
67. As a maintainer, I want the corrected Settings decision redone under `fe-063` with fresh verification evidence, so that the feature audit trail accurately reflects the accepted design.
68. As a maintainer, I want the direction document and local ADR updated after the redo to describe Settings as a rail destination presented as a workspace dialog, so that future sessions do not re-derive the rejected design.
69. As a maintainer, I want the Hub contract mirror, generated tokens/messages, particle field, header/rail chrome, and canonical Tessik docs untouched, so that this remains a scoped frontend presentation change.
70. As a maintainer, I want the verification path (`./init.sh` drift checks, strict typecheck, Bun tests, and the built-UI browser suite including axe) to pass with fresh evidence, so that the repo remains restartable from the standard path.

## Implementation Decisions

### Destination model and state

- Settings remains one of the four shell rail destinations. Opening Settings makes Settings the active rail destination while the shell retains the previous workspace destination, its per-destination view state, and its content-sheet width as the preserved underlying workspace. It is not a separate destination-less overlay state outside the destination model.
- The underlying workspace remains rendered underneath the Settings scrim so that the previous destination, its content-sheet width, and its state are visibly and structurally preserved rather than unmounted.
- Opening Settings clears only detail-modal selections (Card, Task, Activity detail modals and any nested detail stack); it preserves other destination view state such as Cards history/find, Tasks filter and active tab, Activity view state, and Conversation state.
- Closing Settings via the close control, Escape, scrim click, or the Settings rail toggle returns to the prior destination. Activating another rail destination or any header control closes Settings and performs that action.
- The Settings rail item reflects the active destination while Settings is open and acts as a toggle to close Settings back to the prior destination.
- Settings section state remains in shell view state and is preserved across open/close and destination changes, but Settings is excluded from persisted startup destination preferences; stored Settings values are ignored on load and never written as a destination.

### Dialog geometry and layering

- The Settings scrim covers exactly the union of the shell stage and content sheet (the workspace grid area below the header and to the right of the left rail) at desktop widths. The header and left rail remain outside the scrim, visible, and interactive.
- The Settings dialog is centered within the scrim region, capped at a maximum width of 960px, and keeps a stable height bounded inside the scrim region with internal Settings scrolling so long sections do not overflow or resize the shell.
- The composer remains rendered in the preserved workspace underneath the scrim; the covered stage and content-sheet region, including the composer, becomes inert while Settings is open.
- At widths at or below 860px, the content-sheet is the existing hidden full-viewport drawer. Opening Settings closes the drawer; Settings overlays the shell-stage area while the header and left rail stay live; closing Settings returns to the prior destination with the drawer left closed. Activating another rail destination follows the existing narrow destination navigation behavior.

### Semantics, focus, and dismissal

- The top-level Settings surface has dialog semantics (`role="dialog"`) labelled by the Settings title, but is non-modal at app level: no `aria-modal`, no app-wide focus trap, and no app-wide inerting of the header or rail.
- Only the obscured stage and content-sheet content is inert while Settings is open, so covered controls cannot be clicked or reached by keyboard navigation while header and rail controls remain live.
- Initial focus enters the Settings dialog on open. Closing returns focus to the opener (the Settings rail trigger when opened from the rail or shortcut; the previously focused control where it still exists; otherwise the Settings rail trigger).
- Dismissal paths: close control, Escape (when not consumed by a higher layer), scrim click, and Settings rail toggle. Escape ordering follows topmost layer first: nested Settings confirmation, then command palette when stacked above Settings, then Settings itself.
- The existing shared modal focus utility remains the mechanism for true modals (detail modals, Settings confirmations, command palette). The top-level Settings dialog uses the narrower non-modal workspace-dialog behavior rather than that utility's app-wide inert and focus-trap path, while nested Settings confirmations continue to use the true-modal path above it.

### Palette and other entries

- The command palette stacks visually and in focus/inert ordering above Settings. Section commands keep Settings open and switch the active Settings section; destination commands close Settings and navigate to the chosen destination; the Settings destination command opens Settings when closed.
- Rail activation, the Settings keyboard shortcut, palette destination and section commands, deep-link/navigation intents targeting Settings, and `open_provider_settings` Card effects all resolve to the same Settings destination presentation and section targeting. All six Settings sections, confirmations, and entry points keep their existing content and behavior.

### Revert, redo, and documentation

- Fully revert the previous `fe-063` commit back to the `fe-062` baseline, including code, tests, docs, ADR, feature list, and feature event log, so the rejected destination-less modal implementation leaves no residue.
- Redo the Settings destination dialog under `fe-063` with fresh evidence recorded through the standard verification workflow.
- After the redo, update the frontend direction document and local ADR to record only the corrected decision: Settings is a rail destination presented as a non-modal workspace dialog over the stage and content-sheet union, with header/rail live, bounded centered geometry, preserved underlying destination and width, narrow drawer coordination, and no Settings startup persistence.
- Keep the Hub contract mirror, generated tokens/messages drift baseline, particle field, header/rail chrome, canonical Tessik docs/ADRs/GLOSSARY, and Settings content scope untouched.

## Testing Decisions

A good test asserts user-visible and accessible behavior at the highest seam that can observe it. Geometry, inertness, focus movement, and stacking must be asserted in the built-UI browser because they depend on real layout and DOM focus behavior; state transitions and entry-point routing belong in pure shell/view-state tests; markup and ARIA contracts belong in component SSR/presentational tests. Tests should not pin incidental CSS values, internal component structure, or repeat the same assertion at multiple seams.

Proposed seams (confirm these match expectations before implementation):

1. **Built-UI browser app seam (primary)** - the existing Playwright app harness with seeded Hub fixtures, mock Tauri IPC/Hub, and axe. This is the highest seam and covers end-to-end behavior: Settings active rail state, preserved destination and content-sheet width for Cards/Tasks/Activity/Conversation, scrim bounds equal to the stage+content-sheet union, centered 960px-capped dialog and stable bounded height with internal scrolling, header/rail interactive and stage/sheet inert, non-modal dialog semantics (no `aria-modal`), initial focus and opener focus return, close control/Escape/scrim/Settings-rail-toggle dismissal, switching rail destinations and header controls, palette stacking and section vs destination commands, detail-modal closing on open, composer preserved underneath, narrow drawer closed on open and left closed on close, Settings startup persistence exclusion, all six sections/confirmations/entry points/`open_provider_settings`, no overflow at supported viewports, target sizes/contrast, and clean axe scans.
2. **Pure shell/view-state seam** - existing reducer and view-state helpers at low cost: Settings active destination with preserved underlying destination and view state, open/close/toggle transitions, clearing detail-modal selections without losing other destination state, other destination/header/palette actions closing Settings, Escape ordering with palette and confirmations, Settings section preservation, and preference read/write excluding Settings. Reuse the existing shell-state, view-state, navigation-target, and palette-command unit suites.
3. **Component contract seam** - existing SSR and presentational component tests for the app shell, rail, stage, and Settings surface: rail active state and Settings destination rendering, Settings dialog markup and labelling without `aria-modal`, preserved underlying workspace rendering, and Settings section rendering unchanged. No new seam is required; these three existing seam types cover the feature.

Modules tested and prior art:

- Built-UI browser suites to update rather than fork: the Settings suite (geometry, dialog semantics, sections), layout (viewport geometry, rail widths, narrow drawer), navigation (rail/shortcut/deep-link/`open_provider_settings` entry and focus), palette (Settings destination and section commands, stacking), accessibility (focus order, inertness, axe, focus return), narrow modal stack (Settings with confirmations/palette and detail modals), target sizes, and border/contrast suites. Retire assertions that encode the rejected active-destination-preserved-under-Settings, `aria-modal`, app-wide focus trap, and narrow full-app coverage behavior.
- Unit suites: shell state reducer, view state helpers, navigation target application, palette command construction, and any Settings presentation helper; prior art is the existing pure reducer/navigation tests from the docked-rail migration.
- Component suites: app SSR, ShellRail/ShellStage component contract, and Settings surface/SettingsStage tests; prior art is the existing SSR and controlled-props component tests.
- Gate verification through the standard `./init.sh` path (state consistency, drift checks, strict typecheck, Bun tests, built-UI browser suite with axe) and record fresh evidence under `fe-063` after the revert and redo.

## Out of Scope

- Redesigning Settings content, sections, forms, sub-navigation, validation, or destructive confirmation flows (existing Settings work stays as-is).
- Hub contract changes, contract mirror changes, generated tokens/messages changes, or new Card fields/effects.
- Changing Cards, Tasks, Activity, Conversation, the shared DetailModal, composer behavior, or the docked rail width model.
- Changing the 860px narrow breakpoint or the existing narrow content-sheet drawer behavior beyond closing/keeping it closed around Settings.
- Particle field, header/rail chrome, tokens, motion rules, radii, palette, light theme, or glass/gradient effects.
- Real Tauri/Rust runtime, real Hub transport, or backend behavior; prototype fixtures and mocks only.
- Drag-and-drop docking, resizable rails, URL routing, or new keyboard shortcuts beyond existing Settings entry points and modal/Escape semantics.
- Editing canonical Tessik docs/ADRs/GLOSSARY or publishing this spec to an issue tracker.
- Implementing code or reverting the previous commit as part of this documentation task.

## Further Notes

- This spec corrects the Settings decision recorded in the 2026-12-23 docked-rail spec, `frontend-direction.md`, and the local ADR. Those artifacts currently describe Settings as a destination-less modal with `aria-modal`, an app-wide focus trap, and narrow full-app coverage; after the redo they must describe the corrected rail-destination workspace-dialog model only.
- Main implementation risk: the existing shared modal focus utility performs app-wide sibling inerting, focus trapping, and owns Escape in a LIFO stack. The top-level Settings dialog must not use that app-wide path because header and rail remain live; only stage and content-sheet content is inert, while nested confirmations, detail modals, and the command palette still use the true-modal stack. Escape and focus ordering across the non-modal Settings layer and the true-modal stack should be covered explicitly in browser tests.
- Secondary risks: keeping the content-sheet width fixed to the previous destination while the active rail destination is Settings (CSS grid must not adopt a Settings destination width); ensuring the command palette stacks above Settings without becoming inert behind it; coordinating the narrow drawer open/closed state across Settings open, close, and subsequent destination navigation; and removing all rejected `fe-063` behavior from code, tests, docs, ADR, feature list, and event log before redoing under `fe-063`.
