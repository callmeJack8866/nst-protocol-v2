#!/bin/bash
set -euo pipefail
release=/opt/nst-alerts/releases/20261031-reliability-v1
test "$(readlink -f /opt/nst-alerts/current)" != "$release"
test -d "$release"; test -L "$release/node_modules"; test -L "$release/.env"
tar -xzf /tmp/nst-https-ip-20261025-alerts-reliability-service.tgz -C "$release"
cd "$release"
sha256sum -c /tmp/nst-https-ip-20261025-alerts-reliability-service.sha256
printf 'UNPUBLISHED_CANDIDATE_REFRESHED live service unchanged\n'
