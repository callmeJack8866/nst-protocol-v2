#!/bin/bash
set -euo pipefail
old=/opt/nst-alerts/releases/20261031-reliability-v2
release=/opt/nst-alerts/releases/20261104-margin-alerts-v1
audit=/var/backups/nst-margin-alerts-20261104
test "$(readlink -f /opt/nst-alerts/current)" = "$old"
test ! -e "$release"; test ! -e "$audit"
cd "$old"; sha256sum -c /tmp/nst-https-ip-20261025-margin-alerts-before.sha256
install -d -m 700 "$audit"
printf '%s\n' "$old" > "$audit/service-before.path"
sha256sum /etc/nst-alerts/alerts.env /opt/nst/app/frontend/index.html /etc/nginx/sites-enabled/feedengine /etc/nginx/sites-available/ageofmagic.org > "$audit/protected.before.sha256"
runuser -u nstalerts -- node scripts/backup.cjs
cp -a "$old" "$release"
tar -xzf /tmp/nst-https-ip-20261025-margin-alerts-20261104.tgz -C "$release"
cd "$release"; sha256sum -c /tmp/nst-https-ip-20261025-margin-alerts-20261104.sha256
cp /tmp/nst-https-ip-20261025-margin-alerts-20261104.sha256 "$audit/published.sha256"
cp /tmp/nst-https-ip-20261025-margin-alerts-before.sha256 "$audit/original.sha256"
runuser -u nstalerts -- node <<'JS'
const{db}=require('./dist/store');(async()=>{const rows=await db.outbox.findMany({where:{state:{in:['sent','unknown']}},select:{id:true,state:true,attempts:true,providerId:true}});const fs=require('fs');fs.writeFileSync('/tmp/nst-margin-alerts-delivered-before.json',JSON.stringify(rows));console.log('DELIVERED_ROWS_PRESERVED_BASELINE '+rows.length);await db.$disconnect();})().catch(()=>{process.exitCode=1;});
JS
systemctl stop nst-alerts-worker.service nst-alerts-api.service
ln -sfn "$release" /opt/nst-alerts/current
date --iso-8601=seconds > "$audit/deployed-at"
systemctl start nst-alerts-api.service nst-alerts-worker.service
for i in $(seq 1 20); do if curl --noproxy '*' -fsS http://127.0.0.1:3012/health > "$audit/health.json"; then break; fi; sleep 1; done
curl --noproxy '*' -fsS http://127.0.0.1:3012/health
sha256sum -c "$audit/protected.before.sha256"
systemctl is-active nst-alerts-api.service nst-alerts-worker.service
curl --noproxy '*' -fsS https://165.154.40.91/nst-api/v1/policy
printf '\nMARGIN_ALERTS_DEPLOYED config/web/contracts/DB/cursors retained\n'
