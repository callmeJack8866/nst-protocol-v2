#!/bin/bash
set -euo pipefail
audit=/var/backups/nst-alerts-reliability-20261031
target=/opt/nst/app/frontend
backup=/opt/nst/app/frontend.before-alerts-reliability-20261031
saved=/opt/nst/app/frontend.alerts-reliability-rolled-back-20261031
stage=/opt/nst/app/frontend.alerts-reliability-restore-20261031
test "$(readlink -f /opt/nst-alerts/current)" = /opt/nst-alerts/releases/20261031-reliability-v2
test "$(readlink -f "$target")" = /opt/nst/app/frontend
old=$(cat "$audit/service-before.path");case "$old" in /opt/nst-alerts/releases/*) ;; *) exit 1;; esac
test -f "$old/dist/worker.js"
cmp /etc/nst-alerts/alerts.env "$audit/env.after"
cd "$target"; sha256sum -c "$audit/web.after.sha256"
if [ "${1:---check}" != --apply ]; then printf 'RELIABILITY_ROLLBACK_READY no mutation\n'; exit 0; fi
test ! -e "$saved"; test ! -e "$stage"
cp -a "$backup" "$stage"
systemctl stop nst-alerts-worker.service nst-alerts-api.service
cp -a "$audit/env.before" /etc/nst-alerts/alerts.env
ln -sfn "$old" /opt/nst-alerts/current
mv "$target" "$saved"; mv "$stage" "$target"
systemctl start nst-alerts-api.service nst-alerts-worker.service
for i in 1 2 3 4 5 6 7 8; do if curl --noproxy '*' -fsS http://127.0.0.1:3012/health > "$audit/rollback-health.json"; then break; fi; sleep 1; done
curl --noproxy '*' -fsS -o "$audit/rollback-index.html" https://165.154.40.91/nst/profile
cmp "$target/index.html" "$audit/rollback-index.html"
test -s /var/lib/nst-alerts/alerts.db
sha256sum -c "$audit/nginx.before.sha256"
printf 'RELIABILITY_ROLLBACK_APPLIED DB/cursors/audit retained\n'
