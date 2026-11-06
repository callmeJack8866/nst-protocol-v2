#!/bin/bash
set -euo pipefail
old=/opt/nst-alerts/releases/20261104-margin-alerts-v1
release=/opt/nst-alerts/releases/20261104-initial-margin-target-v1
audit=/var/backups/nst-initial-margin-target-service-20261104
test "$(readlink -f /opt/nst-alerts/current)" = "$old"
test ! -e "$release"; test ! -e "$audit"
cd "$old"; sha256sum -c /tmp/nst-https-ip-20261025-initial-margin-target-service-before.sha256
install -d -m 700 "$audit"
sha256sum /etc/nst-alerts/alerts.env /opt/nst/app/frontend/index.html > "$audit/protected.sha256"
runuser -u nstalerts -- node scripts/backup.cjs
cp -a "$old" "$release"
tar -xzf /tmp/nst-https-ip-20261025-initial-margin-target-service-20261104.tgz -C "$release"
cd "$release"; sha256sum -c /tmp/nst-https-ip-20261025-initial-margin-target-service.sha256
cp /tmp/nst-https-ip-20261025-initial-margin-target-service.sha256 "$audit/after.sha256"
cp /tmp/nst-https-ip-20261025-initial-margin-target-service-before.sha256 "$audit/before.sha256"
systemctl stop nst-alerts-worker.service nst-alerts-api.service
ln -sfn "$release" /opt/nst-alerts/current
systemctl start nst-alerts-api.service nst-alerts-worker.service
for i in $(seq 1 20); do if curl --noproxy '*' -fsS http://127.0.0.1:3012/health; then break; fi; sleep 1; done
sha256sum -c "$audit/protected.sha256"
printf '\nINITIAL_MARGIN_TARGET_SERVICE_DEPLOYED DB/config retained\n'
