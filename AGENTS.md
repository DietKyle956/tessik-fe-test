# AGENTS.md

This repository is a **frontend prototype only**. It is not wired to the real
Tessik app at `~/projects/tessik`: no runtime, build, test, or startup path may
depend on that checkout. Prototype against local fixtures, mocks, and the dev
harness in this repo. The mirrored contract files and fixtures under
`desktop/ui/src/contract/` and `contract/fixtures/` are local copies; keep them
in sync by copying when needed, but never import, spawn, or read
`~/projects/tessik` at runtime. (`desktop/ui/scripts/check-contract.ts` is an
optional manual parity aid, not part of the prototype runtime or `init.sh`.)

This repository is designed for long-running coding-agent work. The goal is not
to maximize raw code output. The goal is to leave the repo in a state where the
next session can continue without guessing.

## Startup Workflow

Before writing code:

1. Confirm the working directory with `pwd`.
2. Read `claude-progress.md` for the latest verified state and next step.
3. Read `feature_list.json` and choose the highest-priority unfinished feature.
4. Review recent commits with `git log --oneline -5`.
5. Run `./init.sh`.
6. Run the required smoke or end-to-end verification before starting new work.

If baseline verification is already failing, fix that first. Do not stack new
feature work on top of a broken starting state.

## Working Rules

- Work on one feature at a time.
- Do not mark a feature complete just because code was added.
- Change feature status only through `transition.sh`. Never hand-edit the
  `status` field in `feature_list.json`.
- Commit `feature-events.jsonl` alongside every state change; it is the audit
  log that `verify-state.py` replays.
- Keep changes within the selected feature scope unless a blocker forces a
  narrow supporting fix.
- Do not silently change verification rules during implementation.
- Prefer durable repo artifacts over chat summaries.
- After completing a task from `feature_list.json`, always commit the work
  (including `feature-events.jsonl` for any state change) and push it to the
  remote repository (`git push`). Do not leave completed task work only local.

## Required Artifacts

- `feature_list.json`: source of truth for feature state
- `feature-events.jsonl`: committed audit log of every state transition
- `transition.sh`: the only supported way to change feature status
- `verify-state.py`: read-only consistency check (run by `init.sh`)
- `claude-progress.md`: session log and current verified status
- `init.sh`: standard startup and verification path
- `session-handoff.md`: optional compact handoff for larger sessions

## Definition Of Done

A feature is done only when all of the following are true:

- the target behavior is implemented
- the required verification actually ran
- evidence is recorded in `feature_list.json` or `claude-progress.md`
- the repository remains restartable from the standard startup path
- the commit is pushed to the remote repository

## End Of Session

Before ending a session:

1. Update `claude-progress.md`.
2. Update `feature_list.json`.
3. Record any unresolved risk or blocker.
4. Commit with a descriptive message once the work is in a safe state.
5. Push the commit to the remote repository (`git push`).
6. Leave the repo clean enough for the next session to run `./init.sh`
   immediately.
