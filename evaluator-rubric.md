# Evaluator Rubric

Use this rubric after implementation and before final acceptance.

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? |  |  |
| Verification | Did the required checks actually run, with evidence? |  |  |
| Scope discipline | Did the session stay inside the chosen feature scope? |  |  |
| Reliability | Does the result survive restart or rerun without repair? |  |  |
| Maintainability | Is the code and documentation clear enough for the next session? |  |  |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? |  |  |

## Verdict

- Accept
- Revise
- Block

## Required Follow-Up

- Missing evidence:
- Required fixes:
- Next review trigger:

## Review: fe-002 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Exact Curved palette, semantic roles, scales, elevation, focus, and particle tokens generated from `design/tokens.json`; surfaces consume semantic tokens. |
| Verification | Did the required checks actually run, with evidence? | 2 | `tokens:check`, strict typecheck, 38 Bun tests including drift/contrast, Vite build, browser computed-style smoke, `./init.sh`. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Token source/generator/tests/UI token styling only; fe-004 demo removal untouched. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | `tokens:check` and `./init.sh` are idempotent and pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Single JSON source, deterministic generator with `--check`, explicit tests, updated progress/handoff/quality docs. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-003 and mirrored-source risk documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-003 completion.

## Review: fe-003 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | English catalog in `design/messages/en.json` generates typed TS accessors; current UI copy migrates to accessors; implementation nouns and 'harness' are blocked; `Intl` date/time/number formatters use platform locale and explicit locale overrides. |
| Verification | Did the required checks actually run, with evidence? | 2 | `messages:check`, `tokens:check`, strict typecheck, 58 Bun tests (drift, vocabulary, source scanner, locale formatting), Vite build, browser smoke in default and de-DE locales, `./init.sh`. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Catalog source/generator/accessors/formatters/tests and migration of existing copy only; demo removal and particle behavior remain fe-004+. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Generator `--check` and drift tests are deterministic; `./init.sh` passes from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Single JSON source, deterministic generator with `--check`, typed placeholder params, isolated formatter module, scanner tests, updated progress/handoff/quality docs. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-004 and TES-33 mirror risk documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-004 completion.

## Review: fe-004 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Token-styled `ParticleStage` renders a 25,000-particle Fibonacci sphere in WebGL2 with colors/size from computed CSS custom properties, maps `idle`/`listening`/`thinking` to token colors, handles resize, visibility pause, reduced-motion static rendering, and StrictMode-safe idempotent disposal; all demo chrome, shapes, and palette removed. |
| Verification | Did the required checks actually run, with evidence? | 2 | `tokens:check`, `messages:check`, strict typecheck, 60 Bun tests (0 fail across 5 files, 7894 expect calls), Vite build (23 modules), `./init.sh`, and browser smoke covering particle count, DOM emptiness, resize, state colors, visibility pause/resume, reduced motion, and unmount/remount context cleanup. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Stage component, geometry/engine/token updates, tests, and demo removal only; particle animation behaviors remain fe-005+. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Idempotent disposal releases WebGL contexts and RAF; repeated unmount/remount cycles verified; `./init.sh` and `tokens:check` pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Stage tokens isolated in `stageTokens.ts`, strict lifecycle cleanup, token guard and geometry/stage tests updated, progress/handoff/quality docs updated. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-005, unused `demo.*` catalog entries, and TES-32/TES-33 mirror risk documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-005 completion.

## Review: fe-005 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Deterministic per-particle idle motion in `idleMotion.ts` writes radial looseness (`IDLE_LOOSENESS_MIN=0.15`..`IDLE_LOOSENESS_MAX=0.25`) plus bounded tangent wander (`IDLE_RADIAL_WOBBLE=0.02`, amplitudes 0.05-0.10 of home radius) as a pure function of time/looseness, exact home positions at looseness 0; `approachIdleLooseness` exponential delta-time-independent smoothing; `engine.ts` removed rigid rotation, keeps immutable `homePositions` with separate `DynamicDrawUsage` buffer, eases idle=1 vs listening/thinking=0, and reduced motion snaps to target looseness at static elapsed 0 with no RAF; lifecycle/visibility/resize/token color unchanged. |
| Verification | Did the required checks actually run, with evidence? | 2 | `tokens:check`, `messages:check`, strict `tsc --noEmit`, 76 Bun tests (0 fail across 6 files, 239,506 expect calls), Vite build (24 modules, 692.72 kB), browser smoke for idle stage, drift (25,000 particles, pairwise change, bounded radii), state transitions, 30/60/120Hz bit-identical delta-time consistency, and reduced-motion 0 RAF. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Only `idleMotion.ts`, `idleMotion.test.ts`, and `engine.ts` changed; Listening/Thinking behaviors remain fe-006/007. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Motion is a pure deterministic function of time/looseness; delta-time consistency produced bit-identical positions at 30/60/120Hz; reduced-motion path is static with no RAF; `./init.sh` and generator `--check` gates pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Idle math isolated in pure `idleMotion.ts` with named constants and orthonormal tangent basis, 16 focused tests, engine contract preserved, progress/handoff/quality docs updated. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-006, non-idle dense-home base, unused `demo.*` catalog entries, and TES-32/TES-33 mirror risk documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-006 completion.

