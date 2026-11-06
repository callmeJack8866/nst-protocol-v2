#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
test -f "$target/index.html"
sha256sum "$target/index.html"
find "$target" -maxdepth 1 -type f -printf '%f\n' | sort
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\n'
tar -czf /tmp/nst-https-ip-20261025-export-frontend-before-alerts.tgz -C "$target" .
sha256sum /tmp/nst-https-ip-20261025-export-frontend-before-alerts.tgz
