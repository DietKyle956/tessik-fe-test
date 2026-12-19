# Session Handoff

## Verified Now

- What is currently working: `desktop/ui` boots a React 19 + strict TypeScript UI through Vite/Bun; fe-004 `ParticleStage` renders a 25,000-particle Fibonacci sphere (radius 1.5) on a token-driven Three.js WebGL2 canvas; demo chrome, demo shapes, and demo palette are removed; particle colors/size resolve from computed CSS custom properties (`--surface-canvas`, `--particle-idle/listening/thinking-color`, `--particle-size`); the `state` prop (`idle`/`listening`/`thinking`) maps to token colors; ResizeObserver and window resize update camera aspect, renderer, and pixel ratio; `visibilitychange` cancels and resumes RAF; `prefers-reduced-motion` renders a static sphere with no RAF loop and reacts to media changes; StrictMode-safe idempotent dispose cancels RAF, removes listeners/observers, disposes geometry/material/renderer, calls `forceContextLoss`, and removes the canvas; `init.sh` installs and verifies the UI.
- What verification actually ran: `bun run tokens:check`, `bun run messages:check`, `bun run typecheck`, `bun test` (60 pass, 0 fail across 5 files, 7894 expect calls), `bun run build` (23 modules), `./init.sh` (verify-state), browser smoke on `vite preview` (WebGL2 `drawArrays POINTS` count 25000; DOM only `.app`/`.particle-stage`; body text empty; zero buttons/inputs/overlays; canvas buffer 1600x1000 for 1280x800 client at dpr 1.25; non-background bbox 440x440 centered (639.5,399.5) at 1280x800 and 330x330 centered (449.5,299.5) after resize to 900x600; average non-bg RGB idle (195,174,102), listening (163,136,79), thinking (95,155,162); hidden visibility cancelled RAF and froze draws then show resumed; reduced-motion tab 0 RAF requests over 1400ms with draws stable at 3 and resize re-rendered to 5; temporary harness confirmed state colors and 4 unmount/remount cycles created 5 contexts and lost all 5 with canvas count 0 and active RAF 0, then remount restored thinking).

## Changed This Session

- Code or behavior added: `desktop/ui/src/particles/ParticleStage.tsx`, `stageTokens.ts`, `stageTokens.test.ts`; rewrote `types.ts`, `geometry.ts`, `engine.ts`, `geometry.test.ts`, `App.tsx`, `styles.css`; deleted `DemoChrome.tsx`; added particle.size `0.035` to `design/tokens.json` and regenerated `desktop/ui/src/generated/tokens.css` (`--particle-size: 0.035`); expanded `tokens.test.ts` with a particle size exact-property guard and removed the demo palette/fe.example reference scan; fe-004 transitioned to passing with evidence.

## Broken Or Unverified

- Known defect: none.
- Unverified path: particle Idle/Listening/Thinking animation behaviors belong to fe-005..fe-008; only static state colors are wired.
- Risk for the next session: `demo.*` copy entries remain in `design/messages/en.json` and generated `messages.ts` as unused catalog data; UI sources contain no literal copy. The sibling Tessik repo still has not implemented TES-32/TES-33, so `design/tokens.json` and `design/messages/en.json` live here (mirror/adopt schemas when they land). The message catalog has no new copy for fe-004.

## Next Best Step

- Highest-priority unfinished feature: fe-005 Implement Idle particle behavior (loosen/drift shell with delta-time motion, easing transitions, reduced-motion static).
- Why it is next: fe-004 provides the token-driven static sphere stage and lifecycle; fe-005 adds Idle motion.
- What counts as passing: Idle loosen/drift shell with delta-time motion and easing transitions; reduced-motion stays static.
- What must not change during that step: keep colors and size coming from computed CSS custom properties; do not reintroduce demo chrome/palette; keep particle state tokens in tokens.css; keep user-visible copy in the message catalog.

## Commands

- Startup: `./init.sh`
- Verification: `cd desktop/ui && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`
- Focused debug command: `cd desktop/ui && bun run dev -- --host 127.0.0.1`
- Token regeneration: `cd desktop/ui && bun run tokens:gen`
- Message regeneration: `cd desktop/ui && bun run messages:gen`
