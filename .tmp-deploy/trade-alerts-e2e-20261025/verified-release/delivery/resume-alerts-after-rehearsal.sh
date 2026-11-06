#!/bin/bash
set -euo pipefail
backup=/var/backups/nst-alerts-e2e-20261025
cmp /etc/nginx/sites-enabled/feedengine "$backup/feedengine.original"
cp -a "$backup/alerts.env.before-rollback" /etc/nst-alerts/alerts.env
cp -a "$backup/feedengine.before-rollback" /etc/nginx/sites-enabled/feedengine
nginx -t
systemctl reload nginx
systemctl enable --now nst-alerts-api.service nst-alerts-worker.service
sleep 8
curl --noproxy '*' -fsS http://127.0.0.1:3012/v1/policy | python3 -c 'import sys,json;x=json.load(sys.stdin);assert not x["required"] and x["workerHealthy"];print(json.dumps({"required":x["required"],"workerHealthy":x["workerHealthy"]}))'
printf 'ALERTS_RESUMED_AFTER_ROLLBACK_REHEARSAL\n'
