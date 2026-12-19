# Evaluator Rubric

Use this rubric after implementation and before final acceptance.

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? |  |  |
| Verification | Did the required checks actually run, with evidence? |  |  |
| Scope discipline | Did the session stay inside the chosen feature scope? |  |  |
| Reliability | Does the result survive restart or rerun without repair? |  |  |
| Maintainability | Is the code and documentation clear enough for the next session? |  |  |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? |  |  |

## Verdict

- Accept
- Revise
- Block

## Required Follow-Up

- Missing evidence:
- Required fixes:
- Next review trigger:

## Review: fe-002 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | Exact Curved palette, semantic roles, scales, elevation, focus, and particle tokens generated from `design/tokens.json`; surfaces consume semantic tokens. |
| Verification | Did the required checks actually run, with evidence? | 2 | `tokens:check`, strict typecheck, 38 Bun tests including drift/contrast, Vite build, browser computed-style smoke, `./init.sh`. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Token source/generator/tests/UI token styling only; fe-004 demo removal untouched. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | `tokens:check` and `./init.sh` are idempotent and pass from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Single JSON source, deterministic generator with `--check`, explicit tests, updated progress/handoff/quality docs. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-003 and mirrored-source risk documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-003 completion.

## Review: fe-003 (2026-12-19)

| Category | Question | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Correctness | Does the implemented behavior match the requested feature? | 2 | English catalog in `design/messages/en.json` generates typed TS accessors; current UI copy migrates to accessors; implementation nouns and 'harness' are blocked; `Intl` date/time/number formatters use platform locale and explicit locale overrides. |
| Verification | Did the required checks actually run, with evidence? | 2 | `messages:check`, `tokens:check`, strict typecheck, 58 Bun tests (drift, vocabulary, source scanner, locale formatting), Vite build, browser smoke in default and de-DE locales, `./init.sh`. |
| Scope discipline | Did the session stay inside the chosen feature scope? | 2 | Catalog source/generator/accessors/formatters/tests and migration of existing copy only; demo removal and particle behavior remain fe-004+. |
| Reliability | Does the result survive restart or rerun without repair? | 2 | Generator `--check` and drift tests are deterministic; `./init.sh` passes from clean state. |
| Maintainability | Is the code and documentation clear enough for the next session? | 2 | Single JSON source, deterministic generator with `--check`, typed placeholder params, isolated formatter module, scanner tests, updated progress/handoff/quality docs. |
| Handoff readiness | Can a fresh session continue work from repo artifacts only? | 2 | Next step fe-004 and TES-33 mirror risk documented in progress/handoff. |

### Verdict

- Accept

### Required Follow-Up

- Missing evidence: none.
- Required fixes: none.
- Next review trigger: fe-004 completion.
