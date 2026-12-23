# Session Handoff

## Verified Now

- What is currently working: fe-058 is complete. `./init.sh` runs frozen install, generated-artifact drift gates (`tokens:check`, `messages:check`, `bridge:check`, `contract:mirror:check`), strict `tsc --noEmit`, `bun test`, and the built-UI Playwright browser suite (20 suites).
- Activity rail: day-grouped `RailRow` list with plain-language event labels and category chips; every row including targetless rows opens an auto-height Activity modal (`data-detail-modal="activity"`, "Close Activity") showing label, exact timestamp, actor, project, and target reference with no raw payloads or internal IDs.
- Activity targets: Open Task / Open Card stack the target detail modal above the Activity modal without switching destination; nested Task detail reuses the extracted `useTaskDetailController` + `TaskDetailModalHost`, nested Card detail reuses `CardDetailModal`; Escape closes the topmost modal first and focus returns to the Open action and then the originating row.
- Activity selection is controlled shell view state (`viewState.activity.selectedEventId`) and reconciles against the current filtered feed when Project focus or events change.
- What verification actually ran: drift gates green; strict `tsc --noEmit` exit 0; 1470 Bun tests pass / 0 fail across 69 files; full browser suite 3687/3687 checks across 20 suites with clean axe scans and zero console/page errors; `./init.sh` and `verify-state` pass.
- Evidence captured: `claude-progress.md` Session 070 and `feature_list.json` fe-058 evidence.

## Changed This Session

- Activity core: `desktop/ui/src/activity/activityModel.ts`, `ActivityStage.tsx`, `styles.css`, tests; messages added to `design/messages/en.json` and regenerated `generated/messages.ts`.
- Shared state: `desktop/ui/src/shell/viewState.ts`, `shellState.ts` and tests add `ActivityViewState`, `patchActivityView`, and reconciliation with `events`.
- Task detail reuse: new `desktop/ui/src/tasks/taskDetailController.ts` and `TaskDetailModalHost.tsx`; `TasksStage.tsx` now consumes the extracted controller with preserved behavior.
- App wiring: `desktop/ui/src/App.tsx` passes Activity view state, project lookups, data sources and callbacks; removed Activity target destination navigation.
- Browser suites: updated `activityAffordance.ts`, `navigation.ts`, `targetSizes.ts`, `accessibility.ts`, `borderContrast.ts`; stabilized the task-row border check by waiting for the transition color before asserting.
- Docs/state: `claude-progress.md`, `session-handoff.md`, `feature_list.json`, `feature-events.jsonl`.

## Broken Or Unverified

- Known defect: none.
- Known limit: contract mirror drift from the sibling `~/projects/tessik` checkout is unchanged; `contract:mirror:check` only guards the local mirror manifest.
- Known limit: browser tests use system Chromium when present or Playwright's bundled Chromium; CI installs Chromium.
- Known limit: existing Vite extensionless-import and large-chunk warnings remain.

## Next Best Step

- fe-059: Close detail modals and reconcile selection on destination and Project focus changes; then fe-060 deep links/notifications/palette, fe-061 352px rail/860px sheet, fe-062 docs/ADR.
- What must not change: keep `./init.sh` as the single standard verification path; keep contract mirror and canonical Tessik untouched; preserve full nested modal focus/Escape ordering.

## Commands

- Startup/verification (standard): `./init.sh`
- Drift gates: `cd desktop/ui && bun run verify:drift`
- Unit/component tests: `cd desktop/ui && bun test`
- Browser suite: `cd desktop/ui && bun run test:browser`
- Focused browser suite: `cd desktop/ui && TESSIK_BROWSER_SUITE=activity-affordance bun run test:browser`
- Message/token/bridge regenerate: `cd desktop/ui && bun run messages:gen && bun run tokens:gen && bun run bridge:gen`
