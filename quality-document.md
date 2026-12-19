# Quality Document

A quality snapshot for each product domain and architectural layer. Both agents and humans can use this document to quickly understand where the codebase is strong and where it needs work.

**Update cadence:** After each significant session, or before starting a new phase of work.

**Grading scale:**

- **A**: All verification passing, clean architecture, agent-legible, stable tests
- **B**: Verification passing, mostly clean, minor gaps in legibility or test coverage
- **C**: Partially working, known gaps, some code areas hard for agents to understand
- **D**: Not working, or major structural issues

---

## Product Domains

| Domain | Grade | Verification | Agent Legibility | Test Stability | Key Gaps | Last Updated |
|--------|-------|-------------|-----------------|---------------|----------|-------------|
| Desktop UI scaffold | B | `bun run tokens:check`, `bun run messages:check`, `bun run typecheck`, `bun test`, `bun run build`, browser smoke (dev + production preview) | High: Vite config, React entry, engine modules separated, token-driven ParticleStage, pure deterministic idleMotion/listeningMotion/thinkingMotion/inputState/stateController/stateTransition modules, pure composerState module, dev-only PrototypeDriver | Stable: 444 deterministic tests across 21 files (geometry, tokens, messages, locale formatting, stage tokens, idle/listening/thinking motion, input state, state controller, state transition, shell state/data/palette, shell components/App SSR, composer state/component SSR, contract dispatch/fixtures) | Production turn-end wiring awaits Hub/Tauri (fe-012/fe-013); send_message uses temporary App prop/CustomEvent sink until fe-012 (upstream contract lacks send_message); project/card/task/activity data awaits Hub snapshot; unused `demo.*`/`prototype.*` catalog entries remain; automated browser suite deferred to fe-023 | 2026-12-19 |
| Shell chrome | B | `bun run tokens:check`, `bun run messages:check`, `bun run typecheck`, `bun test`, `bun run build`, browser smoke (dev + production preview) | High: pure `shellState.ts`, `shellData.ts`, `paletteCommands.ts`; presentational `ShellRail`/`ShellHeader`/`ShellStage`/`CommandPalette`; App owns reducer, shortcuts, preferences, composer/particle wiring | Stable: shell reducer/shortcut/preference, selector/filter, palette, component SSR, and App SSR tests; browser keyboard/palette/composer/persistence/centering smoke | Live projects and cards/tasks/activity data await fe-012; minimal shell placeholders replaced by fe-014/fe-017/fe-018/fe-019/fe-020; Activity composer wording conflict noted in progress | 2026-12-19 |
| Composer | B | `bun run tokens:check`, `bun run messages:check`, `bun run typecheck`, `bun test`, `bun run build`, browser smoke (dev + production preview) | High: pure `composer/composerState.ts` (send_message builder, key predicate, turn/steering reducer, steering entries), presentational `Composer.tsx`, temporary `commandDispatch.ts`, App turn/stream wiring and dev-only stream simulation | Stable: composer state reducer/key/command tests, composer SSR tests, App SSR tests, dev/production browser keyboard/multiline/scoped-send/steering/particle smoke | Hub stream/send transport awaits fe-012 (fe-011 added generated contract module/fixture dispatch; upstream contract lacks send_message/stream events); live Project list empty until snapshot; local command sink is temporary; unused prototype steering copy bundled in catalog | 2026-12-19 |
| Design system | B | `bun run tokens:check`, `bun run messages:check`, token/message tests, browser computed styles and locale smoke | High: single `design/tokens.json` and `design/messages/en.json` sources, generated CSS/TS accessors | Stable: drift, mapping, scales, WCAG contrast, particle token, vocabulary/source-scan, locale formatting tests | TES-32/TES-33 schema mirrors TBD; adding a locale requires data file + regeneration | 2026-12-19 |
| Contract dispatch | B | `bun run contract:check`, `bun run typecheck`, `bun test` | High: byte-mirrored `generated.ts` with deterministic header, upstream dispatch/fixture tests, canonical and invalid fixtures, recursive parity script against `TESSIK_REPO`/`../tessik` | Stable: 159 contract tests across 2 files covering all 38 canonical fixture round-trips, unknown fields, tag dispatch, resync, and generic error mapping | Mirrored upstream tests excluded from tsc and noUnused flags relaxed because tessik outputs are not tsc-clean; upstream contract lacks `send_message`/stream event definitions; parity check needs sibling checkout or `TESSIK_REPO` | 2026-12-19 |
| Cards / Tasks / Activity / Conversation / Settings | - | - | - | - | Deferred to fe-014..fe-020 (shell stage renders minimal placeholders only) | - |

