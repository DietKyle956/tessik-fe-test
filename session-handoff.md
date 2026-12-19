# Session Handoff

## Verified Now

- What is currently working: `desktop/ui` boots a React 19 + strict TypeScript UI through Vite/Bun; fe.example.txt demo is ported into `src/particles/` modules and rendered from `src/main.tsx`; Three.js pinned to 0.162.0; the UI renders the exact Curved dark palette through generated semantic tokens (`design/tokens.json` -> `desktop/ui/src/generated/tokens.css`); all current UI copy comes from `design/messages/en.json` through generated typed accessors (`desktop/ui/src/generated/messages.ts`), and slider numbers format through `Intl` (`desktop/ui/src/lib/format.ts`); `init.sh` installs and verifies the UI.
- What verification actually ran: `bun run tokens:check`, `bun run messages:check`, `bun run typecheck`, `bun test` (58 pass across 4 files), `bun run build`, browser smoke on `vite preview` with default locale and emulated `de-DE` (catalog copy, `document.title`, locale number formatting, zero console/page errors), `./init.sh`.

## Changed This Session

- Code or behavior added: `design/messages/en.json`; `desktop/ui/scripts/gen-messages.ts` (`messages:gen`/`messages:check`); generated `desktop/ui/src/generated/messages.ts`; message catalog drift/vocabulary/source-literal/accessor tests in `desktop/ui/src/generated/messages.test.ts`; `desktop/ui/src/lib/format.ts` (`formatDate`/`formatTime`/`formatNumber`) and tests; `DemoChrome.tsx`, `main.tsx`, and `index.html` migrated to catalog accessors and locale formatting; fe-003 transitioned to passing with evidence.

## Broken Or Unverified

- Known defect: none.
- Unverified path: particle token consumption by the Three.js engine, demo chrome removal, visibility pause, and particle reduced-motion belong to fe-004/fe-005+.
- Risk for the next session: the sibling Tessik repo still has not implemented TES-32/TES-33, so `design/tokens.json` and `design/messages/en.json` live here (mirror/adopt schemas when they land). Elevated surfaces must not use muted text at normal size (4.04:1); use primary/secondary text there. Locale formatting uses `Intl` defaults when no locale is passed, so browser smoke in other locales will change number formatting only, not message text.

## Next Best Step

- Highest-priority unfinished feature: fe-004 Port the particle sphere starting point into a token-styled Three.js stage component.
- Why it is next: tokens and copy sources are generated and guarded; fe-004 removes the demo chrome and switches the stage to token-based styling, reduced motion, and visibility pause.
- What counts as passing: centered dense sphere of roughly 25,000 particles, no demo controls/text/gradient/neon, particle colors/size from tokens, resize handling, WebGL dispose on unmount, visibility pause, reduced-motion static sphere, and a smoke test across idle/listening/thinking state prop.
- What must not change during that step: do not hand-copy token values in components; keep particle state tokens in tokens.css; keep user-visible copy in the message catalog.

## Commands

- Startup: `./init.sh`
- Verification: `cd desktop/ui && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`
- Focused debug command: `cd desktop/ui && bun run dev -- --host 127.0.0.1`
- Token regeneration: `cd desktop/ui && bun run tokens:gen`
- Message regeneration: `cd desktop/ui && bun run messages:gen`