## Review: fe-006 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Listening collapses to the exact dense home sphere (meanR 1.5000) and becomes bit-static, color pulses coherently between listening and idle tokens on a 5s raised-cosine cycle, composer focus/draft/1500ms keystroke afterglow and voice flag drive Listening, blur/clear returns Idle, submit or active turn moves Thinking, and Listening -> Thinking preserves dense positions with zero checksum change while Listening -> Idle expands smoothly. |
| Verification | Did the required checks actually run, with evidence? | 2 | `tokens:check`, `messages:check`, strict `tsc --noEmit`, 99 Bun tests (0 fail across 8 files, 244,182 expect calls), Vite build (26 modules, 695.54 kB), `./init.sh`, and browser smoke covering typing, blur, real-key clear afterglow, voice toggle, submit, density/static, ~5s pulse coherence, transitions, precedence, reduced motion, layout/tokens/focus, and final bundle reload. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to listening motion/color, engine integration, input trigger + prototype voice/thinking flags, catalog copy for those controls, styles, tests, and docs; Thinking behavior remains fe-007 and full controller remains fe-008. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Motion/color/input logic is deterministic and pure; 0 RAF under reduced motion; steady Listening skips position uploads; `./init.sh` and generator drift checks pass from clean state and after rebuild. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Pure `listeningMotion.ts` and `inputState.ts` with focused tests, engine color/position paths isolated, catalog-driven copy, and progress/handoff/quality docs updated. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-007, minimal prototype flags to fold into fe-008, unused `demo.*` catalog entries, and TES-32/TES-33 mirror risk documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-007 completion.

## Review: fe-007 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Thinking keeps the dense Listening shell (looseness 0) and adds a coherent concentric traveling radial ripple (3s period, 0.04R amplitude, max radius 1.56) with phase-locked color blending between listening and thinking tokens, no independent drift, smooth weight easing on entry/exit, and static solid rendering under reduced motion. |
| Verification | Did the required checks actually run, with evidence? | 2 | `tokens:check`, `messages:check`, strict `tsc --noEmit`, 132 Bun tests (0 fail across 9 files, 260,840 expect calls; +33 thinkingMotion tests incl. 30/60/120Hz sampling consistency), Vite build (27 modules, 697.34 kB), `./init.sh`, and browser smoke covering ripple geometry, color sync correlation, direct Thinking <-> Listening density continuity, composer typing/submit -> Thinking, reduced-motion static/frozen updates + resume, and zero console/page errors. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Only `thinkingMotion.ts`, `thinkingMotion.test.ts`, `engine.ts`, and required repo docs/state artifacts changed; full state controller remains fe-008. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Motion/color/easing are deterministic pure functions; delta-time consistency verified at 30/60/120Hz; reduced-motion path is static with frozen buffer uploads and no RAF; `./init.sh` and generator drift checks pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Thinking math isolated in pure `thinkingMotion.ts` with named constants and 33 focused tests; engine upload conditions/weight easing documented in code and progress/handoff/quality docs. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-008, prototype flag fold-in, tunable ripple assumptions, unused `demo.*` catalog entries, and TES-32/TES-33 mirror risk documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-008 completion.

## Review: fe-008 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Typed `stateController.ts` maps composer/voice/turn signals with Listening > Thinking > Idle precedence and a prototype override; fixed 450ms smoothstep `stateTransition.ts` weights drive engine density, color, and wave amplitude with continuous retarget and phase-locked Thinking ripple/color; dev-only `PrototypeDriver` exposes Auto/Idle/Listening/Thinking and voice/turn; production build removes the driver. |
| Verification | Did the required checks actually run, with evidence? | 2 | `messages:gen`, `tokens:check`, `messages:check`, strict `tsc --noEmit`, 167 Bun tests (0 fail across 11 files, 263,451 expect calls; +35 controller/transition tests), Vite build (30 modules, 698.68 kB), `./init.sh`, and browser smoke on dev and production preview covering all six transitions, 438-487ms settle, mid-transition retarget, Auto composer/turn precedence, voice-over-turn, reduced motion, layout/tokens, and driver removal. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to state controller/transition modules, engine transition integration, App/prototype driver/catalog/styles, tests, and required repo docs/state artifacts; shell and later features remain untouched. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Controller/transition logic is deterministic pure code; fixed transition settles exactly one-hot; steady Listening skips position uploads while pulsing colors; reduced-motion path has 0 RAF requests; production tree-shakes dev driver markers; `./init.sh` and generator drift checks pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Controller/transition math isolated in pure modules with exact contracts and focused tests; engine uses weights for all visual channels; prototype driver clearly gated by `import.meta.env.DEV`; progress/handoff/quality docs updated. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-009, production turn-end wiring note, unused catalog entries, and TES-32/TES-33 mirror risk documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-009 completion.