## Architectural Layers

| Layer | Grade | Boundary Enforcement | Agent Legibility | Key Gaps | Last Updated |
|-------|-------|---------------------|-----------------|----------|-------------|
| desktop/ui scaffold | B | Vite root; no CDN/importmap; Three.js pinned; tokens.css generated from design/tokens.json; messages.ts generated from design/messages/en.json; idle/listening/thinking motion isolated in pure `idleMotion.ts`/`listeningMotion.ts`/`thinkingMotion.ts`; input signals in pure `inputState.ts`; state mapping/override store in pure `stateController.ts`; fixed 450ms transition weights/blended colors in pure `stateTransition.ts`; shell navigation/filtering/palette in pure `shell/shellState.ts`, `shell/shellData.ts`, `shell/paletteCommands.ts`; composer command/key/turn/steering state in pure `composer/composerState.ts` | High: `src/particles/engine.ts` controller contract; `ParticleStage.tsx` token-driven stage; deterministic motion/color/controller functions; shell reducer/selectors/palette pure functions; composer state pure functions; source scanner blocks literal copy | Production turn-end and stream wiring await Hub/Tauri (fe-012+); live shell data awaits Hub snapshot (fe-012); automated browser suite deferred fe-023 | 2026-12-19 |
| Renderer / React shell | B | `src/main.tsx` -> `App.tsx` -> `ShellHeader`/`ShellRail`/`ShellStage`/`CommandPalette`/`Composer` -> `ParticleStage.tsx`; one `createParticleStateController()` instance via `useSyncExternalStore`; `useReducer(reduceShellState)` with disposable preferences; global shortcut listener; dev-only `PrototypeDriver.tsx` gated by `import.meta.env.DEV`; semantic CSS tokens only and computed CSS custom properties for particle color/size; catalog-driven shell/composer copy; no demo chrome; numbers via `src/lib/format.ts` | High: StrictMode-safe WebGL lifecycle with visibility pause, resize handling, reduced-motion static rendering, and idempotent disposal; fixed 450ms transition weights drive density/color/wave amplitude with continuous retarget; phase-locked Thinking ripple/color via shared elapsed time; composer afterglow timer cleanup and Settings-hidden signal cleanup; composer Enter/Shift+Enter/Mod+Enter handling, scoped send_message dispatch, stream-driven busy steering status; shell keyboard/palette focus restore; locale formatting | Live Projects/cards/tasks/activity data and real Hub send/stream transport wire in fe-012; minimal shell stage lists replaced by fe-014/fe-017/fe-018/fe-019/fe-020; browser automation suite deferred fe-023 | 2026-12-19 |
| Contract dispatch | B | `generated.ts` mirrored byte-for-byte from tessik-contract (never hand-edited); `contract:check` byte-compares 3 contract files + recursive fixtures against `TESSIK_REPO`/`../tessik`; generated tag dispatch matches string tags before decoding and ignores unknown fields | High: deterministic generated header, decoders/encoders/dispatchers, upstream dispatch/fixture tests and 38 canonical fixtures + 14 invalid fixtures committed; parity script reports missing/extra/mismatch | Mirrored upstream contract tests are excluded from `tsc` and `noUnusedLocals`/`noUnusedParameters` are relaxed because tessik generated/test outputs are not tsc-clean; upstream contract currently lacks `send_message`/stream event definitions; parity check needs sibling checkout or `TESSIK_REPO` | 2026-12-19 |
| Transport / Tauri / Hub | - | - | - | fe-012..fe-013 not started (fe-011 contract mirror complete) | - |

