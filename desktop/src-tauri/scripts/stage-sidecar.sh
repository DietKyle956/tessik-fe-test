#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/../../.." && pwd)"

cargo build --release --manifest-path "$REPO_ROOT/desktop/hub-sidecar/Cargo.toml"

RUSTC_INFO="$(rustc -vV)"
HOST_TRIPLE="$(printf '%s\n' "$RUSTC_INFO" | sed -n 's/^host: //p')"
if [[ -z "$HOST_TRIPLE" ]]; then
  echo "stage-sidecar: unable to determine host target triple from rustc -vV" >&2
  exit 1
fi

RELEASE_DIR="$REPO_ROOT/desktop/hub-sidecar/target/release"
if [[ -f "$RELEASE_DIR/tessik-hub.exe" ]]; then
  SOURCE_BIN="$RELEASE_DIR/tessik-hub.exe"
  DEST_EXT=".exe"
else
  SOURCE_BIN="$RELEASE_DIR/tessik-hub"
  DEST_EXT=""
fi

if [[ ! -f "$SOURCE_BIN" ]]; then
  echo "stage-sidecar: built sidecar binary not found at $SOURCE_BIN" >&2
  exit 1
fi

DEST_DIR="$REPO_ROOT/desktop/src-tauri/binaries"
mkdir -p "$DEST_DIR"
DEST_BIN="$DEST_DIR/tessik-hub-${HOST_TRIPLE}${DEST_EXT}"
cp "$SOURCE_BIN" "$DEST_BIN"
chmod +x "$DEST_BIN"