## Review: fe-009 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Shell boots to Cards with rail exactly Cards/Tasks/Activity/Settings, header Project focus + Conversation controls, Mod+K command palette navigating every destination and Conversation, composer on Cards/Tasks/Activity/Conversation hidden in Settings, quiet Cards empty state with centered particle stage, global Cards with Project chips, and Project-scoped Tasks/Activity/composer scope. |
| Verification | Did the required checks actually run, with evidence? | 2 | tokens:check, messages:check, strict tsc, 255 Bun tests across 17 files (+88 shell tests), Vite build, `./init.sh`, and dev + production browser smoke covering rail order, shortcuts, palette keyboard/filter/toggle/backdrop/focus restore, Conversation header/Esc, composer visibility/signal cleanup/persistence, focus ring, centered particle screenshot pixel check, and zero errors. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Shell state/data/palette/components, App wiring, token-only shell styles, shell copy, and tests only; full surfaces remain fe-010/fe-014/fe-017..fe-020. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Reducer/selectors/shortcuts are deterministic pure code; preferences read/write guarded; persistence across reload verified; `./init.sh` and generator drift checks pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Pure shell modules isolated with focused tests, presentational components SSR-tested, App integration minimal, CSS token-only, progress/handoff/quality docs updated. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-010, live-data dependency for project focus, Activity composer wording conflict, and remaining placeholders documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-010 completion.

## Review: fe-010 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Multiline textarea sends on Enter, Ctrl+Enter, and Meta+Enter while Shift+Enter inserts a newline and composition/Alt are ignored; blank drafts are rejected. Submits build `{type:"send_message", payload:{text, projectId?}}` with projectId only under active Project focus, dispatch via App prop or temporary local sink, clear/blur, optimistically mark busy, and drive particle Listening/Thinking. Busy steering status renders live steered/queued-steering/queued-follow-up counts from stream updates in role=status; Settings hides composer; no attachments or voice capture. |
| Verification | Did the required checks actually run, with evidence? | 2 | tokens:check, messages:check, strict tsc, 285 Bun tests (0 fail across 19 files, 264,788 expect calls; +30 composer state/SSR tests), Vite build (41 modules, 717.20 kB), `./init.sh`, dev browser smoke (multiline keyboard, Ctrl/Meta send, scoped/unscoped payloads, dev stream steering statuses, particle states, Settings/Conversation visibility, zero errors) and production preview smoke (textarea+send only, no driver/voice/attachment inputs, multiline send, Thinking, Settings hidden, no dev markers, zero errors). |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to composer state/component/dispatch, App/turn-stream wiring, dev-only prototype stream simulation, composer styles, catalog copy, and tests/docs; Hub transport and contract wiring remain fe-011/fe-012. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Pure composer reducer/key/command functions with deterministic tests and no-op reference equality; stream unsubscribe cleanup; production tree-shakes dev controls/markers; `./init.sh` and generator drift checks pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Pure `composerState.ts` isolates protocol/key/turn logic, presentational `Composer.tsx` is SSR-tested, temporary `commandDispatch.ts` seam is explicit, App wiring and dev driver are small; progress/handoff/quality docs updated. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-011, temporary sink/App stream props, empty live Project list, unused catalog entries, and TES-32/TES-33 mirror risk documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-011 completion.

## Review: fe-011 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Generated `tessik-contract` types plus thin tag dispatch are mirrored byte-for-byte: decoders/encoders round-trip all 38 canonical fixtures, tolerate unknown top-level/nested fields, dispatch commands/results/events/server frames/client frames, map unknown event/frame kinds and decode failures to `snapshot_resync` instead of throwing, and map unknown error codes to `generic_error`. |
| Verification | Did the required checks actually run, with evidence? | 2 | `contract:check ok (55 files)` byte parity; tokens/messages drift checks; strict `tsc --noEmit`; 444 Bun tests (0 fail across 21 files, 265,570 expect calls; +159 contract tests); inline dispatch smoke for unknown event/malformed payload/frame/unknown error code; missing-`TESSIK_REPO` failure exit 1; Vite build; `./init.sh`. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to mirrored contract module/tests/fixtures, `check-contract.ts` + `contract:check`, `tsconfig.json` compatibility settings, and required docs/state artifacts; Hub transport remains fe-012. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Deterministic generated decoders/dispatchers with comprehensive fixture/resync coverage; parity script fails loudly on drift or missing source; `./init.sh` and drift checks pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Single generated contract source with deterministic header, upstream tests/fixtures committed, repeatable byte-parity check documented with `TESSIK_REPO`; tsconfig exclusion/flag rationale recorded in progress/handoff/quality docs. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-012, app-level `send_message`/stream shapes pending upstream contract, mirror-check and tsconfig notes, and remaining unused catalog entries documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-012 completion.