## Change History

### 2026-12-19

- Changes: Scaffolded desktop/ui with Bun, Vite, React 19, strict TypeScript; ported fe.example.txt Three.js demo into strict modules under `src/particles/`; migrated demo chrome and CSS; pinned three 0.162.0; updated init.sh baseline commands.
- Domains promoted: Desktop UI scaffold (new, B).
- Domoted: none.
- New gaps identified: demo chrome/palette remain for fe-004; token and message sources remain pending for fe-002/fe-003; automated browser suite deferred to fe-023.
- Gaps closed: fe-001 scaffold and module migration complete.

### 2026-12-19 (fe-002)

- Changes: Added `design/tokens.json` exact Curved palette/semantic/scale/particle tokens; added `desktop/ui/scripts/gen-tokens.ts` (`tokens:gen`, `tokens:check`) and generated `desktop/ui/src/generated/tokens.css`; added 25 token drift/mapping/scale/WCAG AA/particle/consumption tests; restyled `styles.css`, `DemoChrome.tsx`, and `main.tsx` to consume semantic tokens.
- Domains promoted: Design system (new, B); Desktop UI scaffold remains B (browser-verified token surfaces, demo chrome pending fe-004).
- Domoted: none.
- New gaps identified: fe-003 message catalog pending; sibling TES-32/TES-33 sources still unimplemented; elevated muted-text pairing restricted by contrast floor.
- Gaps closed: fe-002 Curved palette and generated design tokens complete.

### 2026-12-19 (fe-003)

- Changes: Added `design/messages/en.json`; `desktop/ui/scripts/gen-messages.ts` (`messages:gen`/`messages:check`); generated `desktop/ui/src/generated/messages.ts` typed accessors; message drift/vocabulary/source-copy-literal/accessor tests; `desktop/ui/src/lib/format.ts` Intl date/time/number formatters and tests; migrated `DemoChrome.tsx`, `main.tsx`, and `index.html` to catalog accessors and locale number formatting.
- Domains promoted: Design system remains B; Desktop UI scaffold remains B (catalog-driven copy verified, demo chrome pending fe-004).
- Domoted: none.
- New gaps identified: sibling TES-32/TES-33 sources still unimplemented and mirrored here; additional locales need a new data file plus regeneration.
- Gaps closed: fe-003 plain-language message catalog and locale formatting complete.

### 2026-12-19 (fe-004)

- Changes: Added `desktop/ui/src/particles/ParticleStage.tsx`, `stageTokens.ts`, `stageTokens.test.ts`; rewrote `types.ts`, `geometry.ts`, `engine.ts`, `geometry.test.ts`, `App.tsx`, `styles.css`; deleted `DemoChrome.tsx`; added particle.size `0.035` to `design/tokens.json` and regenerated `tokens.css` (`--particle-size: 0.035`); expanded `tokens.test.ts` with a particle size exact-property guard and removed the demo palette/fe.example reference scan. The stage renders a 25,000-particle Fibonacci sphere (radius 1.5) in WebGL2 using computed CSS custom properties for color/size, with resize handling, visibility pause, reduced-motion static rendering, and StrictMode-safe idempotent disposal; demo shapes, chrome, and palette removed.
- Domains promoted: Desktop UI scaffold remains B (demo chrome gap closed; 60 tests across 5 files, browser-verified token-driven stage). Design system remains B.
- Domoted: none.
- New gaps identified: particle Idle/Listening/Thinking motion pending fe-005..fe-008; unused `demo.*` catalog entries remain in `design/messages/en.json` and generated `messages.ts`; sibling TES-32/TES-33 still unimplemented and mirrored here.
- Gaps closed: demo chrome, demo shapes, and demo palette removed; particle token consumption, resize, visibility pause, reduced-motion static rendering, and WebGL disposal verified.

### 2026-12-19 (fe-005)

