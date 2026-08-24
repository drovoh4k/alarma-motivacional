#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$ROOT_DIR/.run"
PID_FILE="$RUN_DIR/alarma-motivacional.pid"

if [[ ! -f "$PID_FILE" ]]; then
  echo "No hay PID guardado. Parece que no esta en marcha."
  exit 0
fi

PID="$(cat "$PID_FILE")"

if [[ -z "$PID" ]] || ! kill -0 "$PID" 2>/dev/null; then
  rm -f "$PID_FILE"
  echo "El proceso ya no existe. PID limpiado."
  exit 0
fi

echo "Parando proceso $PID..."
kill "$PID"

for _ in {1..20}; do
  if ! kill -0 "$PID" 2>/dev/null; then
    rm -f "$PID_FILE"
    echo "Parado."
    exit 0
  fi
  sleep 0.5
done

echo "No respondio a TERM. Forzando cierre..."
kill -9 "$PID" 2>/dev/null || true
rm -f "$PID_FILE"
echo "Parado."