## Review: fe-012 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Zustand View store applies snapshots and ordered events with duplicate suppression, gap/semantic-mismatch outcomes, and hub name/card updates. Thin Tauri host adapter reads `{baseUrl, token}` via `invoke("read_hub_config")` and sends `Authorization: Bearer` on HTTP and WS handshake without persisting/logging/URL tokens. Transport loads snapshot, sends hello `{protocolVersion, recordId, afterSeq}`, applies ordered events, reconnects with last applied cursor without duplicates, resyncs on recordId mismatch/invalid cursor/gap/unknown or malformed frames, shows generic errors on unknown codes, and posts idempotent UUIDv7 contract commands. App wires lifecycle into shell with hub name/status/error UI. |
| Verification | Did the required checks actually run, with evidence? | 2 | tokens:check, messages:check, strict tsc, 505 Bun tests (0 fail across 25 files, 265,941 expect calls), Vite build (54 modules, 749.64 kB + lazy plugin chunks), `./init.sh`; real `tessik-hub` integration (bearer HTTP/WS headers, snapshot, live event, forced-close cursor replay, UUIDv7 command, log/store token audit); mock Hub resync/gap/unknown/malformed/generic-error/reconnect checks; dev browser smoke (live snapshot/card/hub name, error banner, resync record change, reconnect cursor, duplicate ignore, localStorage/log/URL token audit, 0 page errors, screenshot); production preview smoke (graceful generic error, no dev global, 0 errors). `contract:check` fails only due to uncommitted sibling tessik contract changes (documented). |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to View store, transport config/host/state machine, App/main lifecycle wiring, ShellHeader hub/status/error display, token-only styles, catalog copy/tests, dependency additions, and required docs/state artifacts; Tauri Rust shell remains fe-013; mirrored contract left untouched despite dirty upstream. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Pure reducers/state machine with deterministic tests; idempotent cursor/duplicate/resync rules; transport stop cancels timers/socket; production bundle omits dev host hook; token never in localStorage/logs/URLs/state; `./init.sh` and drift checks pass from clean state. External `contract:check` drift is isolated to sibling working tree and documented. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | `viewStore.ts`, `hubConfig.ts`, `hubHost.ts`, `hubTransport.ts` isolate clear boundaries; Tauri host lazily loads plugins behind injectable bindings; App integration minimal; progress/handoff/quality docs explain Tauri fe-013 next steps, contract limitations, and external drift. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-013, Rust `read_hub_config`/plugin registration/sidecar requirements, upstream send_message/stream/snapshot gaps, dirty sibling contract drift, and dev-host browser WS header limitation documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-013 completion.

## Review: fe-013 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Tauri 2 shell supervises a bundled `tessik-hub` sidecar: validates `hub.json`/`/api/meta`, attaches to live Hub or spawns with process group/Job Object, stops only owned Hub on exit, focuses existing window on second launch, restores window state via plugin, provides File/Edit/View/Window/Help menus with destination and Zoom accelerators, serves `read_hub_config` only to main webview, keeps capabilities main-window-only and loopback-scoped, disables assetProtocol/withGlobalTauri, and adds macOS NSAllowsLocalNetworking. Frontend parses `tessik:menu` and dispatches navigation/conversation. |
| Verification | Did the required checks actually run, with evidence? | 2 | tokens:check, messages:check, strict tsc, 515 Bun tests (0 fail across 26 files, 265,985 expect calls), Vite build, `./init.sh`, `cargo test` desktop 5/5 and sidecar 0, `tauri build --debug --no-bundle` with before hooks. Sidecar standalone HTTP/WS smoke; runtime Hyprland smoke: owned spawn/connect/Ctrl+Q cleanup, external attach/quit survival, single-instance focus with 1 desktop/1 sidecar, OCR-verified Ctrl+1..4/Ctrl+Shift+M navigation and Ctrl+=/-/0 zoom, XWayland geometry save (`1000x700@150,120`) and relaunch restore, config/capability assertions plus sandboxed-iframe probe (`__TAURI__=undefined`, frame `__TAURI_INTERNALS__=undefined`, parent access blocked, invoke none). |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to Tauri shell crate/config/capabilities/icons/scripts, self-contained sidecar stub crate, frontend menu bridge + App wiring/tests, dependency/gitignore updates, and required docs/state artifacts; full Hub backend and Card surfaces remain later features. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Sidecar/shell rebuild deterministically via staging script and Tauri before hooks; `hub.json` atomic 0600, lock exclusive 0600, signal cleanup; attach-or-spawn never spawns duplicate; owned-only cleanup leaves external Hub intact; geometry state persisted/restored; `./init.sh` and all gates pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Rust shell separates config validation, probe, supervision, menu, and command handling; sidecar protocol minimal and self-contained; frontend bridge lazy-loads Tauri event API and validates payloads; progress/handoff/quality docs document stub scope, bash staging, Wayland verification limit, and command set. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-014, required commands and staging behavior, external contract/snapshot gaps, and containment follow-through documented in progress/handoff; all feature state transitions recorded via `transition.sh`. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-014 completion.

