# Session Handoff

## Verified Now

- What is currently working: `desktop/ui` boots a React 19 + strict TypeScript UI through Vite/Bun; fe.example.txt demo is ported into `src/particles/` modules and rendered from `src/main.tsx`; Three.js pinned to 0.162.0; the UI renders the exact Curved dark palette through generated semantic tokens (`design/tokens.json` -> `desktop/ui/src/generated/tokens.css`); `init.sh` installs and verifies the UI.
- What verification actually ran: `bun run tokens:check`, `bun run typecheck`, `bun test` (38 pass), `bun run build`, browser smoke on `vite preview` (computed token styles, particle tokens, controls wired, zero console/page errors), `./init.sh`.

## Changed This Session

- Code or behavior added: `design/tokens.json`; `desktop/ui/scripts/gen-tokens.ts` (`tokens:gen`/`tokens:check`); generated `desktop/ui/src/generated/tokens.css`; token drift/mapping/scale/WCAG/particle tests in `desktop/ui/src/generated/tokens.test.ts`; token-based `styles.css`, `DemoChrome.tsx` initial color, and `main.tsx` token import.
- Infrastructure or harness changes: desktop/ui package scripts `tokens:gen` and `tokens:check`; fe-002 transitioned to passing with evidence.

## Broken Or Unverified

- Known defect: none.
- Unverified path: particle token consumption by the Three.js engine, demo chrome removal, visibility pause, and particle reduced-motion belong to fe-004/fe-005+.
- Risk for the next session: the sibling Tessik repo still has not implemented TES-32/TES-33, so `design/tokens.json` lives here (mirror/adopt schema when TES-32 lands). Elevated surfaces must not use muted text at normal size (4.04:1); use primary/secondary text there.

## Next Best Step

- Highest-priority unfinished feature: fe-003 Set up the plain-language message catalog and locale formatting.
- Why it is next: fe-002 established the generated-source pattern; fe-003 applies the same `design/*.json` -> generated accessor pattern for copy.
- What counts as passing: `design/messages/en.json` with generated typed accessors, source scan for UI copy literals, canonical vocabulary with implementation nouns hidden, locale-aware date/number/time formatting.
- What must not change during that step: do not hand-copy token values in components; keep particle state tokens in tokens.css.

## Commands

- Startup: `./init.sh`
- Verification: `cd desktop/ui && bun run tokens:check && bun run typecheck && bun test && bun run build`
- Focused debug command: `cd desktop/ui && bun run dev -- --host 127.0.0.1`
- Token regeneration: `cd desktop/ui && bun run tokens:gen`
