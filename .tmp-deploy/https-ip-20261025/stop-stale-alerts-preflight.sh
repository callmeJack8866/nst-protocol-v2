#!/bin/bash
set -euo pipefail
candidate=/opt/nst-alerts/releases/20261031-reliability-v1
test "$(readlink -f /opt/nst-alerts/current)" != "$candidate"
for pid in $(ps -u nstalerts -o pid=); do
  cwd=$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)
  comm=$(cat "/proc/$pid/comm" 2>/dev/null || true)
  if [ "$cwd" = "$candidate" ] && [ "$comm" = node ]; then kill -TERM "$pid"; printf 'STOPPED_UNPUBLISHED_PREFLIGHT pid=%s\n' "$pid"; fi
done
printf 'LIVE_ALERT_SERVICES_UNTOUCHED\n'