## Review: fe-014 (2026-12-20)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Cards stage renders one open Card centered with trusted React host chrome: Decision/Note chip derived from actions, title, author/scope, pager and `[`/`]`, open decisions oldest-first then notes, auto-advance after answer/withdraw, quiet History toggle showing closed Cards with revision/evidence/thread and no actions, focused-display-only quiet read state, typed effect dispatch with open_provider_settings routing to Settings providers and stale-revision refusal, Withdraw, Replies thread plus inline reply without resolution, evidence rows/checks/before-after pictures with alt text, host-owned authenticated artifact viewer/prefetch, safe external links, escaped body preview, Expand, and Mod+F find highlights. Transport/view store support card detail/revision/messages/artifact reads, host read/reply commands, and revised/withdrawn events. |
| Verification | Did the required checks actually run, with evidence? | 2 | messages:gen, tokens:check, messages:check, strict tsc, 662 Bun tests (0 fail across 29 files, 268,717 expect calls), Vite build 59 modules, `./init.sh`; `contract:check ok (80 files)` at clean TES-55 mirror refresh; seeded mock-Hub Vite dev browser smoke verified ordering/pager `1 of 6`, focus/blur read gating and Activity silence, evidence/checks/pictures alt/New, authenticated artifact GETs and viewer, safe link, Replies non-resolution, find/expand/Escape, bracket pager, stale-revision refusal then Version 2 reload with cleared alert, all four typed effect intents, Settings providers routing, default/danger actions, reply choice, withdraw to empty state, History past Cards, layout inside 1280x800 with internal scroll, token audit, and 0 page/console errors. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to Cards wire/model/data source/stage components and styles/copy, transport/view store card read/event/command support, shell settingsSection/cardsContent wiring, App integration, refreshed clean-TES-55 contract mirror, and required docs/state artifacts; sandboxed body frames and bridge remain fe-015/fe-016. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Pure deterministic model/reducers with strict parsers and stale guards; monotonic read state and revision-gated detail merge; mock-Hub state and browser reload reset cleanly; `./init.sh`, drift checks, and contract tests pass from clean state. `contract:check` drift is isolated to the dirty sibling working tree (TES-56/57). |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | `cards/cardWire.ts`, pure `cardModel.ts`, `cardDataSource.ts`, `CardHostChrome` presentational component, and `CardsStage` container separate display/effects/network; token-only CSS constrained to internal card scroll; catalog-driven plain-language copy; progress/handoff/quality docs record app-level contract gaps and fe-015/016 boundary. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-015, contract mirror base (clean TES-55), body-frame/bridge scope boundaries, sidecar stub limitation, and dirty sibling contract drift documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-015 completion.

