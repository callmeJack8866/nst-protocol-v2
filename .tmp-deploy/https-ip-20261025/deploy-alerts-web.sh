#!/bin/bash
set -euo pipefail
target=/opt/nst/app/frontend
stage=/opt/nst/app/frontend.alerts-stage-20261025
backup=/opt/nst/app/frontend.before-alerts-20261025
audit=/var/backups/nst-alerts-web-20261025
test "$(readlink -f "$target")" = /opt/nst/app/frontend
test "$(sha256sum "$target/index.html" | cut -d' ' -f1)" = ad25582f3c5d8e43c2488c488cb27b5cc945e45ade7a300d290917ab6c3fefee
test ! -e "$stage"
test ! -e "$backup"
mkdir -p "$audit"
cp -a "$target" "$stage"
tar -xzf /tmp/nst-https-ip-20261025-frontend-alerts.tgz -C "$stage"
cd "$stage"
sha256sum -c /tmp/nst-https-ip-20261025-frontend-alerts.sha256
sha256sum index.html > "$audit/published-index.sha256"
sha256sum "$target/index.html" > "$audit/original-index.sha256"
chown -R www-data:www-data "$stage"
nginx -t
mv "$target" "$backup"
mv "$stage" "$target"
curl --noproxy '*' -fsS -o "$audit/live-index.html" https://165.154.40.91/nst/profile
cmp "$target/index.html" "$audit/live-index.html"
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy > "$audit/policy.json"
python3 -c 'import json;p=json.load(open("/var/backups/nst-alerts-web-20261025/policy.json"));assert p["required"] is False and p["workerHealthy"] and p["emailReady"] and p["telegramReady"];print("ALERT_WEB_POLICY_OK mandatory=false bothChannelsReady=true workerHealthy=true")'
printf 'WEB_RELEASE_PUBLISHED backup=%s\n' "$backup"
sha256sum "$target/index.html"
