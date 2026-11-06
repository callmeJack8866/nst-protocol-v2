#!/bin/bash
set -euo pipefail
release=/opt/nst-alerts/releases/20261031-reliability-v1
target=/opt/nst/app/frontend
stage=/opt/nst/app/frontend.alerts-reliability-stage-20261031
backup=/opt/nst/app/frontend.before-alerts-reliability-20261031
audit=/var/backups/nst-alerts-reliability-20261031
test -f "$release/dist/worker.js"
test "$(readlink -f "$target")" = /opt/nst/app/frontend
test ! -e "$stage"; test ! -e "$backup"; test ! -e "$audit"
cd /opt/nst-alerts/current
sha256sum -c /tmp/nst-https-ip-20261025-alerts-reliability-service-before.sha256
old=$(readlink -f /opt/nst-alerts/current)
case "$old" in /opt/nst-alerts/releases/*) ;; *) exit 1;; esac
cd "$target"; sha256sum -c /tmp/nst-https-ip-20261025-alerts-reliability-web-before.sha256
install -d -m 700 "$audit"
printf '%s\n' "$old" > "$audit/service-before.path"
cp -a /etc/nst-alerts/alerts.env "$audit/env.before"
sha256sum /etc/nginx/sites-enabled/feedengine /etc/nginx/sites-available/ageofmagic.org > "$audit/nginx.before.sha256"
cd "$old"; runuser -u nstalerts -- node scripts/backup.cjs
cp -a "$target" "$stage"
tar -xzf /tmp/nst-https-ip-20261025-alerts-reliability-frontend.tgz -C "$stage"
cd "$stage"; sha256sum -c /tmp/nst-https-ip-20261025-alerts-reliability-frontend.sha256
sha256sum index.html > "$audit/web.after.sha256"
chown -R www-data:www-data "$stage"
nginx -t
systemctl stop nst-alerts-worker.service nst-alerts-api.service
python3 <<'PY'
import pathlib,re
p=pathlib.Path('/etc/nst-alerts/alerts.env');s=p.read_text()
for k,v in {'ALERTS_RPC_URL':'https://bsc-testnet-rpc.publicnode.com','ALERTS_STATE_RPC_URL':'https://bsc-testnet-rpc.publicnode.com','ALERTS_BLOCK_BATCH':'50000','ALERTS_RPC_INTERVAL_MS':'1000'}.items():
 line=k+'="'+v+'"'
 s=re.sub(r'(?m)^'+k+r'=.*$',lambda _:line,s) if re.search(r'(?m)^'+k+r'=',s) else s+'\n'+line+'\n'
p.write_text(s)
PY
cp -a /etc/nst-alerts/alerts.env "$audit/env.after"
ln -sfn "$release" /opt/nst-alerts/current
mv "$target" "$backup"; mv "$stage" "$target"
date --iso-8601=seconds > "$audit/deployed-at"
systemctl start nst-alerts-api.service nst-alerts-worker.service
for i in 1 2 3 4 5 6 7 8; do if curl --noproxy '*' -fsS http://127.0.0.1:3012/health > "$audit/health.json"; then break; fi; sleep 1; done
curl --noproxy '*' -fsS -o "$audit/live-index.html" https://165.154.40.91/nst/profile
cmp "$target/index.html" "$audit/live-index.html"
sha256sum -c "$audit/nginx.before.sha256"
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\nALERTS_RELIABILITY_DEPLOYED DB/cursors retained; only two alert services restarted\n'