## Review: fe-015 (2026-12-20)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Sandboxed Card body vehicles land end to end: data-only bodies use `srcdoc` and scripted bodies use a per-card ephemeral loopback listener (`127.0.0.1:0`, 43-char base64url 256-bit token, GET-only, exact single Host, uniform 404 without token reflection, named asset allowlist, mount cap 8, idempotent teardown, no request logging); inline scripts are hashed with sync SHA-256, CRLF normalization, WHATWG script-data scanning, 64 KiB body cap, and 32 script cap, with held scripts rewritten to `text/x-tessik-held` until shown; CSP is `default-src 'none'` with quoted sha256-only `script-src`, `style-src 'unsafe-inline'`, `img-src data:`, `font-src tessik-frame://fonts`, `base-uri 'none'`, `form-action 'none'`, and parent `frame-src http://127.0.0.1:*`; `CardBodyFrame` renders `sandbox="allow-scripts"` with `referrerPolicy="no-referrer"` and loading/policy/mount error/stopped+Retry states, wired inline and in the expanded cover overlay. Pinned bridge hash guard, FrameRegistry/FrameSession max 8, held prepare, 2s ping + 3-miss watchdog teardown, and dev HTTP control endpoints are implemented. |
| Verification | Did the required checks actually run, with evidence? | 2 | `bridge:check` ok (pinned 8d5835a00ab91efc0a358b367a0727c26450a7768c768fe64029a5b3f502eb22), `tokens:check`, `messages:check`, strict tsc exit 0, 751 Bun tests pass / 0 fail across 35 files (270,664 expect calls; 89 frame tests across 6 files), Vite build 65 modules (31.84 kB CSS, 820.75 kB main), `./init.sh` verify-state passes. Chromium headless containment corpus on fresh Vite dev: report ok true, all 6 cases pass, static_unhashed_blocked true, all watchdog checks true, srcdoc_bridge_active true, CDP `Network.loadingFailed` blockedReason "csp" for all external attempts and zero egress, sandbox probe origin "null", `__TAURI__`/`__TAURI_INTERNALS__` undefined, parent/top document + localStorage + cookie blocked, `indexedDB.open` SecurityError, unhashed dynamic/eval/new Function/onclick blocked. Held manual browser check verified paused held animation/script before show then running/script/message after show active, responsive loopback 7.2s and srcdoc 7.3s with ping/pong, dispose released slot/state disposed. Mock-Hub app smoke verified data-only and scripted iframes, exact srcdoc CSP, parent CSP meta, second expanded cover iframe and 2->1 close, zero console errors. Production preview smoke verified parent CSP meta in built index, mount route, exact loopback headers without set-cookie/ACAO/auth, DELETE 204, nonresponsive 200. Unit tests cover 9->8 mount cap rejection in FrameRegistry and CardFrameRegistry, raw HTTP matrix/token/teardown, held/activate/ping-pong/watchdog Retry, script hashing vectors, CSP checks, asset allowlist, and policy errors not consuming slots. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to `frames/*` modules/tests, bridge hash script/package script, Vite dev/preview frame middleware/config/index CSP, CardBodyFrame wiring into CardsStage and its tests, token-only CSS, catalog messages, and required docs/state artifacts; full typed bridge protocol/find marks/draft replay remain fe-016. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Deterministic pure hashing/CSP/loopback/watchdog modules; pinned bridge hash fails `bridge:check` and Vite `buildStart` on mismatch; idempotent teardown/slot release; loopback serves GET-only with no token reflection/logging; watchdogs tear down non-responsive frames and Retry remounts; `./init.sh`, drift checks, and containment corpus pass from clean state; `contract:check` drift is isolated to the clean sibling TES-56/57 vs local TES-55 mirror and is documented. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Clear separation of pure `bodyScripts.ts`, `framePolicy.ts`, `loopbackServer.ts`, `frameHost.ts`/`devFrameHost.ts`, pinned `bridgeScript.ts`, containment corpus/runner, and presentational `CardBodyFrame.tsx`; token-only CSS; catalog-driven plain-language copy; progress/handoff/quality docs record the Vite-host boundary, fe-016 bridge boundary, and containment limits. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-016 documented with why, passing criteria, and invariants (host chrome/trusted effects/artifact bytes/ordering/pager/read/History/evidence/Replies); known limits (Tauri static-dist lacks Hub-side loopback control, bridge protocol/find marks/draft replay pending, CSP-based media blocking, contract drift) captured in progress/handoff/quality. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-016 completion.

## Review: fe-016 (2026-12-20)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Shared `src/bridge/` implements the closed typed envelope union with strict unknown-field/bounds validation, child runtime (ready/init/theme/resize/activate/ping-pong/collect/action/read/expand/find/key/openers, held motion and script restore), and parent host (contentWindow + documentId acceptance, targetOrigin `*`, source `frame` stamping, declared effect-free actions only, 4 KiB value/expand caps, 2s ping + 3-miss watchdog with hidden-frame exclusion, bounded reads/find marks/key offers/citizen-press openers). CardBodyFrame uses it for srcdoc and loopback vehicles with `allow-scripts` exact sandbox; CardsStage declares effect-free actions/name controls/expand parts/evidence artifacts/safe links/draft insertion, collects answers before answering, revalidates latest card/revision, refuses effect-bearing/undeclared frame actions, routes expand and openers, and App inserts unsent draft text. |
| Verification | Did the required checks actually run, with evidence? | 2 | `bridge:check ok (6222f506...)`, tokens/messages up to date, strict tsc exit 0, 889 Bun tests (0 fail across 42 files, 271,757 expect calls), Vite build 74 modules, `./init.sh`; Chromium headless bridge smoke ok with 30/30 checks over real data-only srcdoc and scripted loopback CardBodyFrame vehicles (ready/init/resize/theme/ping-pong/collect/action/effect refusal/read/expand/find marks/key offer/openers/watchdog/unmount/no page errors); containment corpus regression ok true (6/6 cases, static unhashed blocked, 7/7 watchdog checks, failures []). |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to shared bridge runtime/bundle/pin scripts, frame bridge re-export/policy held-style cleanup, CardBodyFrame bridge host integration, card surface/model/CardsStage/App wiring, bridge tests and browser runner, and required docs/state artifacts; Tasks/Activity/Conversation/Settings remain later features. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | `bridge:gen` deterministically rebuilds bundle + pinned TS module; `bridge:check` fails on any bundle/hash drift; strict envelope parsing rejects malformed/oversized/stale/wrong-source messages; watchdog tears down non-responsive frames with Retry remount; duplicate FrameSession/BridgeHost watchdogs stay healthy via pong forwarding; `./init.sh`, drift checks, unit tests, build, bridge smoke, and containment pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Clear separation of envelope schema, child runtime, parent host, motion, CardBodyFrame lifecycle, card surface derivation, and browser runner; local browser entry fixes and upstream hash divergence documented in progress/handoff/quality; bridge regeneration and verification commands listed. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-017 with passing criteria and invariants documented; known limits (upstream entry fix sync/hash divergence, scripted find marks only, form-name question derivation, citizen-press opener gate, Vite-hosted loopback control, empty sidecar snapshot, TES-55 contract mirror, unused demo copy) captured in progress/handoff/quality. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-017 completion.

