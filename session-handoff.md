# Session Handoff

## Verified Now

- What is currently working: fe-017 Tasks list and master-detail view is complete. Tasks rail destination renders Ready/Active/Blocked/Closed filters within active Project focus with natural-key ordering; selecting a Task opens Overview/Timeline/Cards/Drones tabs. Overview shows key, title, status, outcome, description, readiness/blocked reasons (direct unresolved blockers, hold, Curved refusing, active Drone), parent/children, link views, repo, and read-only Curved field/status note. Timeline fetches `/api/tasks/:id/timeline`; Cards shows Task-scoped Cards open-first with History; Drones shows attempts with status/role/report/typed evidence (rows/checks/before-after pictures with host-owned artifact previews) and on-demand read-only transcript (`/api/drones/:id/transcript`). Settle Task done/dropped (dropped requires confirmation dialog with consequences and optional reason), Steer Drone, and Cancel Drone when an active Drone exists post app-level commands and surface typed refusal errors (task_not_open, active_drone, open_children, drone_terminal, drone_not_active, curved_owned_field, empty_message, invalid_input, refused, generic). No Files tab, no drag-to-change-status, no editable Curved-owned fields.
- What verification actually ran: `cd desktop/ui && bun run bridge:check && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`; `./init.sh`; seeded mock-Hub Vite dev browser smoke via injected `__TESSIK_DEV_HUB_HOST__` (37 checks) after final edits.
- Evidence captured: `bridge:check ok (6222f5067de66bfbf75117968d11268efe50c261b20075cac8795fad2f654b95)`; tokens/messages up to date; strict tsc exit 0; 963 Bun tests pass / 0 fail across 45 files (275,579 expect calls; +74 task tests across taskModel/taskDataSource/TasksStage/viewStore/hubTransport/App/ShellStage); Vite build 78 modules (45.95 kB CSS, 962.71 kB main); `./init.sh` verify-state passes. Browser smoke `ok: true` all 37 checks: default Ready list, Project focus Alpha/Beta filtering and key order, all four filters, detail overview fields/blocked reasons/parent/children/links/repo/Curved read-only, exactly four tabs no Files, Timeline events fetched once for selected task, Task Cards open-first + History, Drones attempts/status/role/report/evidence, transcript not fetched until toggled and read-only, active_drone refusal typed alert, Steer Drone and Cancel Drone command bodies, active controls disappear after cancel, dropped dialog consequences/cancel/confirm, open_children typed refusal after confirm with dialog closed, Settle done command with summary and move to Closed list, all mock Hub requests Bearer authenticated, zero page/console errors, token background/computed layout.

## Changed This Session

- Code or behavior added: `desktop/ui/src/tasks/taskWire.ts`, `taskModel.ts` + tests, `taskDataSource.ts` + tests, `TasksStage.tsx` + tests; `view/viewStore.ts` (+tests) raw snapshot entity override, task/drone record mappers/selectors and upsert actions, project/task shell mappers; `transport/hubTransport.ts` (+tests) raw snapshot entities, timeline/transcript reads, app-level settle/steer/cancel commands; `App.tsx` (+tests) task data source and TasksStage wiring; `shell/ShellStage.tsx` (+tests) `tasksContent` slot; `cards/cardDataSource.test.ts` FakeTransport stubs; `design/messages/en.json` + generated `messages.ts` tasks.* copy; `styles.css` token-only Tasks master-detail/filter/detail/tabs/actions/dialog/drones styles with `pointer-events: auto`; fe-017 transitioned to passing with evidence.

## Broken Or Unverified

- Known defect: none in fe-017 behavior.
- Known limit: mirrored contract still has empty placeholder `ProjectSnapshot`/`TaskSnapshot`/`DroneSnapshot` and no task/drone command or event types, so tasks/drones/projects are parsed app-level from raw snapshot arrays in transport, and timeline/transcript reads plus `settle_task`/`steer_drone`/`cancel_drone` are app-level prototype shapes on `/api/commands` until upstream contract/Hub lands.
- Known limit: bundled sidecar stub snapshot remains empty and does not implement task detail/timeline/transcript endpoints or task commands; browser verification used the injected dev mock Hub host. Live task event updates over WS are not part of the app-level prototype wire yet.
- Known limit: local contract mirror remains at clean TES-55 (53 canonical + 24 invalid fixtures); sibling `../tessik` has newer evidence/frame containment contract, so `contract:check` drifts. `contract:check` is not part of `./init.sh`.
- Known limit: unused `demo.*` catalog entries remain; Vite config extensionless import warning remains; Evidence artifact URLs may refetch pictures when the task's Drone list updates.
- Risk for the next session: preserve Cards host chrome/ordering/read/History/evidence/Replies/effects and Card frame sandbox/CSP/bridge pinning. Task wire/model must keep deriving readiness only from direct `blocks` edges, no drag status changes, no editable Curved fields, and dropped confirmation; do not add a second copy of task derivation/action logic in components.

## Next Best Step

- Highest-priority unfinished feature: fe-018 Build the Activity feed.
- Why it is next: fe-017 closed Tasks list/detail over app-level entities; fe-018 builds the Activity visible set and timeline over the same Hub View state.
- What counts as passing: Activity filtered by Project focus showing Activity-visible task/drone/card/cut-off items (excluding quiet steering/edits/internal tool/report bodies), live updates from View state, calm feed ordering, and no inline Card composer conflict.
- What must not change during that step: preserve fe-014 Cards stage, fe-015/fe-016 frame containment/bridge pinning, and fe-017 Tasks list/detail/actions/typed refusals.

## Commands

- Startup: `./init.sh`
- Verification: `cd desktop/ui && bun run bridge:check && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`
- Message regeneration: `cd desktop/ui && bun run messages:gen`
- Token regeneration: `cd desktop/ui && bun run tokens:gen`
- Bridge regeneration: `cd desktop/ui && bun run bridge:gen`
- Bridge hash/bundle check: `cd desktop/ui && bun run bridge:check`
- Contract parity (requires clean sibling checkout or `TESSIK_REPO`): `cd desktop/ui && bun run contract:check`
- Focused web debug command: `cd desktop/ui && bun run dev -- --host 127.0.0.1`
- Tauri debug build: `cd desktop && ../desktop/ui/node_modules/.bin/tauri build --debug --no-bundle`
- Rust tests: `cargo test --manifest-path desktop/src-tauri/Cargo.toml` and `cargo test --manifest-path desktop/hub-sidecar/Cargo.toml`
