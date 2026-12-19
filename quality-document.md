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
| Desktop UI scaffold | B | `bun run tokens:check`, `bun run messages:check`, `bun run typecheck`, `bun test`, `bun run build`, browser smoke | High: Vite config, React entry, engine modules separated, catalog-driven copy | Stable: 58 deterministic tests across 4 files (geometry, tokens, messages, locale formatting) | Demo chrome and particle demo palette remain until fe-004 | 2026-12-19 |
| Design system | B | `bun run tokens:check`, `bun run messages:check`, token/message tests, browser computed styles and locale smoke | High: single `design/tokens.json` and `design/messages/en.json` sources, generated CSS/TS accessors | Stable: drift, mapping, scales, WCAG contrast, particle token, vocabulary/source-scan, locale formatting tests | TES-32/TES-33 schema mirrors TBD; adding a locale requires data file + regeneration | 2026-12-19 |
| Cards / Tasks / Activity / Conversation / Settings | - | - | - | - | Deferred to fe-014..fe-020 | - |

## Architectural Layers

| Layer | Grade | Boundary Enforcement | Agent Legibility | Key Gaps | Last Updated |
|-------|-------|---------------------|-----------------|----------|-------------|
| desktop/ui scaffold | B | Vite root; no CDN/importmap; Three.js pinned; tokens.css generated from design/tokens.json; messages.ts generated from design/messages/en.json | High: `src/particles/engine.ts` controller contract; source scanner blocks literal copy | Demo chrome to be replaced in fe-004 | 2026-12-19 |
| Renderer / React shell | B | `src/main.tsx` -> `App.tsx` -> `DemoChrome.tsx`; semantic CSS tokens only; all copy via generated accessors; numbers via `src/lib/format.ts` | High: StrictMode-safe engine lifecycle; locale formatting isolated | UI tests beyond geometry/tokens/messages/format pending browser suite fe-023 | 2026-12-19 |
| Transport / Tauri / Hub | - | - | - | fe-011..fe-013 not started | - |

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