## Review: fe-017 (2026-12-20)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Tasks stage renders the calm list filtered by Ready/Active/Blocked/Closed within Project focus with natural-key ordering, opens master-detail tabs Overview/Timeline/Cards/Drones, shows key/title/status/outcome/description/readiness or blocked reasons/parent/children/links/repo, fetches the selected Task timeline, lists Task-scoped Cards open-first with History, shows Drone attempts with status/role/report/evidence and read-only transcript on demand, omits Files and drag status changes, and exposes only Settle Task done/dropped (dropped confirmation with consequences), Steer Drone, and Cancel Drone when active with typed server refusal errors. |
| Verification | Did the required checks actually run, with evidence? | 2 | `bridge:check`/`tokens:check`/`messages:check` up to date, strict tsc exit 0, 963 Bun tests pass / 0 fail across 45 files (275,579 expect calls; +74 task tests), Vite build 78 modules (45.95 kB CSS, 962.71 kB main), `./init.sh` passes. Seeded mock-Hub dev browser smoke 37/37 checks: filters/project focus ordering, 4-tab detail data including parent/children/links/repo/blocked reasons/Curved read-only, timeline fetch, Cards open-first + History, drones evidence/role/report, on-demand read-only transcript, active_drone and open_children typed refusals, drop confirmation dialog cancel/confirm, settle done command + Closed move, steer/cancel commands, no Files/draggable/editable Curved fields, authenticated requests, zero page/console errors, token layout. |
| Scope discipline | Did the solution stay inside the chosen feature scope? | 2 | Changes limited to `tasks/` wire/model/data source/stage, view store/transport task reads and commands, App/ShellStage tasks wiring, task catalog copy, task styles, and required docs/state artifacts; Activity/Conversation/Settings remain fe-018..fe-020. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Pure deterministic parsers/model/action plans with typed refusals; view store upserts command results; raw snapshot entity parsing preserves placeholders fallback; `./init.sh`, drift checks, strict typecheck, tests, build, and seeded browser smoke pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | App-level `taskWire.ts` separates placeholder-contract gaps, pure `taskModel.ts` holds derivation/ordering/plans, `taskDataSource.ts` wraps transport/store updates, presentational `TaskDetailChrome` is SSR-testable, container owns fetch/action state, token-only CSS, catalog-driven copy; docs record app-level contract gap and sidecar limits. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-018 documented with known limits (app-level task/drone wire shapes and endpoints until upstream contract, raw snapshot entity parsing, empty sidecar snapshot, unused demo copy, contract mirror drift) in progress/handoff/quality. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-018 completion.

