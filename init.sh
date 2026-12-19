#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

# Desktop UI toolchain (Bun, Vite, React 19, strict TypeScript).
INSTALL_CMD=(bash -c 'cd desktop/ui && bun install --frozen-lockfile')
VERIFY_CMD=(bash -c 'cd desktop/ui && bun run typecheck && bun test && bun run build')
START_CMD=(bash -c 'cd desktop/ui && exec bun run dev -- --host 127.0.0.1')

echo "==> Working directory: $PWD"
echo "==> Syncing dependencies"
"${INSTALL_CMD[@]}"

echo "==> Running baseline verification"
"${VERIFY_CMD[@]}"

echo "==> Verifying feature state consistency"
if [[ -f ./verify-state.py ]]; then
  python3 ./verify-state.py
else
  echo "    (verify-state.py not present; skipping feature state check)"
fi

echo "==> Startup command"
printf '    %q' "${START_CMD[@]}"
printf '\n'

if [ "${RUN_START_COMMAND:-0}" = "1" ]; then
  echo "==> Starting the app"
  exec "${START_CMD[@]}"
fi

echo "Set RUN_START_COMMAND=1 if you want init.sh to launch the app directly."
