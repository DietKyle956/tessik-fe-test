# Session Handoff

## Verified Now

- What is currently working: `desktop/ui` boots a React 19 + strict TypeScript UI through Vite/Bun; fe-005 `ParticleStage` now renders an Idle loosen/drift shell on the token-driven Three.js WebGL2 canvas: `idleMotion.ts` computes deterministic per-particle params from an integer hash, an orthonormal tangent basis, radial spread `IDLE_LOOSENESS_MIN=0.15` / `IDLE_LOOSENESS_MAX=0.25` / `IDLE_RADIAL_WOBBLE=0.02`, tangent amplitudes 0.05-0.10 of home radius at slow frequencies, `IDLE_MAX_RADIUS_FACTOR=1.30`, and `IDLE_EASE_TIME_CONSTANT_SECONDS=0.15`; `writeIdlePositions` copies home positions exactly at looseness 0 and otherwise writes radial looseness plus bounded tangent wander as a pure function of time/looseness; `approachIdleLooseness` provides exponential delta-time-independent smoothing; `engine.ts` keeps immutable `homePositions` with a separate `DynamicDrawUsage` position buffer, removed `ROTATION_SPEED` rigid rotation, accumulates clamped `elapsedSeconds`, eases idle looseness toward target (idle=1, listening/thinking=0), and in reduced motion snaps to target looseness at static elapsed 0 (loose shell for idle) with no RAF; lifecycle/visibility/resize/token color logic unchanged.
- What verification actually ran: `cd desktop/ui && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`; browser smoke on `vite preview` covering idle main stage, drift, transition harness, delta-time consistency, and reduced motion.
- Evidence captured: tokens:check and messages:check pass; `tsc --noEmit` strict exit 0; bun test 76 pass / 0 fail across 6 files (239,506 expect calls); Vite build 24 modules (692.72 kB). Idle main stage browser smoke (1280x800): initial positions radius 1.5000 (std ~0); after ~600ms meanR 1.8032, stdR 0.0480, minR 1.6963, maxR 1.9115, centroid magnitude <0.001, bbox ~1.89 cube; body text empty, 1 canvas 1280x800, 0 errors. Screenshot 1600x1000: non-bg bbox 715x715 centered (799,499) vs image center (799.5,499.5), avg RGB (188.8,165.6,94.5). Drift: 25,000/25,000 particles moved over 1.2s (mean displacement 0.0520, max 0.1343); pairwise distances changed 0.0029-0.0418 (not rigid rotation); radii bounded within [1.10R, 1.30R] = [1.65, 1.95] and below camera view half-height 2.886. Transition harness: idle meanR 1.8034 -> listening 1.5003 smoothly (max per-frame drop 0.0486, 11 intermediate frames 1.55-1.75); listening -> thinking holds 1.5000 with std 0; thinking -> idle rises 1.5 -> 1.8038 smoothly (max per-frame rise 0.0312, 7 intermediate samples, no snap); data-particle-state updates for each state. Delta-time consistency: synthetic RAF smoke at 30/60/120Hz over 2.0s simulated (61/121/241 ticks) produced bit-identical final positions (1,596-sample max abs diff 0; identical meanR 1.8036477532, minR 1.6965674737, maxR 1.9108152738, coordinate sums). Reduced motion: 0 RAF requests/callbacks over ~1.0s, draws/updates stable at 5/4, loose shell static (meanR 1.8037, min 1.6964, max 1.9115, centroid <0.001), first equals current positions, 0 errors.

## Changed This Session

- Code or behavior added: `desktop/ui/src/particles/idleMotion.ts` (deterministic integer-hash params, orthonormal tangent basis, radial/tangent spread constants, `writeIdlePositions`, `approachIdleLooseness`); `desktop/ui/src/particles/idleMotion.test.ts` (+16 tests); updated `desktop/ui/src/particles/engine.ts` (removed `ROTATION_SPEED`, immutable `homePositions` + separate `DynamicDrawUsage` buffer, clamped `elapsedSeconds`, idle looseness easing, reduced-motion snap at static elapsed 0 with no RAF); fe-005 transitioned to passing with evidence.

## Broken Or Unverified

- Known defect: none.
- Unverified path: fe-006/007 Listening and Thinking behaviors are not yet implemented; non-idle states currently ease looseness to the dense home sphere as a base.
- Risk for the next session: unused `demo.*` catalog entries remain in `design/messages/en.json` and generated `messages.ts`; UI sources contain no literal copy. The sibling Tessik repo still has not implemented TES-32/TES-33, so `design/tokens.json` and `design/messages/en.json` live here (mirror/adopt schemas when they land).

## Next Best Step

- Highest-priority unfinished feature: fe-006 Implement Listening particle behavior and input trigger.
- Why it is next: fe-005 provides the Idle loosen/drift shell and delta-time easing; non-idle states already ease back to the dense home sphere, ready for Listening behavior and its input trigger.
- What counts as passing: fe-006 Listening particle behavior and input trigger implemented and verified.
- What must not change during that step: keep colors and size coming from computed CSS custom properties; do not reintroduce demo chrome/palette; keep particle state tokens in tokens.css; keep user-visible copy in the message catalog; keep reduced-motion static behavior and delta-time independence.

## Commands

- Startup: `./init.sh`
- Verification: `cd desktop/ui && bun run tokens:check && bun run messages:check && bun run typecheck && bun test && bun run build`
- Focused debug command: `cd desktop/ui && bun run dev -- --host 127.0.0.1`
- Token regeneration: `cd desktop/ui && bun run tokens:gen`
- Message regeneration: `cd desktop/ui && bun run messages:gen`
