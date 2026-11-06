#!/bin/bash
set -euo pipefail
release=/opt/nst-alerts/releases/20261031-reliability-v2
old=/opt/nst-alerts/releases/20261031-reliability-v1
test "$(readlink -f /opt/nst-alerts/current)" = "$old"
test ! -e "$release"
mkdir -p "$release"
tar -xzf /tmp/nst-https-ip-20261025-alerts-reliability-service.tgz -C "$release"
cd "$release"
sha256sum -c /tmp/nst-https-ip-20261025-alerts-reliability-service.sha256
ln -s "$(readlink -f "$old/node_modules")" node_modules
ln -s /etc/nst-alerts/alerts.env .env
cmp /etc/nst-alerts/alerts.env /var/backups/nst-alerts-reliability-20261031/env.after
runuser -u nstalerts -- node scripts/backup.cjs
systemctl stop nst-alerts-worker.service nst-alerts-api.service
ln -sfn "$release" /opt/nst-alerts/current
date --iso-8601=seconds > /var/backups/nst-alerts-reliability-20261031/resumed-at
systemctl start nst-alerts-api.service nst-alerts-worker.service
for i in 1 2 3 4 5 6 7 8; do if curl --noproxy '*' -fsS http://127.0.0.1:3012/health; then break; fi; sleep 1; done
printf '\nRELIABILITY_V2_SERVICE_ONLY_DEPLOYED web/config/DB retained\n'
