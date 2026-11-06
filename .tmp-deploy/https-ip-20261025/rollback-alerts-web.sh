#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
backup=/opt/nst/app/frontend.before-alerts-20261025
saved=/opt/nst/app/frontend.alerts-rolled-back-20261025
audit=/var/backups/nst-alerts-web-20261025
test "$(readlink -f "$target")" = /opt/nst/app/frontend
test "$(sha256sum "$backup/index.html" | cut -d' ' -f1)" = ad25582f3c5d8e43c2488c488cb27b5cc945e45ade7a300d290917ab6c3fefee
cd "$target"
sha256sum -c "$audit/published-index.sha256"
if [ "${1:---check}" != --apply ]; then printf 'ALERT_WEB_ROLLBACK_PREFLIGHT_OK no mutation\n'; exit 0; fi
test ! -e "$saved"
stage=/opt/nst/app/frontend.alerts-restore-stage-20261025
test ! -e "$stage"
cp -a "$backup" "$stage"
mv "$target" "$saved"
mv "$stage" "$target"
curl --noproxy '*' -fsS -o "$audit/rollback-index.html" https://165.154.40.91/nst/profile
cmp "$target/index.html" "$audit/rollback-index.html"
test -s /var/lib/nst-alerts/alerts.db
systemctl is-active nst-alerts-api.service nst-alerts-worker.service
printf 'ALERT_WEB_ROLLBACK_APPLIED old frontend restored; alert backend and DB retained\n'
