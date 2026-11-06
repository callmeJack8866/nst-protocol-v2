#!/bin/bash
set -euo pipefail
audit=/var/backups/nst-alerts-reliability-20261031
target=/opt/nst/app/frontend
saved=/opt/nst/app/frontend.alerts-reliability-rolled-back-20261031
preserved=/opt/nst/app/frontend.alerts-reliability-rehearsal-old-20261031
test "$(readlink -f "$target")" = /opt/nst/app/frontend
test ! -e "$preserved"
cmp /etc/nst-alerts/alerts.env "$audit/env.before"
cd "$saved"; sha256sum -c "$audit/web.after.sha256"
systemctl stop nst-alerts-worker.service nst-alerts-api.service
cp -a "$audit/env.after" /etc/nst-alerts/alerts.env
ln -sfn /opt/nst-alerts/releases/20261031-reliability-v2 /opt/nst-alerts/current
mv "$target" "$preserved"; mv "$saved" "$target"
date --iso-8601=seconds > "$audit/resumed-at"
systemctl start nst-alerts-api.service nst-alerts-worker.service
for i in 1 2 3 4 5 6 7 8; do if curl --noproxy '*' -fsS http://127.0.0.1:3012/health > "$audit/resume-health.json"; then break; fi; sleep 1; done
curl --noproxy '*' -fsS -o "$audit/resume-index.html" https://165.154.40.91/nst/profile
cmp "$target/index.html" "$audit/resume-index.html"
printf 'RELIABILITY_RESUMED DB/cursors retained\n'
