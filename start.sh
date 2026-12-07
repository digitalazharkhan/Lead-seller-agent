#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

python3 desk.py &
PY_PID=$!

npm run dev &
NEXT_PID=$!

cleanup() {
  trap - EXIT INT TERM
  kill "$NEXT_PID" "$PY_PID" 2>/dev/null || true
  wait "$NEXT_PID" "$PY_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

wait -n "$PY_PID" "$NEXT_PID"
cleanup
