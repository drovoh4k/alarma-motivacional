#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$ROOT_DIR/.run"
PID_FILE="$RUN_DIR/alarma-motivacional.pid"
LOG_FILE="$RUN_DIR/alarma-motivacional.log"

mkdir -p "$RUN_DIR"

if [[ -f "$PID_FILE" ]]; then
  OLD_PID="$(cat "$PID_FILE")"
  if [[ -n "$OLD_PID" ]] && kill -0 "$OLD_PID" 2>/dev/null; then
    echo "Ya esta en marcha con PID $OLD_PID."
    exit 0
  fi
  rm -f "$PID_FILE"
fi

cd "$ROOT_DIR"

nohup npm start >>"$LOG_FILE" 2>&1 &
PID="$!"
echo "$PID" > "$PID_FILE"

echo "Arrancado en segundo plano con PID $PID."
echo "Logs: $LOG_FILE"