## Review: fe-018 (2026-12-20)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Activity renders a newest-first, day-grouped, plain-language feed over the ADR Activity-visible set (Card created/answered/withdrawn, Task created/status_changed/settled, Drone lifecycle except steering, cut-off opened/resolved/dismissed), filters by Project focus, hides quiet events (Card read/revised/replied, usage, command receipts, Task edits/links, steering, Session lifecycle, hub name), opens referenced Tasks (including Closed filter selection) and Cards (including History selection for closed Cards) from each targetable line, updates live from View state, has no inline editing/inputs/form/inline composer, and treats unknown event types as a resync with recovery. Shell-level global composer remains on Activity per fe-009/ADR 0009 shell layout; the feed itself has no composer/editing. |
| Verification | Did the required checks actually run, with evidence? | 2 | `bridge:check ok (6222f506...)`, tokens/messages up to date, strict tsc exit 0, 1020 Bun tests pass / 0 fail across 48 files (276,675 expect calls), Vite build 82 modules (49.40 kB CSS, 977.13 kB main), `./init.sh` passes. Seeded mock-Hub Playwright/Chromium dev smoke 45/45 checks: 9 visible vs 11 quiet events, 3 day groups Today/Yesterday/Dec 18, exact visible seq set, newest-first ordering, quiet text/seq absent, Project focus Alpha/Beta filter, no inline editing/inputs/form/composer inside Activity stage, global composer shell-level only, Task/Card line clicks open correct detail/history/filter, live visible + quiet WS events with cursor advance, unknown event triggers snapshot resync (snapshots 2, events fetches 2) and recovers with 9 lines/no error, zero console/page errors. Production preview smoke: Activity empty state, 0 controls, global composer 1, dev driver absent, zero page errors. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to `activity/` wire/model/data source/stage, view store/transport activity event reads/routing/resync, App/ShellStage/Activity target wiring, CardsStage/TasksStage initial selection props, Activity catalog copy/styles, FakeTransport stubs, and required docs/state artifacts; Conversation/Settings remain fe-019/fe-020. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Pure deterministic parsers/model with dedupe/ordering; Activity fetch gated on connection live after snapshot apply and re-run on resync reconnect, eliminating the snapshot-clear race; unknown events trigger resync and recover; `./init.sh`, drift checks, strict typecheck, tests, build, dev smoke, and production preview pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | App-level `activityWire.ts` isolates contract gaps, pure `activityModel.ts` holds parsing/derivation/grouping/formatting, `activityDataSource.ts` wraps transport/store, presentational `ActivityStage` is SSR-testable, token-only CSS, catalog-driven copy; docs record app-level event assumptions, sidecar gap, and composer conflict resolution. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-019 documented with known limits (app-level activity event shapes until upstream contract, sidecar no `/api/events`, WS app-level events don't mutate Task/Drone snapshots, targetless cutoff lines, shell composer kept on Activity, unused demo copy, contract mirror drift) in progress/handoff/quality. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-019 completion.

## Review: fe-019 (2026-12-20)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Conversation opens from header/palette as an SSR-safe read-only stage with no inline inputs/forms/contenteditable, showing normalized Citizen/Mind message text plus quiet markers (turn_failed, context_compacted, model_changed, notice) and live busy/compacting/exited status; raw tool calls/results, thinking blocks, usage/stopReason/error/token/provider/model IDs, and unknown event types are hidden while steering updates still reach the global composer. Raw snapshot sessions are preserved app-level to discover the open mind session, transcript loads with bearer auth/retry, WS stream subscribe validates sequence/suppresses duplicates/refetches and resubscribes on gap or malformed frames, composer sends app-level send_message with optimistic citizen append and turn reset on failure, and Cards boot does not leak Conversation state. |
| Verification | Did the required checks actually run, with evidence? | 2 | Messages/tokens drift checks up to date, `bridge:check ok (6222f506...)`, strict tsc exit 0, 1090 Bun tests pass / 0 fail across 51 files (277,410 expect calls), Vite build 85 modules (52.64 kB CSS, 994.73 kB main), `./init.sh` verify-state passes. Seeded mock-Hub Playwright/Chromium dev smoke `ok: true` 74/74 checks covering rail/boot, raw snapshot mind session discovery, bearer transcript GET, session-topic subscribe_stream, header/palette/Esc navigation, 8 ordered history items with catalog copy, absence of raw thinking/tool/usage/provider/model/unknown secrets, zero editable controls in stage with global composer only, non-overlapping boxes, send_message POST body/Bearer/clear/optimistic item, user_message dedupe, busy marker, hidden thinking_delta/tool_call_started, assistant_delta streaming then final in-place replace, steering live update, foreign streamId ignore, idle clear, live item order, and zero console/page errors. Production preview smoke: Cards boot, 4 rail destinations, quiet empty Conversation "No conversation yet.", only composer textarea, no dev driver, Esc/palette behavior, zero console/page errors. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Changes limited to `conversation/` wire/model/data source/stage/tests, view store raw sessions + conversation state, transport transcript/stream/send support, App/ShellStage wiring, conversation catalog copy/styles, FakeTransport stubs, and required docs/state artifacts; Settings remains fe-020. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Pure deterministic parsers/reducers with camel/snake aliases, malformed-known-variant errors, immutable item updates and marker collision protection; stream duplicates suppressed, gaps/malformed frames refetch transcript and resubscribe with fresh streamId, failed refetch falls back to snapshot resync; request-id guard on transcript loads; `./init.sh`, drift checks, strict typecheck, tests, build, dev smoke, and production preview pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | App-level `conversationWire.ts` isolates contract gaps, pure `conversationModel.ts` holds id discovery/transcript/stream normalization and immutable updates, `conversationDataSource.ts` wraps transport/store, presentational `ConversationStage` is SSR-testable, token-only CSS, catalog-driven copy; docs record app-level shapes, sidecar limits, hidden machinery, and composer-only input. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-020 documented with why, passing criteria, and invariants (preserve Cards, frame containment/bridge pinning, Tasks, Activity, Conversation read-only/stream/secret hiding); known limits (app-level SessionEvent/send_message/transcript shapes and raw snapshot session preservation, sidecar empty sessions/no endpoints, contract mirror drift, no transcript paging UI, hidden raw machinery, global composer only input, unused demo copy, Vite import warnings) captured in progress/handoff/quality. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-020 completion.