- Changes: Added `desktop/ui/src/particles/idleMotion.ts` (deterministic integer-hash per-particle params, orthonormal tangent basis, radial spread constants `IDLE_LOOSENESS_MIN=0.15` / `IDLE_LOOSENESS_MAX=0.25` / `IDLE_RADIAL_WOBBLE=0.02`, tangent amplitudes 0.05-0.10 of home radius at slow frequencies, `IDLE_MAX_RADIUS_FACTOR=1.30`, `IDLE_EASE_TIME_CONSTANT_SECONDS=0.15`; `writeIdlePositions` copies home positions exactly at looseness 0 and otherwise writes radial looseness plus bounded tangent wander as a pure function of time/looseness; `approachIdleLooseness` exponential delta-time-independent smoothing) and `idleMotion.test.ts` (+16 tests); updated `engine.ts` (removed `ROTATION_SPEED` rigid rotation, immutable `homePositions` with separate `DynamicDrawUsage` position buffer, clamped `elapsedSeconds`, idle looseness easing toward target with idle=1 and listening/thinking=0, reduced-motion snap to target looseness at static elapsed 0 with no RAF; lifecycle/visibility/resize/token color logic unchanged).
- Domains promoted: Desktop UI scaffold remains B (Idle behavior closed; 76 tests across 6 files, browser-verified idle shell, transitions, delta-time consistency, and reduced motion). Design system remains B.
- Domoted: none.
- New gaps identified: fe-006/007 Listening and Thinking behaviors not yet implemented; non-idle states currently ease looseness to the dense home sphere as a base; unused `demo.*` catalog entries remain in `design/messages/en.json` and generated `messages.ts`; sibling TES-32/TES-33 still unimplemented and mirrored here.
- Gaps closed: fe-005 Idle loosen/drift shell with delta-time motion, easing transitions, and reduced-motion static rendering complete; rigid rotation removed; particle radii bounded within [1.10R, 1.30R] and below camera view half-height.

### 2026-12-19 (fe-006)

- Changes: Added `desktop/ui/src/particles/listeningMotion.ts` + `listeningMotion.test.ts` (5s coherent raised-cosine pulse between listening/idle tokens, listening/thinking target looseness 0, allocation-free `writeParticleStateColors`); updated `desktop/ui/src/particles/engine.ts` (colors driven through writing helper, stateElapsed reset/advance, per-frame color only while listening, non-idle looseness snap to 0 below 1e-4, skip steady position uploads); added `desktop/ui/src/particles/inputState.ts` + `inputState.test.ts` (1500ms keystroke afterglow, Listening > Thinking > Idle precedence); updated `App.tsx` (catalog-driven composer + voice/thinking prototype flags + submit -> active turn), `styles.css` token-only overlay styles, `design/messages/en.json` + regenerated `messages.ts`; browser smoke verified typing/blur/clear/voice/submit triggers, dense static Listening, ~5s coherent pulse, Listening -> Thinking density continuity, Listening -> Idle expansion, reduced motion, and layout/focus tokens.
- Domains promoted: Desktop UI scaffold remains B (Listening behavior closed; 99 tests across 8 files, browser-verified triggers/transitions/pulse/reduced motion). Design system remains B.
- Domoted: none.
- New gaps identified: fe-007 Thinking ripple/color sync and fe-008 full state controller/prototype driver pending; unused `demo.*` catalog entries remain; sibling TES-32/TES-33 still unimplemented and mirrored here.
- Gaps closed: fe-006 Listening dense static shell, coherent idle/listening color pulse, composer typing/voice input trigger, and submit/active-turn Thinking trigger complete.

### 2026-12-19 (fe-007)

