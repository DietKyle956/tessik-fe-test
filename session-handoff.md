# Session Handoff

## Verified Now

- What is currently working: fe-029 Clarify trust states, Project focus, and unbuilt Settings is complete. Header persistently shows connection state (Connected/Reconnecting/Connecting/Offline) with Retry when offline. Cards, Tasks, Activity, and Conversation distinguish loading, empty, and error states; empty copy only renders after a successful load; errors use role=alert with Retry; loading uses role=status. Settings shows an honest placeholder naming General, Model roles, Providers, Projects, Devices, and Data with Not yet available and keeps the composer hidden. Project focus filters Tasks and Activity, matches the composer scope, and leaves Cards global with an explicit cue. Project/Task/Drone chips resolve to human names/keys/titles and open project-focused Tasks, the selected Task, or its Drones tab. HubTransport.retry() wakes reconnect backoff and restarts a stopped loop.
- What verification actually ran: `cd desktop/ui && bun run tokens:check && bun run messages:check && bun run bridge:check && bun run typecheck && bun test && bun run build`; `./init.sh`; headless Chromium dev browser smoke at 1280x800 and 1024x768 with an in-page seeded mock Hub covering loading, offline/error, Retry recovery, reconnecting, empty snapshot, Project focus, chip targets, Settings placeholder, and layout geometry.
- Evidence captured: tokens/messages drift checks up to date; `bridge:check ok (6222f5067de66bfbf75117968d11268efe50c261b20075cac8795fad2f654b95)`; strict tsc exit 0; 1153 Bun tests pass / 0 fail across 53 files (358619 expect calls); Vite build 89 modules (62.10 kB CSS, 1006.39 kB main); `./init.sh` verify-state passes. Browser smoke: state checks 13/13, 1024 layout checks 8/8, seeded focus/chip/settings/reconnect checks 33/33 substantive assertions.

## Changed This Session

- Code or behavior added/changed: `desktop/ui/src/transport/hubTransport.ts` (+ tests) retry; `desktop/ui/src/shell/ShellHeader.tsx` connection control; `desktop/ui/src/shell/ShellStage.tsx` Settings placeholder; `desktop/ui/src/shell/shellData.ts` no raw project ID chip fallback; `desktop/ui/src/cards/CardsStage.tsx` stage loading/error, global cue, human clickable scope chips; `desktop/ui/src/tasks/TasksStage.tsx` stage loading/error; `desktop/ui/src/activity/ActivityStage.tsx` and `desktop/ui/src/conversation/ConversationStage.tsx` role/ordering; `desktop/ui/src/App.tsx` wiring/retry/chip targets/initialTaskTab; `desktop/ui/src/styles.css` new controls/states; message catalog + generated messages; corresponding tests and `cardDataSource.test.ts` / `taskDataSource.test.ts` fake retry methods.

## Broken Or Unverified

- Known defect: none in fe-029 behavior.
- Known limit: headless Puppeteer utility-world can inject a cross-origin sandbox SecurityError pageerror into the opaque-origin Card iframe when automation attaches; app console errors are zero and the frame bridge is active.
- Known limit: Settings content and sub-navigation remain fe-020; deep keyboard/focus/shortcut/destructive/contrast work remains fe-022.
- Known limit: local contract mirror remains at clean TES-55; sibling `../tessik` has newer contract changes so `contract:check` drifts. `contract:check` is not part of `./init.sh`.
- Known limit: unused `demo.*` catalog entries remain; Vite config extensionless import warning remains.
- Risk for the next session: preserve fe-027 field-aware shell geometry, fe-028 fixed-height decision-first Card/Tasks layout, and fe-029 trust states, global Cards cue, human clickable scope chips, and header/composer scope parity.

## Next Best Step

- Highest-priority unfinished feature: fe-020 Build the Settings page with sub-navigation.
- Why it is next: fe-029 closed trust states, Project focus clarity, and the Settings placeholder; fe-020 adds the actual Settings page with sub-navigation and settings content.
- What counts as passing: Settings destination with sub-navigation sections, read/preferences surfaces consistent with ADR/contract, composer hidden in Settings, and no regressions in Cards/Tasks/Activity/Conversation/frame containment/trust states.
- What must not change during that step: preserve fe-014 Cards host chrome/ordering/read/History/evidence/Replies/effects, fe-015/fe-016 frame containment/bridge pinning, fe-017 Tasks list/detail/actions/typed refusals, fe-018 Activity feed behavior/resync, fe-019 Conversation read-only history/stream behavior and hidden raw machinery, fe-027 shell geometry, fe-028 decision-first layouts, and fe-029 trust/focus semantics.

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
