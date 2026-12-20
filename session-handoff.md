# Session Handoff

## Verified Now

- What is currently working: fe-013 Tauri 2 desktop shell is complete. `desktop/src-tauri` builds as `tessik-desktop` with single-instance registered first (focuses/unminimizes main window), window-state/http/websocket plugins, native File/Edit/View/Window/Help menus (destination accelerators and Zoom In/Out/Actual Size), main-window-only `read_hub_config` returning camelCase `{baseUrl, token}`, attach-or-spawn supervision for `tessik-hub`, owned-only quit cleanup, macOS `Info.plist` `NSAllowsLocalNetworking`, `assetProtocol=false`, `withGlobalTauri=false`, and main-window-only capabilities (`core:default`, loopback `http:default`, `websocket:default`, no shell). `desktop/hub-sidecar` is a self-contained Rust prototype Hub stub (`tessik-hub`) writing 0600 `hub.json`/`hub.lock`, token-auth loopback HTTP (`/api/meta`, `/api/snapshot`, `/api/commands`), and RFC6455 `/ws` hello/welcome. `desktop/ui/src/shell/menuBridge.ts` parses `tessik:menu` events and App dispatches navigate/openConversation.
- What verification actually ran: `cd desktop/ui && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`; `./init.sh`; `cargo test --manifest-path desktop/src-tauri/Cargo.toml`; `cargo test --manifest-path desktop/hub-sidecar/Cargo.toml`; `bash desktop/src-tauri/scripts/stage-sidecar.sh`; `cd desktop && ../desktop/ui/node_modules/.bin/tauri build --debug --no-bundle`; standalone sidecar HTTP/WS smoke; Hyprland runtime smoke for owned spawn/quit, external attach/quit, single-instance focus, menu accelerators/zoom via OCR, XWayland geometry save/restore, and sandboxed iframe IPC/global probe.
- Evidence captured: tokens/messages up to date; strict `tsc --noEmit` exit 0; 515 Bun tests pass / 0 fail across 26 files (265,985 expect calls; +10 menuBridge/App tests); Vite build 56 modules (750.94 kB main + lazy chunks); `./init.sh` passes verify-state; `cargo test` desktop 5/5 passed; `tauri build --debug --no-bundle` succeeds via `beforeBuildCommand`. Sidecar: `hub.json`/`hub.lock` 0600, `/api/meta` 200, `/api/snapshot` 401 without/wrong bearer and 200 with bearer, WS 101 + welcome frame, SIGTERM removes `hub.json`. Owned launch: spawned sidecar child, wrote `hub.json`, 2 loopback ESTAB sockets, UI showed hub name Tessik with no error; Ctrl+Q quit removed `hub.json` and left 0 sidecars. External attach: 1 sidecar for TESSIK_HOME, no second spawn, 2 loopback sockets; closing app left external sidecar alive and `hub.json` present; stopping external removed `hub.json`. Single-instance: second launch exit 0, focused existing Tessik window, counts 1 desktop/1 sidecar. Menus: Ctrl+1/2/3/4 and Ctrl+Shift+M OCR showed Cards/Tasks/Activity/Settings/Conversation; Settings hid composer; Ctrl+=/Ctrl+-/Ctrl+0 changed and restored layout. Geometry: XWayland state saved `1000x700` at `150,120` `maximized:false`; relaunch restored `[150,120] [1000,700]`. Containment: config flags asserted; main `__TAURI__=undefined`, `__TAURI_INTERNALS__=object`; sandboxed iframe `hasTauri=undefined`, `hasInternals=undefined`, `parentInternals=blocked`, `invoke=none`; `Info.plist` has `NSAllowsLocalNetworking`.
- Final gates rerun after the last edit: tokens:check, messages:check, strict typecheck, 515 tests, build, `cargo test` desktop/sidecar, `tauri build --debug --no-bundle`, and `./init.sh` pass. `contract:check` remains external sibling drift (not rerun/fixed).

## Changed This Session

- Code or behavior added: `desktop/hub-sidecar/{Cargo.toml,Cargo.lock,src/main.rs}`; `desktop/src-tauri/{Cargo.toml,Cargo.lock,build.rs,tauri.conf.json,capabilities/default.json,Info.plist,src/main.rs,scripts/stage-sidecar.sh,icons/**}`; `desktop/ui/src/shell/menuBridge.ts` + tests; `App.tsx`/`App.test.tsx` menu subscriber wiring; `package.json`/`bun.lock` added `@tauri-apps/cli`; `.gitignore` ignores Rust targets, staged sidecar binaries, generated schemas; fe-013 transitioned to passing with evidence.

## Broken Or Unverified

- Known defect: none in fe-013 behavior.
- Unverified path: bundled `tessik-hub` is a self-contained prototype stub (empty snapshot entities, minimal commands, welcome-only WS), not the full Tessik backend; real upstream contract gaps remain (`send_message`/`session_status`/`steering_updated`, populated Project/Task/Activity snapshots). Card body frames are fe-015/fe-023; fe-013 verified main-frame-only IPC capability and sandboxed opaque-origin iframe isolation. `beforeDevCommand`/`beforeBuildCommand` assume bash for sidecar staging. Normal Hyprland Wayland tiling masks visible geometry restore; geometry was verified under XWayland with a temporary float rule.
- Risk for the next session: sibling `../tessik` uncommitted card-lifecycle/bridge contract changes still make `bun run contract:check` drift; do not re-copy from the dirty upstream tree. `contract:check` is not part of `./init.sh`. The staged sidecar binary is gitignored and rebuilt by `scripts/stage-sidecar.sh` via Tauri before hooks; run the staging script before plain `cargo build` debug runs. Keep shell/composer/particle behavior, catalog-driven copy, and no-token-in-storage/logs/URLs behavior intact.

## Next Best Step

- Highest-priority unfinished feature: fe-014 Implement the Cards stage with host chrome, pager, Replies, and evidence.
- Why it is next: fe-013 completes the desktop shell, Hub sidecar supervision, menu event bridge, and capability surface; fe-014 builds the first real Card surface on top.
- What counts as passing: implement the Cards stage spec (host chrome, single open Card with pager, Replies, evidence, read-on-focused/visible, History toggle, action effects), verify with tests and Tauri/browser smoke, record evidence, and transition via `transition.sh`.
- What must not change during that step: keep four rail destinations in order, Conversation never in rail, composer hidden in Settings, Project focus filtering with global Cards, particle state colors/transitions, dev-only prototype driver, catalog-driven copy, composer send/key/steering semantics, token-only-in-memory transport, and narrow main-window capabilities.

## Commands

- Startup: `./init.sh`
- Verification: `cd desktop/ui && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`
- Tauri debug build (stages sidecar and builds UI via hooks): `cd desktop && ../desktop/ui/node_modules/.bin/tauri build --debug --no-bundle`
- Sidecar staging only: `bash desktop/src-tauri/scripts/stage-sidecar.sh`
- Tauri runtime debug binary: `TESSIK_HOME=/tmp/tessik-test desktop/src-tauri/target/debug/tessik-desktop`
- Rust tests: `cargo test --manifest-path desktop/src-tauri/Cargo.toml` and `cargo test --manifest-path desktop/hub-sidecar/Cargo.toml`
- Contract parity (requires clean sibling checkout or `TESSIK_REPO`): `cd desktop/ui && bun run contract:check`
- Focused web debug command: `cd desktop/ui && bun run dev -- --host 127.0.0.1`
- Token regeneration: `cd desktop/ui && bun run tokens:gen`
- Message regeneration: `cd desktop/ui && bun run messages:gen`