- Changes: Added `desktop/ui/src/particles/thinkingMotion.ts` + `thinkingMotion.test.ts` (concentric polar-angle traveling radial ripple: 3s period, amplitude 0.04 of home radius, max radius factor 1.04, wavenumber 3; allocation-free `applyThinkingRipple`; phase-locked `applyThinkingColorWave` lerping listening/thinking tokens with static brightness; delta-time-independent `approachThinkingWeight`); updated `desktop/ui/src/particles/engine.ts` (thinkingWeight eases 0<->1, applies ripple and color wave with shared `elapsedSeconds`, keeps dense looseness 0 across Thinking/Listening, uploads while animating plus one final decay write, resets static under reduced motion, preserves lifecycle behavior).
- Domains promoted: Desktop UI scaffold remains B (Thinking behavior closed; 132 tests across 9 files, browser-verified ripple, color sync, transitions, submit trigger, reduced motion, and zero errors). Design system remains B.
- Domoted: none.
- New gaps identified: fe-008 full state controller/prototype driver remaining; unused `demo.*` catalog entries remain; sibling TES-32/TES-33 still unimplemented and mirrored here; ripple period/amplitude are tunable assumptions.
- Gaps closed: fe-007 Thinking dense-shell traveling ripple, phase-locked listening/thinking color wave, bounded radial displacement, smooth Thinking <-> Listening/Idle easing, and reduced-motion static Thinking complete; delta-time consistency covered at 30/60/120Hz.

### 2026-12-19 (fe-008)

- Changes: Added `desktop/ui/src/particles/stateController.ts` + `stateController.test.ts` (typed controller store over InputState signals with Listening > Thinking > Idle precedence, prototype override above signals, reference-stable snapshots, subscribe/unsubscribe); added `desktop/ui/src/particles/stateTransition.ts` + `stateTransition.test.ts` (fixed 450ms smoothstep one-hot weights, continuous retarget/snap, allocation-free blended color writer matching steady-state formulas); updated `desktop/ui/src/particles/engine.ts` to drive density/color/wave amplitude through transition weights with shared phase-locked Thinking time and preserved steady-state upload skips, reduced-motion static states, visibility, resize, and disposal; updated `App.tsx` to one controller instance via `useSyncExternalStore`; added dev-only `PrototypeDriver.tsx` with Auto/Idle/Listening/Thinking buttons and voice/turn checkboxes; added catalog copy, regenerated `messages.ts`, and added token-only prototype button styles.
- Domains promoted: Desktop UI scaffold remains B (state controller/transitions/prototype driver closed; 167 tests across 11 files, browser-verified all six transitions, fixed 450ms easing, composer/turn precedence, reduced motion, production driver removal, and layout). Design system remains B.
- Domoted: none.
- Known gaps identified: production turn-end wiring awaits Hub/Tauri (no end-turn control outside dev); unused `demo.*` and `prototype.*` catalog entries remain; sibling TES-32/TES-33 still unimplemented and mirrored here; fixed 450ms transition and Thinking ripple tuning remain adjustable assumptions.
- Gaps closed: fe-008 typed particle state controller, fixed ~450ms smooth transitions across density/color/wave amplitude, Listening/Thinking/Idle precedence wiring, and dev-only prototype driver complete.

### 2026-12-19 (fe-009)

- Changes: Added `desktop/ui/src/shell/shellState.ts` + tests (destination loop, reducer navigation/Conversation/palette/escape, composer visibility, shortcut resolution Mod+K/Mod+1..4/Mod+,/Mod+Shift+M/Esc, platform detection, disposable localStorage last-destination/project-focus preferences); `shellData.ts` + tests (Project focus Tasks/Activity filtering, global Cards, scoped Card Project chip, composer scope); `paletteCommands.ts` + `CommandPalette.tsx` + tests (ordered destinations+Conversation, filter, wrap navigation, shortcut hints, accessible dialog with focus restore/backdrop/empty state); `Icons.tsx`, `ShellRail.tsx`, `ShellHeader.tsx`, `ShellStage.tsx` + SSR tests (four rail destinations, header controls, centered particle stage, quiet empty states, composer visibility, Project chips, filtering); rewrote `App.tsx` + `App.test.tsx` (shell reducer, preferences, global shortcuts, palette, scope chip, Settings hidden-composer cleanup, preserved particle controller/transitions/dev PrototypeDriver); rewrote `styles.css` token-only for shell layout/header/rail/stage/lists/composer/palette; added `shell.*` copy to `design/messages/en.json` + regenerated `messages.ts`.
- Domains promoted: Shell chrome (new, B); Desktop UI scaffold remains B (255 tests across 17 files, dev/production browser-verified); Design system remains B.
- Domoted: none.
- New gaps identified: live Project/Card/Task/Activity data awaits Hub snapshot/View state (fe-011/fe-012); minimal shell stage placeholders replaced by fe-014/fe-017/fe-018/fe-019/fe-020; Activity composer wording conflict noted in progress; production turn-end wiring and unused catalog entries remain.
- Gaps closed: fe-009 four-destination rail, Project focus and Conversation header controls, Mod+K command palette navigation/filtering/focus restore, global composer placement with Settings hidden, quiet default Cards empty state with centered particle stage, and Project-scoped Tasks/Activity/composer with global Cards and Project chips complete.

