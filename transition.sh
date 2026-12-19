#!/usr/bin/env bash
#
# transition.sh — the single choke point for changing feature state.
#
# Usage:
#   ./transition.sh <feature-id> <new-status> [--note "text"] [--evidence "text"]...
#
# Guards enforced here (legal edges are defined in feature_list.json
# under "transitions"):
#   1. The transition must be a legal edge in the transitions table.
#   2. Entering "in_progress" requires that no other feature is in_progress.
#   3. Entering "passing" requires at least one --evidence entry.
#   4. Entering "blocked" requires a --note describing the blocker.
#   5. Leaving "blocked" or "passing" requires a --note (resolution/reopen).
#   6. Abandoning (in_progress -> not_started) requires a --note.
#
# Every transition is appended to feature-events.jsonl so history is
# auditable and verify-state.py can detect hand-edited state.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

STATE_FILE="feature_list.json"
EVENT_LOG="feature-events.jsonl"
STATES=(not_started in_progress blocked passing)
TS="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
TODAY="$(date +"%Y-%m-%d")"

usage() {
  cat <<EOF
Usage: $0 <feature-id> <new-status> [--note "text"] [--evidence "text"]...

  feature-id    id of a feature in $STATE_FILE
  new-status    one of: ${STATES[*]}

Options:
  --note "..."      timestamped note appended to the feature's notes
  --evidence "..."  timestamped evidence entry (repeatable; required for passing)

Guards enforced:
  - transition must be legal per the transitions table
  - entering in_progress requires no other in_progress feature
  - entering passing requires at least one --evidence
  - entering blocked requires a --note
  - leaving blocked or passing requires a --note
  - abandoning in_progress (to not_started) requires a --note
EOF
  exit 1
}

FEATURE_ID="${1:-}"
NEW_STATUS="${2:-}"
shift 2 2>/dev/null || true

NOTE=""
EVIDENCE=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --note)
      NOTE="${2:-}"; shift 2 ;;
    --note=*)
      NOTE="${1#--note=}"; shift ;;
    --evidence)
      EVIDENCE+=("${2:-}"); shift 2 ;;
    --evidence=*)
      EVIDENCE+=("${1#--evidence=}"); shift ;;
    *)
      echo "error: unknown argument: $1" >&2
      usage ;;
  esac
done

[[ -n "$FEATURE_ID" && -n "$NEW_STATUS" ]] || usage

if ! printf '%s\n' "${STATES[@]}" | grep -qx "$NEW_STATUS"; then
  echo "error: invalid status '$NEW_STATUS' (expected one of: ${STATES[*]})" >&2
  usage
fi

if ! jq -e --arg id "$FEATURE_ID" '.features | any(.id == $id)' "$STATE_FILE" >/dev/null; then
  echo "error: feature '$FEATURE_ID' not found in $STATE_FILE" >&2
  exit 1
fi

CURRENT_STATUS="$(jq -r --arg id "$FEATURE_ID" '.features[] | select(.id == $id) | .status' "$STATE_FILE")"

if [[ "$CURRENT_STATUS" == "$NEW_STATUS" ]]; then
  echo "note: '$FEATURE_ID' is already '$NEW_STATUS'; no transition needed."
  exit 0
fi

# Guard 1: legal edge
if ! jq -e --arg from "$CURRENT_STATUS" --arg to "$NEW_STATUS" '.transitions[$from] | index($to)' "$STATE_FILE" >/dev/null; then
  echo "error: illegal transition '$CURRENT_STATUS -> $NEW_STATUS' for '$FEATURE_ID'." >&2
  echo "       allowed from '$CURRENT_STATUS': $(jq -r --arg from "$CURRENT_STATUS" '.transitions[$from] | join(", ")' "$STATE_FILE")" >&2
  exit 1
fi

# Guard 2: single active feature
if [[ "$NEW_STATUS" == "in_progress" ]]; then
  ACTIVE="$(jq -r '[.features[] | select(.status == "in_progress")] | length' "$STATE_FILE")"
  if [[ "$ACTIVE" != "0" ]]; then
    echo "error: cannot set '$FEATURE_ID' to in_progress; another feature is already in_progress:" >&2
    jq -r '.features[] | select(.status == "in_progress") | "  - \(.id)"' "$STATE_FILE" >&2
    exit 1
  fi
fi

# Guard 3: passing requires evidence
if [[ "$NEW_STATUS" == "passing" && "${#EVIDENCE[@]}" -eq 0 ]]; then
  echo "error: transitioning to 'passing' requires at least one --evidence entry." >&2
  exit 1
fi

# Guard 4: blocked requires a note
if [[ "$NEW_STATUS" == "blocked" && -z "$NOTE" ]]; then
  echo "error: transitioning to 'blocked' requires a --note describing the blocker." >&2
  exit 1
fi

# Guard 5: leaving blocked or passing requires a note
if { [[ "$CURRENT_STATUS" == "blocked" || "$CURRENT_STATUS" == "passing" ]]; } && [[ -z "$NOTE" ]]; then
  echo "error: leaving '$CURRENT_STATUS' requires a --note (resolution or reopen reason)." >&2
  exit 1
fi

# Guard 6: abandoning in_progress requires a note
if [[ "$CURRENT_STATUS" == "in_progress" && "$NEW_STATUS" == "not_started" && -z "$NOTE" ]]; then
  echo "error: abandoning in_progress work requires a --note explaining why." >&2
  exit 1
fi

# Build timestamped note and evidence payloads
NOTE_ENTRY=""
if [[ -n "$NOTE" ]]; then
  NOTE_ENTRY="[$TS] $NOTE"
fi

EVIDENCE_JSON="[]"
if [[ "${#EVIDENCE[@]}" -gt 0 ]]; then
  EVIDENCE_JSON="$(for e in "${EVIDENCE[@]}"; do echo "[$TS] $e"; done | jq -R . | jq -sc .)"
fi

# Apply the transition
jq --arg id "$FEATURE_ID" \
   --arg status "$NEW_STATUS" \
   --arg note "$NOTE_ENTRY" \
   --argjson evidence "$EVIDENCE_JSON" \
   --arg date "$TODAY" \
   '.features |= map(
      if .id == $id then
        (.status = $status
         | .evidence += $evidence
         | .notes = (if $note != "" then
                       (if (.notes // "") == "" then $note else .notes + "\n" + $note end)
                     else .notes end))
      else . end
    )
    | .last_updated = $date' \
   "$STATE_FILE" > "$STATE_FILE.tmp"
mv "$STATE_FILE.tmp" "$STATE_FILE"

# Append an immutable event to the log (compact, one JSON object per line)
jq -cn --arg ts "$TS" \
      --arg feature "$FEATURE_ID" \
      --arg from "$CURRENT_STATUS" \
      --arg to "$NEW_STATUS" \
      --arg note "$NOTE" \
      --argjson evidence "$EVIDENCE_JSON" \
      '{ts:$ts, feature:$feature, from:$from, to:$to, note:$note, evidence:$evidence}' \
   >> "$EVENT_LOG"

echo "transitioned: $FEATURE_ID  $CURRENT_STATUS -> $NEW_STATUS"
if [[ -n "$NOTE" ]]; then echo "note: $NOTE"; fi
if [[ "${#EVIDENCE[@]}" -gt 0 ]]; then printf 'evidence: %s\n' "${EVIDENCE[@]}"; fi
