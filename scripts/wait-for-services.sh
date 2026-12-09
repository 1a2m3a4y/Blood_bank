#!/usr/bin/env sh
set -eu

GATEWAY_URL="${GATEWAY_URL:-http://localhost:3000}"
MAX_RETRIES="${MAX_RETRIES:-30}"
SLEEP_SECONDS="${SLEEP_SECONDS:-2}"

echo "Waiting for BloodLink services via ${GATEWAY_URL}/health ..."
i=1
while [ "$i" -le "$MAX_RETRIES" ]; do
  if wget -qO- "${GATEWAY_URL}/health" >/dev/null 2>&1; then
    echo "Gateway is healthy!"
    exit 0
  fi
  echo "Attempt $i/$MAX_RETRIES: waiting ${SLEEP_SECONDS}s..."
  sleep "$SLEEP_SECONDS"
  i=$((i + 1))
done

echo "Timed out waiting for BloodLink services."
exit 1
