# Session Handoff

## Verified Now

- What is currently working: fe-010 composer is complete. The global composer renders a multiline textarea with Enter send, Shift+Enter newline, and Ctrl/Meta+Enter send; blank/whitespace drafts do not send; copy and steering status are catalog-driven. Submitting builds `{type:"send_message", payload:{text, projectId?, taskId?, cardId?}}` with projectId included only when a Project focus is active, clears/blurs the textarea, optimistically marks the turn busy, and dispatches through `AppProps.onSendMessage` or the temporary `tessik:command` CustomEvent sink. `subscribeStream` and the dev-only PrototypeDriver feed `session_status`/`steering_updated` updates into the turn reducer; while busy the composer shows live steered, queued-to-steer, and queued-follow-up counts in a role=status region. Typing drives particle Listening and submit/stream busy drives Thinking; blur/clear/idle return Idle. Settings hides the composer; Conversation/Cards/Tasks/Activity show it. No attachment or voice capture controls exist; dev prototype voice/steering controls are gated by `import.meta.env.DEV` and absent from production.
- What verification actually ran: `cd desktop/ui && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`; `./init.sh`; browser smoke on vite dev (1280x800) and production preview (vite preview) covering multiline editing, Enter/Ctrl+Enter/Meta+Enter send, scoped/unscoped payloads, busy steering states, particle Listening/Thinking, Settings/Conversation visibility, and production absence of dev/voice/attachment controls.
- Evidence captured: tokens:check and messages:check up to date; strict tsc exit 0; 285 Bun tests pass / 0 fail across 19 files (264,788 expect calls; +30 composer state/SSR tests); Vite build 41 modules (717.20 kB); `./init.sh` passes verify-state. Dev smoke: Shift+Enter produced `line one\nline two` with 0 commands; Enter sent multiline payload, cleared and went Thinking, typing went Listening; Ctrl+Enter and Meta+Enter sent; projectFocus Alpha sent `{text:"scoped hello",projectId:"Alpha"}` and cleared focus sent `{text:"unscoped hello"}` without projectId; steering stream updates rendered "Steered into current turn: 1" / "Queued to steer: 1" / "Queued for next turn: 1", clear hid status, busy send preserved status, idle cleared it, Settings hid composer, Conversation showed it; zero console/page errors. Production preview: form controls only TEXTAREA + submit, 0 input elements, no prototype driver/steering/voice controls, multiline Enter flow and Thinking verified, Settings hid composer, zero errors, bundle has no dev marker strings.
- Final gates rerun after the last edit: tokens:check, messages:check, strict typecheck, 285 tests, build, and `./init.sh` all pass.

## Changed This Session

- Code or behavior added: `desktop/ui/src/composer/{composerState,Composer,commandDispatch}.ts(x)` + `composerState.test.ts`, `Composer.test.tsx`; App wiring (`App.tsx`, `App.test.tsx`); dev-only PrototypeDriver steering controls (`PrototypeDriver.tsx`); token-only composer/steering styles (`styles.css`); new `composer.steering.*` and `prototype.steering*` messages in `design/messages/en.json` and generated `messages.ts`; fe-010 transitioned to passing with evidence.

## Broken Or Unverified

- Known defect: none.
- Unverified path: generated contract types/fixture-parity dispatch (fe-011) and real Hub HTTP/WS transport (fe-012) are not wired yet; `send_message` currently leaves the app via an optional App prop or local `tessik:command` CustomEvent sink. Live Project options are empty until Hub snapshot, so scoped send was verified with persisted `projectFocus` and pure/SSR tests. Production turn-end clearance and steering updates await the Hub stream.
- Risk for the next session: ADR 0009 Activity section says Activity has no inline composer while shell spec/fe-009 verification require the global composer on Activity; current behavior follows the shell spec. `prototype.steering*` and `demo.*` catalog entries remain bundled as unused copy; UI sources contain no literal copy. Sibling Tessik TES-32/TES-33 remain unimplemented and mirrored here.

## Next Best Step

- Highest-priority unfinished feature: fe-011 Wire generated contract types and fixture-parity dispatch.
- Why it is next: the composer now emits the `send_message` shape; fe-011 should replace the temporary local sink with generated `tessik-contract` types and thin tag dispatchers plus fixture round-trip/resync tests, and fe-012 should connect the Hub transport and stream.
- What counts as passing: fe-011 contract generated types/dispatch/fixture parity implemented and verified against its checklist.
- What must not change during that step: keep shell rail exactly four destinations in order, Conversation never in rail, composer hidden in Settings, Project focus filtering with global Cards, particle state token colors/size and 450ms transitions, dev-only prototype driver, catalog-driven copy, and composer send/key/steering semantics.

## Commands

- Startup: `./init.sh`
- Verification: `cd desktop/ui && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`
- Focused debug command: `cd desktop/ui && bun run dev -- --host 127.0.0.1`
- Token regeneration: `cd desktop/ui && bun run tokens:gen`
- Message regeneration: `cd desktop/ui && bun run messages:gen`
