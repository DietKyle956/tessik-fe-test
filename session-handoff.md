# Session Handoff

## Verified Now

- What is currently working: fe-018 Activity feed is complete. Activity rail destination renders a chronological, day-grouped (Today/Yesterday/formatted date), newest-first plain-language feed over the ADR Activity-visible subset filtered by Project focus: Card created/answered/withdrawn, Task created/status_changed/settled, Drone lifecycle except steering (`drone_dispatched`, `drone_reported`, `drone_interrupted`, `drone_finished`, `drone_failed`, `drone_cancelled`), and turn cut-off opened/resolved/dismissed. Quiet events are recognized and excluded (Card read/revised/replied, Task updated/linked/unlinked, Drone steered, Session opened/started/renewed/closed, usage, command receipt, hub name, model role/provider status). Every targetable line opens its Task (including Closed filter selection) or Card (including History selection for closed Cards). Live visible app-level WS events append to Activity from View state; quiet ones advance the cursor silently. Unknown event types trigger snapshot resync rather than a broken line. The Activity stage has no inline editing, inputs, forms, or inline composer; the shell-level global composer remains on Activity per fe-009/ADR 0009 shell layout.
- What verification actually ran: `cd desktop/ui && bun run bridge:check && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`; `./init.sh`; seeded mock-Hub Playwright/Chromium Vite dev browser smoke (45 checks); production static dist preview smoke on Activity empty state.
- Evidence captured: `bridge:check ok (6222f5067de66bfbf75117968d11268efe50c261b20075cac8795fad2f654b95)`; tokens/messages up to date; strict tsc exit 0; 1020 Bun tests pass / 0 fail across 48 files (276,675 expect calls); Vite build 82 modules (49.40 kB CSS, 977.13 kB main); `./init.sh` verify-state passes. Browser smoke `ok: true` 45/45 checks: exact 9 visible vs 11 quiet events (visible seqs [1,2,5,6,7,9,10,11,12]), 3 day groups Today/Yesterday/Dec 18, 2026, newest-first ordering, Project focus Alpha/Beta filtering, no quiet text, no inline editing/form/composer in Activity stage (global shell composer outside), task/card line navigation to correct detail/history/filter, live visible/quiet WS events with cursor continuity, unknown event resync (`snapshotFetches: 2, eventsFetches: 2`) with recovery and no broken line/error, zero console/page errors excluding Vite favicon 404. Production preview: Activity empty state, zero inline controls, global composer 1, no dev driver, zero page errors.

## Changed This Session

- Code or behavior added: `desktop/ui/src/activity/activityWire.ts`, pure `activityModel.ts` + tests, `activityDataSource.ts` + tests, `ActivityStage.tsx` + tests, token-only Activity styles; `view/viewStore.ts` (+tests) `activityEvents` state, `applyActivityEvents`/`applyActivityEvent` seq gating, generated Card event projection, snapshot reset; `transport/hubTransport.ts` (+tests) authenticated `GET /api/events` read/parse/merge with resync trigger and WS app-level event routing; `App.tsx` (+tests) live-gated Activity fetch/loading/error/retry and Activity target navigation with open-target clear; `cards/CardsStage.tsx` initialCardId open/history selection; `tasks/TasksStage.tsx` initial filter derived from initialSelectedTaskId; `shell/ShellStage.tsx` activityContent slot; card/task data source FakeTransport stubs; `design/messages/en.json` activity.* catalog copy + generated `messages.ts`.

## Broken Or Unverified

- Known defect: none in fe-018 behavior.
- Known limit: mirrored contract (clean TES-55) only defines Card/hub events, so task/drone/cut-off/session/card_read/card_replied event types and payloads are app-level prototype shapes. WS app-level activity events advance Activity and the cursor but do not mutate Task/Drone snapshot rows; those still update via reads/commands.
- Known limit: bundled sidecar stub has no `/api/events` endpoint and its snapshot remains empty; Activity verification used the injected dev mock Hub host. Production preview without Tauri shows the quiet empty Activity state.
- Known limit: targetless cut-off events render as non-clickable plain lines; events with Task/Card refs open those entities.
- Known limit: the shell-level global composer stays on Activity per fe-009/ADR 0009 shell layout while the feed has no inline editing/composer; documented in progress/quality.
- Known limit: local contract mirror remains at clean TES-55; sibling `../tessik` has newer contract changes so `contract:check` drifts. `contract:check` is not part of `./init.sh`.
- Known limit: unused `demo.*` catalog entries remain; Vite config extensionless import warning remains.
- Risk for the next session: preserve Cards host chrome/ordering/read/History/evidence/Replies/effects, Card frame sandbox/CSP/bridge pinning, Tasks list/detail/actions/typed refusals, and Activity visible/quiet split, day grouping, project filtering, target opening, live updates, and unknown-event resync. Keep activity event parsing in `activityModel.ts` and do not duplicate formatting/visibility logic in components.

## Next Best Step

- Highest-priority unfinished feature: fe-019 Build the read-only Conversation view.
- Why it is next: fe-018 closed the Activity feed and live event/cursor routing; fe-019 adds the read-only Conversation history and live stream markers over the same View/transport state.
- What counts as passing: read-only normalized Conversation view reachable from header/palette, showing Citizen and Mind message text plus quiet turn/status markers only, hiding raw tool calls/results/envelopes/token machinery, with the global composer as the only input, and no composer editing inside the Conversation history.
- What must not change during that step: preserve fe-014 Cards stage, fe-015/fe-016 frame containment/bridge pinning, fe-017 Tasks list/detail/actions/typed refusals, and fe-018 Activity feed behavior/resync.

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
