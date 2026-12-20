# Session Handoff

## Verified Now

- What is currently working: fe-014 Cards stage is complete. Cards shows one open Card centered in the stage ordered open decisions oldest-first then notes, with Decision/Note chip derived from actions, title/author/scope, pager and `[`/`]` navigation, auto-advance after answer/withdraw, quiet History toggle (newest closed first), read state marked only while displayed and focused (quiet, out of Activity), default/danger footer actions dispatched by typed effect kind with stale-revision refusal, open_provider_settings routed to Settings providers (`settingsSection`), Withdraw, Replies thread plus inline reply form that never resolves a Card, evidence rows/check statuses/before-after pictures with alt text, host-owned authenticated artifact viewer and prefetch, safe external-link openers, escaped revision body preview, Expand dialog, and Mod+F find with match highlighting. Transport adds card detail/revision/messages/artifact reads, artifact fetchBytes/fallback, mark_card_read/reply_to_card host commands, and card_revised/card_withdrawn event routing; View store adds revised/withdrawn/answered revision updates, monotonic markCardRead, and revision-gated applyCardDetail. Shell adds settingsSection routing; App wires CardsStage via transport-backed cardDataSource.
- What verification actually ran: `cd desktop/ui && bun run messages:gen && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`; `./init.sh`; `bun run contract:check` immediately after clean TES-55 contract mirror refresh; Vite dev browser smoke with injected mock Hub host seeded with six open Cards and two past Cards covering ordering, pager/keyboard, read focus gating, Activity silence, evidence/checks/pictures/alt/artifacts, links, Replies, find/expand, stale-revision refusal and revision reload, all four typed effect intents, open_provider_settings Settings routing, reply choice, withdraw, History past Cards, layout bounds, token audit, and errors.
- Evidence captured: tokens/messages up to date; strict `tsc --noEmit` exit 0; 662 Bun tests pass / 0 fail across 29 files (268,717 expect calls); Vite build 59 modules (31.30 kB CSS, 794.87 kB main); `./init.sh` passes verify-state; `contract:check ok (80 files)` when refreshed from clean TES-55 upstream. Browser smoke: pager `1 of 6`, Decision chip, author/scope, 0 mark_card_read while unfocused then 1 on focus, 0 on blurred pager then 1 on focus, Activity "No activity to show."; evidence rows and 5 check statuses; before/after imgs with exact alt text, New badge, authenticated artifact GETs with Bearer and no token in URL/localStorage, log viewer text; safe https link opened while javascript link absent; reply POST appended with Card status open and 0 answer_cards; Mod+F `1 of 1` mark and Expand dialog with Esc close; bracket pager; stale revision alert with 0 answer_card then Version 2/body reload and alert clear; `answer_card` for open_provider_settings routed to `data-settings-section="providers"` with navigate_settings intent; retry_turn/use_other_provider/start_new_session intents verified; default/danger classes; Approve reply no effect; note withdrawn to empty state; History Past answered Card Version 2 with evidence/thread and no actions, Past withdrawn Card Version 1; card rect 832x454 within 1280x800 with `overflow: auto`; 0 page errors and 0 console errors/warnings.
- Final gates rerun after the last edit: messages:gen, tokens:check, messages:check, strict typecheck, 662 tests, build, and `./init.sh` pass.

## Changed This Session

- Code or behavior added: `desktop/ui/src/cards/{cardWire.ts,cardModel.ts,cardDataSource.ts,CardsStage.tsx}` plus tests; contract mirror refreshed from clean TES-55 upstream (80 fixtures); `transport/{hubHost,hubTransport}.ts` card reads/host commands/fetchBytes/revised-withdrawn event routing; `view/viewStore.ts` revised/withdrawn/read/detail handling and SSR current-state hook; `shell/{shellState,ShellStage}.tsx` settingsSection and cardsContent; `App.tsx` CardsStage + cardDataSource/effect/open-link wiring; `design/messages/en.json` cards.* copy; token-only Cards styles with internal scroll constraint; fe-014 transitioned to passing with evidence.

## Broken Or Unverified

- Known defect: none in fe-014 behavior.
- Unverified path: Card body is escaped host text (not yet sandboxed iframe); freeform frame vehicles and containment are fe-015, shared bridge is fe-016. Evidence/messages/mark_card_read/reply_to_card/artifact command shapes are app-level prototype shapes pending upstream contract/Hub; the bundled Hub sidecar snapshot remains empty. `contract:check` now fails because the sibling `../tessik` working tree has uncommitted TES-56 frame-containment and TES-57 evidence changes; local mirror matches the last clean upstream TES-55 and was not copied from the dirty tree. `contract:check` is not part of `./init.sh`.
- Risk for the next session: do not re-copy contract files from the dirty sibling tree; refresh when upstream is clean. Keep rail destinations, composer behavior, particle states, catalog-driven copy, token-only-in-memory transport, read/Activity quiet rules, and host-only effect dispatch intact.

## Next Best Step

- Highest-priority unfinished feature: fe-015 Implement sandboxed Card body vehicles and containment boundaries.
- Why it is next: fe-014 builds trusted Cards host chrome and revision reads; fe-015 replaces the escaped body preview with the opaque-origin sandboxed frame vehicles and containment boundaries, then fe-016 adds the shared bridge.
- What counts as passing: implement data-only `srcdoc` and scripted per-card ephemeral loopback vehicles with strict sandbox/CSP/script-hash/listener lifecycle, mount cap 8, held-until-shown, watchdog Retry, and containment tests.
- What must not change during that step: host chrome stays trusted React outside the frame; effect-bearing actions remain host-only; artifact bytes remain host-fetched; preserve fe-014 ordering/pager/read/History/evidence/Replies/typed effect routing.

## Commands

- Startup: `./init.sh`
- Verification: `cd desktop/ui && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`
- Message regeneration: `cd desktop/ui && bun run messages:gen`
- Token regeneration: `cd desktop/ui && bun run tokens:gen`
- Contract parity (requires clean sibling checkout or `TESSIK_REPO`): `cd desktop/ui && bun run contract:check`
- Focused web debug command: `cd desktop/ui && bun run dev -- --host 127.0.0.1`
- Tauri debug build: `cd desktop && ../desktop/ui/node_modules/.bin/tauri build --debug --no-bundle`
- Rust tests: `cargo test --manifest-path desktop/src-tauri/Cargo.toml` and `cargo test --manifest-path desktop/hub-sidecar/Cargo.toml`
