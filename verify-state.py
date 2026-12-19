#!/usr/bin/env python3
"""verify-state.py — read-only consistency checks for feature_list.json.

Checks:
  1. feature_list.json parses and has a features array.
  2. Every feature status is one of the known values.
  3. At most one feature is in_progress.
  4. Every passing feature has non-empty evidence.
  5. Every blocked feature has a non-empty notes field.
  6. The event log replays cleanly: every event is a legal transition for a
     known feature, and each feature's current status matches its last event
     (or not_started if it has no events).

Exit code 0 means all checks passed; 1 means at least one failed.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATE_FILE = ROOT / "feature_list.json"
EVENT_LOG = ROOT / "feature-events.jsonl"

KNOWN_STATUSES = {"not_started", "in_progress", "blocked", "passing"}
failures = []


def fail(msg):
    failures.append(msg)


def ok(msg):
    print(f"ok:   {msg}")


# --- 1. parse state file
if not STATE_FILE.exists():
    print(f"FAIL: {STATE_FILE.name} missing")
    sys.exit(1)

state = json.loads(STATE_FILE.read_text())
features = state.get("features")
if not isinstance(features, list):
    print("FAIL: feature_list.json must contain a 'features' array")
    sys.exit(1)
ok("features array present")

transitions = state.get("transitions", {})
by_id = {f.get("id"): f for f in features}

# --- 2. valid statuses
bad_status = [f.get("id") for f in features if f.get("status") not in KNOWN_STATUSES]
if bad_status:
    fail(f"invalid status on: {bad_status}")
else:
    ok("all statuses valid")

# --- 3. single active feature
active = [f.get("id") for f in features if f.get("status") == "in_progress"]
if len(active) > 1:
    fail(f"more than one feature in_progress: {active}")
else:
    ok("at most one in_progress")

# --- 4. passing => evidence
bad_passing = [f.get("id") for f in features
               if f.get("status") == "passing"
               and not [e for e in (f.get("evidence") or []) if str(e).strip()]]
if bad_passing:
    fail(f"passing feature(s) with no evidence: {bad_passing}")
else:
    ok("every passing feature has evidence")

# --- 5. blocked => note
bad_blocked = [f.get("id") for f in features
               if f.get("status") == "blocked"
               and not str(f.get("notes") or "").strip()]
if bad_blocked:
    fail(f"blocked feature(s) with no documented blocker: {bad_blocked}")
else:
    ok("every blocked feature has a documented blocker")

# --- 6. replay event log
def read_events():
    """Read a whitespace-separated stream of JSON documents (JSONL or pretty).
    A missing log is treated as empty."""
    if not EVENT_LOG.exists():
        return []
    text = EVENT_LOG.read_text()
    decoder = json.JSONDecoder()
    events = []
    idx = 0
    while True:
        while idx < len(text) and text[idx].isspace():
            idx += 1
        if idx >= len(text):
            break
        try:
            obj, end = decoder.raw_decode(text, idx)
        except ValueError as e:
            raise ValueError(f"invalid JSON in event log near offset {idx}: {e}")
        events.append(obj)
        idx = end
    return events

final_status = {}
problems = []
try:
    events = read_events()
except ValueError as e:
    events = []
    problems.append(str(e))

for n, ev in enumerate(events, start=1):
    fid = ev.get("feature")
    frm = ev.get("from")
    to = ev.get("to")
    if fid not in by_id:
        problems.append(f"event #{n}: unknown feature '{fid}'")
        continue
    if to not in transitions.get(frm, []):
        problems.append(f"event #{n}: illegal transition {fid} {frm}->{to}")
    final_status[fid] = to

for fid, f in by_id.items():
    expected = final_status.get(fid, "not_started")
    actual = f.get("status")
    if actual != expected:
        problems.append(f"{fid}: status '{actual}' does not match event log ({expected})")

if problems:
    for p in problems:
        fail(p)
else:
    ok("event log replays cleanly against current state")

# --- report
if failures:
    print()
    print(f"FAIL: {len(failures)} check(s) failed")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)

print()
print("verify-state: all checks passed")
