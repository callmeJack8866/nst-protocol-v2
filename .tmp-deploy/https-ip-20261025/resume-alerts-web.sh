#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
saved=/opt/nst/app/frontend.alerts-rolled-back-20261025
preserved=/opt/nst/app/frontend.rollback-rehearsal-original-20261025
audit=/var/backups/nst-alerts-web-20261025
test "$(readlink -f "$target")" = /opt/nst/app/frontend
test "$(sha256sum "$target/index.html" | cut -d' ' -f1)" = ad25582f3c5d8e43c2488c488cb27b5cc945e45ade7a300d290917ab6c3fefee
test ! -e "$preserved"
cd "$saved"
sha256sum -c "$audit/published-index.sha256"
mv "$target" "$preserved"
mv "$saved" "$target"
curl --noproxy '*' -fsS -o "$audit/resumed-index.html" https://165.154.40.91/nst/profile
cmp "$target/index.html" "$audit/resumed-index.html"
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy | python3 -c 'import json,sys;p=json.load(sys.stdin);assert p["required"] is False and p["workerHealthy"];print("ALERT_WEB_RESUMED mandatory=false workerHealthy=true")'