### 2026-12-19 (fe-010)

- Changes: Added `desktop/ui/src/composer/composerState.ts` + tests (typed send_message command builder with blank rejection and optional project/task/card key omission, Enter/Mod+Enter/Shift+Enter/composition key predicate, session_status/steering_updated turn reducer with sanitization and no-op equality, optimistic beginComposerTurn, ordered steering entries); added `desktop/ui/src/composer/Composer.tsx` + `Composer.test.tsx` (multiline textarea, Enter/Shift+Enter/Mod+Enter handling, disabled blank send, scope chip, role=status steering counts, no attachments/voice); added `desktop/ui/src/composer/commandDispatch.ts` (temporary `tessik:command` CustomEvent sink); updated `App.tsx` + `App.test.tsx` (Composer integration, `AppProps` send/stream seams, scoped send_message dispatch, optimistic busy turn, stream-driven turnActive, preserved particle/input/Settings cleanup); extended dev-only `PrototypeDriver.tsx` with steering stream simulation and session_status turn checkbox wiring; updated token-only `styles.css` for textarea/steering status; added `composer.steering.*` and `prototype.steering*` catalog copy and regenerated `messages.ts`.
- Domains promoted: Composer (new, B); Desktop UI scaffold remains B (285 tests across 19 files, dev/production browser-verified); Shell chrome remains B; Design system remains B.
- Domoted: none.
- New gaps identified: real generated contract types/fixture dispatch (fe-011) and Hub HTTP/WS transport/stream (fe-012) remain; temporary local command sink and optional App props must be replaced by Hub transport; live Project options still empty until Hub snapshot; dev prototype steering controls are dev-only; unused `demo.*`/`prototype.*` catalog entries remain.
- Gaps closed: fe-010 multiline global composer, Enter/Mod+Enter send, Shift+Enter newline, scoped send_message payloads, live busy steered/queued status from stream updates, particle Listening/Thinking wiring, no attachments/voice controls, and Settings-hidden composer complete.

### 2026-12-19 (fe-011)

- Changes: Mirrored `desktop/ui/src/contract/{generated.ts,dispatch.test.ts,fixtures.test.ts}` byte-identically from tessik; copied `contract/fixtures/` (38 canonical JSON fixtures + 14 invalid fixtures); added `desktop/ui/scripts/check-contract.ts` and `contract:check` package script to byte-compare 3 contract files and recursive fixtures against `TESSIK_REPO` or sibling `../tessik` (55 files, non-zero exit on missing/extra/mismatch); updated `desktop/ui/tsconfig.json` to exclude mirrored upstream contract tests from tsc and relax `noUnusedLocals`/`noUnusedParameters` so generated.ts typechecks strict while Bun runs upstream tests unchanged; verified no duplicate contract wire types outside `src/contract`.
- Domains promoted: Contract dispatch (new, B); Desktop UI scaffold remains B (444 tests across 21 files); Shell chrome/Composer/Design system remain B.
- Domoted: none.
- New gaps identified: mirrored upstream contract tests are not tsc-clean (excluded from tsc; Bun executes them); generated.ts contains unused helpers so unused-symbol checks are relaxed; upstream contract lacks `send_message`/`session_status`/`steering_updated` definitions; `contract:check` requires sibling checkout or `TESSIK_REPO`.
- Gaps closed: fe-011 generated contract types, fixture-parity decoders/encoders, thin tag dispatch for commands/results/events/server/client frames, unknown-field tolerance, unknown event/frame/decode resync outcomes, and unknown error code generic fallback complete.
