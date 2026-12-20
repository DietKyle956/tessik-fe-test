# Session Handoff

## Verified Now

- What is currently working: fe-016 shared Card bridge client is complete. `desktop/ui/src/bridge/` implements the closed typed postMessage protocol (strict envelope parsing/validation, child runtime, parent host with watchdog, motion hold/activate, bundle entry), pinned by `resources/bridge/bridge.js` -> `src/generated/bridge.ts` sha256 `6222f5067de66bfbf75117968d11268efe50c261b20075cac8795fad2f654b95` and checked by `bun run bridge:check`. `CardBodyFrame` hosts the bridge over both data-only srcdoc and scripted loopback vehicles, forwards only pong to the FrameSession watchdog, exposes `CardBodyFrameHandle`, and keeps sandbox `allow-scripts`, CSP, mount cap, and stopped-responding/Retry behavior. `CardsStage` derives a declared surface from effect-free actions, named form controls, `data-tessik-expand` parts, evidence artifacts, safe links, and draft insertion; collects fresh answers before answer actions; revalidates revision/card state; refuses undeclared/effect-bearing frame actions; routes expand/openers; and passes find query only to the host. `App` appends opener draft insertion text without sending.
- What verification actually ran: `cd desktop/ui && bun run bridge:check && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`; `./init.sh`; Chromium headless Vite dev `runBridgeProtocolSmoke()` for data-only and scripted CardBodyFrame vehicles; Chromium headless Vite dev `runContainmentCorpus()` regression.
- Evidence captured: `bridge:check ok (6222f5067de66bfbf75117968d11268efe50c261b20075cac8795fad2f654b95)`; tokens/messages up to date; strict tsc exit 0; 889 Bun tests pass / 0 fail across 42 files (271,757 expect calls); Vite build 74 modules (31.84 kB CSS, 912.40 kB main); `./init.sh` verify-state passes. Browser bridge smoke `ok: true` with all 30 checks true: data-only sandbox allow-scripts, meta document id, resize 218, init answers/q1 prefilled collect, setTheme, active past 2.3s ping interval, clean unmount, zero page errors; scripted loopback token URL, resize 218, theme light, find marks [0,11] count 2 page 0 with no query crossing, one approve frame action source frame, effect-act refused by child and raw frame postMessage, expand part-1 expanded-state, three openers artifact/external/draft source frame, read_text "Read text", key_offer k/KeyK ctrl+shift, collect q1 Yes, active past 2.3s ping, clean unmount, zero page errors. Containment regression `ok: true`, all 6 cases pass, static_unhashed_blocked true, all 7 watchdog checks true, failures [].
- Final gates rerun after the last edit: bridge:check, tokens:check, messages:check, strict typecheck, 889 tests, build, and `./init.sh` pass; browser bridge smoke and containment corpus were rerun after the final bridge/entry edits with the results above.

## Changed This Session

- Code or behavior added: `resources/bridge/bridge.js`; `desktop/ui/src/bridge/{constants,envelope,motion,child,parent,entry,index,test-doubles}.ts` and tests; `desktop/ui/src/generated/{bridge,bridge.test,bridgeConstants}.ts`; `desktop/ui/scripts/build-bridge.ts` + extended `check-bridge.ts` + `bridge:gen`; `frames/bridgeScript.ts` re-export; `frames/framePolicy.ts` held-style injection removed; `frames/CardBodyFrame.tsx` bridge host wiring + `CardBodyFrameHandle`; `frames/bridgeRunner.ts`; `cards/cardFrameSurface.ts` + tests; `cards/cardModel.ts` answers; `cards/CardsStage.tsx` host wiring + collect/opener/expand/effect-free refusal; `App.tsx` draft insertion; fe-016 transitioned to passing with evidence.

## Broken Or Unverified

- Known defect: none in fe-016 behavior.
- Known divergence: local `entry.ts` fixes two real-browser upstream issues (accessor-safe `window`/`document` global reads; deferring child attach to DOMContentLoaded so `holdMotion` captures pre-marked body scripts/animations/SVG) and regenerates the bundle hash `6222f506...`; upstream tessik TES-54 still has bundle hash `957d3941...`. Adopt the same entry changes upstream and re-pin when syncing so Desktop and Neural Lace share the identical fixed bundle.
- Known limit: frame find marks require a scripted body to call `reportFindPage` and handle `findMarks`; host chrome find counts over revision text remain. Named questions are derived from form-control name attributes in the revision body. Frame openers require the host citizen-press gate (`noteCitizenPress` from trusted window/iframe events or host handle).
- Known limit: prototype per-card loopback listener is hosted by the Vite dev/preview harness (`scripts/frameDevServer.ts`); the Tauri desktop runtime still lacks a Hub-side per-card loopback control endpoint, so scripted bodies show the mount error/Retry UI there.
- Known limit: local contract mirror remains at clean TES-55 (53 canonical + 24 invalid fixtures); sibling `../tessik` has newer evidence/threads contract, so `contract:check` drifts. `contract:check` is not part of `./init.sh`.
- Unverified path: sidecar stub snapshot remains empty; unused `demo.*` catalog entries remain; Vite config extensionless import warning remains.
- Risk for the next session: preserve sandbox/CSP exactness, bridge hash pinning, envelope strictness, host-owned effect dispatch, and the citizen-press gate. Do not reintroduce a second bridge protocol implementation; keep `bridge:gen` output and `bridge:check` in sync after any shared bridge edit.

## Next Best Step

- Highest-priority unfinished feature: fe-017 Build the Tasks list and Task detail view.
- Why it is next: fe-016 closed the shared frame bridge and Card body protocol; fe-017 builds the Tasks list/detail surfaces over the existing Hub View state and contract.
- What counts as passing: Ready/Active/Blocked/Closed filtered Tasks list within Project focus; master-detail with Overview/Timeline/Cards/Drones tabs; contract-backed Settle Task done/dropped, Steer Drone, Cancel Drone; dropped confirmation and gated typed errors; no Files tab, drag-status, or Curved-owned field edits.
- What must not change during that step: preserve fe-014 Cards host chrome/ordering/read/History/evidence/Replies/effects and fe-015/fe-016 sandbox-CSP-bridge containment and bridge hash pinning.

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
