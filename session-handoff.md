# Session Handoff

## Verified Now

- What is currently working: fe-061 is complete. `./init.sh` runs frozen install, generated-artifact drift gates (`tokens:check`, `messages:check`, `bridge:check`, `contract:mirror:check`), strict `tsc --noEmit`, `bun test`, and the built-UI Playwright browser suite (20 suites).
- Docked rails: Cards, Tasks, and Activity use a fixed 352px content rail (`calc(var(--shell-rail-width) * 2)`, twice the 176px left rail); Conversation keeps clamp(440px, 40vw, 640px) and Settings keeps clamp(520px, 48vw, 720px) with unchanged content.
- Responsive breakpoint: the content-sheet fallback media query and App matchMedia query are `(max-width: 860px)`. At 1024x768 the rail is docked with the 320px particle field minimum and no horizontal/vertical overflow at 1024x768, 1280x800, 1440x900, and 1600x900. Below 860px the existing default-open sheet fallback (toggle count, scrim, inert background, trapped focus, Escape/backdrop/close, session dismissal) is covered at 820x768.
- Narrow modal stacking: narrow-modal-stack runs at 820x768 and covers Card, Task, and Withdraw modals stacking above the open sheet, overlay hit coverage over sheet controls/rows, visible modal dialog counts, inert sheet close, focus return, Escape ordering, and modal backdrop-click dismissal leaving the sheet open.
- What verification actually ran: drift gates green (tokens up to date, messages up to date, bridge `6222f5067de66bfbf75117968d11268efe50c261b20075cac8795fad2f654b95`, contract mirror 80 files); strict `tsc --noEmit` exit 0; 1493 Bun tests pass / 0 fail across 69 files (364944 expect calls); focused layout 731/731, narrow-modal-stack 56/56, settings 142/142; full browser suite 4310/4310 checks across 20 suites with clean axe scans and zero console/page errors; `./init.sh` and `verify-state` pass.
- Evidence captured: `claude-progress.md` Session 073 and `feature_list.json` fe-061 evidence.

## Changed This Session

- Shell CSS: `desktop/ui/src/styles.css` sets Cards/Tasks/Activity rails to `calc(var(--shell-rail-width) * 2)` and moves the sheet media query to 860px.
- Shell breakpoint wiring: `desktop/ui/src/App.tsx` and `App.test.tsx` use `(max-width: 860px)`.
- Browser suites: `layout.ts` models 352px rails, adds 1024x768 docked coverage, fixes inset-aware clamp math, runs narrow drawer checks at 820x768, adds sub-860 empty-Tasks coverage, and retires stale split-pane copy; `narrowModalStack.ts` runs at 820x768 with Card/Task/Withdraw stacking and overlay hit checks; `accessibility.ts`, `borderContrast.ts`, `chromeStatus.ts`, `settings.ts`, `targetSizes.ts`, and `taskDetailLayout.ts` move narrow coverage to 820x768, with 1024x768 docked Settings field stacking vs row layout checks and sub-860 target/task-layout coverage.
- State/docs: `feature_list.json`, `feature-events.jsonl`, `claude-progress.md`, `session-handoff.md`.

## Broken Or Unverified

- Known defect: none.
- Known limit: Settings editor fields stack at 1024x768 because the unchanged Settings container query threshold is 520px and the docked Settings rail still gives a sub-520px content container; row layout is verified at 1280+.
- Known limit: contract mirror drift from the sibling `~/projects/tessik` checkout is unchanged; `contract:mirror:check` only guards the local mirror manifest.
- Known limit: existing Vite extensionless-import and large-chunk warnings remain.
- Known limit: focus-return sync only overrides a connected return-focus target when selection enters from closed state or the old target is disconnected; a palette selection made while a modal is already open and the old row stays connected retains the old row focus target.

## Next Best Step

- fe-062: Record the docked rail and shared detail modal direction in `frontend-direction.md` and a local ADR, and gate the migration; run `./init.sh` baseline first.
- What must not change: keep `./init.sh` as the single standard verification path; keep contract mirror and canonical Tessik untouched; preserve nested modal focus/Escape ordering, Cards global behavior, and Conversation/Settings rail widths/content.

## Commands

- Startup/verification (standard): `./init.sh`
- Drift gates: `cd desktop/ui && bun run verify:drift`
- Unit/component tests: `cd desktop/ui && bun test`
- Browser suite: `cd desktop/ui && bun run test:browser`
- Focused browser suite: `cd desktop/ui && TESSIK_BROWSER_SUITE=layout bun run test:browser`
- Message/token/bridge regenerate: `cd desktop/ui && bun run messages:gen && bun run tokens:gen && bun run bridge:gen`
